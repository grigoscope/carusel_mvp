import test from "node:test";
import assert from "node:assert/strict";
import { backupNewProjects, collectMissingCloudProjects } from "../.tmp-tests/cloudTransfer.js";

const idA = "11111111-1111-4111-8111-111111111111";
const idB = "22222222-2222-4222-8222-222222222222";
const idC = "33333333-3333-4333-8333-333333333333";
const local = id => ({
  id, createdAt: 1000, updatedAt: 2000,
  draft: { topic: id, source: "Some words for this project", slides: [] }
});
const remote = id => ({id, topic: id, created_at: 1, updated_at: 2});

test("backup never overwrites matching cloud ID and copies absent drafts", async () => {
  const calls = [];
  const result = await backupNewProjects([local(idA), local(idB)], [remote(idA)],
    async (id, draft) => { calls.push({id,draft}); });
  assert.equal(result.copied, 1);
  assert.equal(result.skipped, 1);
  assert.deepEqual(calls.map(x=>x.id),[idB]);
  assert.deepEqual(calls[0].draft,local(idB).draft);
});

test("invalid local IDs do not create mismatched cloud records", async () => {
  const calls = [];
  const result = await backupNewProjects([local("old-not-uuid")], [], async id => calls.push(id));
  assert.equal(result.copied, 0);
  assert.equal(result.skipped, 1);
  assert.deepEqual(calls, []);
});

test("backup respects 40-project limit and keeps local copies", async () => {
  const existing = Array.from({length: 40},(_,i)=>remote(String(i)));
  const saved = [];
  const result = await backupNewProjects([local(idA)], existing, async id=>saved.push(id));
  assert.equal(result.copied, 0);
  assert.equal(result.skipped, 1);
  assert.equal(saved.length, 0);
});

test("import never overwrites local projects even if remote ID collides", async () => {
  const calls = [];
  const result = await collectMissingCloudProjects([local(idA)], [remote(idA), remote(idC)],
    async id => {calls.push(id);return {...remote(id),draft:local(id).draft};});
  assert.equal(result.copied, 1);
  assert.equal(result.skipped, 1);
  assert.deepEqual(calls,[idC]);
  assert.equal(result.incoming[0].draft.topic,idC);
});

test("download rejects unexpected remote ID to prevent mixing projects", async () => {
  await assert.rejects(
    collectMissingCloudProjects([], [remote(idB)], async id => ({...remote(idA),draft:{slides:[]}})),
    /некорректный/
  );
});

test("download never deletes local copy even if cloud list is empty", async () => {
  const result = await collectMissingCloudProjects([local(idA)], [], async()=>{throw Error("should not call");});
  assert.deepEqual(result.incoming, []);
  assert.equal(result.copied, 0);
});


test("cloud download preserves cards-only drafts, pictures and manually resized text", async () => {
  const draft = {
    topic: "Карусель", source: "", compositionMode: "cards", slides: [
      {
        id: "s1", order: 1, role: "cover", eyebrow: "РЕЗУЛЬТАТЫ",
        title: "Были ли вы за границей?", body: "История опроса",
        image: "data:image/png;base64,AAAA", imageMode: "illustration",
        imageScale: 1.05, imageX: .2, imageY: .3,
        textBlocks: { title: {x:.11,y:.28,width:.75,fontScale:2.3} }
      },
      {id:"s2",order:2,role:"closing",eyebrow:"ФИНАЛ",
       title:"Что попробуете первым?",body:"Сохраните пост"}
    ],
    ideaSlides: [
      {id:"s1",order:1,role:"cover",eyebrow:"РЕЗУЛЬТАТЫ",title:"Были ли вы за границей?",body:"История опроса"},
      {id:"s2",order:2,role:"closing",eyebrow:"ФИНАЛ",title:"Что попробуете первым?",body:"Сохраните пост"}
    ]
  };
  const result = await collectMissingCloudProjects([], [remote(idA)],
    async id => ({...remote(id), draft}));
  assert.equal(result.copied,1);
  const imported = result.incoming[0].draft;
  assert.equal(imported.compositionMode,"cards");
  assert.equal(imported.slides[0].imageScale,1.05);
  assert.equal(imported.slides[0].textBlocks.title.fontScale,2.3);
  assert.equal(imported.ideaSlides[0].id,"s1");
  assert.equal(imported.slides[0].image,"data:image/png;base64,AAAA");
});

test("selective cloud restore downloads only the chosen project", async () => {
  const fetched = [];
  const library = [remote(idA), remote(idB), remote(idC)];
  const selected = library.filter(entry => entry.id === idC);
  const result = await collectMissingCloudProjects([local(idA)], selected, async id => {
    fetched.push(id);
    return {...remote(id), draft:local(id).draft};
  });
  assert.deepEqual(fetched, [idC], "unselected cloud projects must not be downloaded");
  assert.deepEqual(result.incoming.map(project => project.id), [idC]);
  assert.equal(result.incoming[0].draft.topic, idC);
});

test("restoring an existing ID never replaces the browser project", async () => {
  const existing = local(idB);
  existing.draft.topic = "Locally edited";
  let requested = false;
  const result = await collectMissingCloudProjects([existing], [remote(idB)], async () => {
    requested = true;
    return {...remote(idB), draft:{topic:"Older cloud version"}};
  });
  assert.equal(result.incoming.length, 0);
  assert.equal(result.skipped, 1);
  assert.equal(requested, false, "do not fetch or overwrite matching local ID");
  assert.equal(existing.draft.topic, "Locally edited");
});

test("selective restore respects the local 40-project limit", async () => {
  const full = Array.from({length:40}, (_,i) => local("existing-" + i));
  let requested = false;
  const result = await collectMissingCloudProjects(full, [remote(idC)], async () => {
    requested = true;
    return {...remote(idC), draft:local(idC).draft};
  });
  assert.equal(result.copied, 0);
  assert.equal(result.skipped, 1);
  assert.equal(requested, false);
});

test("restore rejects malformed drafts rather than silently creating empty carousels", async () => {
  const slide = {id:"slide-1", role:"cover", title:"Headline", body:"Text", eyebrow:"Label"};
  const invalid = [
    [],
    {topic:"Unfinished response"},
    {topic:"Cards", compositionMode:"cards", slides:[]},
    {topic:"Broken slide", slides:[{id:"s1", title:"Title", body:"Body"}]},
    {topic:"Duplicated slides", slides:[slide, {...slide}]},
    {topic:"Broken ideas", slides:[], ideaSlides:[{id:"x", title:"Card", body:"Body"}]}
  ];
  for (const draft of invalid) {
    await assert.rejects(
      collectMissingCloudProjects([], [remote(idA)],
        async id => ({...remote(id), draft})),
      /некорректный проект/,
      "corrupted cloud data must be rejected before browser persistence"
    );
  }
});

test("legacy outline clouds without ideaSlides can still be restored", async () => {
  const oldDraft = {
    topic:"Older version", source:"Legacy text", slides: [
      {id:"cover", role:"cover", eyebrow:"Intro", title:"Old carousel", body:"Old body"}
    ]
  };
  const result = await collectMissingCloudProjects([], [remote(idB)],
    async id => ({...remote(id), draft:oldDraft}));
  assert.equal(result.copied, 1);
  assert.equal(result.incoming[0].draft.topic, "Older version");
  assert.equal(result.incoming[0].draft.slides[0].title, "Old carousel");
});
