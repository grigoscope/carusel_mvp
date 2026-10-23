import test from "node:test";
import assert from "node:assert/strict";
import { newIdeaSlides, insertIdeaCard, removeIdeaCard, composeSlides,
  validateIdeaSlides, legacyOutlineToCards, reconcileComposedSlides,
  applyComposerPreset, composerPresets, moveIdeaCard, moveIdeaCardToGap, targetDropGap } from "../.tmp-tests/ideaComposer.js";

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

test("the compact add control inserts at each requested gap, not only near the finale", () => {
  const plan = newIdeaSlides(id);
  const withFirst = insertIdeaCard(plan, id, 1);
  const withEarlier = insertIdeaCard(withFirst, id, 1);
  assert.equal(withEarlier.length, 4);
  assert.deepEqual(withEarlier.map(x => x.role), ["cover", "content", "content", "closing"]);
  assert.equal(withEarlier[1].id !== withFirst[1].id, true);
  assert.equal(withEarlier[2].id, withFirst[1].id);
  assert.deepEqual(withEarlier.map(x => x.order), [1, 2, 3, 4]);
  assert.deepEqual(plan.map(x => x.role), ["cover", "closing"], "original plan unchanged");
});

test("requested insertion position is bounded and cannot displace cover/finale", () => {
  const start = newIdeaSlides(id);
  for (const index of [-30, 0, 1, 500, Infinity, NaN]) {
    const result = insertIdeaCard(start, id, index);
    assert.deepEqual(result.map(x => x.role), ["cover", "content", "closing"]);
    assert.equal(result[0].id, start[0].id);
    assert.equal(result.at(-1).id, start.at(-1).id);
  }
  const full = Array.from({length: 28}, (_,i) => ({
    id:"f"+i,order:i+2,role:"content",eyebrow:"",title:"test",body:""
  }));
  const atLimit = [start[0], ...full, start[1]];
  assert.equal(atLimit.length, 30);
  assert.equal(insertIdeaCard(atLimit, id, 4), atLimit);
});

test("old outline with no generated slides is recovered as card sequence",()=>{
  const cards=legacyOutlineToCards([],"Обложка","Тезис 1\nТезис 2",
    "Заключение","Призыв",id);
  assert.deepEqual(cards.map(card=>card.role),["cover","content","content","closing"]);
  assert.equal(cards[0].title,"Обложка");
  assert.equal(cards[1].title,"Тезис 1");
  assert.equal(cards[3].body,"Призыв");
});

test("reopening editor from cards keeps images, position and font adjustments",()=>{
  const old=[
    {id:"a",order:1,role:"cover",eyebrow:"A",title:"Старый заголовок",body:"текст",
     image:"data:image/png;base64,AAAA",imageScale:1.25,
     textBlocks:{title:{x:.1,y:.2,width:.6,fontScale:1.8}}},
    {id:"b",order:2,role:"closing",eyebrow:"B",title:"Итог",body:"Завершение"}
  ];
  const cards=old.map(({id,order,role,eyebrow,title,body})=>({id,order,role,eyebrow,title,body}));
  cards[0].title="Новый заголовок";
  // Card plans generated from editor reordering explicitly strip large images.
  cards[0].image=undefined;
  cards[0].imageMode=undefined;
  const restored=reconcileComposedSlides(cards,old);
  assert.equal(restored[0].title,"Новый заголовок");
  assert.equal(restored[0].image,old[0].image);
  assert.equal(restored[0].imageScale,1.25);
  assert.deepEqual(restored[0].textBlocks,old[0].textBlocks);
});

test("old single rendered slide can be edited without losing its ID",()=>{
  const old=[{id:"old-id",order:1,role:"cover",eyebrow:"A",
    title:"Первая карточка",body:"Текст",image:"data:image/png;base64,AAAA"}];
  const cards=legacyOutlineToCards(old,"Тема","Тезис","Заключение","Окончание",id);
  assert.equal(cards.length,2);
  assert.equal(cards[0].id,"old-id");
  assert.equal(reconcileComposedSlides(cards,old)[0].image,old[0].image);
});

test("quick presets create editable blank headings without invented copy", () => {
  for (const preset of composerPresets) {
    const fresh = newIdeaSlides(id);
    fresh[0].title = "Заголовок автора";
    const output = applyComposerPreset(fresh,preset.id,id);
    assert.equal(output.length,preset.stages.length+2);
    assert.equal(output[0].id,fresh[0].id);
    assert.equal(output.at(-1).id,fresh[1].id);
    assert.deepEqual(output.slice(1,-1).map(card=>card.eyebrow),[...preset.stages]);
    assert.ok(output.slice(1,-1).every(card=>card.title==="" && card.body===""));
    assert.deepEqual(output.map(card=>card.order),
      Array.from({length:output.length},(_,i)=>i+1));
    assert.equal(fresh.length,2);
    assert.equal(fresh[0].title,"Заголовок автора");
  }
});

test("preset cannot silently replace a plan with authored content", () => {
  const fresh = newIdeaSlides(id);
  const authored = insertIdeaCard(fresh,id);
  authored[1].title="Не стирать";
  assert.equal(applyComposerPreset(authored,"steps",id),authored);
  assert.equal(authored[1].title,"Не стирать");
});

test("reordering cards preserves the cover/final and stable slide identity", () => {
  let plan=newIdeaSlides(id);
  plan=insertIdeaCard(plan,id);
  plan=insertIdeaCard(plan,id);
  plan[0].title="Обложка";
  plan[1].title="Первый";
  plan[2].title="Второй";
  const originalIds=plan.map(card=>card.id);
  const moved=moveIdeaCard(plan,plan[1].id,1);
  assert.deepEqual(moved.map(x=>x.id),
    [originalIds[0],originalIds[2],originalIds[1],originalIds[3]]);
  assert.deepEqual(moved.map(x=>x.order),[1,2,3,4]);
  assert.equal(moveIdeaCard(moved,moved[1].id,-1),moved,
    "first content card cannot move over cover");
  assert.equal(moveIdeaCard(moved,moved[2].id,1),moved,
    "last content card cannot move over ending");
  assert.deepEqual(plan.map(x=>x.id),originalIds);
});

test("reordering planned cards does not detach art from corresponding IDs", () => {
  let plan=newIdeaSlides(id);
  plan=insertIdeaCard(plan,id);
  plan=insertIdeaCard(plan,id);
  plan[0].title="Обложка";
  plan[1].title="Первый";
  plan[2].title="Второй";
  const rendered=composeSlides(plan).map(card=>({
    ...card,image:"data:image/png;base64,AAAA",imageX:.3,imageY:.4
  }));
  const reordered=moveIdeaCard(plan,plan[1].id,1);
  const rebuilt=reconcileComposedSlides(reordered,rendered);
  assert.equal(rebuilt[2].id,plan[1].id);
  assert.equal(rebuilt[2].image,rendered[1].image);
  assert.equal(rebuilt[2].imageX,.3);
});

test("dragging a content slide to a gap preserves its ID, text, and fixed endpoints",()=>{
  const [cover,closing]=newIdeaSlides(id);
  const a={id:id(),order:2,role:"content",eyebrow:"",title:"A",body:"content A"};
  const b={id:id(),order:3,role:"content",eyebrow:"",title:"B",body:"content B"};
  const c={id:id(),order:4,role:"content",eyebrow:"",title:"C",body:"content C"};
  const plan=[cover,a,b,c,closing];
  const moved=moveIdeaCardToGap(plan,a.id,4);
  assert.deepEqual(moved.map(x=>x.id),[cover.id,b.id,c.id,a.id,closing.id]);
  assert.equal(moved[3].body,"content A");
  assert.deepEqual(moved.map(x=>x.order),[1,2,3,4,5]);
  assert.deepEqual(plan.map(x=>x.id),[cover.id,a.id,b.id,c.id,closing.id]);
  assert.equal(moveIdeaCardToGap(plan,cover.id,3),plan);
  assert.equal(moveIdeaCardToGap(plan,closing.id,2),plan);
  assert.equal(moveIdeaCardToGap(plan,a.id,0),plan);
  assert.equal(moveIdeaCardToGap(plan,a.id,5),plan);
  assert.equal(moveIdeaCardToGap(plan,a.id,2),plan);
});
test("dropping on card halves maps to a legal gap, including cover and finale",()=>{
  assert.equal(targetDropGap(0,5,false),1);
  assert.equal(targetDropGap(0,5,true),1);
  assert.equal(targetDropGap(2,5,false),2);
  assert.equal(targetDropGap(2,5,true),3);
  assert.equal(targetDropGap(4,5,false),4);
  assert.equal(targetDropGap(4,5,true),4);
});
