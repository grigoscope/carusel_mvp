import test from "node:test";
import assert from "node:assert/strict";
import { optimizeImageFile, removeFlatBackground } from "../.tmp-tests/images.js";

test("rejects unsupported image types before reading the file", async () => {
  await assert.rejects(
    optimizeImageFile({ type: "image/svg+xml", size: 1024 }),
    /JPG, PNG и WEBP/
  );
});

test("rejects files larger than 8 MB before loading", async () => {
  await assert.rejects(
    optimizeImageFile({ type: "image/jpeg", size: 9 * 1024 * 1024 }),
    /8 МБ/
  );
});

function simplePicture(width = 10, height = 10) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.set([246, 246, 246, 255], i * 4);
  for (let y = 3; y < 7; y++) for (let x = 3; x < 7; x++) {
    rgba.set([46, 86, 140, 255], (y * width + x) * 4);
  }
  return rgba;
}

test("removes a near-white edge background but preserves a colored object", () => {
  const before = simplePicture();
  const result = removeFlatBackground(before, 10, 10);
  assert.equal(result.removed, 84);
  assert.equal(result.pixels[3], 0);
  assert.equal(result.pixels[(4 * 10 + 4) * 4 + 3], 255);
  assert.equal(before[3], 255, "source must not be modified so undo is safe");
});

test("uses connected flood fill and keeps disconnected interior shapes", () => {
  const pixels = simplePicture();
  // An enclosed 2x2 off-white patch must stay visible.
  for (let y = 4; y < 6; y++) for (let x = 4; x < 6; x++) {
    pixels.set([246, 246, 246, 255], (y * 10 + x) * 4);
  }
  const output = removeFlatBackground(pixels, 10, 10);
  assert.equal(output.pixels[(4 * 10 + 4) * 4 + 3], 255);
  assert.equal(output.pixels[3], 0);
});

test("refuses non-uniform corners instead of destroying a real photo", () => {
  const rgba = simplePicture();
  rgba.set([230, 20, 10, 255], 0);
  rgba.set([10, 210, 50, 255], (10 - 1) * 4);
  rgba.set([30, 50, 230, 255], (10 * 9) * 4);
  rgba.set([180, 170, 10, 255], (10 * 10 - 1) * 4);
  assert.throws(() => removeFlatBackground(rgba, 10, 10), /неоднородный/);
});

test("refuses an entirely solid image rather than making the full slide transparent", () => {
  const pixels = new Uint8ClampedArray(5 * 5 * 4);
  for (let i = 0; i < 25; i++) pixels.set([220, 220, 220, 255], i * 4);
  assert.throws(() => removeFlatBackground(pixels, 5, 5), /безопасно/);
});
