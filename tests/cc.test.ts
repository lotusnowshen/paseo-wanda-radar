import assert from "node:assert/strict";
import { test } from "node:test";
import { assistantName, assistantQuery } from "../client/cc";

const names = new Map([["a", "My Desk"], ["b", "CC"], ["c", "Editor"]]);
const early = "2026-01-01T00:00:00Z", late = "2026-01-03T00:00:00Z";
const main = { id: "1", workspaceId: "a", provider: "wanda", labels: {}, parentAgentId: null,
  updatedAt: early, lastActivityAt: early, background: false };
const fallback = { ...main, id: "2", workspaceId: "b", provider: "other", updatedAt: late };
type Candidate = Parameters<ReturnType<typeof assistantQuery>["where"]>[0];

function resolve(agents: Candidate[], preference = "") {
  const query = assistantQuery(names, preference);
  return agents.filter(query.where).sort(query.orderBy)[0] ?? null;
}

test("Wanda provider wins over a newer named fallback, including compound provider IDs", () => {
  for (const provider of ["wanda", "Wanda/model", "local-wanda"]) {
    const agent = { ...main, provider };
    assert.equal(resolve([fallback, agent], "  "), agent);
  }
});
test("explicit workspace overrides provider and fails closed on a typo", () => {
  const editor = { ...fallback, workspaceId: "c" };
  assert.equal(resolve([main, editor], " editor "), editor);
  assert.equal(resolve([main, fallback], "Nonexistent"), null);
});
test("fallback names are exact, case-insensitive and require a visible workspace", () => {
  for (const name of ["CC", "assistant", "WANDA", "Assistant tools"]) {
    const query = assistantQuery(new Map([["b", name]]));
    assert.equal(query.where(fallback), name !== "Assistant tools");
  }
  assert.equal(resolve([{ ...main, workspaceId: "missing" }]), null);
  assert.equal(resolve([]), null);
});
test("exclude children, archived sessions and helpers even with explicit settings", () => {
  for (const agent of [{ ...main, labels: { "paseo.parent-agent-id": "parent" } },
    { ...main, parentAgentId: "parent" }, { ...main, archivedAt: late }, { ...main, background: true }]) {
    assert.equal(resolve([agent, fallback]), fallback);
    assert.equal(resolve([agent], "My Desk"), null);
  }
});
test("latest update or activity breaks ties", () => {
  for (const agent of [{ ...main, lastActivityAt: late }, { ...main, updatedAt: late }])
    assert.equal(resolve([main, agent]), agent);
});
test("assistant label preserves workspace spelling and provides a neutral empty state", () => {
  assert.equal(assistantName(names.get(resolve([main])!.workspaceId)), "My Desk");
  assert.equal(assistantName(names.get(resolve([fallback])!.workspaceId)), "CC");
  assert.equal(assistantName(null), "主助理");
  assert.equal(assistantName(" "), "主助理");
});

import { selectDesk } from "../client/cc";
test("unique remote secretary beats generic provider and cannot collide by workspace ID", () => {
  for (const title of ["📬 助理秘书总台", "助理秘书总台"]) {
    const map = new Map([["here/a", "Editor"], ["there/a", title]]);
    const remote = { ...main, hostId: "there", provider: "antigravity/model" };
    const local = { ...main, hostId: "here" };
    assert.equal(assistantQuery(map).rank(remote), 3);
    assert.equal(assistantQuery(map, title).where(local), false);
    assert.equal(assistantQuery(map, title).where(remote), true);
    assert.equal(selectDesk([remote], "here", true), remote);
    assert.equal(selectDesk([remote, local], "here", true), undefined);
    assert.equal(selectDesk([remote, local], "here", false), local);
  }
});

test("role survives rename and outranks stale settings and title matches", () => {
  const renamed = { ...fallback, labels: { "wanda.role": "secretary" }, hostId: "remote" };
  assert.equal(assistantQuery(names).rank(renamed), 4);
  assert.equal(resolve([main, renamed], "My Desk"), renamed);
  assert.equal(resolve([{ ...renamed, background: true }]), null);
});

test("six simultaneous desks select the named secretary or heshen across hosts", () => {
  const desks = ["a","b","c","d","heshen","f"].map(id => ({
    ...main, id, workspaceId: id, hostId: id === "heshen" ? "remote" : "local",
    labels: { "wanda.role": "secretary", "wanda.secretary": id },
  }));
  const map = new Map(desks.map(a => [a.hostId + "/" + a.id, "Desk " + a.id]));
  for (const [preference, expected] of [["", "heshen"], ["stale", "heshen"], ["Desk c", "c"]]) {
    const query = assistantQuery(map, preference);
    const sorted = desks.filter(query.where).sort(query.orderBy);
    assert.equal(selectDesk(sorted.filter(a => query.rank(a) === query.rank(sorted[0]!)), "local", true)?.id, expected);
  }
});
