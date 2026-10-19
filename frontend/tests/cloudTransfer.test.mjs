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
