"use strict";
// Accessibility (AX) lookups: what control sits under a point, which app is in
// front, and a native "press" for buttons. Only role, title and description
// are read - never field values.
const { ffi, lib, permissions } = require("./quartz");

const cf = ffi.load("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation");
const g = {
  system: lib.func("void *AXUIElementCreateSystemWide()"),
  hit: lib.func("int AXUIElementCopyElementAtPosition(void *, float, float, _Out_ void **)"),
  attr: lib.func("int AXUIElementCopyAttributeValue(void *, void *, _Out_ void **)"),
  actions: lib.func("int AXUIElementCopyActionNames(void *, _Out_ void **)"),
  perform: lib.func("int AXUIElementPerformAction(void *, void *)"),
  timeout: lib.func("int AXUIElementSetMessagingTimeout(void *, float)"),
  pid: lib.func("int AXUIElementGetPid(void *, _Out_ int *)"),
  app: lib.func("void *AXUIElementCreateApplication(int)"),
  axValue: lib.func("bool AXValueGetValue(void *, int, _Out_ double *)"),
  mk: cf.func("void *CFStringCreateWithCString(void *, const char *, uint32_t)"),
  get: cf.func("bool CFStringGetCString(void *, void *, long, uint32_t)"),
  typeOf: cf.func("unsigned long CFGetTypeID(void *)"),
  strType: cf.func("unsigned long CFStringGetTypeID()"),
  arrCount: cf.func("long CFArrayGetCount(void *)"),
  arrAt: cf.func("void *CFArrayGetValueAtIndex(void *, long)"),
  release: cf.func("void CFRelease(void *)"),
};
const UTF8 = 0x08000100;
const strings = new Map();
const cfs = (s) => {
  if (!strings.has(s)) strings.set(s, g.mk(null, s, UTF8));
  return strings.get(s);
};
function text(ref) {
  if (!ref || g.typeOf(ref) !== g.strType()) return "";
  const buf = Buffer.alloc(300);
  return g.get(ref, buf, buf.length, UTF8) ? buf.toString("utf8").replace(/\0.*$/s, "").slice(0, 96) : "";
}
function read(el, name) {
  const out = [null];
  if (g.attr(el, cfs(name), out) !== 0 || !out[0]) return null;
  return out[0];
}
const readText = (el, name) => {
  const ref = read(el, name);
  if (!ref) return "";
  const s = text(ref);
  g.release(ref);
  return s;
};

// { role, name, element } for the control at a screen point (points).
function controlAt(x, y) {
  if (!permissions().accessibility) return null;
  const sys = g.system();
  g.timeout(sys, 0.25);
  const out = [null];
  if (g.hit(sys, x, y, out) !== 0 || !out[0]) return null;
  const el = out[0];
  const role = readText(el, "AXRole");
  const name = readText(el, "AXTitle") || readText(el, "AXDescription") || readText(el, "AXHelp");
  return { role, name, element: el };
}
function pressable(item) {
  if (!item || item.role !== "AXButton") return false;
  const out = [null];
  if (g.actions(item.element, out) !== 0 || !out[0]) return false;
  let ok = false;
  for (let i = 0, n = g.arrCount(out[0]); i < n; i++)
    if (text(g.arrAt(out[0], i)) === "AXPress") ok = true;
  g.release(out[0]);
  return ok;
}
// true when the native press was accepted.
const press = (item) => g.perform(item.element, cfs("AXPress")) === 0;
const free = (item) => item?.element && g.release(item.element);

// Name of the app in front, or "" when unknown. AXFocusedApplication on the
// system-wide element fails on recent macOS, so ask Launch Services instead.
const { execFileSync } = require("node:child_process");
function frontApp() {
  try {
    const run = (args) =>
      execFileSync("/usr/bin/lsappinfo", args, { encoding: "utf8", timeout: 400 });
    const asn = run(["front"]).trim();
    if (!asn) return "";
    const m = /"LSDisplayName"="([^"]*)"/.exec(run(["info", "-only", "name", asn]));
    return m ? m[1] : "";
  } catch {
    return "";
  }
}

// Process id of the app in front, or 0 when unknown.
function frontPid() {
  try {
    const run = (args) => execFileSync("/usr/bin/lsappinfo", args, { encoding: "utf8", timeout: 400 });
    const asn = run(["front"]).trim();
    const out = asn ? run(["info", "-only", "pid", asn]) : "";
    const m = /"pid"=(\d+)/.exec(out) || /\bpid\s*=\s*(\d+)/.exec(out);
    return m ? +m[1] : 0;
  } catch {
    return 0;
  }
}
// { x, y, w, h } of an AX element (points), or null.
function frame(el) {
  const num = (name, type) => {
    const ref = read(el, name);
    if (!ref) return null;
    const out = [0, 0];
    const ok = g.axValue(ref, type, out);
    g.release(ref);
    return ok ? out : null;
  };
  const p = num("AXPosition", 1), sz = num("AXSize", 2);
  return p && sz ? { x: p[0], y: p[1], w: sz[0], h: sz[1] } : null;
}
// Frame (points) of the front app's focused window, or null.
function frontWindowFrame(pid = frontPid()) {
  if (!pid || !permissions().accessibility) return null;
  const root = g.app(pid);
  g.timeout(root, 0.25);
  try {
    const win = read(root, "AXFocusedWindow") || read(root, "AXMainWindow");
    if (!win) return null;
    try { return frame(win); } finally { g.release(win); }
  } finally {
    g.release(root);
  }
}
module.exports = { controlAt, pressable, press, free, frontApp, frontPid, frontWindowFrame };
