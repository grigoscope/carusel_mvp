import test from "node:test";
import assert from "node:assert/strict";
import {createProject, emptyDraft} from "../.tmp-tests/projectStore.js";
import {hasProjectEdits,shouldKeepNewProject} from "../.tmp-tests/projectLifecycle.js";

test("opening and leaving an untouched new project must not create a saved tile",()=>{
  const project=createProject();
  assert.equal(shouldKeepNewProject(project.draft,project.draft),false);
  assert.equal(hasProjectEdits(project.draft,project.draft),false);
  // Anonymous blank dashboard entries are not migrated/deleted by this test.
});
test("generated placeholder card IDs do not make an untouched draft count as edited",()=>{
  const initial=emptyDraft();
  const next=emptyDraft();
  assert.notEqual(initial.ideaSlides[0].id,next.ideaSlides[0].id);
  assert.equal(shouldKeepNewProject(next,initial),false);
});
test("first meaningful card edit, settings change or image saves the project",()=>{
  const original=emptyDraft();
  const title=structuredClone(original);
  title.ideaSlides[0].title="Реальная идея для карусели";
  assert.equal(shouldKeepNewProject(title,original),true);
  const body=structuredClone(original);
  body.ideaSlides[1].body="Финальный призыв изменён";
  assert.equal(shouldKeepNewProject(body,original),true);
  const styling=structuredClone(original);
  styling.theme="noir";
  assert.equal(shouldKeepNewProject(styling,original),true);
  const illustration=structuredClone(original);
  illustration.slides=[{id:"photo",order:1,role:"cover",eyebrow:"",title:"Image",body:"",
    image:"data:image/png;base64,AA=="}];
  assert.equal(shouldKeepNewProject(illustration,original),true);
});
test("editing then fully reverting to the same blank state does not save",()=>{
  const initial=emptyDraft();
  const draft=structuredClone(initial);
  draft.ideaSlides[0].title="Временно написал";
  assert.equal(hasProjectEdits(draft,initial),true);
  draft.ideaSlides[0].title=initial.ideaSlides[0].title;
  assert.equal(hasProjectEdits(draft,initial),false);
});
test("new content cards matter, but identity/order housekeeping does not",()=>{
  const initial=emptyDraft();
  const noContent=structuredClone(initial);
  noContent.ideaSlides=noContent.ideaSlides.map((s,i)=>({...s,id:"replacement-"+i,order:i+10}));
  assert.equal(shouldKeepNewProject(noContent,initial),false);
  noContent.ideaSlides.splice(1,0,{id:"middle",role:"content",order:2,title:"Новый слайд",body:"",eyebrow:""});
  assert.equal(shouldKeepNewProject(noContent,initial),true);
});
