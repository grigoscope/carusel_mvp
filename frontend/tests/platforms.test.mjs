import test from "node:test";
import assert from "node:assert/strict";
import { outputFormats, formatDimensions, customDimensions } from "../.tmp-tests/platformFormats.js";
import { illustrationBounds, canvasDimensions, initialImagePlacement } from "../.tmp-tests/canvas.js";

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

test("new images start in the lower-right, not on the headline or footer", () => {
  for (const { width, height } of [{width:1080,height:1350},{width:1080,height:1080},{width:1280,height:720}]) {
    const placement = initialImagePlacement(width,height);
    const box = illustrationBounds(placement, width, height,
      {naturalWidth:1600,naturalHeight:900});
    assert.ok(box.x >= width * .5, `x=${box.x}`);
    assert.ok(box.y >= height * .34, `y=${box.y}`);
    assert.ok(box.y + box.height < height - 65, "must fit the footer");
  }
});

test("pasted screenshots preserve native aspect and are fully contained", () => {
  const slides = [
    {naturalWidth:1920,naturalHeight:1080},
    {naturalWidth:420,naturalHeight:1800},
    {naturalWidth:1080,naturalHeight:1080}
  ];
  for (const image of slides) {
    for (const scale of [.16,.34,.50,.75]) {
      const placement = {...initialImagePlacement(1080,1350),imageScale:scale};
      const bounds = illustrationBounds(placement,1080,1350,image);
      assert.ok(Math.abs(bounds.width/bounds.height - image.naturalWidth/image.naturalHeight)<1e-10);
      assert.ok(bounds.x >= 0 && bounds.y >= 0);
      assert.ok(bounds.x+bounds.width<=1080 && bounds.y+bounds.height<=1350);
    }
  }
});

test("handles continuously change real image bounds including for tall images", () => {
  const image = {naturalWidth:320,naturalHeight:2000};
  const a=illustrationBounds({imageScale:.16,imageX:0,imageY:0},1080,1350,image);
  const b=illustrationBounds({imageScale:.4,imageX:0,imageY:0},1080,1350,image);
  const c=illustrationBounds({imageScale:.75,imageX:0,imageY:0},1080,1350,image);
  assert.ok(a.width < b.width && b.width < c.width);
  assert.ok(a.height < b.height && b.height < c.height);
});
