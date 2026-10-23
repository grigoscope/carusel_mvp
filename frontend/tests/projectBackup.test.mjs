import test from "node:test";
import assert from "node:assert/strict";
import { createProject } from "../.tmp-tests/projectStore.js";
import {
  BACKUP_FORMAT, BACKUP_VERSION, MAX_BACKUP_BYTES,
  createProjectBackup, parseProjectBackup
} from "../.tmp-tests/projectBackup.js";

test("portable JSON round trip keeps images/layout but issues independent IDs", () => {
  const first = createProject();
  first.draft.topic = "Путешествия";
  first.draft.projectName = "Моя поездка";
  first.draft.favorite = true;
  first.draft.theme = "aurora";
  first.draft.ideaSlides[0].id = "same-slide";
  first.draft.ideaSlides[0].title = "Тайланд";
  first.draft.slides = [{
    id:"same-slide",order:1,role:"cover",eyebrow:"ИТОГ",title:"Тайланд",
    body:"Фото",image:"data:image/png;base64,AAAA",imageMode:"illustration",
    imageX:.3,imageY:.44,imageScale:1.04,
    textBlocks:{title:{x:.11,y:.27,width:.76,fontScale:2.3}}
  }];
  const second = createProject();
  second.draft.topic = "Python";
  const exported = createProjectBackup([first,second]);
  const document = JSON.parse(exported);
  assert.equal(document.format,BACKUP_FORMAT);
  assert.equal(document.version,BACKUP_VERSION);
  assert.equal(document.projects.length,2);
  assert.equal(document.projects[0].draft.slides[0].image,"data:image/png;base64,AAAA");
  assert.ok(!("session" in document));
  const restored = parseProjectBackup(exported,[first]);
  assert.equal(restored.length,2);
  assert.equal(new Set([first.id,second.id,...restored.map(p=>p.id)]).size,4);
  const imported = restored[0];
  assert.equal(imported.draft.projectName,"Моя поездка (импорт)");
  assert.equal(imported.draft.favorite,true);
  assert.equal(imported.draft.theme,"aurora");
  assert.equal(imported.draft.slides[0].image,"data:image/png;base64,AAAA");
  assert.equal(imported.draft.slides[0].imageScale,1.04);
  assert.equal(imported.draft.slides[0].textBlocks.title.fontScale,2.3);
  assert.equal(imported.draft.slides[0].id,imported.draft.ideaSlides[0].id);
  assert.notEqual(imported.draft.slides[0].id,first.draft.slides[0].id);
  imported.draft.ideaSlides[0].title = "Не трогает оригинал";
  assert.equal(first.draft.ideaSlides[0].title,"Тайланд");
});

test("import rejects malformed files, unsupported version and broken projects", () => {
  for(const value of [
    "", "{ broken", "[]", "{}", JSON.stringify({format:BACKUP_FORMAT,version:2,projects:[{}]}),
    JSON.stringify({format:BACKUP_FORMAT,version:BACKUP_VERSION,projects:[]}),
    JSON.stringify({format:BACKUP_FORMAT,version:BACKUP_VERSION,projects:[{draft:{topic:"T"}}]})
  ]) {
    assert.throws(() => parseProjectBackup(value,[]));
  }
});

test("import fails entirely when local capacity would be exceeded", () => {
  const incoming = createProjectBackup([createProject(),createProject()]);
  const existing = Array.from({length:39},()=>createProject());
  assert.throws(() => parseProjectBackup(incoming,existing),/Лимит 40/);
  assert.equal(existing.length,39);
});

test("oversized and empty backups are rejected", () => {
  assert.throws(() => createProjectBackup([]),/от 1 до 40/);
  assert.throws(() => parseProjectBackup("x".repeat(MAX_BACKUP_BYTES+1),[]),/слишком большой/);
});

test("import rejects duplicated slide IDs instead of creating colliding React keys", () => {
  const bad = createProject();
  bad.draft.ideaSlides = [
    {id:"same",order:1,role:"cover",eyebrow:"",title:"One",body:""},
    {id:"same",order:2,role:"closing",eyebrow:"",title:"Two",body:""}
  ];
  const file = createProjectBackup([bad]);
  assert.throws(() => parseProjectBackup(file,[]),/повреждённый/);
});
