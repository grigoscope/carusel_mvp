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

test("idea requires topic and meaningful description", () => {
  const draft = emptyDraft();
  draft.topic = "Про IT";
  draft.source = "Как проходит мой рабочий день";
  assert.equal(canProceed(draft), true);
  draft.topic = "X";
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
