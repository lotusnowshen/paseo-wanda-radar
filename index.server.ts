import type { PluginServerContext } from "@getpaseo/plugin/server";
import { refresh, watch, type Snapshot } from "./shared/radar";
import { readRadar, readUnifiedFile, workspaceTimes } from "./server/wanda";

export const pollIntervalMs = 3000;
type Reading = Awaited<ReturnType<typeof readRadar>>;

export async function needsPoll(latest: Reading | undefined, read = readUnifiedFile,
  legacyTimes = workspaceTimes, now = Date.now()) {
  if (!latest) return true;
  try {
    const generation = JSON.parse(await read()).generation;
    if (typeof generation === "string" && generation) return latest.key !== generation;
  } catch { /* The legacy publisher has no structured file. */ }
  if (latest.snapshot.generation || now - latest.snapshot.synced >= 10_000) return true;
  return JSON.stringify(await legacyTimes()) !== JSON.stringify(latest.snapshot.workspaceSynced);
}

export default function contribute(server: PluginServerContext) {
  const listeners = new Set<(s: Snapshot) => Promise<void>>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let latest: Reading | undefined;
  let pending: Promise<Snapshot> | undefined;

  function poll() {
    return pending ??= readRadar().then(next => {
      const changed = latest?.key !== next.key;
      latest = next;
      if (changed) for (const push of listeners) void push(next.snapshot).catch(() => {});
      return next.snapshot;
    }).finally(() => { pending = undefined; });
  }

  // Deadlines and handoffs can change without an agent timestamp change.
  async function tick() {
    if (!pending && await needsPoll(latest) && listeners.size) return poll();
  }

  server.handle(refresh, () => poll());
  server.handle(watch, (_, { push }) => {
    listeners.add(push);
    if (latest) void push(latest.snapshot).catch(() => {});
    if (!timer) {
      void poll();
      timer = setInterval(tick, pollIntervalMs);
    }
    return () => {
      listeners.delete(push);
      if (!listeners.size) {
        clearInterval(timer);
        timer = undefined;
      }
    };
  });
  return () => { clearInterval(timer); listeners.clear(); };
}
