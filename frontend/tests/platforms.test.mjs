import test from "node:test";
import assert from "node:assert/strict";
import { outputFormats, formatDimensions, customDimensions } from "../.tmp-tests/platformFormats.js";
import { illustrationBounds, canvasDimensions } from "../.tmp-tests/canvas.js";

test("all selectable formats map to real pixel dimensions", () => {
  assert.equal(outputFormats.length, 12);
  for (const option of outputFormats) {
    const dims = formatDimensions(option.id, 4, 5);
    assert.ok(dims.width > 0 && dims.height > 0);
    if (option.id !== "custom") assert.deepEqual(dims, { width: option.width, height: option.height });
  }
});
test("Stories and Shorts use 9:16; YouTube thumbnail is 16:9", () => {
  for (const platform of ["instagram_stories", "telegram_stories", "facebook_stories", "youtube_shorts"]) {
    assert.deepEqual(canvasDimensions(platform), { width: 1080, height: 1920 });
  }
  assert.deepEqual(canvasDimensions("youtube_thumbnail"), { width: 1280, height: 720 });
});
test("a custom 7:13 stays mathematically exact in exported dimensions", () => {
  const size = customDimensions(7, 13);
  assert.equal(size.width * 13, size.height * 7);
  assert.ok(Math.max(size.width, size.height) <= 2160);
  assert.deepEqual(formatDimensions("custom", 7, 13), size);
});
test("dragged photo bounds remain inside the slide", () => {
  const slide = { imageScale: .5, imageX: .99, imageY: .99 };
  const box = illustrationBounds(slide, 1080, 1920, { naturalWidth: 1000, naturalHeight: 500 });
  assert.ok(box.x >= 0 && box.y >= 0);
  assert.ok(box.x + box.width <= 1080);
  assert.ok(box.y + box.height <= 1920);
  assert.ok(box.width > 0 && box.height > 0);
});
test("invalid custom ratios fall back to safe dimensions", () => {
  assert.deepEqual(customDimensions(0, Number.NaN), customDimensions(4, 5));
});
