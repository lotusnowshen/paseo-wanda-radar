import { needsPoll, pollIntervalMs } from "../index.server";
import assert from "node:assert/strict";
import { test } from "node:test";
import { liveGroup, membership, priority } from "../client/live";
import { readRadar, workspaceTimes } from "../server/wanda";
import { watch } from "../shared/radar";

type Agent = Parameters<ReturnType<typeof liveGroup>>[0];
const time = Date.parse("2026-12-26T15:40:21.267Z");
const root: Agent = {
  id: "main", provider: "test", workspaceId: "wks_test", parentAgentId: null, labels: {},
  status: "idle", background: false, requiresAttention: false, attentionReason: null,
  updatedAt: new Date(time).toISOString(),
};
const child = { ...root, id: "child", labels: { "paseo.parent-agent-id": root.id } };
function live(agents: Agent[], synced = time) {
  const query = membership(root.workspaceId);
  const visible = agents.filter(query.where);
  const members = visible.map(a => ({ key: query.groupBy(a), items: [a] }));
  const flags = visible.map(liveGroup(members, synced));
  return priority.find(key => flags.includes(key));
}

test("errors and permissions override running, background and stale summary", () => {
  const main = { ...root, status: "running" as const };
  const ask = { ...child, requiresAttention: true, attentionReason: "permission" as const };
  assert.equal(live([main, ask, { ...child, status: "error" }], 0), "error");
  assert.equal(live([main, ask, { ...ask, attentionReason: "error" }], 0), "error");
  assert.equal(live([main, ask], 0), "permission");
  assert.equal(live([main, { ...child, status: "initializing" }], 0), "running");
  assert.equal(live([{ ...root, status: "initializing" }]), "running");
  assert.equal(live([root, { ...child, status: "running" }], 0), "background");
  assert.equal(live([root, { ...root, parentAgentId: "main", id: "x", status: "running" }]), "background");
});

test("heartbeat-only and unread completion leave the label alone", () => {
  for (const backgroundWork of [{ count: 1, runningCount: 0, heartbeatCount: 1 }, { count: 1, heartbeatCount: 1 }, { count: 0 }]) {
    assert.equal(live([{ ...root, status: "closed", backgroundWork, requiresAttention: true, attentionReason: "finished" }]), undefined);
  }
  for (const backgroundWork of [{ count: 1 }, { count: 2, heartbeatCount: 1 }, { count: 2, runningCount: 1 }]) {
    assert.equal(live([{ ...root, backgroundWork }]), "background");
  }
});

test("sync checks every member against the committed watermark", () => {
  const later = new Date(time + 5000).toISOString();
  assert.equal(live([root], time - 1000), "syncing");
  assert.equal(live([root], time - 1001), "syncing");
  assert.equal(live([root, { ...root, id: "second", updatedAt: later }]), "syncing");
  assert.equal(live([root, { ...child, updatedAt: later }]), "syncing");
  assert.equal(live([{ ...child, updatedAt: later }]), "syncing");
  assert.equal(live([{ ...root, provider: "wanda/test" }], 0), undefined);
  assert.equal(live([root, { ...child, status: "error", background: true },
    { ...child, status: "running", archivedAt: later }, { ...child, workspaceId: "wks_other", status: "running" }]), undefined);
});

test("changing only workspaceSynced wakes subscribers, file absence fails closed", async () => {
  const read = async (topic: string) => JSON.stringify({ topic, version: "same", kind: "ok",
    exists: true, text: "## Handed Off\n- **方案**：待拍板（wks_test · 1234abcd）", truncated: false });
  const missing = await readRadar(read, time, async () => { throw Error("missing"); });
  const synced = await readRadar(read, time, async () => JSON.stringify({ wks_test: time }));
  assert.deepEqual(missing.snapshot.workspaceSynced, {});
  assert.deepEqual(await workspaceTimes(async () => "bad"), {});
  assert.notEqual(missing.key, synced.key);
  assert.equal(watch.event.parse(synced.snapshot).workspaceSynced?.wks_test, time);
  assert.ok(watch.event.safeParse({ ...synced.snapshot, workspaceSynced: undefined }).success);
});

test("an unseen workspace syncs only after the first frame, including new children", () => {
  assert.equal(liveGroup([], undefined, undefined, false)(root), "quiet");
  assert.equal(liveGroup([], undefined, undefined, true)(root), "syncing");
  assert.equal(liveGroup([], undefined, undefined, true)({ ...root, provider: "wanda" }), "quiet");
  assert.equal(liveGroup([], Number.MAX_SAFE_INTEGER, { main: Number.MAX_SAFE_INTEGER }, true)(child), "syncing");
  assert.equal(liveGroup([], undefined, undefined, true)({ ...root, status: "running" }), "running");
});

test("the three-second check follows generation even with identical agent watermarks", async () => {
  const latest = { key: "g1", snapshot: { generation: "g1", synced: time,
    workspaceSynced: { main: time }, items: [], unavailable: [] } };
  const same = async () => JSON.stringify({ generation: "g1" });
  const next = async () => JSON.stringify({ generation: "g2" });
  const unused = async () => { throw Error("unexpected legacy read"); };
  assert.equal(pollIntervalMs, 3000);
  assert.equal(await needsPoll(latest, same, unused, time + pollIntervalMs), false);
  assert.equal(await needsPoll(latest, next, unused, time + pollIntervalMs), true);
  const legacy = { ...latest, snapshot: { ...latest.snapshot, generation: undefined } };
  assert.equal(await needsPoll(legacy, next, unused, time + pollIntervalMs), true);
  assert.equal(await needsPoll(legacy, unused, async () => ({ main: time }), time + pollIntervalMs), false);
  assert.equal(await needsPoll(legacy, unused, async () => ({ main: time + 1 }), time + pollIntervalMs), true);
});
