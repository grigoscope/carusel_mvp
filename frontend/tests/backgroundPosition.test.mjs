import test from "node:test";
import assert from "node:assert/strict";
import {coverCrop,panCover} from "../.tmp-tests/backgroundPosition.js";
import {emptyDraft,sanitizeDraft} from "../.tmp-tests/projectStore.js";
import {mullerWeightFromFilename,isFontId} from "../.tmp-tests/fontCatalog.js";

test("cover crop pans to image edges without stretching or exposing empty strips",()=>{
  const start=coverCrop(2000,1000,1080,1080,1,.5,.5);
  assert.ok(start);
  assert.ok(Math.abs(start.height-1000)<1e-8);
  assert.ok(Math.abs(start.width-1000)<1e-8);
  assert.ok(Math.abs(start.x-500)<1e-8);
  assert.ok(Math.abs(start.y)<1e-8);
  const left=panCover(2000,1000,1080,1080,1,.5,.5,540,0);
  assert.equal(left.x,0);
  assert.equal(left.y,.5);
  const atLeft=coverCrop(2000,1000,1080,1080,1,left.x,left.y);
  assert.equal(atLeft.x,0);
  const zoomed=coverCrop(2000,1000,1080,1080,2,.5,.5);
  assert.ok(zoomed.width<start.width);
  assert.ok(zoomed.height<start.height);
});

test("old slides default to centered crop; pan and scale survive sanitation",()=>{
  const base={id:"test-slide",role:"content",title:"Title",body:"Body",eyebrow:"Label",order:1};
  const draft=sanitizeDraft({...emptyDraft(),slides:[{
    ...base,backgroundX:0,backgroundY:1,backgroundScale:2.5,hiddenTextBlocks:["title","evil","title"]
  }]});
  assert.equal(draft.slides[0].backgroundX,0);
  assert.equal(draft.slides[0].backgroundY,1);
  assert.equal(draft.slides[0].backgroundScale,2.5);
  assert.deepEqual(draft.slides[0].hiddenTextBlocks,["title"]);
  const legacy=sanitizeDraft({...emptyDraft(),slides:[base]});
  assert.equal(legacy.slides[0].backgroundX,undefined);
  assert.equal(legacy.slides[0].hiddenTextBlocks,undefined);
});

test("all Muller weights remain under one font ID",()=>{
  assert.equal(isFontId("muller"),true);
  assert.equal(mullerWeightFromFilename("Muller-Regular.woff2"),400);
  assert.equal(mullerWeightFromFilename("Muller-Medium.otf"),500);
  assert.equal(mullerWeightFromFilename("Muller-SemiBold.woff2"),600);
  assert.equal(mullerWeightFromFilename("Muller-Bold.woff2"),700);
  assert.equal(mullerWeightFromFilename("Muller-ExtraBold.woff2"),800);
});
