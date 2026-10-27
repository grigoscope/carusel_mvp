import test from "node:test";
import assert from "node:assert/strict";
import {applyBackground,removeBackground,backgroundAssetBytes,cloudDraftFits} from "../.tmp-tests/backgrounds.js";
import {emptyDraft,sanitizeDraft} from "../.tmp-tests/projectStore.js";
import {fontFamilyFor,isFontId} from "../.tmp-tests/fontCatalog.js";

const cards = () => [1,2,3].map(i=>({
  id:"slide-"+i,order:i,role:i===1?"cover":i===3?"closing":"content",
  title:"Карточка "+i,body:"Описание",eyebrow:"Метка"
}));

test("single-card background does not alter adjacent cards",()=>{
  const initial={...emptyDraft(),slides:cards()};
  const next=applyBackground(initial,"slide-2","asset-1","data:image/jpeg;base64,AAA","current");
  assert.deepEqual(next.slides.map(s=>s.backgroundId),[undefined,"asset-1",undefined]);
  assert.equal(backgroundAssetBytes(next),"data:image/jpeg;base64,AAA".length);
  assert.equal(initial.slides[1].backgroundId,undefined);
});

test("apply to all stores exactly one shared image, even after persistence",()=>{
  const photo="data:image/jpeg;base64,AAA";
  const next=applyBackground({...emptyDraft(),slides:cards()},"slide-2","asset-1",photo,"all");
  assert.equal(Object.keys(next.backgroundAssets).length,1);
  assert.deepEqual(next.slides.map(s=>s.backgroundId),["asset-1","asset-1","asset-1"]);
  const restored=sanitizeDraft(next);
  assert.deepEqual(restored.slides.map(s=>s.backgroundId),["asset-1","asset-1","asset-1"]);
  assert.equal(restored.backgroundAssets["asset-1"],photo);
});

test("replacing only one slide retains shared image until last user removes it",()=>{
  const original=applyBackground({...emptyDraft(),slides:cards()},"slide-1","old",
    "data:image/png;base64,OLD","all");
  const changed=applyBackground(original,"slide-2","new","data:image/png;base64,NEW","current");
  assert.equal(Object.keys(changed.backgroundAssets).length,2);
  const changed2=removeBackground(changed,"slide-2");
  assert.deepEqual(Object.keys(changed2.backgroundAssets),["old"]);
  assert.equal(changed2.slides[1].backgroundId,undefined);
});

test("unknown background and font identifiers are ignored, old projects survive",()=>{
  const bad=sanitizeDraft({...emptyDraft(),slides:[{...cards()[0],
    backgroundId:"outside",pageFont:"evil css",handleFont:"oswald",
    floatingTexts:[{id:"note",text:"привет",x:.2,y:.3,width:.5,fontScale:1,font:"rubik"}],
    textBlocks:{title:{x:.1,y:.2,width:.6,fontScale:1,font:"montserrat"}}
  }],backgroundAssets:{"outside":"https://other-site.test/photo.png"}});
  assert.equal(bad.slides[0].backgroundId,undefined);
  assert.equal(bad.slides[0].pageFont,undefined);
  assert.equal(bad.slides[0].handleFont,"oswald");
  assert.equal(bad.slides[0].floatingTexts[0].font,"rubik");
  assert.equal(bad.slides[0].textBlocks.title.font,"montserrat");
  assert.ok(isFontId("pt-serif"));
  assert.equal(isFontId("custom:url(evil)"),false);
  assert.match(fontFamilyFor("rubik"),/Rubik/);
});

test("reject new backgrounds beyond safe cloud payload limit",()=>{
  const draft={...emptyDraft(),slides:cards()};
  assert.equal(cloudDraftFits(draft),true);
  assert.equal(cloudDraftFits({...draft,backgroundAssets:{
    giant:"data:image/jpeg;base64,"+"x".repeat(4_400_000)
  }}),false);
});
