import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import type { Item } from "../shared/radar";
import { match, project } from "./model";

type Session = Pick<PluginAgentSnapshot, "id" | "workspaceId" | "status" | "title" |
  "requiresAttention" | "attentionReason" | "backgroundWork">;

export function state(a: Session) {
  if (a.status === "error" || a.requiresAttention && a.attentionReason === "error") return "异常";
  if (a.requiresAttention && a.attentionReason === "permission") return "等待授权";
  if (a.status === "running") return "运行中";
  if (a.status === "initializing") return "启动中";
  if (a.backgroundWork.count) return "后台运行";
  if (a.requiresAttention) return a.attentionReason === "finished" ? "本轮已完成" : "等待输入";
  return a.status === "closed" ? "已关闭" : "空闲";
}

export type Live = Pick<Session, "id" | "workspaceId" | "title"> & { status: ReturnType<typeof state> };

export function combine(items: Item[], agents: Live[]) {
  const linked = new Map<string, Item[]>();
  const memory = items.filter(item => {
    const id = match(item, agents);
    if (!id || item.section === "radar") return true;
    linked.set(id, [...linked.get(id) ?? [], item]);
    return false;
  });
  const rows = agents.map((a): Item => {
    const notes = linked.get(a.id) ?? [];
    const handed = notes.find(i => i.section === "handed");
    const note = handed ?? notes.find(i => i.section === "running") ?? notes[0];
    const urgent = ["异常", "等待授权", "等待输入"].includes(a.status);
    const active = ["运行中", "启动中", "后台运行"].includes(a.status);
    const status = handed && !urgent ? "待拍板 · " + a.status : a.status;
    const title = a.title?.trim() || note?.title || a.id.slice(0, 8);
    return {
      ...note, title, workspaceId: a.workspaceId, agentId: a.id,
      section: urgent || handed ? "handed" : active ? "running" : "done",
      summary: [status, ...notes.map(i => [i.title === title ? "" : i.title, i.summary].filter(Boolean).join(" · "))].join(" · "),
      due: notes.some(i => i.due), warning: a.status === "异常",
    };
  });
  return project([...rows, ...memory], agents, [], []);
}
