import test from "node:test";
import assert from "node:assert/strict";
import { canProceed, createProject, emptyDraft, persistProjects, readProjects, sanitizeDraft } from "../.tmp-tests/projectStore.js";

const saved = new Map();
globalThis.localStorage = {
  getItem: key => saved.has(key) ? saved.get(key) : null,
  setItem: (key, value) => { saved.set(key, value); },
  removeItem: key => saved.delete(key)
};

test("empty project starts at the idea step with no fabricated slides", () => {
  const project = createProject();
  assert.match(project.id, /^[0-9a-f-]{36}$/);
  assert.equal(project.draft.slides.length, 0);
  assert.equal(project.draft.topic, "");
  assert.equal(canProceed(project.draft), false);
});

test("new project and legacy migration work without crypto.randomUUID (HTTP IP)", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", {
    configurable: true,
    value: { getRandomValues: bytes => { bytes.fill(0x42); return bytes; } }
  });
  try {
    const project = createProject();
    assert.match(project.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    saved.clear();
    saved.set("carusel_draft_v1", JSON.stringify({ topic: "Черновик", source: "Достаточный текст" }));
    assert.equal(readProjects()[0].draft.topic, "Черновик");
  } finally {
    if (original) Object.defineProperty(globalThis, "crypto", original);
    else delete globalThis.crypto;
  }
});

test("new project still works in restricted webviews without window.crypto", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: undefined });
  try {
    assert.match(createProject().id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  } finally {
    if (original) Object.defineProperty(globalThis, "crypto", original);
    else delete globalThis.crypto;
  }
});

test("new formats, image placement and closing text survive local persistence", () => {
  saved.clear();
  const project = createProject();
  project.draft.platform = "custom";
  project.draft.ratioWidth = 7;
  project.draft.ratioHeight = 13;
  project.draft.closingTitle = "Задай вопрос";
  project.draft.closingBody = "Напиши свой ответ";
  project.draft.slides = [{
    id: "dragged", order: 1, role: "cover", eyebrow: "Обложка", title: "Текст", body: "Описание",
    imageX: .35, imageY: .62, imageScale: .41
  }];
  persistProjects([project]);
  const result = readProjects()[0].draft;
  assert.equal(result.platform, "custom");
  assert.deepEqual([result.ratioWidth, result.ratioHeight], [7, 13]);
  assert.equal(result.closingTitle, "Задай вопрос");
  assert.equal(result.closingBody, "Напиши свой ответ");
  assert.deepEqual([result.slides[0].imageX, result.slides[0].imageY, result.slides[0].imageScale], [.35, .62, .41]);
});

test("transparent PNG survives saving and loading without losing alpha format", () => {
  saved.clear();
  const project = createProject();
  const transparentPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
  project.draft.slides = [{
    id: "alpha", order: 1, role: "cover", eyebrow: "КАРУСЕЛЬ",
    title: "PNG после удаления фона", body: "Объект на прозрачном фоне",
    image: transparentPng, imageMode: "illustration", imageX: .33, imageY: .42, imageScale: .5
  }];
  assert.equal(persistProjects([project]), true);
  const restored = readProjects()[0].draft.slides[0];
  assert.equal(restored.image, transparentPng);
  assert.deepEqual([restored.imageX, restored.imageY, restored.imageScale], [.33, .42, .5]);
});

test("idea depends only on card titles; old free-form source cannot bypass validation", () => {
  const draft = emptyDraft();
  draft.topic = "Про IT";
  draft.source = "Как проходит мой рабочий день";
  assert.equal(canProceed(draft), false);
  draft.ideaSlides[0].title = "Новая обложка";
  assert.equal(canProceed(draft), true);
  draft.ideaSlides[0].title = "X";
  assert.equal(canProceed(draft), false);
});

test("projects persist independently across reloads", () => {
  saved.clear();
  const first = createProject();
  first.draft.topic = "Первый проект";
  const second = createProject();
  second.draft.topic = "Второй проект";
  assert.equal(persistProjects([first, second]), true);
  const projects = readProjects();
  assert.equal(projects.length, 2);
  assert.notEqual(projects[0].id, projects[1].id);
  assert.deepEqual(projects.map(x => x.draft.topic), ["Первый проект", "Второй проект"]);
});

test("old single draft migrates without losing uploaded picture or gradient theme", () => {
  saved.clear();
  const image = "data:image/jpeg;base64,AAAA";
  saved.set("carusel_draft_v1", JSON.stringify({
    topic: "Мой черновик", source: "Описание готового старого проекта",
    theme: "aurora", slides: [
      { id: "one", title: "Текст", body: "Подпись", eyebrow: "ИДЕЯ", role: "cover", image, imageMode: "background" }
    ]
  }));
  const migrated = readProjects();
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].draft.theme, "aurora");
  assert.equal(migrated[0].draft.slides[0].image, image);
  assert.equal(migrated[0].draft.slides[0].imageMode, "background");
  assert.equal(migrated[0].draft.topic, "Мой черновик");
});

test("untrusted stored drafts are validated and sizes bounded", () => {
  const cleaned = sanitizeDraft({
    theme: "not-a-theme", topic: "A".repeat(500),
    slideCount: 500, slides: [null, {}, { id: "1", role: "cover", title: "ok", body: "ok", eyebrow: "ok", image: "https://unsafe.example/file.jpg" }]
  });
  assert.equal(cleaned.theme, "latte");
  assert.equal(cleaned.slideCount, 7);
  assert.equal(cleaned.topic.length, 180);
  assert.equal(cleaned.slides.length, 1);
  assert.equal(cleaned.slides[0].image, undefined);
});

test("quota errors are surfaced, not silently treated as successful storage", () => {
  const original = globalThis.localStorage;
  globalThis.localStorage = { setItem: () => { throw new Error("QuotaExceededError"); }, getItem: () => null };
  try { assert.equal(persistProjects([createProject()]), false); }
  finally { globalThis.localStorage = original; }
});

test("per-slide Markdown and moved text blocks survive local persistence",()=>{
  saved.clear();
  const project=createProject();
  project.draft.slides=[{
    id:"text-1",order:1,role:"cover",eyebrow:"TITLE",
    title:"Hello **world**",body:"This is *italic* and ~~removed~~",
    textBlocks:{
      title:{x:.13,y:.45,width:.51,fontScale:1.3},
      body:{x:.29,y:.72,width:.32,fontScale:.7}
    }
  }];
  assert.equal(persistProjects([project]),true);
  const restored=readProjects()[0].draft.slides[0];
  assert.equal(restored.title,"Hello **world**");
  assert.equal(restored.body,"This is *italic* and ~~removed~~");
  assert.deepEqual(restored.textBlocks.title,{x:.13,y:.45,width:.51,fontScale:1.3});
  assert.deepEqual(restored.textBlocks.body,{x:.29,y:.72,width:.32,fontScale:.7});
});

test("stored text positions and font size are sanitized",()=>{
  const draft=sanitizeDraft({slides:[{
    id:"text-invalid",order:1,role:"cover",eyebrow:"E",title:"T",body:"B",
    textBlocks:{
      title:{x:-99,y:999,width:5,fontScale:500},
      body:{x:Infinity,y:-8,width:-4,fontScale:0}
    }
  }]});
  assert.deepEqual(draft.slides[0].textBlocks.title,{x:0,y:.94,width:.92,fontScale:3.5});
  assert.deepEqual(draft.slides[0].textBlocks.body,{x:.08,y:.03,width:.16,fontScale:.4});
});

test("new project starts with cover and final; both are persisted safely",()=>{
  saved.clear();
  const project=createProject();
  assert.equal(project.draft.compositionMode,"cards");
  assert.deepEqual(project.draft.ideaSlides.map(card=>card.role),["cover","closing"]);
  project.draft.ideaSlides[0].title="Заголовок обложки";
  assert.equal(canProceed(project.draft),true);
  project.draft.ideaSlides.splice(1,0,{
    id:"middle",order:2,role:"content",eyebrow:"СЛАЙД",title:"Середина",body:"Описание"
  });
  assert.equal(persistProjects([project]),true);
  const stored=readProjects()[0].draft;
  assert.equal(stored.compositionMode,"cards");
  assert.deepEqual(stored.ideaSlides.map(card=>card.role),["cover","content","closing"]);
  assert.equal(stored.ideaSlides[1].body,"Описание");
});

test("old outline drafts migrate into cards, keeping original source text",()=>{
  saved.clear();
  const old=createProject();
  old.draft.compositionMode="outline";
  delete old.draft.ideaSlides;
  old.draft.topic="Прежняя тема";
  old.draft.source="Первый тезис\nВторой тезис";
  assert.equal(persistProjects([old]),true);
  const updated=readProjects()[0].draft;
  assert.equal(updated.compositionMode,"cards");
  assert.equal(updated.topic,"Прежняя тема");
  assert.equal(updated.source,"Первый тезис\nВторой тезис");
  assert.deepEqual(updated.ideaSlides.map(card=>card.role),
    ["cover","content","content","closing"]);
  assert.deepEqual(updated.ideaSlides.slice(1,3).map(card=>card.title),
    ["Первый тезис","Второй тезис"]);
  assert.equal(canProceed(updated),true);
});

test("untrusted planned slides are bounded and cannot import oversized images",()=>{
  const draft=sanitizeDraft({compositionMode:"cards",ideaSlides:[
    {id:"cover",title:"Start",body:"X",eyebrow:"E",image:"data:image/png;base64,abc"},
    {id:"final",title:"Done",body:"Y",eyebrow:"E"}
  ]});
  assert.equal(draft.ideaSlides[0].image,undefined);
  assert.deepEqual(draft.ideaSlides.map(c=>c.role),["cover","closing"]);
});

test("enlarged images and text survive reload without reverting to old limits",()=>{
  saved.clear();
  const project=createProject();
  project.draft.slides=[{
    id:"resize",role:"content",order:1,eyebrow:"",title:"Title",body:"Details",
    image:"data:image/png;base64,AAAA",imageScale:1.05,
    imageX:.2,imageY:.2,
    textBlocks:{title:{x:.1,y:.2,width:.7,fontScale:2.8}}
  }];
  assert.equal(persistProjects([project]),true);
  const slide=readProjects()[0].draft.slides[0];
  assert.equal(slide.imageScale,1.05);
  assert.equal(slide.textBlocks.title.fontScale,2.8);
});

test("old rendered outline projects keep their slide images and become editable cards",()=>{
  saved.clear();
  const old=createProject();
  old.draft.compositionMode="outline";
  old.draft.topic="Карусель";
  old.draft.source="Old text";
  old.draft.slides=[
    {id:"cover-id",order:1,role:"cover",eyebrow:"A",title:"Старый заголовок",body:"Введение",
     image:"data:image/png;base64,AAAA",imageMode:"illustration",imageScale:1.1},
    {id:"final-id",order:2,role:"closing",eyebrow:"B",title:"Финальный слайд",body:"Готово"}
  ];
  assert.equal(persistProjects([old]),true);
  const project=readProjects()[0].draft;
  assert.deepEqual(project.ideaSlides.map(card=>card.id),["cover-id","final-id"]);
  assert.equal(project.ideaSlides[0].image,undefined,"avoid duplicating media in planner");
  assert.equal(project.slides[0].image,"data:image/png;base64,AAAA");
  assert.equal(project.slides[0].imageScale,1.1);
  assert.equal(project.compositionMode,"cards");
});
