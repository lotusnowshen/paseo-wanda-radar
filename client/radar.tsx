import { useMemo, useState, type ReactNode } from "react";
import { PanResponder, Platform, Pressable, Text, View, type ViewStyle } from "react-native";
import {
  openExternalUrl, useAgent, useAgents, useRpc, useSettings, useWorkspaces,
  type PluginPopoverProps, type PluginScreenProps, type PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { AgentChat, Icon, ScrollView, SidebarRow, WorkspaceRowBadge } from "@getpaseo/plugin/client/ui";
import { refresh, type Snapshot } from "../shared/radar";
import { chatWidth } from "./width";
import { assistantName, assistantQuery } from "./cc";
import { preferences } from "./settings";
import { combine, state, type Live } from "./live";
import { badge, destination, displayTime, type Row } from "./model";

type Store = { useData(): Snapshot | undefined; update(data: Snapshot): void };

function useRadar(hostId: string, data?: Snapshot, workspaceId?: string) {
  // Refs alone do not change on status updates. Track the displayed fields in group metadata.
  const groups = useAgents({
    hosts: [hostId],
    where: a => !a.background && (!workspaceId || a.workspaceId === workspaceId),
    orderBy: ["lastActivityAt", "desc"],
    groupBy: a => ({ key: a.id, title: JSON.stringify([a.workspaceId, a.title, state(a)]) }),
  });
  return useMemo(() => {
    const agents = groups.map(({ key, title }): Live => {
      const [workspaceId, name, status] = JSON.parse(title!);
      return { id: key, workspaceId, title: name, status };
    });
    return combine((data?.items ?? []).filter(i => !workspaceId || i.workspaceId === workspaceId), agents);
  }, [groups, data, workspaceId]);
}

export function WorkspaceBadge({ workspaceId, hostId, data }: {
  workspaceId: string; hostId: string; data?: Snapshot;
}) {
  const { urgent, running, done } = useRadar(hostId, data, workspaceId);
  const rows = [...urgent, ...running, ...done];
  const row = urgent.find(i => i.warning) ?? rows[0];
  if (!row) return null;
  if (!row.target) {
    const props = badge(rows, []);
    return props && <WorkspaceRowBadge {...props} />;
  }
  const tone = row.warning ? "danger" : urgent.length ? "warning" : running.length ? "success" : "muted";
  const count = rows.filter(i => i.target && i.section !== "radar").length;
  const label = row.summary.split(" · ")[0] + (count > 1 ? " · " + count + " 个会话" : " · " + row.title);
  return <WorkspaceRowBadge tone={tone} label={Array.from(label).slice(0, 24).join("")} />;
}

export function Header({ theme, host, openPopover, useData, update }: PluginSidebarItemProps & Store) {
  const data = useData();
  const { urgent, running } = useRadar(host.id, data);
  const clocks = urgent.filter(i => i.due).length;
  const c = theme.colors;
  const size = theme.fontSize?.sm ?? 12;
  return <SidebarRow icon="Radar" onPress={() => openPopover(props =>
    <RadarView {...props} useData={useData} update={update} />)}
    trailing={<View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
      <Text style={{ fontSize: size, color: urgent.length ? c.statusDanger : c.foregroundMuted,
        backgroundColor: c.surface2, fontWeight: "600", borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
        {urgent.length ? "● " + urgent.length : running.length ? "运行 " + running.length : "0"}
      </Text>
      {clocks > 0 && <Text style={{ color: c.statusWarning, fontSize: size }}>⏰ {clocks}</Text>}
    </View>} />;
}

function useAssistant(hostId: string) {
  const hosts = [hostId];
  const settings = useSettings(preferences);
  const groups = useWorkspaces({ hosts, groupBy: w => ({ key: w.id,
    title: w.archivingAt || w.background ? undefined : w.title?.trim() || w.name }) });
  const names = new Map(groups.flatMap(g => g.title == null ? [] : [[g.key, g.title] as const]));
  const query = assistantQuery(names, settings.status === "ready" ? settings.values.assistantWorkspace : "");
  const [ref] = useAgents({ hosts, ...query });
  const agent = useAgent(ref ?? "", a => ({ id: a.id, title: a.title, workspaceId: a.workspaceId }));
  const selected = settings.status === "ready" && ref ? agent : null;
  return { agent: selected, name: assistantName(selected && names.get(selected.workspaceId)), workspaces: groups.flatMap(g => g.items) };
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
    <AgentChat key={agent.id} agentId={agent.id} />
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
  const { urgent, running, far, done } = useRadar(host.id, data);
  const workspaces = assistant.workspaces;
  const reload = useRpc(refresh);
  const [expanded, expand] = useState(!!full);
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
    const path = destination(row, workspaces);
    async function jump() {
      if (!path) return;
      try {
        await openExternalUrl("paseo://h/" + encodeURIComponent(host.id) + "/" + path);
        if (!props.full) props.close();
      } catch { setError("无法打开该会话或工作区"); }
    }
    const marker = row.due ? "⏰ " : row.alert ? "⚡ " : "";
    const stamp = displayTime(row);
    const time = stamp && !row.title.includes(stamp) ? stamp + " · " : "";
    return <Pressable key={index} disabled={!path} onPress={jump} accessibilityRole={path ? "link" : "text"}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6,
        backgroundColor: pressed ? c.surface2 : c.surface1, padding: full ? 12 : 8,
        borderWidth: 1, borderColor: c.border, borderRadius: 8 })}>
      <View style={{ flex: 1, gap: full ? 5 : 2 }}>
        <Text numberOfLines={full ? 2 : 1} style={normal}>{marker}{time}{row.title}</Text>
        {!!row.summary && <Text numberOfLines={full ? 2 : 1} style={small}>{row.summary}</Text>}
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
  const refreshButton = (
    <Pressable accessibilityRole="button" accessibilityLabel="刷新" disabled={busy} onPress={sync} style={{ padding: 9 }}>
      <Icon name="RefreshCw" size={16} color={busy ? c.accent : c.foregroundMuted} />
    </Pressable>
  );
  const notice = !!(error || unavailable) && <Text style={{ ...small, color: c.statusWarning }}>
    {error || unavailable + " 暂不可用"}</Text>;
  const decisions = section("待处理与临近截止", c.statusDanger, urgent);
  const machines = section("运行中", c.statusSuccess, running);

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
          <Text numberOfLines={1} style={small}>Paseo 实时状态 · Wanda {synced}</Text>
        </View>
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
            <View style={column}>
              {section("后续跟进", c.foregroundMuted, far, "🧭")}
              <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => expand(!expanded)}
                style={{ borderTopWidth: 1, borderColor: c.border, paddingVertical: 12 }}>
                <Text style={small}>⚪ 已完成、空闲与关闭 ({done.length})　{expanded ? "▴" : "▾"}</Text>
              </Pressable>
              {expanded && <View style={{ gap: 6 }}>{done.map(renderRow)}</View>}
            </View>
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
      {machines}
      <Text style={small}>已完成、空闲与关闭 ({done.length})</Text>
      {done.slice(0, 3).map(renderRow)}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => expand(!expanded)}
        style={{ paddingVertical: 7 }}>
        <Text style={small}>🧭 后续跟进 ({far.length})　{expanded ? "▴" : "▾"}</Text>
      </Pressable>
      {expanded && <View style={{ gap: 5 }}>{far.map(renderRow)}</View>}
    </ScrollView>
    <Text style={{ ...small, borderTopWidth: 1, borderColor: c.border, paddingVertical: 10 }}>
      Paseo 实时状态 · Wanda {synced}
    </Text>
  </View>;
}
