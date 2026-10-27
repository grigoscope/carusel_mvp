import test from "node:test";
import assert from "node:assert/strict";
import { canProceed, createProject, duplicateLocalProject, emptyDraft, filterAndSortProjects, persistProjects, projectDisplayName, readProjects, renameLocalProject, sanitizeDraft, searchLocalProjects, setProjectFavorite } from "../.tmp-tests/projectStore.js";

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

test("duplicated carousel has independent slide IDs but preserves art and formatting", () => {
  const original = createProject();
  original.draft.topic = "Редактор";
  const image = "data:image/png;base64,AAAA";
  original.draft.ideaSlides[0].id = "cover-id";
  original.draft.ideaSlides[0].title = "Пять советов";
  original.draft.slides = [
    {id:"cover-id",order:1,role:"cover",eyebrow:"ТЕМА",title:"Пять советов",
      body:"Полезный текст",image,imageMode:"illustration",imageScale:1.05,
      textBlocks:{title:{x:.17,y:.3,width:.71,fontScale:2.2}}}
  ];
  const copy = duplicateLocalProject(original);
  assert.notEqual(copy.id,original.id);
  assert.match(copy.draft.projectName,/\(копия\)$/);
  assert.notEqual(copy.draft.slides[0].id,original.draft.slides[0].id);
  assert.equal(copy.draft.ideaSlides[0].id,copy.draft.slides[0].id,
    "planner and editor must reference the same copied slide");
  assert.equal(copy.draft.slides[0].image,image);
  assert.equal(copy.draft.slides[0].imageScale,1.05);
  assert.equal(copy.draft.slides[0].textBlocks.title.fontScale,2.2);
  copy.draft.slides[0].textBlocks.title.fontScale = .7;
  copy.draft.ideaSlides[0].title = "Изменено в копии";
  assert.equal(original.draft.slides[0].textBlocks.title.fontScale,2.2);
  assert.equal(original.draft.ideaSlides[0].title,"Пять советов");
});

test("multiple duplicates have distinct project/slide IDs and persist separately", () => {
  saved.clear();
  const original = createProject();
  original.draft.topic = "A".repeat(180);
  const first = duplicateLocalProject(original);
  const second = duplicateLocalProject(original);
  assert.equal(first.draft.topic.length, 180);
  assert.equal(new Set([original.id,first.id,second.id]).size,3);
  assert.equal(new Set([original.draft.ideaSlides[0].id,
    first.draft.ideaSlides[0].id,second.draft.ideaSlides[0].id]).size,3);
  assert.equal(persistProjects([original,first,second]),true);
  const stored = readProjects();
  assert.equal(stored.length,3);
  assert.equal(stored[1].draft.topic,first.draft.topic);
  assert.notEqual(stored[1].draft.ideaSlides[0].id,stored[0].draft.ideaSlides[0].id);
});

test("local project search trims query, ignores case and never mutates projects", () => {
  const a = createProject(), b = createProject(), c = createProject();
  a.draft.topic = "Python: Backend";
  b.draft.topic = "Путешествия";
  c.draft.topic = "backend в Go";
  const projects = [a,b,c];
  assert.deepEqual(searchLocalProjects(projects,"  BACKEND  ").map(p=>p.id),[a.id,c.id]);
  assert.deepEqual(searchLocalProjects(projects,"ПУТЕШ").map(p=>p.id),[b.id]);
  assert.deepEqual(searchLocalProjects(projects,"нет").map(p=>p.id),[]);
  assert.equal(searchLocalProjects(projects," "),projects,
    "empty search returns original collection unchanged");
  assert.deepEqual(projects.map(p=>p.draft.topic),["Python: Backend","Путешествия","backend в Go"]);
});

test("dashboard rename persists without changing carousel content", () => {
  saved.clear();
  const source = createProject();
  source.draft.topic = "Оригинальный заголовок";
  source.draft.ideaSlides[0].title = "Текст на обложке";
  source.draft.slides = [{id:"cover",order:1,role:"cover",eyebrow:"",title:"Текст на обложке",body:""}];
  const renamed = renameLocalProject(source, "   Новое имя   ");
  assert.equal(projectDisplayName(renamed),"Новое имя");
  assert.equal(source.draft.projectName,undefined);
  assert.equal(renamed.draft.topic,"Оригинальный заголовок");
  assert.equal(renamed.draft.slides[0].title,"Текст на обложке");
  assert.equal(persistProjects([renamed]),true);
  assert.equal(readProjects()[0].draft.projectName,"Новое имя");
  for (const name of ["", " ", "X".repeat(81)]) {
    assert.throws(() => renameLocalProject(source,name),/Название/);
  }
});

test("favorites persist and dashboard sorting does not mutate project collection", () => {
  saved.clear();
  const one = createProject(), two = createProject(), three = createProject();
  one.draft.topic="Zulu"; one.createdAt=5; one.updatedAt=6;
  two.draft.topic="Альфа"; two.createdAt=10; two.updatedAt=12;
  three.draft.topic="Beta"; three.createdAt=7; three.updatedAt=9;
  const starred = setProjectFavorite(three,true);
  starred.updatedAt=9;
  const projects=[one,two,starred];
  assert.deepEqual(filterAndSortProjects(projects,"",false,"updated").map(p=>p.id),
    [two.id,starred.id,one.id]);
  assert.deepEqual(filterAndSortProjects(projects,"",true,"updated").map(p=>p.id),
    [starred.id]);
  assert.deepEqual(filterAndSortProjects(projects,"",false,"created").map(p=>p.id),
    [two.id,starred.id,one.id]);
  assert.deepEqual(projects.map(p=>p.id),[one.id,two.id,starred.id]);
  assert.equal(persistProjects(projects),true);
  assert.equal(readProjects()[2].draft.favorite,true);
  assert.equal(readProjects()[0].draft.favorite,false);
});

test("search and duplication use custom dashboard name without editing cover", () => {
  const original = createProject();
  original.draft.topic = "Заголовок слайда";
  const renamed = renameLocalProject(original, "IT заметки");
  assert.deepEqual(searchLocalProjects([renamed],"it").map(p=>p.id),[renamed.id]);
  assert.equal(searchLocalProjects([renamed],"Заголовок").length,0);
  const copy = duplicateLocalProject(renamed);
  assert.equal(copy.draft.projectName,"IT заметки (копия)");
  assert.equal(copy.draft.topic,"Заголовок слайда");
  assert.notEqual(copy.id,renamed.id);
});

test("custom page labels persist and legacy slides retain automatic numbering",()=>{
  const base={id:"slide-1",order:1,role:"content",title:"Title",body:"Text",eyebrow:"Label"};
  const draft=sanitizeDraft({...emptyDraft(),slides:[{...base,pageLabel:"Глава 1 / 5"}]});
  assert.equal(draft.slides[0].pageLabel,"Глава 1 / 5");
  assert.equal(sanitizeDraft({...emptyDraft(),slides:[base]}).slides[0].pageLabel,undefined);
  assert.equal(sanitizeDraft({...emptyDraft(),slides:[{...base,pageLabel:"x".repeat(200)}]}).slides[0].pageLabel.length,40);
});
