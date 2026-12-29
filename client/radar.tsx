import { useMemo, useState, type ReactNode } from "react";
import { PanResponder, Platform, Pressable, Text, View, type ViewStyle } from "react-native";
import {
  openExternalUrl, useAgent, useAgents, useRpc, useSettings, useWorkspaces,
  type PluginPopoverProps, type PluginScreenProps, type PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { AgentChat, Icon, ScrollView, SidebarRow } from "@getpaseo/plugin/client/ui";
import { refresh, type Snapshot } from "../shared/radar";
import { liveGroup, priority, type Live } from "./live";
import { chatWidth } from "./width";
import { assistantName, assistantQuery, selectDesk } from "./cc";
import { preferences } from "./settings";
import { flagged, marker, url, displayTime, project, type Phase, type Row } from "./model";

type Store = { useData(): Snapshot | undefined; update(data: Snapshot): void };

function useRadar(hostId: string, data?: Snapshot) {
  const workspaces = data?.workspaces ?? {};
  const hosts = Array.from(new Set([hostId, ...Object.values(workspaces).map(w => w.serverId)]));
  const groups = useAgents({ hosts, where: a => !a.background, groupBy: a => a.workspaceId });
  const agents = groups.flatMap(g => g.items.map(a => ({ id: a.id, hostId: a.hostId, workspaceId: g.key })));
  const attention = useAgents({ hosts, where: a => !a.background && flagged(a),
    groupBy: a => a.status === "error" ? "error" : a.attentionReason ?? "" });
  const flags = attention.flatMap(group => group.items.map(a => ({
    id: a.id, requiresAttention: true, attentionReason: group.key,
  })));
  const phases = useAgents({ hosts, where: a => !a.background, groupBy: a => {
    const row = workspaces[a.workspaceId];
    const members = groups.filter(g => g.key === a.workspaceId);
    const live = liveGroup(members, row?.syncedMs ?? data?.workspaceSynced?.[a.workspaceId], row?.agentSynced, !!data?.synced)(a);
    return JSON.stringify([a.workspaceId, live]);
  }});
  const active: Phase[] = [];
  for (const live of priority) for (const group of phases) {
    const [workspaceId, phase] = JSON.parse(group.key) as [string, Live | "quiet"];
    if (phase !== live || active.some(p => p.workspaceId === workspaceId)) continue;
    const ref = group.items[0];
    if (ref) active.push({ workspaceId, live, serverId: ref.hostId, agentId: ref.id });
  }
  return project(data?.items ?? [], agents, flags, [], active, workspaces);
}

export function Header({ theme, host, openPopover, useData, update }: PluginSidebarItemProps & Store) {
  const data = useData();
  const { urgent } = useRadar(host.id, data);
  const clocks = urgent.filter(i => i.due).length;
  const c = theme.colors;
  const size = theme.fontSize?.sm ?? 12;
  return <SidebarRow icon="Radar" onPress={() => openPopover(props =>
    <RadarView {...props} useData={useData} update={update} />)}
    trailing={<View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
      <Text style={{ fontSize: size, color: urgent.length ? c.statusDanger : c.foregroundMuted,
        backgroundColor: c.surface2, fontWeight: "600", borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
        {urgent.length ? "● " + urgent.length : data?.unavailable.length ? "!" : data ? "0" : "…"}
      </Text>
      {clocks > 0 && <Text style={{ color: c.statusWarning, fontSize: size }}>⏰ {clocks}</Text>}
    </View>} />;
}

function useAssistant(hostId: string) {

  const settings = useSettings(preferences);
  const groups = useWorkspaces({ groupBy: w => ({ key: w.hostId + "/" + w.id,
    title: w.archivingAt || w.background ? undefined : w.title?.trim() || w.name }) });
  const names = new Map(groups.flatMap(g => g.title == null ? [] : [[g.key, g.title] as const]));
  const preference = settings.status === "ready" ? settings.values.assistantWorkspace.trim() : "";
  const { where, orderBy, rank } = assistantQuery(names, preference);
  const matches = useAgents({ where, orderBy, groupBy: a => String(rank(a)) });
  const desk = ["6", "5", "4", "3"].map(key => matches.find(g => g.key === key)).find(Boolean);
  const refs = desk?.items ?? matches.flatMap(g => g.items);
  const ref = selectDesk(refs, hostId, !!preference || !!desk);
  const agent = useAgent(ref ?? "", a => ({ id: a.id, hostId: a.hostId, title: a.title, workspaceId: a.workspaceId }));
  const selected = settings.status === "ready" && ref ? agent : null;
  return { agent: selected, name: assistantName(selected && names.get(selected.hostId + "/" + selected.workspaceId)), workspaces: groups.flatMap(g => g.items) };
}

function AssistantChat({ assistant, theme }: {
  assistant: ReturnType<typeof useAssistant>; theme: PluginScreenProps["theme"];
}) {
  const { name, agent } = assistant;
  const label = { color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12, padding: 12 };
  if (!agent) return <Text style={label}>未找到主助理会话</Text>;
  if (typeof AgentChat !== "function") return <Text style={label}>当前客户端不支持内嵌对话</Text>;
  return <View style={{ flex: 1 }}>
    <Text numberOfLines={1} style={label}>{name} · {agent.title || "主会话"}</Text>
    <AgentChat key={agent.hostId + agent.id} hostId={agent.hostId} agentId={agent.id} />
  </View>;
}

let preferredWidth: number | undefined;
// React Native Web supports the resize cursor beyond native ViewStyle's cursor union.
const gripStyle = Platform.OS === "web" ? { cursor: "col-resize" as ViewStyle["cursor"], userSelect: "none" } : null;

function ChatPane({ width, theme, children }: {
  width: number; theme: PluginScreenProps["theme"]; children: ReactNode;
}) {
  const [preferred, setPreferred] = useState(preferredWidth);
  const [dragging, setDragging] = useState(false);
  const pan = useMemo(() => {
    let start = 0;
    const finish = () => setDragging(false);
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant(event) {
        if (Platform.OS === "web") event.preventDefault();
        start = chatWidth(width, preferredWidth);
        setDragging(true);
      },
      onPanResponderMove(_, { dx }) {
        preferredWidth = chatWidth(width, start, dx);
        setPreferred(preferredWidth);
      },
      onPanResponderRelease: finish,
      onPanResponderTerminate: finish,
    });
  }, [width]);
  return <>
    {width > 0 && <View {...pan.panHandlers} style={[gripStyle, { width: 8, marginLeft: 8, alignItems: "center" }]}>
      <View pointerEvents="none" style={{ flex: 1, width: 1,
        backgroundColor: dragging ? theme.colors.accent : theme.colors.border }} />
    </View>}
    <View style={width ? { width: chatWidth(width, preferred) } : { flex: 1 }}>{children}</View>
  </>;
}

type RadarProps = Store & ((PluginPopoverProps & { full?: false }) | (PluginScreenProps & { full: true }));

export function RadarView(props: RadarProps) {
  const { host, layout, theme, openScreen, useData, update } = props;
  const full = props.full;
  const assistant = useAssistant(host.id);
  const [width, setWidth] = useState(0);
  const [chat, setChat] = useState<boolean>();
  const data = useData();
  const { urgent, running, far, done, extra } = useRadar(host.id, data);
  const workspaces = assistant.workspaces;
  const reload = useRpc(refresh);
  const [showFar, toggleFar] = useState(false);
  const [showDone, toggleDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const c = theme.colors;
  const small = { color: c.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 };
  const normal = { color: c.foreground, fontSize: theme.fontSize?.base ?? 14 };
  const pad = layout.compact ? 16 : 12;

  async function sync() {
    setBusy(true);
    setError("");
    try { update(await reload({})); }
    catch { setError("刷新失败，请稍后重试"); }
    finally { setBusy(false); }
  }

  function renderRow(row: Row, index: number) {
    const path = url(row, workspaces, host.id);
    async function jump() {
      if (!path) return;
      try {
        await openExternalUrl(path);
        if (!props.full) props.close();
      } catch { setError("无法打开该会话或工作区"); }
    }
    const stamp = displayTime(row);
    const time = stamp && !row.title.includes(stamp) ? stamp + " · " : "";
    return <Pressable key={index} disabled={!path} onPress={jump} accessibilityRole={path ? "link" : "text"}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6,
        backgroundColor: pressed ? c.surface2 : c.surface1, padding: full ? 12 : 8,
        borderWidth: 1, borderColor: c.border, borderRadius: 8 })}>
      <View style={{ flex: 1, gap: full ? 5 : 2 }}>
        <Text numberOfLines={full ? 2 : 1} style={normal}>{marker(row)}{time}{row.title}</Text>
        {!!(row.summary || row.hostLabel) && <Text numberOfLines={full ? 2 : 1} style={small}>{[row.hostLabel, row.summary].filter(Boolean).join(" · ")}</Text>}
      </View>
      {!!path && <Text style={small}>↗</Text>}
    </Pressable>;
  }

  function section(title: string, color: string, rows: Row[], icon = "●") {
    return <View style={{ gap: full ? 9 : 5, marginBottom: 12 }}>
      <Text style={full ? { ...normal, fontWeight: "600" } : small}>
        <Text style={{ color }}>{icon}  </Text>{title} ({rows.length})</Text>
      {rows.map(renderRow)}
    </View>;
  }
  const unavailable = data?.unavailable.join("、");
  const synced = data?.synced ? new Date(data.synced).toTimeString().slice(0, 8) : "未同步";
  const pending = extra > 0 && data?.synced && !data.unavailable.includes("now") ? extra : 0;
  const refreshButton = (
    <Pressable accessibilityRole="button" accessibilityLabel="刷新" disabled={busy} onPress={sync} style={{ padding: 9 }}>
      <Icon name="RefreshCw" size={16} color={busy ? c.accent : c.foregroundMuted} />
    </Pressable>
  );
  const notice = !!(error || unavailable) && <Text style={{ ...small, color: c.statusWarning }}>
    {error || unavailable + " 暂不可用"}</Text>;
  const decisions = section("待我拍板 / 异常处理", c.statusDanger, urgent);
  const machines = section("机器运行 / 外部等回执", c.foregroundMuted, running);

  function folded(title: string, rows: Row[], expanded: boolean, toggle: (v: boolean) => void) {
    return <View style={{ paddingVertical: 6 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => toggle(!expanded)}
        style={{ borderTopWidth: 1, borderColor: c.border, paddingVertical: 10 }}>
        <Text style={small}>{title} ({rows.length})　{expanded ? "▴" : "▾"}</Text>
      </Pressable>
      {expanded && <View style={{ gap: 6 }}>{rows.map(renderRow)}</View>}
    </View>;
  }
  const later = folded("🧭 远期雷达", far, showFar, toggleFar);
  const recent = folded("⚪ 最近完成", done, showDone, toggleDone);

  if (full) {
    const wide = width >= 840 && !layout.compact;
    const showChat = chat ?? (wide && width >= 1000);
    const column = { flexGrow: 1, flexShrink: 1, flexBasis: 250, minWidth: 0 };
    return <View onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={{ flex: 1, backgroundColor: c.surface0, paddingHorizontal: wide ? 24 : 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8,
        paddingVertical: 14, borderBottomWidth: 1, borderColor: c.border }}>
        <View style={{ flexGrow: 1, flexShrink: 1, gap: 4 }}>
          <Text style={{ ...normal, fontSize: theme.fontSize?.xl ?? 20, fontWeight: "600" }}>任务雷达 · 全景</Text>
          <Text numberOfLines={1} style={small}>仅只读 · 变更请对话 {assistant.name}　{synced}</Text>
        </View>
        {pending > 0 && <Text style={{ ...small, color: c.statusWarning, backgroundColor: c.surface1,
          paddingHorizontal: 10, paddingVertical: 5, borderRadius: 16 }}>⚡ {pending} 个未纳管会话待处理</Text>}
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: showChat }}
          onPress={() => setChat(!showChat)} style={{ padding: 8, maxWidth: "50%" }}>
          <Text numberOfLines={1} style={small}>{showChat ? "收起" : "对话"} {assistant.name}</Text>
        </Pressable>
        {refreshButton}
      </View>
      {notice}
      <View style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
        {(!showChat || wide) && <ScrollView style={{ flex: 1, minWidth: 0 }} contentContainerStyle={{ paddingVertical: 18 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: wide ? 18 : 10 }}>
            <View style={column}>{decisions}</View>
            <View style={column}>{machines}</View>
            <View style={column}>{later}</View>
            <View style={column}>{recent}</View>
          </View>
        </ScrollView>}
        {showChat && <ChatPane width={wide ? width : 0} theme={theme}>
          <AssistantChat assistant={assistant} theme={theme} />
        </ChatPane>}
      </View>
    </View>;
  }

  return <View style={{ width: layout.compact ? "100%" : 366, flexShrink: 1, minHeight: 0,
    backgroundColor: c.surface0, paddingHorizontal: pad }}>
    <View style={{ flexDirection: "row", alignItems: "center",
      borderBottomWidth: 1, borderColor: c.border, paddingVertical: 5 }}>
      <Text style={{ ...normal, flex: 1, fontWeight: "600" }}>任务雷达 · 速览</Text>
      <Pressable accessibilityRole="button" onPress={() => openScreen({ screenId: "overview" })} style={{ padding: 8 }}>
        <Text style={small}>展开 ↗</Text>
      </Pressable>
      {refreshButton}
    </View>
    <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingVertical: 12 }}>
      {notice}
      {decisions}
      {pending > 0 && <Text numberOfLines={1} style={{ ...small, marginBottom: 12 }}>⚡ 另有 {pending} 个未纳管会话待处理</Text>}
      {machines}
      {later}
      {recent}
    </ScrollView>
    <Text style={{ ...small, borderTopWidth: 1, borderColor: c.border, paddingVertical: 10 }}>
      仅只读视图 · 变更请对话 {assistant.name}　{synced}
    </Text>
  </View>;
}
