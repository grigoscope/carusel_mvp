import test from "node:test";
import assert from "node:assert/strict";
import { HISTORY_LIMIT, initialHistory, historyReducer, historyShortcut } from "../.tmp-tests/history.js";

const base = () => ({topic:"first",source:"Source text",slides:[]});
const edit = (state, update, {at=100,group,mode}={}) =>
  historyReducer(state,{type:"change",update,at,group,mode});

test("undo and redo restore slide text and full image data",()=>{
  const image = "data:image/png;base64,123456";
  const start=base();
  let s=initialHistory(start);
  s=edit(s,draft=>({...draft,slides:[{id:"one",title:"hello",image}]}));
  s=edit(s,draft=>({...draft,slides:[{...draft.slides[0],title:"**bold**"}]}));
  assert.equal(s.past.length,2);
  s=historyReducer(s,{type:"undo"});
  assert.equal(s.present.slides[0].title,"hello");
  assert.equal(s.present.slides[0].image,image);
  s=historyReducer(s,{type:"undo"});
  assert.equal(s.present.slides.length,0);
  s=historyReducer(s,{type:"redo"});
  s=historyReducer(s,{type:"redo"});
  assert.equal(s.present.slides[0].title,"**bold**");
});

test("typing the same field rapidly is one history step",()=>{
  let s=initialHistory(base());
  for (const [i,topic] of ["a","ab","abc"].entries()) {
    s=edit(s,draft=>({...draft,topic}),{at:100+i*150,group:"typing:topic",mode:"typing"});
  }
  assert.equal(s.past.length,1);
  assert.equal(historyReducer(s,{type:"undo"}).present.topic,"first");
});

test("typing into different fields or after pause makes separate undo steps",()=>{
  let s=initialHistory(base());
  s=edit(s,d=>({...d,topic:"new"}),{at:100,group:"typing:topic",mode:"typing"});
  s=edit(s,d=>({...d,source:"new source"}),{at:200,group:"typing:source",mode:"typing"});
  s=edit(s,d=>({...d,source:"newer source"}),{at:2000,group:"typing:source",mode:"typing"});
  assert.equal(s.past.length,3);
});

test("one long pointer gesture is one undo even if it takes seconds",()=>{
  let s=initialHistory(base());
  for(let i=1;i<=100;i++)
    s=edit(s,d=>({...d,slides:[{id:"one",imageX:i/100}]}),
      {at:i*1000,group:"pointer:1",mode:"gesture"});
  assert.equal(s.past.length,1);
  assert.equal(historyReducer(s,{type:"undo"}).present.slides.length,0);
});

test("separate pointer gestures and single actions make distinct steps",()=>{
  let s=initialHistory(base());
  s=edit(s,d=>({...d,slides:[{id:"one",imageX:.1}]}),{at:1,group:"pointer:1",mode:"gesture"});
  s=edit(s,d=>({...d,slides:[{id:"one",imageX:.5}]}),{at:2,group:"pointer:2",mode:"gesture"});
  s=edit(s,d=>({...d,slides:[]}),{at:3});
  assert.equal(s.past.length,3);
  assert.equal(historyReducer(s,{type:"undo"}).present.slides[0].imageX,.5);
});

test("edit after undo drops redo branch; reset replaces all history",()=>{
  let s=initialHistory(base());
  s=edit(s,d=>({...d,topic:"one"}));
  s=edit(s,d=>({...d,topic:"two"}));
  s=historyReducer(s,{type:"undo"});
  assert.equal(s.future.length,1);
  s=edit(s,d=>({...d,topic:"alternate"}));
  assert.equal(s.future.length,0);
  assert.equal(historyReducer(s,{type:"redo"}).present.topic,"alternate");
  s=historyReducer(s,{type:"reset",draft:{...base(),topic:"other project"}});
  assert.equal(s.past.length,0);
  assert.equal(s.present.topic,"other project");
});

test("history limit bounds memory growth without modifying live draft",()=>{
  let s=initialHistory(base());
  for(let i=0;i<HISTORY_LIMIT+10;i++)
    s=edit(s,d=>({...d,topic:String(i)}),{at:i});
  assert.equal(s.past.length,HISTORY_LIMIT);
  assert.equal(s.present.topic,String(HISTORY_LIMIT+9));
});

test("shortcuts support Ctrl/Cmd Z, Ctrl/Cmd Shift Z, Ctrl Y",()=>{
  const event=(key,extra={})=>({
    key,ctrlKey:true,metaKey:false,shiftKey:false,altKey:false,...extra
  });
  assert.equal(historyShortcut(event("z")),"undo");
  assert.equal(historyShortcut(event("Z",{metaKey:true,ctrlKey:false,shiftKey:true})),"redo");
  assert.equal(historyShortcut(event("y")),"redo");
  assert.equal(historyShortcut(event("y",{shiftKey:true})),null);
  assert.equal(historyShortcut(event("z",{altKey:true})),null);
  assert.equal(historyShortcut(event("z",{isComposing:true})),null);
  assert.equal(historyShortcut(event("z",{ctrlKey:false})),null);
});

test("no-op returns identical history state",()=>{
  const s=initialHistory(base());
  assert.equal(edit(s,d=>d),s);
  assert.equal(historyReducer(s,{type:"undo"}),s);
});
