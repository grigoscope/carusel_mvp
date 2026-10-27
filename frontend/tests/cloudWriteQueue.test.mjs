import test from "node:test";
import assert from "node:assert/strict";
import { CloudWriteQueue } from "../.tmp-tests/cloudWriteQueue.js";

const A = "a".repeat(64), B = "b".repeat(64), C = "c".repeat(64);

test("autosave uses latest revision and sends newest edit after in-flight save", async () => {
  const calls = [];
  let release;
  const queue = new CloudWriteQueue(async (id, draft, revision) => {
    calls.push({id, draft, revision});
    if (calls.length === 1) await new Promise(resolve => { release = resolve; });
    return {revision: calls.length === 1 ? B : C};
  }, () => {}, 99999);
  queue.register("project", A);
  queue.enqueue("project", {topic:"first"});
  const first = queue.flush();
  queue.enqueue("project", {topic:"second"});
  release();
  await first;
  assert.deepEqual(calls.map(call => call.draft.topic), ["first", "second"]);
  assert.deepEqual(calls.map(call => call.revision), [A, B]);
  assert.equal(queue.revision("project"), C);
  assert.equal(queue.hasUnsaved(), false);
});

test("server conflict keeps unsaved draft, never overwrites with an unconditional retry", async () => {
  const calls = [];
  const statuses = [];
  const queue = new CloudWriteQueue(async (id, draft, revision) => {
    calls.push({id, draft, revision});
    throw new Error("412: concurrent change");
  }, (status) => statuses.push(status), 99999);
  queue.register("project", A);
  queue.enqueue("project", {topic:"unpublished text"});
  await assert.rejects(queue.flush(), /412/);
  assert.equal(queue.hasUnsaved(), true);
  assert.equal(queue.revision("project"), A);
  assert.ok(statuses.includes("error"));
  await assert.rejects(queue.flush(), /412/);
  assert.deepEqual(calls.map(call => call.revision), [A, A]);
});

test("failed transient save can succeed on retry without losing text", async () => {
  let attempt = 0;
  const queue = new CloudWriteQueue(async () => {
    if (++attempt === 1) throw new Error("offline");
    return {revision:B};
  }, () => {}, 99999);
  queue.register("project", A);
  queue.enqueue("project", {topic:"important"});
  await assert.rejects(queue.flush(), /offline/);
  await queue.flush();
  assert.equal(attempt, 2);
  assert.equal(queue.revision("project"), B);
  assert.equal(queue.hasUnsaved(), false);
});

test("cloud-only workspace never writes editor changes to browser project storage", async () => {
  const {readFileSync} = await import("node:fs");
  const app = readFileSync("src/App.tsx", "utf8");
  assert.doesNotMatch(app, /persistProjects\s*\(/);
  assert.doesNotMatch(app, /localStorage\.(?:setItem|clear)\s*\(/);
  assert.match(app, /useState<LocalProject\[\]>\(\[\]\)/);
  assert.match(app, /setLegacyProjects/);
  assert.match(app, /await storeCloudProject\(/);
  assert.match(app, /cloudQueue\.enqueue\(/);
});
