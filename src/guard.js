"use strict";
// Everything the model cannot decide for itself: which steps need a person's
// approval, whether the target is still the one that was shown, and whether an
// action that did nothing may be tried again (it may not).
const { isSafeChord } = require("./keys");

const MANDATORY = new Set(["pay", "delete", "run", "agree"]); // asked even in "never"
const mutates = (s) =>
  s.action.includes("click") || ["type", "press", "scroll", "open"].includes(s.action);

// Does this step need a human decision, ignoring the ask mode?
function needsReview(step) {
  if (step.action.includes("click")) return true;
  if (step.action === "type") return true;
  if (step.action === "press") return !isSafeChord(step.text);
  return false;
}
// What the step could cost. The model's own label counts, and so do words in
// the control name or app that clearly mean money or deletion.
const RISKY = [
  [/\b(pay|buy|purchase|place order|checkout|check out|subscribe|결제|구매|주문)\b/i, "pay"],
  [/\b(delete|remove|erase|empty trash|삭제)\b/i, "delete"],
  [/\b(send|post|publish|share|submit|reply|전송|보내기)\b/i, "send"],
  [/\b(install|agree|accept|allow|grant|동의|허용)\b/i, "agree"],
];
function kindOf(step, item) {
  if (step.effect && step.effect !== "none") return step.effect;
  const name = item?.name || "";
  for (const [re, kind] of RISKY) if (re.test(name)) return kind;
  if (step.action === "press" && /^(?:enter|return)$/.test(step.text)) return "send";
  return null;
}
function asks(mode, step, kind) {
  if (mode === "auto") return false; // the person chose to never be asked
  if (kind && MANDATORY.has(kind)) return true;
  if (mode === "never") return false;
  if (mode === "matters") return !!kind;
  return true; // "all"
}
function signature(step, item) {
  if (step.action.includes("click"))
    return JSON.stringify([step.action, item?.role, item?.name, Math.round(step.x / 5), Math.round(step.y / 5)]);
  if (step.action === "scroll") return JSON.stringify([step.action, step.dy]);
  return JSON.stringify([step.action, step.text]);
}

class Guard {
  constructor({ mode = "matters", hostApp = "" } = {}) {
    this.mode = mode;
    this.hostApp = hostApp; // the terminal running this program
    this.reset();
  }
  reset() {
    this.attempt = this.retry = null;
    this.unverified = false;
  }
  // Throws before any input is sent.
  precheck(step, item, front) {
    if (this.unverified && mutates(step))
      throw Error("Paused · Waiting for a new screen.");
    if (mutates(step)) {
      this.attempt = signature(step, item);
      if (this.attempt === this.retry)
        throw Error("Paused · That action had no visible effect.");
    }
    // Never type into the terminal that is running this program.
    if (this.hostApp && front === this.hostApp && ["type", "press"].includes(step.action) && needsReview(step))
      throw Error("Paused · The keyboard focus is on this terminal. Switch to the target app first.");
  }
  review(step, item) {
    if (!needsReview(step)) return { ask: false, kind: null };
    const kind = kindOf(step, item);
    return { ask: asks(this.mode, step, kind), kind };
  }
  // The model has just been shown a new screenshot, so it can decide again.
  // The identical input is still blocked by `retry`.
  freshScreen() {
    this.unverified = false;
  }
  // `changed` is whether the screen visibly changed after a mutating step.
  after(step, changed) {
    if (!mutates(step)) return;
    this.unverified = !changed;
    this.retry = changed ? null : this.attempt;
  }
}
// The control shown in the question must still be the one under the pointer.
const sameControl = (a, b) => !!a && !!b && a.role === b.role && a.name === b.name;
module.exports = { Guard, needsReview, mutates, kindOf, sameControl, MANDATORY };
