"use strict";
// Asks a person in the terminal. Only a typed "y" counts; a model reply, a
// timer or any synthetic event can never approve an action.
const readline = require("node:readline");

const describe = (s) =>
  ({
    click: "click", double_click: "double-click", right_click: "right-click",
    type: `type ${JSON.stringify(s.text)}`, press: `press ${s.text}`,
    open: `open ${s.text}`, scroll: `scroll ${s.dy}`, move: "move pointer",
  })[s.action] || s.action;

function proposal({ step, item, kind, app }) {
  const at = step.x != null ? ` at (${Math.round(step.x)}, ${Math.round(step.y)})` : "";
  const lines = [
    "",
    "┌─ Approval needed" + (kind ? `  [${kind}]` : ""),
    `│ ${describe(step)}${at}`,
  ];
  if (item) lines.push(`│ control: ${item.role.replace(/^AX/, "")} “${item.name || "unnamed"}”`);
  if (app) lines.push(`│ app: ${app}`);
  lines.push("└─ Allow? [y/N] ");
  return lines.join("\n");
}
function ask(question, signal) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const done = (v) => { rl.close(); resolve(v); };
    signal?.addEventListener("abort", () => done(false), { once: true });
    rl.question(question, (answer) => done(/^y(?:es)?$/i.test(answer.trim())));
  });
}
const approve = (p, signal) => ask(proposal(p), signal);
module.exports = { approve, proposal, describe };
