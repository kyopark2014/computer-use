"use strict";
// The single tool the model gets. Positions are 0-1000 on each axis so the
// model never needs to know the real screen size.
const { maxSteps } = require("./config");
const { parseChord } = require("./keys");

const ACTIONS = [
  "open", "move", "click", "double_click", "right_click",
  "scroll", "press", "type", "wait",
];
const EFFECTS = ["none", "pay", "delete", "send", "move", "run", "agree"];
const APP_NAME = /^[\p{L}\p{N} .+_-]{1,60}$/u;

const toolSpec = {
  name: "desktop",
  description:
    `Perform 1-${maxSteps} ordered actions on the Mac desktop per call. ` +
    "All positions use 0 to 1000 on each axis of the screenshot (x right, y down). " +
    "Chain every step you are sure of; end the call before a click whose target only appears after an earlier step (menu, dialog, page load). " +
    "Clicks after a step that changed the screen are skipped. Then look at the new screenshot before sending the next batch.",
  inputSchema: {
    json: {
      type: "object",
      required: ["steps"],
      properties: {
        steps: {
          type: "array",
          minItems: 1,
          maxItems: maxSteps,
          items: {
            type: "object",
            required: ["action", "effect"],
            properties: {
              action: { type: "string", enum: ACTIONS },
              x: { type: "number", minimum: 0, maximum: 1000 },
              y: { type: "number", minimum: 0, maximum: 1000 },
              text: {
                type: "string",
                description:
                  "open: app name. type: literal text. press: shortcut such as enter, cmd+l, cmd+shift+4.",
              },
              dy: {
                type: "integer",
                description: "scroll amount in pixels. Positive scrolls down.",
              },
              seconds: { type: "number", description: "wait: 0.2 to 5" },
              effect: {
                type: "string",
                enum: EFFECTS,
                description:
                  "What this step itself causes. pay: buys, books or orders. delete: removes anything. send: sends, posts, publishes or shares. move: moves or renames files. run: runs a command. agree: accepts terms, installs or grants access. Otherwise none. The person is asked first.",
              },
            },
          },
        },
      },
    },
  },
};

const inRange = (n) => Number.isFinite(n) && n >= 0 && n <= 1000;
// Validate the whole batch before the first action runs. Returns clean copies.
function validate(steps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > maxSteps)
    throw Error(`Expected 1-${maxSteps} actions`);
  return steps.map((raw) => {
    if (!raw || !ACTIONS.includes(raw.action)) throw Error("Unsupported action");
    const s = { ...raw, effect: EFFECTS.includes(raw.effect) ? raw.effect : "none" };
    const a = s.action;
    if (["open", "type", "press"].includes(a) &&
        (typeof s.text !== "string" || !s.text || s.text.length > 5000))
      throw Error("Invalid text");
    if (a === "open" && !APP_NAME.test(s.text)) throw Error("Unsupported app name");
    if (a === "press") s.text = parseChord(s.text).text;
    if (a === "scroll" && (!Number.isInteger(s.dy) || Math.abs(s.dy) > 3000))
      throw Error("Invalid scroll amount");
    if (a === "wait") {
      s.seconds = s.seconds ?? 1;
      if (!(s.seconds >= 0.2 && s.seconds <= 5)) throw Error("Wait 0.2-5 seconds");
    }
    const hasPos = s.x != null || s.y != null;
    if (hasPos && !(inRange(s.x) && inRange(s.y))) throw Error("Invalid position");
    if (a === "move" && !hasPos) throw Error("Invalid position");
    return s;
  });
}
module.exports = { ACTIONS, EFFECTS, toolSpec, validate };
