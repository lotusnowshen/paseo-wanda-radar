import type { PluginAgentSnapshot } from "@getpaseo/plugin";

// Paseo excludes archived agents from useAgents. Raw records may also carry archivedAt.
type Agent = Pick<PluginAgentSnapshot, "id" | "workspaceId" | "provider" | "updatedAt" |
  "lastActivityAt" | "background" | "parentAgentId" | "labels"> & { hostId?: string; archivedAt?: string | null };

const activity = (a: Agent) => Math.max(Date.parse(a.updatedAt), Date.parse(a.lastActivityAt));
export const assistantName = (name?: string | null) => name?.trim() || "主助理";

export function assistantQuery(names: ReadonlyMap<string, string>, preference = "") {
  const target = preference.trim().toLowerCase();
  function rank(agent: Agent) {
    const name = names.get(agent.hostId ? agent.hostId + "/" + agent.workspaceId : agent.workspaceId)?.trim().toLowerCase();
    if (agent.labels?.["wanda.role"] === "secretary") {
      if (target && name === target) return 6;
      return agent.labels["wanda.secretary"] === "heshen" ? 5 : 4;
    }
    if (name === undefined) return 0;
    if (target) return name === target ? 1 : 0;
    if (/^(📬\s*)?助理秘书总台$/.test(name)) return 3;
    if (/wanda/i.test(agent.provider)) return 2;
    return /^(cc|assistant|wanda)$/.test(name) ? 1 : 0;
  }
  return {
    rank,
    where: (a: Agent) => !a.archivedAt && !a.background && !a.parentAgentId &&
      !a.labels?.["paseo.parent-agent-id"] && rank(a) > 0,
    orderBy: (a: Agent, b: Agent) => rank(b) - rank(a) || activity(b) - activity(a),
  };
}

// A configured desk or named secretary must be unique across connected hosts.
export function selectDesk<T extends { hostId: string }>(refs: readonly T[], host: string, strict: boolean) {
  if (strict) return refs.length === 1 ? refs[0] : undefined;
  return refs.find(ref => ref.hostId === host) ?? refs[0];
}
