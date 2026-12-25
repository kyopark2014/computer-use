"use strict";
// Turns validated steps into real input. All checks that must hold *right
// before* input (takeover, same target, same app) live here.
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { setTimeout: sleep } = require("node:timers/promises");
const q = require("./mac/quartz");
const ax = require("./mac/ax");
const cfg = require("./config");
const { parseChord } = require("./keys");
const { mutates, sameControl } = require("./guard");
const run = promisify(execFile);

// d: the part of the display (points) the model's picture shows.
const toPoint = (d, s) => ({ x: d.x + (s.x / 1000) * d.w, y: d.y + (s.y / 1000) * d.h });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

class Executor {
  constructor({ guard, approve, log = () => {}, screen }) {
    Object.assign(this, { guard, approve, log, screen });
    this.last = q.cursor();
    this.area = null; // part of the display the model's last picture showed
  }
  setArea(area) { this.area = area; }
  // Someone else moved the mouse, clicked or typed since we last looked.
  checkTakeover(signal) {
    signal.throwIfAborted();
    const moved = dist(q.cursor(), this.last);
    const why = cfg.strictPointer && moved > 6 ? `pointer moved ${Math.round(moved)}pt` : q.typing() ? "keyboard activity" : "";
    if (why) throw Error(`Paused · You took control (${why})`);
    // A single click is not a takeover; a button held down across two looks is.
    const now = performance.now();
    if (q.pressing()) {
      this.heldSince ??= now;
      if (now - this.heldSince > 400) throw Error("Paused · You took control (mouse button held)");
    } else this.heldSince = null;
  }
  // Move the pointer ourselves and remember where it is so it is not mistaken for a takeover.
  goto(p) {
    q.move(p);
    this.last = p;
  }
  // Runs one batch. Returns text for the model; throws to stop the whole request.
  async runBatch(steps, signal) {
    const notes = [];
    const display = this.area || q.display();
    this.moved = false; // the screen changed during this batch
    // The baseline is "where the pointer is as this batch starts". Movement
    // while the model was thinking is not a takeover of this batch.
    this.last = q.cursor();
    for (const [i, step] of steps.entries()) {
      const ts = performance.now();
      const note = await this.runStep(step, display, signal, i < steps.length - 1);
      if (cfg.timing) this.log(`      · ${step.action} ${Math.round(performance.now() - ts)}ms`);
      if (note.text) notes.push(note.text);
      if (note.stop) break;
    }
    return notes.join(" ");
  }
  async runStep(step, display, signal, more) {
    const a = step.action;
    this.checkTakeover(signal);
    // After the screen changed, a position from the old picture points at
    // something else. Typing and keys still run; anything that needs a position
    // waits for the new picture.
    if (this.moved && step.x != null && (a.includes("click") || a === "move"))
      return { stop: true, text: "The screen changed earlier in this batch, so this position is out of date. Remaining actions were skipped. Look at the new image and send them again." };
    const point = step.x != null ? toPoint(display, step) : null;
    const pointer = a.includes("click") || a === "move" || (a === "scroll" && point);
    // Identify the control first (read-only), so the question can name it.
    const item = point && a.includes("click") ? ax.controlAt(point.x, point.y) : null;
    const front = ax.frontApp();
    try {
      this.guard.precheck(step, item, front);
      const { ask, kind } = this.guard.review(step, item);
      let before;
      if (ask) {
        before = this.screen.snapshot();
        const ok = await this.approve({ step, item, kind, app: front }, signal);
        signal.throwIfAborted();
        if (!ok) throw Error("Action cancelled");
        // Answering happens in the terminal, which takes focus. Hand focus back
        // to the app that was asked about, then require that it really is there.
        if (front && ax.frontApp() !== front) {
          await run("/usr/bin/open", ["-a", front], { timeout: 5000 }).catch(() => {});
          await sleep(350);
        }
        if (ax.frontApp() !== front) throw Error("Paused · The target changed. Ask again.");
        await sleep(150); // let the Enter that answered the question go idle
        if (point && a.includes("click")) {
          const now = ax.controlAt(point.x, point.y);
          const same = sameControl(item, now);
          ax.free(now);
          if (!same) throw Error("Paused · The target changed. Ask again.");
        }
        this.last = q.cursor(); // approving may have moved the mouse
        this.checkTakeover(signal);
      }
      const before2 = before?.thumb ?? (mutates(step) ? (this.screen.snapshot()).thumb : null);
      this.checkTakeover(signal);
      await this.perform(step, point, item, display);
      return await this.settle(step, before2, more);
    } finally {
      ax.free(item);
    }
  }
  async perform(step, point, item) {
    const a = step.action;
    this.log(`  → ${a}${step.text ? " " + JSON.stringify(step.text.slice(0, 60)) : ""}${point ? ` @${Math.round(step.x)},${Math.round(step.y)}` : ""}`);
    if (a === "wait") return sleep(step.seconds * 1000);
    if (a === "open") return void (await run("/usr/bin/open", ["-a", step.text], { timeout: 10000 }));
    if (a === "move") return this.goto(point);
    if (a === "scroll") {
      if (point) this.goto(point);
      return q.scroll(step.dy);
    }
    if (a === "press") return q.chord(parseChord(step.text));
    if (a === "type") return q.type(step.text);
    // clicks
    const opts = { count: a === "double_click" ? 2 : 1, button: a === "right_click" ? "right" : "left" };
    if (a === "click" && item && ax.pressable(item)) {
      // A native press never moves the mouse. A timed-out press is never retried.
      if (ax.press(item)) return;
      throw Error("Paused · Couldn’t confirm this button. No second click was sent.");
    }
    q.click(point, opts);
    this.last = point;
  }
  // Wait for the screen to react, then say whether it did. The screen is
  // sampled every 40 ms, so a quick reaction ends the wait at once. It must
  // also hold still for two samples, so a half-drawn page isn't reported early.
  // Without any change the wait lasts as long as the old fixed delays did
  // (open: 900 + 500 ms, other steps: 350 + 500 ms), so nothing is judged
  // "no effect" sooner than before.
  async settle(step, before, more) {
    if (!mutates(step)) return { text: "" };
    const limit = step.action === "open" ? cfg.settleOpenMs : cfg.settleMs;
    const started = performance.now();
    let changed = !before; // nothing to compare with: assume it did
    let latest = before;
    let steady = 0;
    while (before && performance.now() - started < limit) {
      await sleep(cfg.settlePollMs);
      const now = this.screen.snapshot().thumb;
      if (this.screen.changed(before, now)) {
        // The first changed sample starts the count; later ones must match it.
        steady = changed && latest !== before && !this.screen.changed(latest, now) ? steady + 1 : 0;
        changed = true;
        latest = now;
        if (steady >= cfg.settleSteady) break; // changed, and has stopped moving
      }
    }
    this.guard.after(step, changed);
    if (changed) {
      this.moved = true;
      return { text: "The screen changed. Check the result in the new image before continuing." };
    }
    return {
      stop: true,
      text: "No visible change. Inspect the new image. Do not repeat this input or assume it worked." +
        (more ? " Remaining actions were skipped." : ""),
    };
  }
}
module.exports = { Executor, toPoint };
