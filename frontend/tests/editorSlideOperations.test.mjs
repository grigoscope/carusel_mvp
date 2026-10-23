import test from "node:test";
import assert from "node:assert/strict";
import { newIdeaSlides } from "../.tmp-tests/ideaComposer.js";
import { insertEditorSlideAt, duplicateEditorSlideAt, moveEditorSlideToGap, deleteEditorSlideAt, MAX_EDITOR_SLIDES } from "../.tmp-tests/editorSlideOperations.js";

let next=0;
const id=()=> "slide-"+(++next);
function fixture(){
  const [cover,closing]=newIdeaSlides(id);
  return [
    {...cover,title:"Обложка",image:"data:image/png;base64,COVER"},
    {id:id(),order:2,role:"content",eyebrow:"",title:"Первый",body:"",
      image:"data:image/png;base64,FIRST",textBlocks:{title:{x:.2,y:.3,width:.5,fontScale:2}}},
    {id:id(),order:3,role:"content",eyebrow:"",title:"Второй",body:"",
      image:"data:image/png;base64,SECOND"},
    {...closing,order:4,title:"Финал"}
  ];
}
test("inserting into any inner gap preserves the cover/finale and image ownership",()=>{
  const start=fixture();
  const inserted=insertEditorSlideAt(start,2,id);
  assert.equal(inserted.length,5);
  assert.deepEqual(inserted.map(s=>s.order),[1,2,3,4,5]);
  assert.deepEqual(inserted.map(s=>s.role),["cover","content","content","content","closing"]);
  assert.equal(inserted[1].id,start[1].id);
  assert.equal(inserted[3].image,start[2].image);
  assert.equal(start.length,4);
  assert.equal(insertEditorSlideAt(start,0,id),start);
  assert.equal(insertEditorSlideAt(start,4,id),start);
});
test("dragging middle card to a different gap reorders, preserving IDs and pictures",()=>{
  const source=fixture();
  const moved=moveEditorSlideToGap(source,source[1].id,3);
  assert.deepEqual(moved.map(s=>s.id),[source[0].id,source[2].id,source[1].id,source[3].id]);
  assert.equal(moved[2].image,"data:image/png;base64,FIRST");
  assert.equal(moved[2].textBlocks.title.fontScale,2);
  assert.deepEqual(moved.map(s=>s.order),[1,2,3,4]);
  assert.equal(moveEditorSlideToGap(source,source[1].id,2),source);
  assert.equal(moveEditorSlideToGap(source,source[1].id,1),source);
  assert.equal(moveEditorSlideToGap(source,source[0].id,2),source);
  assert.equal(moveEditorSlideToGap(source,source[3].id,2),source);
  assert.equal(moveEditorSlideToGap(source,source[1].id,0),source);
});
test("duplicate middle or endpoint becomes independent content and respects final card",()=>{
  const source=fixture();
  const cloned=duplicateEditorSlideAt(source,source[1].id,id);
  assert.equal(cloned.length,5);
  assert.equal(cloned[2].title,"Первый");
  assert.equal(cloned[2].role,"content");
  assert.notEqual(cloned[2].id,cloned[1].id);
  assert.equal(cloned[2].image,cloned[1].image);
  assert.notEqual(cloned[2].textBlocks,source[1].textBlocks);
  assert.notEqual(cloned[2].textBlocks.title,source[1].textBlocks.title);
  cloned[2].textBlocks.title.fontScale=.5;
  assert.equal(source[1].textBlocks.title.fontScale,2);
  const ending=duplicateEditorSlideAt(source,source[3].id,id);
  assert.equal(ending[3].role,"content");
  assert.equal(ending[4].id,source[3].id);
  assert.equal(ending[4].role,"closing");
  const cover=duplicateEditorSlideAt(source,source[0].id,id);
  assert.equal(cover[0].role,"cover");
  assert.equal(cover[1].role,"content");
});
test("delete only removes middle content, not cover/finale",()=>{
  const source=fixture();
  assert.equal(deleteEditorSlideAt(source,source[0].id),source);
  assert.equal(deleteEditorSlideAt(source,source[3].id),source);
  const deleted=deleteEditorSlideAt(source,source[1].id);
  assert.equal(deleted.length,3);
  assert.equal(deleted[1].id,source[2].id);
  assert.equal(deleted[2].role,"closing");
  assert.deepEqual(deleted.map(s=>s.order),[1,2,3]);
});
test("30-slide limit blocks insert and clone, source remains unchanged",()=>{
  const source=fixture();
  let many=[source[0],...Array.from({length:28},(_,i)=>({
    id:"middle-"+i,order:i+2,role:"content",title:"Test",eyebrow:"",body:""
  })),source[3]];
  assert.equal(many.length,MAX_EDITOR_SLIDES);
  assert.equal(insertEditorSlideAt(many,2,id),many);
  assert.equal(duplicateEditorSlideAt(many,many[1].id,id),many);
});
