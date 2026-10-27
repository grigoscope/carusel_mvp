import test from "node:test";
import assert from "node:assert/strict";
import {rotatedBounds,rotationDelta,hitRotatedRect,normalizeAngle,angleFromCenter,floatingTextRect} from "../.tmp-tests/editorTransforms.js";
import {isFontId,fontFamilyFor} from "../.tmp-tests/fontCatalog.js";

test("90-degree image selection exchanges dimensions without moving the center",()=>{
  const r=rotatedBounds({x:100,y:200,width:300,height:100},90);
  assert.ok(Math.abs(r.width-100)<1e-8);
  assert.ok(Math.abs(r.height-300)<1e-8);
  assert.ok(Math.abs(r.x-200)<1e-8);
  assert.ok(Math.abs(r.y-100)<1e-8);
});

test("arbitrary rotations preserve center, and hit detection uses actual rotated rectangle",()=>{
  const rect={x:50,y:50,width:100,height:20};
  const rotated=rotatedBounds(rect,45);
  assert.ok(rotated.width>rect.height);
  assert.ok(hitRotatedRect(100,60,rect,45));
  assert.equal(hitRotatedRect(150,60,rect,45),false);
});

test("angle drag is stable around -180 / +180 wrap and supports snapping",()=>{
  assert.equal(rotationDelta(179,-179),2);
  assert.equal(rotationDelta(-179,179),-2);
  assert.equal(normalizeAngle(-90),270);
  assert.equal(normalizeAngle(365.555),5.6);
  assert.equal(angleFromCenter(0,1,0,0),90);
});

test("Muller is a known local-only font ID, not an arbitrary user CSS string",()=>{
  assert.equal(isFontId("muller"),true);
  assert.ok(fontFamilyFor("muller").includes("SwipeLab Muller"));
  assert.equal(isFontId("url(evil)"),false);
});

test("one- and multi-line pasted text share the same baseline and correct selection height",()=>{
  const note={x:.12,y:.35,width:.5,fontScale:1.2};
  const a=floatingTextRect(note,1080,1080,1);
  const b=floatingTextRect(note,1080,1080,4);
  assert.equal(a.x,b.x);
  assert.equal(a.y,b.y);
  assert.equal(a.width,b.width);
  assert.ok(b.height>a.height*2);
  const bounds=rotatedBounds(b,90);
  assert.ok(Math.abs(bounds.width-b.height)<1e-8);
  assert.ok(Math.abs(bounds.height-b.width)<1e-8);
});

test("pasted-text bounds never extend beyond the right slide edge",()=>{
  const rect=floatingTextRect({x:.8,y:.5,width:.5,fontScale:1},1080,1080,1);
  assert.equal(Math.round(rect.x+rect.width),1080);
});
