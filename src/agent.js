"use strict";
// The loop: screenshot -> model -> validate -> (ask) -> act -> screenshot.
const cfg = require("./config");
const { converse, image, explain } = require("./bedrock");
const { validate } = require("./tools");
const { Guard } = require("./guard");
const { Executor } = require("./executor");
const screen = require("./mac/screen");
const ax = require("./mac/ax");
const q = require("./mac/quartz");

class Agent {
  constructor({ approve, log = console.log, mode = cfg.askMode } = {}) {
    this.log = log;
    this.history = []; // messages kept across requests for follow-ups
    this.guard = new Guard({ mode, hostApp: ax.frontApp() });
    this.last = null;
    // Change checks need only the tiny thumbnail, not a JPEG for the model.
    const snap = { snapshot: () => screen.capture(cfg.shotWidth, { thumbOnly: true }), changed: (a, b) => screen.difference(a, b) > screen.CHANGED };
    this.executor = new Executor({ guard: this.guard, approve, log, screen: snap });
  }
  // Screenshot for the model. Only the front window is sent (unless it is this
  // terminal or its frame is unknown); `area` is the part of the display the
  // picture shows, in points, so 0-1000 positions map back to the right place.
  snap() {
    const display = q.display();
    const app = ax.frontApp();
    const region = cfg.windowOnly && app && app !== this.guard.hostApp ? screen.regionOf(ax.frontWindowFrame(), display) : null;
    const shot = screen.capture(cfg.shotWidth, { region, display });
    shot.area = shot.cropped ? region : display;
    this.executor.setArea(shot.area);
    return (this.last = shot);
  }
  // Returns the model's final text. Throws "Paused · …" errors for the CLI to show.
  async ask(text, signal) {
    this.guard.reset();
    const messages = (this.history = this.history.slice(-12));
    const first = this.snap();
    messages.push({ role: "user", content: [{ text }, image(first.image)] });
    const seen = new Set();
    try {
      for (let turn = 0; turn < cfg.maxTurns; turn++) {
        signal.throwIfAborted();
        this.log("  … thinking");
        let reply;
        const t0 = performance.now();
        try {
          reply = await converse(messages, signal);
        } catch (e) {
          if (signal.aborted) throw Error("Stopped");
          throw Error(explain(e));
        }
        const tModel = performance.now() - t0;
        // A thinking block is signed against the exact conversation before it. The
        // history is edited later (old screenshots are dropped), so the signature
        // would no longer match: keep only text and tool calls.
        reply.message.content = reply.message.content.filter((b) => !b.reasoningContent);
        messages.push(reply.message);
        const uses = reply.message.content.filter((b) => b.toolUse).map((b) => b.toolUse);
        if (!uses.length) {
          const out = reply.message.content.map((b) => b.text || "").join("").trim();
          if (!out) throw Error("No answer from this model.");
          return out;
        }
        if (uses.length !== 1 || uses[0].name !== "desktop" || seen.has(uses[0].toolUseId))
          throw Error("Paused · Unsupported tool request.");
        const use = uses[0];
        seen.add(use.toolUseId);
        let result;
        let status = "success";
        try {
          // The whole batch is validated before the first action runs.
          const steps = validate(use.input?.steps);
          const t1 = performance.now();
          result = await this.executor.runBatch(steps, signal);
          if (cfg.timing) this.log(`    ⏱ model ${Math.round(tModel)}ms · actions ${Math.round(performance.now() - t1)}ms`);
        } catch (e) {
          if (signal.aborted) throw Error("Stopped");
          // Stop, takeover, a refusal or a changed target all end the request.
          if (/^(Paused|Action cancelled|Cancelled)/.test(e.message)) throw e;
          result = "Error: " + e.message; // invalid arguments etc. go back to the model
          status = "error";
        }
        const shot = this.snap();
        this.guard.freshScreen();
        messages.push({
          role: "user",
          content: [
            { toolResult: { toolUseId: use.toolUseId, status, content: [{ text: result || "Executed" }] } },
            image(shot.image),
          ],
        });
      }
      throw Error(`Paused after ${cfg.maxTurns} steps.`);
    } catch (e) {
      // Never leave a dangling tool call in the history.
      while (messages.length && messages.at(-1).content.some((b) => b.toolUse)) messages.pop();
      throw e;
    }
  }
  forget() {
    this.history = [];
  }
}
module.exports = { Agent };
