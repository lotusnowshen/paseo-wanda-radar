# Paseo Wanda Radar（任务雷达）

在 Paseo 侧栏查看工作区状态，打开浮层处理待拍板事项和临近死线。展开全景页后，可以按主机跳转到对应会话，或直接与主助理对话。

本仓库独立维护 **10 档统一结构化快照版**，与 [Wanda Radar Watcher](https://github.com/lotusnowshen/wanda-radar-watcher) 配套，支持单机或多机共用一份任务概览。插件只读，未部署巡检守护进程时也可以使用 Wanda 的 Markdown 主题。

> A read-only task radar for Paseo 0.22.1+. See the [English overview](./OVERVIEW.md) for snapshot and Markdown modes.

## 工作区的 10 档状态

| 数据来源 | 按优先级从高到低显示 |
| --- | --- |
| Paseo 实时会话 | 运行报错、等待授权、运行中（含后台子任务）、刚回复 · 同步摘要中 |
| 巡检快照 | 待拍板、有异常、等回执、已完成、定时就绪、暂无待办 |

实时状态优先。比如某个工作区的上一轮任务已完成，新一轮开始后，徽章立即切换到「运行中」。回复到达后，徽章先显示「刚回复 · 同步摘要中」，等巡检处理完这条消息，再显示新的结论。

### 选择数据来源

- **结构化快照**。按 [Watcher 安装指南](https://github.com/lotusnowshen/wanda-radar-watcher#快照与状态) 配置巡检。双机部署只需在一台机器上启动巡检，让它向两端发布同一代 `~/.wanda/state/radar-snapshot.json`。插件有订阅时每 3 秒检查一次 `generation`。面板和行徽章共用同一份快照，点击条目可跳转到来源主机。最近收尾只展示过去 24 小时内每个工作区最新的一条结果。
- **Markdown 降级**。没有巡检且未生成快照，或快照无法读取、校验失败时，插件通过本机 Wanda CLI 读取 `now` 和 `assistant-radar`，解析下方的 Markdown 列表。两种数据源不会混用。停掉巡检后仍可读取的有效快照会继续优先使用。如需切回主题模式，先将旧快照移到别处备份。

### 界面预览

**三栏全景大盘 + 右侧可拖拽主助理对话栏**

![任务雷达三栏全景大盘](./assets/preview-panorama.png)

**侧边栏工作区行内语义徽章 + 不切屏轻浮层速览**

![任务雷达侧栏徽章与轻浮层速览](./assets/preview-popover.png)

---

## 核心特性

1. **左侧栏余光感知（不打断心流）**
   - 侧边栏顶部的 `任务雷达` 行实时展示待拍板数与 24 小时内临近死线计数；
   - **工作区行内语义徽章**：在 Paseo 默认侧边栏对应工作区标题下方直接显示一句话进度与状态色，无需点进会话即可掌握现状。
2. **轻浮层速览（不切屏）**
   - 点击侧边栏入口原地弹出紧凑浮层，按「待我拍板 / 今日死线」「机器在途」「远距雷达（可折叠）」分组；
   - 点击带有关联工作区或会话指针的条目即可直达现场。
3. **三栏全景大盘 + 右侧可拖拽主助理对话栏**
   - 点击浮层右上角 `展开 ↗` 进入响应式全景页（宽屏三栏并排、窄屏自动单栏，最近收尾默认折叠）；
   - 右侧嵌入 Paseo 原生 `<AgentChat />` 对话栏，支持拖拽调宽和一键收起。宽屏下最小 340px，最大为容器宽度的 60%，上限 960px。
4. **数据与权限**
   - 插件只读取本地快照、兼容的同步时间和 Wanda 主题。它不写入记忆，也不调用模型。主动发送的聊天消息由所选会话的提供方处理。
   - 巡检工具单独运行，可能调用模型并更新主题。启用前请阅读 [Watcher 的数据范围说明](https://github.com/lotusnowshen/wanda-radar-watcher#运行前先了解数据范围)。

---

## 前置要求

- **Paseo**：守护进程与客户端均为 `0.22.1` 及以上，且已启用插件（`pluginsEnabled: true`）。
- **Wanda CLI** 用于巡检和 Markdown 模式。需要降级时，请确保 Paseo 守护进程能从 PATH 执行 `wanda` 并读取目标主题。
- **可选搭配** `paseo-wanda-brain` 位于 [robbin/wanda](https://github.com/robbin/wanda/tree/main/plugins/paseo-wanda-brain)，Paseo 官方插件市场包名为 `robbin/wanda-brain`。不安装它也可以用本机 Wanda CLI 读取任务，并按工作区名称或插件设置绑定已有的主助理会话。

---

## 快速安装

### 方式一：直接交给你的 Wanda / Paseo 主助理自动安装（推荐）

如果使用 Markdown 模式，可以把下面这段话发给主助理。已由 Watcher 管理主题时，只需安装插件并核对快照，跳过记忆规则和初始化步骤。

```text
帮我安装并接入这个 Paseo 任务雷达插件：https://github.com/lotusnowshen/paseo-wanda-radar
请严格按仓库里的 SETUP-FOR-AGENT.md 顺序执行：先检查环境、安装插件，然后把里面的「三层记忆约定」并入你的记忆规则并初始化缺失的 now / assistant-radar 主题。
```

### 方式二：手动通过 Paseo CLI 安装

```bash
paseo plugin install github:lotusnowshen/paseo-wanda-radar --ref main
paseo plugin ls paseo-wanda-radar
```

确认状态为 `running` 且 `enabled: yes` 即可使用。

### Markdown 模式的最小记忆样例

请让主助理通过 Wanda 维护以下格式。可在任务末尾加上「（工作区 ID · 会话 ID 前 8 位）」用于跳转。修改后可手动刷新。

**`memory/now.md`**

```markdown
# Now
## Running / Waiting
- **协议升级**：等待集成测试结果
## Handed Off
- **发布窗口**：请确认是否周五发布
## Just Completed
- **导出修复**：已通过验收
```

**`memory/assistant-radar.md`**

```markdown
# Assistant Radar
- **证书续期**（until 2027-03-15 16:00）：核对新证书并确认切换
- **回访**：试用结束后收集反馈
```

每条占一行，标题和摘要用中文冒号或英文冒号加空格分开。死线和“今天”都按守护进程本地时区判断。主题缺失、内容截断或读取失败时，该主题会标为暂不可用，另一主题仍可展示。

---

## Markdown 模式的三层记忆模型

本插件与 Wanda 记忆配合使用时，推荐按职责清晰分层（完整规则模板见 [`SETUP-FOR-AGENT.md`](./SETUP-FOR-AGENT.md)）：

| 主题 | 职责定位 | 雷达呈现 |
| --- | --- | --- |
| `MEMORY.md`（L0） | 跨项目可复用的方法论、价值观、沟通与工程偏好 | 不投射到雷达 |
| `memory/now.md` | 跨会话高热快照，固定三段：`## Running / Waiting`、`## Handed Off`、`## Just Completed` | 自动映射到「机器在途」「待我拍板」「最近刚收尾」与工作区行内徽章 |
| `memory/assistant-radar.md` | 有明确收口节点的远期跟进与时间死线（支持 `until YYYY-MM-DD HH:MM`） | 平时在「远距雷达」；距死线 `<= 24h` 或已过期自动置顶到「待我拍板 / 今日死线」 |

**读写边界**：手动维护时，由主助理通过 Wanda 接口写入。启用 Watcher 后，避免手工修改已交给巡检维护的条目。

---

## 可选设置（默认零配置）

右侧主助理对话栏默认**零配置自动匹配**：优先认领当前主机上未归档、非后台、非子代理且提供方含 Wanda 的主会话，其次回退匹配名为 `CC` / `Assistant` / `Wanda` 的工作区。

如需手动固定某个工作区，可前往：
**Paseo 设置 → 插件 → 任务雷达 → 主助理工作区**，填入准确工作区名称（留空即恢复自动识别，仅保存在当前设备）。

---

## 本地开发与维护

```bash
npm install
npm run typecheck
npm test
npm run build
```

本地目录开发调试与启停：

```bash
paseo plugin install /absolute/path/to/paseo-wanda-radar
paseo plugin reload paseo-wanda-radar
paseo plugin logs paseo-wanda-radar
paseo plugin disable paseo-wanda-radar
paseo plugin remove paseo-wanda-radar
```

## 文档索引

- [`SETUP-FOR-AGENT.md`](./SETUP-FOR-AGENT.md)：给 AI 主助理执行的一键安装与记忆协议接入说明书
- [`OVERVIEW.md`](./OVERVIEW.md) / [`OVERVIEW.zh-CN.md`](./OVERVIEW.zh-CN.md)：Paseo 插件市场列表页说明（英文 / 简体中文）
