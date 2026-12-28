import { test } from "node:test";
import assert from "node:assert/strict";
import { items, readRadar } from "../server/wanda";
import { marker, url, badge, destination, displayTime, match, project } from "../client/model";
import { refresh, watch, type Item } from "../shared/radar";

const now = new Date(2026, 11, 23, 12, 59).getTime();
const running = "## Running / Waiting\n- **PR #42 03:35 自动复审**：Heartbeat `1111aaaa`，到点唤醒 `2222bbbb`";
const text = [
  "# Now", "- ignored", running, "## Handed Off to Alex",
  "- **测试报告**：`wks_abc123`（`3333cccc` · 只读），待审阅。",
  "- **挂起线**：文档（`wks_a` · `4444dddd`）、报告（`wks_b` · `5555eeee`）。",
  "## Just Completed (2026-12-22)", "- **已上线**：总控 `6666ffff`（`wks_x`）",
].join("\n");
const radar = "- `project` time-sensitive follow-up (2026-12-22 · until 2026-12-24): 20261222 优惠码倒计时至北京时间 `2026-12-24 12:59`，到期前复查。";
function json(topic: string, content = topic === "now" ? text : radar) {
  return JSON.stringify({ kind: "ok", text: content, bytes: Buffer.byteLength(content), limit: 16384,
    percent: 3, truncated: false, exists: true, version: "a".repeat(64), topic });
}
const rows = items(text, "now", now);
const [run, hand, , , done] = rows;
const live = { id: "2222bbbb-abcd" };
const extra = { id: "87654321-abcd" };

test("Wanda JSON envelopes and both wire contracts", async () => {
  const { snapshot } = await readRadar(async t => json(t), now);
  assert.deepEqual(snapshot.unavailable, []);
  assert.equal(snapshot.items.length, 6);
  assert.ok(watch.event.safeParse(snapshot).success);
  assert.ok(refresh.output.safeParse(snapshot).success);
  assert.equal(snapshot.items.at(-1)?.time, "2026-12-24 12:59");
  assert.equal(snapshot.items.at(-1)?.agentId, undefined);
  assert.equal(refresh.input.safeParse({ topic: "other" }).success, false);
});
test("heartbeat is not the agent and PR/time survive", () => {
  assert.deepEqual([run.agentId, run.pr, run.time], ["2222bbbb", "PR #42", "03:35"]);
  assert.deepEqual([hand.title, hand.summary, hand.workspaceId, hand.agentId],
    ["测试报告", "待审阅。", "wks_abc123", "3333cccc"]);
});
test("multiple workspace pairs and dated completed heading", () => {
  assert.deepEqual(rows.slice(2).map(r => [r.title, r.workspaceId, r.section]),
    [["文档", "wks_a", "handed"], ["报告", "wks_b", "handed"], ["已上线", "wks_x", "done"]]);
});
test("inclusive 24h, expired, day end and later dates", () => {
  const due = (date: string) => items("- reminder (until " + date + ")", "assistant-radar", now)[0].due;
  assert.equal(due("2026-12-24 12:59"), true);
  assert.equal(due("2026-12-24 13:00"), false);
  assert.equal(due("2026-12-20"), true);
  assert.equal(due("2026-12-23"), true);
  assert.equal(due("2026-12-24"), false);
});
test("same versions deduplicate until deadline crosses threshold", async () => {
  const read = async (t: string) => json(t);
  const first = await readRadar(read, now - 1);
  assert.equal(first.key, (await readRadar(read, now - 1000)).key);
  assert.notEqual(first.key, (await readRadar(read, now)).key);
  assert.notEqual(first.key, (await readRadar(async t => json(t).replace("a".repeat(64), "b".repeat(64)), now - 1)).key);
});
test("CLI rejection, missing, truncated, malformed or wrong topic degrade independently", async () => {
  for (const invalid of ["{", json("now"), json("assistant-radar").replace('"exists":true', '"exists":false'),
    json("assistant-radar").replace('"truncated":false', '"truncated":true'), ""]) {
    const { snapshot } = await readRadar(async t => {
      if (t === "now") return json(t);
      if (!invalid) throw Error("ENOENT");
      return invalid;
    }, now);
    assert.deepEqual(snapshot.unavailable, ["assistant-radar"]);
    assert.deepEqual(snapshot.items, rows);
  }
  assert.deepEqual((await readRadar(async () => "bad")).snapshot.items, []);
});
test("no pointer, stale or ambiguous prefixes do not resolve", () => {
  assert.equal(match(hand, [live]), undefined);
  assert.equal(match(run, [live, { id: "2222bbbb-other" }]), undefined);
  assert.equal(match(run, [live]), live.id);
  assert.equal(match(items(radar, "assistant-radar", now)[0], [live]), undefined);
});
test("finished never promotes or counts, permission and real errors do", () => {
  const finished = {...live, requiresAttention:true, attentionReason:"finished"};
  const view = project(rows,[finished],[finished,{...extra,requiresAttention:true,attentionReason:"finished"}],[]);
  assert.equal(view.extra,0);
  assert.equal(view.running.length,1);
  assert.equal(view.running[0].alert,false);
  assert.equal(marker(view.running[0]),"🔵 等回执 · ");
  const real = {...live,requiresAttention:true,attentionReason:"permission"};
  const flagged = project(rows,[live],[real],[{...extra,status:"error"}]);
  assert.equal(flagged.extra,1);
  assert.ok(flagged.running[0].alert);
});
test("distant radar stays collapsed separately and due comes first", () => {
  const list = items(radar + "\n- Personal study", "assistant-radar", now);
  const view = project([...rows, ...list], [], [], []);
  assert.ok(view.urgent[0].due);
  assert.equal(view.far.length, 1);
  assert.equal(view.running.length, 1);
});
test("legacy badge does not infer execution from text or promote unread", () => {
  assert.equal(badge([done],[])?.tone,"success");
  assert.equal(badge([],[]),null);
  assert.equal(badge([run],[])?.tone,"info");
  assert.equal(badge([run,hand],[live])?.tone,"danger");
  assert.equal(badge([{...hand,kind:"block"}],[])?.tone,"warning");
  assert.equal(badge([{...hand,due:true}],[])?.tone,"danger");
  const label=badge([{...hand,summary:"报告📌".repeat(12)}],[])!.label;
  assert.equal(Array.from(label).length,25);
  assert.ok(label.endsWith("…"));
});
test("workspace-only entry resolves only an unambiguous session", () => {
  const item = { ...run, workspaceId: "wks_1", agentId: undefined };
  const ref = { ...live, workspaceId: "wks_1" };
  assert.equal(project([item], [ref], [ref], []).running.length, 1);
  assert.equal(match(item, [ref, { ...extra, workspaceId: "wks_1" }]), undefined);
});
test("transient CLI failure retries once and reads are serialized", async () => {
  const calls: string[] = [];
  const result = await readRadar(async t => {
    calls.push(t);
    if (calls.length === 1) throw Error("busy");
    return json(t);
  }, now);
  assert.deepEqual(calls, ["now", "now", "assistant-radar"]);
  assert.deepEqual(result.snapshot.unavailable, []);
});

test("progress strips machine references before clipping and preserves navigation", () => {
  const path = "docs/rfcs/" + "long-name-".repeat(15) + ".md";
  const [row] = items("## Handed Off to Alex\n- **示例 RFC12**：正式 RFC 已生成 " +
    path + "（503 行，未提交），待审阅（wks_abc123 · 3333cccc · provider/model）。", "now", now);
  assert.equal(row.summary, "正式 RFC 已生成（503 行，未提交），待审阅。");
  assert.match(badge([row], [])!.label, /^待拍板 · 正式 RFC 已生成/);
  assert.equal(row.workspaceId, "wks_abc123");
  assert.equal(match(row, [{ id: "3333cccc-test" }]), "3333cccc-test");
});
test("badge and subtitle omit references and title", () => {
  const [row] = items("## Handed Off to Alex\n- **工作区标题**：报告完成，见 plan.md，等反馈（见 report.md）。", "now", now);
  assert.equal(row.summary, "报告完成，等反馈。");
  assert.equal(badge([row], [])?.label, "待拍板 · 报告完成，等反馈");
  const [other] = items("## Running / Waiting\n- **标题**：源码 sample-repo/project，测试通过（wks_zzz · 1234abcd）。", "now", now);
  assert.equal(other.summary, "测试通过。");
  assert.equal(badge([other], [])?.label, "等回执 · 测试通过");
});
test("only leading boilerplate may be stripped", () => {
  assert.equal(badge([{...hand,summary:"待用户拍板 · 项目待拍板的范围"}],[])?.label,"待拍板 · 项目待拍板的范围");
});
test("local date controls compact deadline stamps across midnight and year end", () => {
  const [row] = items(radar, "assistant-radar", now);
  assert.equal(displayTime(row, new Date(2026, 11, 24, 0, 1)), "12:59");
  assert.equal(displayTime(row, new Date(now)), "12-24 12:59");
  assert.equal(displayTime(row, new Date(2027, 0, 1)), "12-24 12:59");
  assert.equal(displayTime({ ...row, time: "2026-12-24" }, new Date(2026, 11, 24)), "今天");
  assert.equal(displayTime(run), "03:35");
});

test("live overlay replaces stale cards and picks a cross-host URL", () => {
  const row = {...done,serverId:"a/b",agentId:"long-id"};
  const overlay = project([row],[],[],[],[{serverId:"a/b",workspaceId:row.workspaceId!,agentId:"child:id",live:"background"}]);
  assert.equal(overlay.done.length,0);
  assert.equal(overlay.running.length,1);
  assert.match(marker(overlay.running[0]),/后台子任务/);
  assert.equal(url(overlay.running[0],[],"local"),"paseo://h/a%2Fb/agent/child%3Aid");
  const linked=project([row],[],[],[]).done[0];
  assert.equal(url(linked,[],"local"),"paseo://h/a%2Fb/agent/long-id");
  assert.equal(url({...linked,target:undefined},[],"local"),"paseo://h/a%2Fb/workspace/wks_x");
});
test("cards prefer a matched agent, fall back to a known workspace and disable stale links", () => {
  const workspace = { id: "wks_x" };
  const finished = { id: "6666ffff-full" };
  const linked = project([done], [finished], [], []).done[0];
  assert.equal(destination(linked, [workspace]), "agent/6666ffff-full");
  const unlinked = project([done], [], [], []).done[0];
  assert.equal(destination(unlinked, [workspace]), "workspace/wks_x");
  assert.equal(destination(unlinked, []), null);
  const schedule = project(items(radar, "assistant-radar", now), [], [], []).urgent[0];
  assert.equal(destination(schedule, [workspace]), null);
});

test("English and Chinese sections support arbitrary handoff names and stop at other headings", () => {
  for (const [section, labels] of Object.entries({
    running: ["Running", "Running / Waiting", "in progress", "进行中"],
    handed: ["Handed Off", "HANDED OFF to Taylor", "Waiting on Sam", "待我拍板", "待处理"],
    done: ["Just Completed", "Completed", "done", "最近完成"],
  })) for (const label of labels) {
    const list = items("## " + label + "\n- **Task**: progress\n## Notes\n- ignored", "now", now);
    assert.deepEqual(list.map(r => r.section), [section], label);
  }
});
test("generic cleanup keeps progress and removes arbitrary paths without changing meaning", () => {
  const [row] = items("## 进行中\n- **测试**：尚未完成，见 docs/build/notes.md，需复核（wks_demo · 1234abcd）。", "now", now);
  assert.equal(row.summary, "尚未完成，需复核。");
  assert.equal(row.workspaceId, "wks_demo");
});
test("progress counts survive removal of metadata", () => {
  const [row] = items("## Running\n- **Tests**: 已通过（12/12）（wks_sample · 1234abcd）。", "now", now);
  assert.equal(row.summary, "已通过（12/12）。");
});

test("recent deliveries are unique, within the rolling window and in business order",()=>{
  const list=[{...done,whenMs:now-90},{...done,whenMs:now-50},{...done,workspaceId:"second",whenMs:now-10},
    {...done,workspaceId:"old",whenMs:now-86400000}];
  assert.deepEqual(project(list,[],[],[],[],{},now).done.map(r=>r.whenMs),[now-10,now-50]);
});
test("structured generation wins over both Markdown and stale legacy watermarks",async()=>{
  const sample={generation:"g",publishedAtMs:now,workspaces:{},items:[{...hand,kind:"hand",
    serverId:"other",hostLabel:"对端",agentId:"full-id",whenMs:now}]};
  const data=await readRadar(async()=>{throw Error("legacy");},now,async()=>"{}",async()=>JSON.stringify(sample));
  assert.equal(data.key,"g");
  assert.equal(watch.event.parse(data.snapshot).items[0].agentId,"full-id");
  assert.deepEqual(data.snapshot.unavailable,[]);
});
test("a historical reference before a valid tail cannot split a row",()=>{
  const entries=items("## Just Completed\n- **交付**：wks_old、替换（wks_new · 1234abcd）","now",now);
  assert.equal(entries.length,1);
  assert.equal(entries[0].workspaceId,"wks_new");
});
