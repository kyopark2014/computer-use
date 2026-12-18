"use strict";
// Screenshot of the primary display. Returns a JPEG for the model and a tiny
// grayscale thumbnail used locally to tell whether the screen changed.
// Only the system screencapture and sips tools run, with fixed arguments.
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const run = promisify(execFile);

const THUMB = { w: 64, h: 36 };

async function capture(width = 1280) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "cu-"));
  const raw = path.join(dir, "raw.jpg");
  const jpg = path.join(dir, "out.jpg");
  const bmp = path.join(dir, "thumb.bmp");
  try {
    // -m main display only, -x no sound.
    await run("/usr/sbin/screencapture", ["-x", "-m", "-t", "jpg", raw], { timeout: 8000 });
    await Promise.all([
      run("/usr/bin/sips", ["-Z", String(width), "-s", "formatOptions", "70", raw, "--out", jpg], { timeout: 8000 }),
      run("/usr/bin/sips", ["-z", String(THUMB.h), String(THUMB.w), "-s", "format", "bmp", raw, "--out", bmp], { timeout: 8000 }),
    ]);
    const [image, thumb] = await Promise.all([fs.readFile(jpg), fs.readFile(bmp)]);
    return { image, thumb: thumb.subarray(54) }; // skip the 54-byte BMP header
  } finally {
    fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
// Fraction of thumbnail bytes that differ noticeably. A ticking clock stays
// far below the threshold; opening a menu or a page goes far above it.
function difference(a, b) {
  if (!a || !b || a.length !== b.length) return 1;
  let changed = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 24) changed++;
  return changed / a.length;
}
const CHANGED = 0.004;
module.exports = { capture, difference, CHANGED };
