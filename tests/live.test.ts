import test from "node:test";
import assert from "node:assert/strict";
import { combine, state, type Live } from "../client/live";

const a: Live = { id: "12345678-abc", workspaceId: "wks_a", title: "检查", status: "运行中" };
const note = { section: "running" as const, title: "检查", summary: "进度", due: false, warning: false, agentId: "12345678" };

test("native states remain available without Wanda", () => {
  const statuses: Live["status"][] = ["异常", "等待授权", "等待输入", "运行中", "空闲", "已关闭", "本轮已完成"];
  const v = combine([], statuses.map((status, i) => ({ ...a, id: String(i), status })));
  assert.deepEqual([v.urgent.length, v.running.length, v.done.length], [3, 1, 3]);
  assert.deepEqual(v.done.map(i => i.summary), statuses.slice(4));
});

test("finished attention is different from permission", () => {
  const session = { ...a, status: "idle" as const, requiresAttention: true, backgroundWork: { count: 0 } };
  assert.equal(state({ ...session, attentionReason: "permission" }), "等待授权");
  assert.equal(state({ ...session, attentionReason: "finished" }), "本轮已完成");
});

test("one live row with Wanda progress, independent deadline and direct navigation", () => {
  const v = combine([note, { ...note, section: "radar", due: true, time: "2026-12-24" }], [a]);
  assert.equal(v.running.length, 1);
  assert.equal(v.running[0].summary, "运行中 · 进度");
  assert.equal(v.running[0].target, a.id);
  assert.equal(v.urgent[0].time, "2026-12-24");
});
