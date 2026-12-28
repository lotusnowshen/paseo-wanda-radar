import type { Item } from "../shared/radar";
import type { Conclusion } from "../shared/unified";
import type { Live } from "./live";

type Ref = { id: string; workspaceId?: string; hostId?: string; requiresAttention?: boolean;
  attentionReason?: string | null; status?: string };
export type Phase = { workspaceId: string; serverId: string; agentId: string; live: Live };

export function match(row: Item, agents: readonly Ref[]) {
  if (row.serverId && row.agentId) return row.agentId;
  const hits = agents.filter(a => (!row.serverId || !a.hostId || a.hostId === row.serverId) &&
    (!row.workspaceId || !a.workspaceId || a.workspaceId === row.workspaceId) &&
    (row.agentId ? a.id.startsWith(row.agentId) : !!row.workspaceId && row.workspaceId === a.workspaceId));
  return hits.length === 1 ? hits[0].id : undefined;
}

export function flagged(a: Ref) {
  return a.status === "error" || (a.requiresAttention === true &&
    (a.attentionReason === "permission" || a.attentionReason === "error"));
}

export function project(items: Item[], agents: readonly Ref[], attention: readonly Ref[], errors: readonly Ref[],
  phases: Phase[] = [], workspaces: Record<string, Conclusion> = {}, now = Date.now()) {
  const flags = new Set([...attention, ...errors].filter(flagged).map(a => a.id));
  const managed = new Set<string>();
  const overlay = new Map(phases.map(p => [p.workspaceId, p]));
  const machine: Item[] = [];
  for (const { workspaceId, serverId, agentId, live } of overlay.values()) {
    if (live !== "running" && live !== "background") continue;
    const row = workspaces[workspaceId];
    machine.push({ section: "running", kind: live, serverId, agentId, workspaceId, hostLabel: row?.hostLabel,
      due: false, warning: false, title: row?.name ?? workspaceId, summary: "" });
  }
  const rows = [...machine, ...items.filter(item => {
    const phase = overlay.get(item.workspaceId ?? "");
    if (phase && (!item.serverId || item.serverId === phase.serverId) &&
      !(item.section === "radar" && !item.due)) return false;
    return item.section !== "done" || item.whenMs === undefined ||
      (item.whenMs <= now && item.whenMs > now - 86400000);
  })].map(item => {
    const target = match(item, agents);
    if (target && item.section !== "radar") managed.add(target);
    return { ...item, target, alert: !!target && flags.has(target) };
  });
  const urgent = rows.filter(i => i.section === "handed" || i.due);
  const seen = new Set<string>();
  const done = rows.filter(i => i.section === "done")
    .sort((a,b) => (b.whenMs ?? 0) - (a.whenMs ?? 0))
    .filter(row => {
      if (!row.workspaceId) return true;
      if (seen.has(row.workspaceId)) return false;
      seen.add(row.workspaceId);
      return true;
    });
  return {
    urgent: urgent.sort((a,b) => Number(b.due) - Number(a.due)),
    running: rows.filter(i => i.section === "running" && !i.due),
    far: rows.filter(i => i.section === "radar" && !i.due),
    done,
    extra: [...flags].filter(id => !managed.has(id)).length,
  };
}
export type Row = ReturnType<typeof project>["urgent"][number];

export function destination(row: Row, workspaces: readonly Ref[]) {
  if (row.target) return "agent/" + encodeURIComponent(row.target);
  const id = row.workspaceId;
  return id && (row.serverId || workspaces.some(w => w.id === id)) ? "workspace/" + encodeURIComponent(id) : null;
}

export function url(row: Row, workspaces: readonly Ref[], local: string) {
  const path = destination(row, workspaces);
  return path ? "paseo://h/" + encodeURIComponent(row.serverId ?? local) + "/" + path : null;
}

export function marker(row: Row) {
  if (row.due) return "⏰ ";
  if (row.kind === "block") return "⚠️ ";
  if (row.kind === "background") return "🟢 运行中 · 后台子任务 · ";
  if (row.kind === "running") return "🟢 运行中 · ";
  if (row.section === "running") return "🔵 等回执 · ";
  return row.alert ? "⚡ " : "";
}

export function displayTime(row: Item, now = new Date()) {
  if (row.section === "done" && row.whenMs) {
    const t = new Date(row.whenMs);
    return String(t.getMonth()+1).padStart(2,"0")+"-"+String(t.getDate()).padStart(2,"0")+" "+t.toTimeString().slice(0,5);
  }
  if (!row.due || !row.time) return row.time;
  const [date, clock] = row.time.split(" ");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return row.time;
  const today = new Date(date + "T00:00").toDateString() === now.toDateString();
  return today ? clock ?? "今天" : [date.slice(5), clock].filter(Boolean).join(" ");
}

// Legacy Markdown only. Never infer live work from the Running / Waiting heading.
export function badge(items: Item[], _flagged: readonly Ref[]) {
  const row = items.find(i => i.due) ?? items.find(i => i.section === "handed") ??
    items.find(i => i.section === "running") ?? items.find(i => i.section === "done");
  if (!row) return null;
  if (row.section === "done") return { label: "已完成", tone: "success" as const };
  const block = !row.due && (row.kind === "block" || /^⚠/.test(row.title) || /^待处理\s*·/.test(row.summary));
  const wait = !row.due && row.section === "running";
  const prefix = block ? "有异常" : wait ? "等回执" : "待拍板";
  const detail = (row.summary || row.title).replace(/^(?:(?:待拍板|待用户拍板|待处理|等待|等回执|有异常)[，、·\s]*)+/,"").replace(/[。！？]+$/,"");
  const label = Array.from(detail ? prefix+" · "+detail : prefix);
  return { label: label.length > 24 ? label.slice(0,24).join("")+"…" : label.join(""),
    tone: block ? "warning" as const : wait ? "info" as const : "danger" as const };
}
