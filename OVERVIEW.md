# Task Radar

Review decisions, deadlines and recent completions in the Paseo sidebar. Open the full view to chat with your assistant or jump to a task on its source host. The interface is in Simplified Chinese.

## Ten workspace states

[Wanda Radar Watcher](https://github.com/lotusnowshen/wanda-radar-watcher) can publish one structured snapshot across multiple hosts. The sidebar and dashboard read the same generation. Live Paseo signals take priority over the last published conclusion.

| Source | States in priority order |
| --- | --- |
| Live session | Error, permission needed, running (including background work), reply awaiting sync |
| Watcher | Decision needed, blocked, awaiting a response, completed, scheduled, no pending work |

## Setup and fallback

Use Paseo 0.22.1 or later on the daemon and client. While subscribed, Task Radar checks the generation of `~/.wanda/state/radar-snapshot.json` every three seconds. For two hosts, run the watcher on one and publish to both.

Without a watcher, the plugin can parse the Markdown topics `now` and `assistant-radar` through the local Wanda CLI. It switches to both topics together if the snapshot is missing, unreadable or invalid. A valid snapshot still takes priority after the watcher stops. Back it up outside the original path to switch back to Markdown.

A deadline marked `until YYYY-MM-DD HH:MM` enters the review list within 24 hours and stays there while overdue. A date without a time means the end of the local day.

## Data and permissions

The plugin reads local state and sends summaries, identifiers and timestamps to connected Paseo clients. It never writes Wanda memory or calls a model. The optional watcher can update topics and use a model. Native chat uses the selected agent’s provider and tools.
