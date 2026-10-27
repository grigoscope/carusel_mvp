import test from "node:test";
import assert from "node:assert/strict";
import { drawSlide, themes, canvasDimensions } from "../.tmp-tests/canvas.js";

const slide = {
  id: "test", order: 1, role: "content", eyebrow: "IDEA",
  title: "A warm carousel", body: "A short sample for theme testing."
};

function mockCanvas() {
  const result = { gradients: [], frames: 0, fills: 0, images: 0, drawnImages: [] };
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    globalAlpha: 1,
    textAlign: "left",
    lineWidth: 1,
    font: "",
    fillRect() { result.fills++; },
    strokeRect() { result.frames++; },
    createLinearGradient() {
      const stops = [];
      result.gradients.push(stops);
      return { addColorStop(position, color) { stops.push([position, color]); } };
    },
    beginPath() {}, arc() {}, stroke() {}, moveTo() {}, lineTo() {}, fillText() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, roundRect() {}, clip() {}, drawImage(...args) { result.images++; result.drawnImages.push(args); },
    measureText(text) { return { width: String(text).length * 10 }; }
  };
  return { canvas: { width: 0, height: 0, getContext() { return ctx; } }, result };
}

test("fourteen themes exist and all have valid color tokens", () => {
  assert.equal(Object.keys(themes).length, 14);
  for (const palette of Object.values(themes)) {
    for (const key of ["background", "foreground", "muted", "accent"]) {
      assert.match(palette[key], /^#[0-9a-f]{6}$/i);
    }
  }
});

test("gradient themes actually render Canvas gradients", () => {
  for (const name of ["sunset", "ocean", "aurora", "blush", "forest", "frost"]) {
    const { canvas, result } = mockCanvas();
    drawSlide(canvas, slide, "instagram_portrait", name, 0, 3, "@demo");
    assert.equal(result.gradients.length, 1, name);
    assert.deepEqual(result.gradients[0], [
      [0, themes[name].gradient.from], [1, themes[name].gradient.to]
    ]);
    assert.deepEqual([canvas.width, canvas.height], [1080, 1350]);
  }
});

test("framed themes draw a decorative boundary", () => {
  for (const name of ["clay", "sage", "noir", "frost"]) {
    const { canvas, result } = mockCanvas();
    drawSlide(canvas, slide, "instagram_square", name, 0, 3, "@demo");
    assert.equal(result.frames, 1, name);
    assert.deepEqual([canvas.width, canvas.height], [1080, 1080]);
  }
});

test("original themes still render without gradient or frame", () => {
  const { canvas, result } = mockCanvas();
  drawSlide(canvas, slide, "instagram_square", "paper", 0, 3, "@demo");
  assert.equal(result.gradients.length, 0);
  assert.equal(result.frames, 0);
  assert.ok(result.fills > 0);
  assert.deepEqual(canvasDimensions("linkedin"), { width: 1080, height: 1350 });
});

test("user illustrations render in both inset and photo-background modes", () => {
  const image = { naturalWidth: 1280, naturalHeight: 720 };
  for (const mode of ["illustration", "background"]) {
    const { canvas, result } = mockCanvas();
    drawSlide(canvas, { ...slide, imageMode: mode }, "instagram_portrait", "latte", 0, 3, "@demo", image);
    assert.equal(result.images, 1, mode);
  }
});

test("illustration preview and exports draw the uncropped full image at selection bounds", () => {
  const image={naturalWidth:2000,naturalHeight:900};
  const slideWithImage={...slide,imageScale:.55,imageX:.2,imageY:.5,imageMode:"illustration"};
  const {canvas,result}=mockCanvas();
  drawSlide(canvas,slideWithImage,"instagram_portrait","latte",0,3,"@demo",image);
  assert.equal(result.images,1);
  const args=result.drawnImages[0];
  assert.equal(args.length,5,"drawImage must draw the complete source, never use cover crop");
  const [source,x,y,width,height]=args;
  assert.equal(source,image);
  assert.ok(Math.abs(width/height - 2000/900)<1e-10);
  // Rotated artwork is drawn at (-width/2, -height/2) after translating
  // the Canvas origin to the image centre. Negative local coordinates are expected.
  assert.ok(width>0 && height>0);
  assert.ok(Math.abs(x + width/2)<1e-10);
  assert.ok(Math.abs(y + height/2)<1e-10);
});

test("uploaded background fills slide without removing the inset illustration",()=>{
  const photo={naturalWidth:1600,naturalHeight:900};
  const inset={naturalWidth:720,naturalHeight:720};
  const {canvas,result}=mockCanvas();
  drawSlide(canvas,{...slide,imageMode:"illustration"},"instagram_portrait","paper",
    0,3,"@demo",inset,undefined,undefined,undefined,photo);
  assert.equal(result.images,2);
  assert.equal(result.drawnImages[0][0],photo);
  assert.equal(result.drawnImages[0].length,9,"background should cover the slide");
  assert.equal(result.drawnImages[1][0],inset);
  assert.equal(result.drawnImages[1].length,5,"inset illustration remains uncropped");
});

test("custom text font affects Canvas rendering including the footer",()=>{
  const fonts=[];
  const draw=mockCanvas();
  const original=draw.canvas.getContext;
  draw.canvas.getContext=()=>{
    const ctx=original();
    const oldFill=ctx.fillText;
    ctx.fillText=function(text,x,y){fonts.push(this.font);oldFill.call(this,text,x,y)};
    return ctx;
  };
  drawSlide(draw.canvas,{...slide,handleFont:"pt-serif",pageFont:"oswald",
    textBlocks:{body:{x:.09,y:.59,width:.8,fontScale:1,font:"rubik"}}},
    "instagram_portrait","paper",0,3,"@demo");
  assert.ok(fonts.some(f=>f.includes("Rubik")));
  assert.ok(fonts.some(f=>f.includes("PT Serif")));
  assert.ok(fonts.some(f=>f.includes("Oswald")));
});
