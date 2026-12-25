"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { Guard, needsReview, kindOf } = require("../src/guard");
const { validate } = require("../src/tools");
const { parseChord, isSafeChord } = require("../src/keys");
const { difference } = require("../src/mac/screen");

const click = (o = {}) => ({ action: "click", x: 500, y: 500, effect: "none", ...o });

test("validate rejects bad batches before anything runs", () => {
  assert.throws(() => validate([]), /Expected/);
  assert.throws(() => validate(Array(require("../src/config").maxSteps + 1).fill(click())), /Expected/);
  assert.throws(() => validate([{ action: "rm -rf" }]), /Unsupported action/);
  assert.throws(() => validate([click({ x: 1001 })]), /position/);
  assert.throws(() => validate([click({ x: 10, y: undefined })]), /position/);
  assert.throws(() => validate([{ action: "scroll", dy: 1.5, effect: "none" }]), /scroll/);
  assert.throws(() => validate([{ action: "open", text: "x; rm -rf ~", effect: "none" }]), /app name/);
  assert.throws(() => validate([{ action: "press", text: "cmd+nope", effect: "none" }]), /shortcut/);
});
test("validate normalizes keys and unknown effects", () => {
  const [s] = validate([{ action: "press", text: "Command + L", effect: "banana" }]);
  assert.equal(s.text, "cmd+l");
  assert.equal(s.effect, "none");
});
test("chords parse to key codes and flags", () => {
  assert.deepEqual(parseChord("cmd+shift+4"), { code: 21, flags: 0x100000 | 0x20000, text: "cmd+shift+4" });
  assert.throws(() => parseChord("+"));
  assert.ok(isSafeChord("tab") && !isSafeChord("cmd+q") && !isSafeChord("enter"));
});
test("clicks, typing and unsafe keys need review; scroll/open do not", () => {
  assert.ok(needsReview(click()));
  assert.ok(needsReview({ action: "type", text: "hi" }));
  assert.ok(needsReview({ action: "press", text: "cmd+q" }));
  assert.ok(!needsReview({ action: "press", text: "down" }));
  assert.ok(!needsReview({ action: "scroll", dy: 100 }));
  assert.ok(!needsReview({ action: "open", text: "Safari" }));
});
test("ask modes: mandatory kinds are always asked", () => {
  const ask = (mode, step, item) => new Guard({ mode }).review(step, item).ask;
  assert.equal(ask("never", click({ effect: "pay" })), true);
  assert.equal(ask("never", click({ effect: "send" })), false);
  assert.equal(ask("matters", click()), false);
  assert.equal(ask("matters", click({ effect: "send" })), true);
  assert.equal(ask("matters", click(), { role: "AXButton", name: "Buy now" }), true);
  assert.equal(ask("all", click()), true);
  assert.equal(ask("auto", click({ effect: "pay" })), false);
  assert.equal(ask("auto", { action: "type", text: "x" }), false);
  assert.equal(kindOf({ action: "press", text: "enter", effect: "none" }), "send");
});
test("an input with no visible effect is never repeated", () => {
  const g = new Guard();
  const step = click();
  g.precheck(step, null, "Safari");
  g.after(step, false);
  // Until the model sees a new screenshot, nothing else may change the screen.
  assert.throws(() => g.precheck(click({ x: 900 }), null, "Safari"), /Waiting for a new screen/);
  g.freshScreen();
  // A different action may now proceed...
  g.precheck(click({ x: 900 }), null, "Safari");
  g.after(click({ x: 900 }), true);
  // ...but the identical one that did nothing may not.
  g.reset();
  g.precheck(step, null, "Safari");
  g.after(step, false);
  g.freshScreen();
  assert.throws(() => g.precheck(step, null, "Safari"), /no visible effect/);
});
test("typing into the host terminal is refused", () => {
  const g = new Guard({ hostApp: "Terminal" });
  assert.throws(() => g.precheck({ action: "type", text: "x" }, null, "Terminal"), /terminal/);
  g.precheck({ action: "type", text: "x" }, null, "Notes");
});
test("screen difference ignores noise and sees real changes", () => {
  const a = Buffer.alloc(100, 100);
  const noisy = Buffer.from(a); noisy[3] = 130;
  const changed = Buffer.alloc(100, 220);
  assert.ok(difference(a, noisy) < 0.02);
  assert.ok(difference(a, changed) > 0.9);
  assert.equal(difference(a, Buffer.alloc(5)), 1);
});

test("window crop: region, padding and pixel rectangle", () => {
  const { regionOf, cropRect } = require("../src/mac/screen");
  const d = { x: 0, y: 0, w: 1440, h: 900 };
  assert.deepStrictEqual(regionOf({ x: 100, y: 100, w: 800, h: 600 }, d), { x: 76, y: 76, w: 848, h: 648 });
  assert.deepStrictEqual(regionOf({ x: -50, y: -10, w: 400, h: 300 }, d), { x: 0, y: 0, w: 374, h: 314 });
  assert.strictEqual(regionOf({ x: 0, y: 0, w: 50, h: 40 }, d), null);
  assert.strictEqual(regionOf(null, d), null);
  assert.deepStrictEqual(cropRect({ x: 100, y: 50, w: 400, h: 300 }, d, 2880, 1800), { x: 200, y: 100, w: 800, h: 600 });
});
test("0-1000 positions map into the region the model saw", () => {
  const { toPoint } = require("../src/executor");
  const area = { x: 76, y: 76, w: 848, h: 648 };
  assert.deepStrictEqual(toPoint(area, { x: 0, y: 0 }), { x: 76, y: 76 });
  assert.deepStrictEqual(toPoint(area, { x: 1000, y: 1000 }), { x: 924, y: 724 });
  assert.deepStrictEqual(toPoint(area, { x: 500, y: 500 }), { x: 500, y: 400 });
});
test("a click after the screen changed in the same batch is skipped; typing is not", async () => {
  const { Executor } = require("../src/executor");
  const { Guard } = require("../src/guard");
  const e = new Executor({ guard: new Guard({ mode: "auto" }), approve: async () => true, log: () => {}, screen: { snapshot: () => ({ thumb: null }), changed: () => false } });
  e.moved = true;
  const r = await e.runStep({ action: "click", x: 100, y: 100, effect: "none" }, { x: 0, y: 0, w: 1000, h: 1000 }, new AbortController().signal, false);
  assert.strictEqual(r.stop, true);
  assert.match(r.text, /out of date/);
});
