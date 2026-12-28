import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

import { envelope, timestamps } from "./unified";
export { timestamps } from "./unified";
const item = z.object({
  serverId: z.string().optional(), hostLabel: z.string().optional(), whenMs: z.number().optional(),
  kind: z.enum(["hand","block","wait","done","far","running","background"]).optional(),
  section: z.enum(["running", "handed", "done", "radar"]),
  title: z.string(), summary: z.string(),
  workspaceId: z.string().optional(), agentId: z.string().optional(),
  pr: z.string().optional(), time: z.string().optional(), due: z.boolean(),
  warning: z.boolean(),
});
export const published = envelope.extend({
  items: z.array(item.extend({
    serverId: z.string().min(1), hostLabel: z.string(), workspaceId: z.string().min(1),
    agentId: z.string().min(1), whenMs: z.number().int().nonnegative(),
  })),
});
const snapshot = envelope.partial().extend({
  workspaceSynced: timestamps.optional(),
  items: z.array(item), unavailable: z.array(z.string()), synced: z.number(),
});
export type Item = z.infer<typeof item>;
export type Snapshot = z.infer<typeof snapshot>;
const input = z.object({}).strict();
export const watch = defineSubscription({ name: "radar.watch", input, event: snapshot });
export const refresh = defineRpc({ name: "radar.refresh", input, output: snapshot });
