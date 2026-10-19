import test from "node:test";
import assert from "node:assert/strict";
import { newIdeaSlides, insertIdeaCard, removeIdeaCard, composeSlides,
  validateIdeaSlides } from "../.tmp-tests/ideaComposer.js";

let next=0;const id=()=>String(++next);
test("new projects start with editable cover and final card on one screen",()=>{
  const plan=newIdeaSlides(id);
  assert.deepEqual(plan.map(item=>item.role),["cover","closing"]);
  assert.equal(plan[0].title,"");
  assert.ok(plan[1].title.length>3);
  assert.equal(validateIdeaSlides(plan),false);
});
test("plus inserts content cards immediately before the closing card",()=>{
  let slides=newIdeaSlides(id);
  slides=insertIdeaCard(slides,id);
  slides=insertIdeaCard(slides,id);
  assert.deepEqual(slides.map(item=>item.role),["cover","content","content","closing"]);
  assert.deepEqual(slides.map(item=>item.order),[1,2,3,4]);
  slides[0].title="Python";
  slides[1].title="Первый совет";
  slides[2].title="Второй совет";
  const ready=composeSlides(slides);
  assert.equal(ready.length,4);
  assert.equal(ready[1].title,"Первый совет");
});
test("remove only middle slides, never cover or final",()=>{
  let plan=insertIdeaCard(newIdeaSlides(id),id);
  const originalIds=[plan[0].id,plan.at(-1).id];
  plan=removeIdeaCard(plan,plan[0].id);
  assert.equal(plan.length,3);
  plan=removeIdeaCard(plan,plan[1].id);
  assert.equal(plan.length,2);
  assert.deepEqual([plan[0].id,plan.at(-1).id],originalIds);
});
test("constructor validates required headings and caps at 30 slides",()=>{
  let plan=newIdeaSlides(id);
  plan[0].title="Hello";
  for(let i=0;i<50;i++) plan=insertIdeaCard(plan,id);
  assert.equal(plan.length,30);
  assert.equal(validateIdeaSlides(plan),false);
  for(let i=1;i<29;i++)plan[i].title="Card "+i;
  assert.equal(validateIdeaSlides(plan),true);
  assert.equal(composeSlides(plan).length,30);
});
test("composing does not change the original planned card objects",()=>{
  let plan=newIdeaSlides(id);plan[0].title="Cover";
  const output=composeSlides(plan);
  output[0].title="Edited";
  assert.equal(plan[0].title,"Cover");
});
