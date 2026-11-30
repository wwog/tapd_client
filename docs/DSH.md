# 内置 dsh 运行时（契约与调研结论）

> 本文记录把 DeepSeek Harness（dsh）作为**内置 Agent 运行时**嵌进桌面端的契约：
> 钉哪个版本、用哪些扩展点、三条通道各管什么、升级时要验什么。
> 上游源码只作为只读参考（本地 clone：`~/projects/deepseek-harness`，不提交进本仓库）。

## 1. 钉定的版本

| 项 | 值 |
| --- | --- |
| 仓库 | https://github.com/deepseek-ai/deepseek-harness |
| commit | `9c2670d3bce5275e0d1610272958121af87787bb`（2026-11-18） |
| 包版本 | `@deepseek-ai/dsh@0.2.2-rc.5` |
| 许可 | MIT（需在 THIRD_PARTY_NOTICES 里披露） |

升级流程：改 `vendor/dsh/package.json` 的精确版本 → `pnpm install --frozen-lockfile` →
跑 `scripts/dsh/verify.mjs` 契约冒烟 → 人工过一遍会话流 / 审批 / 提问 / 团队板。**不做 rebase，不改上游文件。**

## 2. 运行时要求：系统 Node，不打包

- 引擎要求 `node >= 24.9`（上游 `package.json` 的 `engines`），本机实测 `v24.21.0`。
- **没有原生 addon**：存储与索引都用 Node 24 内置的 `node:sqlite`
  （`packages/storage/storage-sqlite/src/schema.ts`、`packages/session-query/session-query-sqlite/src/index.ts`）。
  因此不需要匹配 ABI，只要版本够新即可。
- 启动时必须用 `shell_path::user_path()` 解析 `node`（GUI 进程的 PATH 与终端不同），
  校验主次版本，失败给明确错误页（安装命令 + 重新检测），**不静默降级、不打包 node**。
- 打包的是压缩 payload：`resources/dsh/{manifest.json,payload-<version>-<platform>-<arch>.tar.zst}`
  （约 19 MB，解压后约 233 MB / 2.5 万文件），首启按版本解到 `<data>/dsh/<version>/`；
  payload 里是 JS 依赖树与自有插件，**不含 Node 二进制**。清理只删版本形态的旧目录：
  同一父目录下的 `home/`（`DSH_HOME`）与解压 staging 必须保留。

### 2.1 已实测（2026-11-16，`0.2.2-rc.3`，`/tmp/dsh-probe`）

| 验证 | 结果 |
| --- | --- |
| `npm i @deepseek-ai/dsh@0.2.2-rc.3` | 成功；`bin.dsh = lib/bin.js`，91 个直接依赖 |
| `node lib/bin.js --profile sdk --dump-config` | 自动初始化 `$DSH_HOME/profiles/sdk`，630+ 行 config |
| 自定义 profile `tapd`（bundles = base + sdk-app） | 启动成功 |
| profile patch 用**绝对路径**挂插件 | 生效，dump 里规范化为 `file:///…` |
| `llm-pi-ai.providers.<id>` 自定义 provider | 路由解析通过（冒烟用 `openai-completions`） |
| `initialize` | 返回 `{serverInfo:{name:'deepseek-harness-sdk-runtime',version:'0.0.1'}}` |
| `session/query` | 返回 `{kind:'prompt',messageId}` |
| 响应并发 | 请求可乱序返回（id 2 先于 id 1），客户端必须按 id 派发 |

实验性插件（auto-review、CUA、插件市场、CoT 翻译、徽章技能、会话标题、个性化推荐、
tool-worktree、inspector 等）本来就随 `@deepseek-ai/dsh` 的依赖树发布，不需要单独安装。

### 2.2 依赖树体积（`0.2.2-rc.3` 实测，arm64 macOS）

| 状态 | 大小 | 说明 |
| --- | --- | --- |
| `npm i @deepseek-ai/dsh@0.2.2-rc.3` 原样 | 1.3 GB | 含 web 前端、Office、CUA、webworker 等全部 bundle |
| 删除未挂载的重型家族后 | 816 MB | LibreOffice(-311M)、`dsh-web-frontend`、`dsh-client-ui-*`、`dsh-experimental-*`、`dsh-cua*`；**仍能启动并 initialize** |
| 再删 `.ts` / `.d.ts` / `.map` / `docs` | 预计 ~300 MB | 34k 个 `.ts` 源文件共 239 MB，`.map` 56 MB |

原生依赖（都是 N-API，ABI 稳定，不需要按 Node 小版本重新编译）：
`node-addon-require-builtin`（napi-v9）、`node-pty`（多平台 prebuilds）、
`sharp`/libvips（图片）、`sherpa-onnx`（语音输入，实验插件用）。
后两者与语音 / 图片预览相关，未挂载对应插件时可以按平台裁剪。

P2b 的构建脚本按「必需集合 + 平台裁剪」生成 payload，并跑契约冒烟确认裁剪没有破坏启动。

## 2.3 与已安装 dsh 的隔离

用户机器上可能已经装了 `dsh`（npm 全局或桌面版）。内置运行时不与它共享任何东西：

| 维度 | 内置运行时 | 已安装 dsh |
| --- | --- | --- |
| 代码 | `<data>/dsh/<version>/node_modules/...`（打包 payload 解压） | 用户自己的安装目录 |
| 配置 / 会话 | `DSH_HOME=<data>/dsh/home`（显式覆盖，绝不读 `~/.dsh`） | 默认 home |
| profile 名 | `tapd` | `web` / `desktop` / `sdk` … |
| 入口 | `node <payload>/@deepseek-ai/dsh/lib/bin.js`（绝对路径） | PATH 上的 `dsh` |
| 端口 | stdio + 桥接随机端口 | 默认 3080 |

启动子进程时**只**用绝对入口 + 显式 `DSH_HOME`，不 `source` 用户的 shell 配置、不写全局
npm/pnpm 配置。`docs/DSH.md` 里所有配置都落在应用数据目录的 `agent.json` 与 `dsh/` 下。

**密钥存储**：每个供应商的 API key 以**明文**写在应用数据目录的
`agent.json`（`dshModels.providers[].apiKey`）里。这是本地单机应用，不接 Keychain、不做加密；
启动运行时按供应商分别通过 `TAPD_DSH_API_KEY_<供应商 id 大写化>` 交给子进程，profile 里写的
是对应的 `apiKeyEnv`。密钥不进入 profile、不写进任何日志行。

## 3. 三条通道

| 通道 | 方向 | 用途 | 稳定性 |
| --- | --- | --- | --- |
| stdio JSON-RPC | 双向 | 建会话、发 prompt、等待、恢复、审批、提问、关停 | **文档化**（`packages/sdk/protocol`） |
| 本机 TCP + token 的 NDJSON | dsh → Rust | token 级流式、任务板、会话快照 | 自研契约（本文第 5 节） |
| `127.0.0.1` HTTP + token | dsh → Rust | TAPD 业务工具（替代 MCP） | 复用现有 `server.rs` / `feature_router` |

**为什么流式不能只靠 SDK**：SDK 只推已提交的 `session.event`；token 级增量是进程内的
`agent/assistant-stream`，官方只给 Web 的 follow 适配器接。Gateway（`/api/remote.mux`，
Typert 生成式 RPC）确实有 `assistant/live-chunk`，但那是内部生成协议 + 每进程凭证，
用 Rust 逆向不划算。所以我们自己在插件里订阅并把 frame 转发出来。


### 3.1 应用侧宿主（已实现，P2c）

| 步骤 | 代码 | 实测 |
| --- | --- | --- |
| 找到 payload | `dsh/payload.rs`：`TAPD_DSH_PAYLOAD` → 调试期 `src-tauri/resources/dsh` → 打包资源 | 三种来源都能解析 |
| 校验 + 解压 | sha256 + 大小比对，解到 `<data>/dsh/<version>/`，先写 staging 再 rename | 231 MB / 25k 文件，首次 6.0 s（debug 构建 23 s） |
| 找 Node | `dsh/runtime.rs::resolve_node`：`shell_path::user_path()` + Homebrew 兜底，`node --version` 过门槛 | 命中 nvm 的 `v24.21.0` |
| 组合 profile | `crates/dsh-host/profile.rs` 渲染 manifest/patch/pnpm-workspace；插件来自 `<runtime>/node_modules/@tapd/*` | ready 1.8 s |
| 控制面 | `initialize`（approvalRequests + userQuestions）→ `session/query` | 返回 `{kind:"prompt",messageId}` |
| 事件 | `session.event` 归一化成 `DshEntry` / `DshStream` 后推 `dsh://entry` / `dsh://stream`；审批/提问 → `dsh://approval` / `dsh://question`，回执按 RPC id | 已接前端（由任务列表、会话页与胶囊共同消费，见第 8 节） |

调试期有一个只读驱动：`POST /dev/dsh`（`{"action":"payload|prepare|start|stop|status|prompt"}`），
用 `_dev` 数据目录里的 token 鉴权，可以在不打开 UI 的情况下走完整条链路。

**启动条件与模型发现**：运行时只在**已配置可用模型**时才启动：应用打开后 `setup` 里的守卫
异步拉起（最多 3 次，间隔 2 秒）；没有模型时记为 `model_missing` 终态，界面显示「待配置模型」，
在应用内保存模型后宿主会立即再拉一次，不需要手动重试。`dsh_models_discover` 由宿主 Rust 直接请求
供应商端点（协议/端点/鉴权与 dsh `llm-pi-ai` 的 discovery 一致，20 秒超时、4 MB 上限），
因此「获取模型」在运行时未启动、启动中或失败时都能用，不再依赖运行时就绪。

### 3.2 两个容易踩的坑（已修）

1. **裁剪不能删 `build/src`**：`@opentelemetry/api-logs`、`human-signals` 的运行时入口就在
   `build/src/index.js`。`prepare.mjs` 现在只在**包根**删除 `src/` 与 `docs/`。
2. **`output.schema` 是 ValueSchemaSpec，不是 JSON Schema**：`required: [...]` 会直接抛
   `JsonSchemaError`，必填要写成属性上的 `required: true`，并且对象要显式给
   `additionalProperties`。

## 4. 已验证的扩展点

### 4.1 工具注册（不走 MCP）

```ts
export const name = 'tapd-tools'
export const inject = ['tools']
export function apply(ctx: Context) {
  ctx.tools.register(defineTool({
    name: 'tapd_get_bug',
    description: '…',
    parameters: { bug_id: { type: 'string', required: true } },
    output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }] },
    async execute(args, exec) { /* POST 127.0.0.1:<port>/internal/tapd/... */ },
  }))
}
```

`defineTool` 自动校验参数、把 schema 并入系统提示词、注册是 effect（插件卸载即注销）。
参考 `packages/shell/tool-bash`、`docs/cookbook/adding-a-tool.md`。

### 4.2 流式

```ts
// packages/core/agent/src/runtime-types.ts:155
type AssistantStreamFrame =
  | { type: 'start'; attemptId; revision; turn; step }
  | { type: 'chunk'; attemptId; revision; index; time; chunk: StreamChunk }
  | { type: 'end'; attemptId; revision; index;
      outcome: { kind: 'committed'; eventType: 'assistant/message' | 'assistant/attempt'; seq } | { kind: 'abandoned' } }
```

`StreamChunk`（`packages/llm/llm/src/types.ts:496`）：
`block-start | text-delta | reasoning-delta | tool-call-delta | block-end | usage | finish`，全部是纯 JSON。

订阅方式：`agent/assistant-stream`，payload 为 `{ agent, frame }`。`revision` 是**每帧递增**的
帧序号（`AssistantStreamAttempt.push()` 每来一个 chunk 就 `nextRevision()`），不是"整次尝试的代次"：
同一 `attemptId` 下的帧必须**追加**，只有 `attemptId` 变化（新的请求 / 重试）才重置；`revision`
回退也说明被改写，可以据此兜底重置。

### 4.3 会话与历史

- `ctx.sessions.get(id)` / `list()`；`session.snapshotEvents(...)`、`eventAt(seq)`、`deriveMessages()`。
- `session/query` 的 `sessionId` 是**幂等键**：已存在的会话再 query 会返回
  `session "…" already exists`。新建会话用新 id，续接已有会话用 `session/resume`。
- 桥插件连上后先推 `snapshot`（header + 全量事件 + 游标 + 投影基线），再推增量；
  形制对齐上游 `SessionFollowFrame`（`snapshot | SessionEventEntry | assistant-stream`），
  这样「刷新后恢复历史」不依赖 SDK（SDK 没有 history 读接口）。

### 4.4 审批 / 提问（SDK）

```ts
// initialize
{ cwd, provider, model, approvalRequests: true, capabilities: { userQuestions: true }, reasoningEffort?, maxTokens? }

// server → client
'approval/request': { sessionId, toolName, callId?, reason? }
  → { outcome: 'allowed-once' | 'rejected' | 'cancelled' }   // 只有 allowed-once 放行

'user-question/ask': { requestId, sessionId, questions: AskUserQuestionItem[] }
  → { answers: [{ id, selected: string[], custom?: string }] } | { cancelled: true }

'user-question.cancelled': { requestId, sessionId }          // 运行时放弃等待，宿主丢弃
```

`AskUserQuestionItem`（`packages/interaction/user-questions/src/types.ts:55`）：
`id / question / detail? / header? / options? / multiSelect? / intent?`；
`intent` 有 `plan-review`（detail 即计划）与 `approval`（固定 拒绝/允许/始终允许）。
跳过某题 = `{ id, selected: [] }` 且无 `custom`；**关闭面板必须发 `{cancelled:true}`，不是放行**。

### 4.5 团队任务板

- root session 的投影 `agentTeam`：`{ enabled, tasks: TeamTaskView[], failure? }`。
- `TeamTaskView`：`id(task-<n>) / revision / subject / description / status(pending|in_progress|completed|deleted)
  / blockedBy[] / writeScopes[] / ownerId? / ownerName? / ready / writeScopeWarnings[]`。
- 开关：profile 里 `- id: agent-team config: { defaultEnabled: <团队协作?> }` —— 由配置页的
  「团队协作」决定（`team_enabled`，默认 false）；会话内仍可写 `team/mode`，
  Web 侧方法名为 `remote.agentTeams.setEnabled`。
- 成员：Team 没有名单，任务只能指派给**真实存在**的子 agent（lead 用 `subagent` 按需创建，
  用 `list_agents` 发现，用 `team_task_*` 指派）；没有调度器会自动开始一个 owner。
- 子 agent 提供者：`subagent-spawn-in-process` / `-fork-in-process` / `-acp` / `-codex` /
  `-claude-code` / `-dsh-sdk`。当前只用 in-process。

### 4.5.1 同事 = agent preset

Team 没有名册，但 `subagent` 工具可以选择子 agent 的组合，所以每个内置同事渲染成一个 preset：

```yaml
- id: agent-preset-registry          # 自己插的一行，默认取第一个 preset id
  config: { default: author }
- id: preset-author                  # 每个同事一行 @deepseek-ai/dsh-agent-preset
  config:
    id: author
    plugins:
      - id: persona                  # 子 agent 的身份
        name: '<abs>/dsh-persona/lib/index.js'
      - id: coworker-skills           # 该同事的技能根（providerName 独立，避免遮蔽全局根）
        name: '<abs>/dsh-skill-filesystem/lib/index.js'
        config: { providerName: coworker-author, customSkillDirs: [...] }
- id: tool-subagent
  config: { provider: spawn, toolName: subagent, allowedAgentPresets: [author] }
```

- preset 是**叠加层**：子 agent 仍然继承宿主全局注册的工具（bash/fs/搜索/todo…），
  preset 只加 persona 和技能根；不需要重复挂工具。
- `allowedAgentPresets` 会变成 `subagent` 工具里的可选 `agent_preset` 枚举（只有 id，
  没有描述）；不传时按父 preset 走，lead 想派给某位同事就必须显式传 id。
- `agent_preset` 只对 spawn 生效，`subagent_fork` 不支持。
- 只有**已安装**的同事进 preset 名单；Agent 配置「同事」分组的勾选只决定单人路径的提示词名单。
  名单随 payload 变化，改名单需要重启运行时（profile 在启动时重写）。
- registry 的 `default` 是 schema 必填项，但 SDK 创建 root session 时不走 preset 组合，
  root 仍是全局组合。

### 4.6 自定义模型 Provider

`@deepseek-ai/dsh-llm-pi-ai` 的 `providers` 字典就是「自定义模型 API」，可以并存多个：界面左侧
供应商列表的一项对应一个键，启动时**所有启用且可用的**供应商都写进去，`initialize` 只把默认
供应商 / 默认模型传给 SDK。

```yaml
- id: llm-pi-ai
  config:
    providers:
      'opencode-go':
        displayName: 'OpenCode Go'
        apiKeyEnv: 'TAPD_DSH_API_KEY_OPENCODE_GO'   # 走 dsh 的凭证服务，密钥不落配置文件
        api: 'openai-completions'                   # openai-completions | openai-responses | anthropic-messages | google-generative-ai
        baseURL: 'https://opencode.ai/zen/go/v1'
        models:
          - id: 'deepseek-v4.1-flash'
            name: 'deepseek-v4.1-flash'
            contextWindow: 1000000
            maxTokens: 64000                        # 省略 = 走目录默认
            input: ['text', 'image']                # 省略 = 走目录默认；此版本只有 text / image
            reasoningEfforts:                       # 省略 = 走目录默认；等级按低到高
              low: 'low'
              high: 'high'
```

`api` 只认上面四个字符串（`anthropic` / `gemini` 会被上游 zod 拒绝，读旧配置时就地更正）。
模型目录不能为空：目录外的 ID 必须列出来，运行时才解析得到；每个模型的 `contextWindow`、
`maxTokens`、`input`、`reasoningEfforts` 都可以逐项覆盖目录默认值。

### 4.7 组合与插件安装

- profile 是 `$DSH_HOME/profiles/<name>/`：`package.json`（`dsh.profile.bundles` + `dependencies`）
  + 用户 patch `cordis.patch.yml` + `pnpm-workspace.yaml`。实测形状：

  ```json
  {
    "name": "dsh-profile-tapd",
    "private": true,
    "dependencies": {},
    "dsh": { "profile": { "bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-sdk-app"] } }
  }
  ```

- patch 支持 `- id: <row> config: {...}` 覆盖、`- id: <row> disabled: true`、`- insert: [...]` 新增。
  例：`packages/bundle/sdk-app/cordis.patch.yml`、`apps/cli/config/examples/team-mode.yml`。
- **内置插件不需要 pnpm**：patch 的 `insert` 可以直接把 `name` 写成插件目录的绝对路径，
  启动时会被规范化为 `file:///…` 并由 Node 的 ESM 解析器加载（实测通过）。
  所以 `dsh/plugins/*` 随 App 打包、原样引用即可，profile 的 `dependencies` 保持为空。
- `plugin_manager` 工具默认关闭（它会调 pnpm）；插件开关由我们自己的 UI 改 patch 后重启运行时生效。


## 5. 自研桥协议（dsh → Rust，NDJSON over `127.0.0.1`）

Rust 先监听随机端口并把 `TAPD_DSH_BRIDGE_URL` / `TAPD_DSH_BRIDGE_TOKEN` 注入子进程；插件启动后连接。第一版消息：

| 类型 | 方向 | 内容 |
| --- | --- | --- |
| `hello` | 插件→Rust | `{ profile, version, sessions }` |
| `session/snapshot` | 插件→Rust | `{ sessionId, header, cursor, events[] }`（含投影基线） |
| `session/event` | 插件→Rust | `{ sessionId, event }` |
| `stream` | 插件→Rust | `{ sessionId, frame }`（`AssistantStreamFrame`，按 `revision` 收敛） |
| `team/board` | 插件→Rust | `{ sessionId, projection }` |
| `error` | 插件→Rust | `{ sessionId?, code, message }` |

带宽策略：`text-delta` / `reasoning-delta` 在插件侧按 16–32ms 合并成单帧再发；`tool-call-delta` 原样；
`end` 必须发（Rust 用它结算消息并丢弃未完成的流）。

## 6. 升级前必须过的验证

`scripts/dsh/verify.mjs`（当前实现）：

1. 把 payload 解到临时目录，用系统 node 以与 App 相同的 profile（dsh-base + dsh-sdk-app + 自有插件 + probe provider）启动；
2. `initialize` 断言 `serverInfo.name === "deepseek-harness-sdk-runtime"`；
3. `session/query` 断言返回 `{ kind: "prompt", messageId }`；
4. 等运行时启动探针，断言内置同事 preset 已挂载且 `subagent` 的 `agent_preset` enum 含 `author`；
5. 断言 stderr 没有插件导入失败（`failed to import:` / `JsonSchemaError` / `failed to load`）；
6. `shutdown` 并等待进程退出。

## 7. 与旧架构的差异（已删除的能力）

- 不再有 PTY 运行时、TUI 适配表、`--model` / 权限参数翻译、就绪静默、完成静默、会话 hook 安装。
- 不再读别人的 transcript / JSONL；消息流来自 dsh 的 session log。
- 不再给内置 Agent 注入 MCP 配置；外部客户端仍走 `tapd-mcp` sidecar。
- 状态机为 `queued → running → awaiting_review → finalizing → done`，另有 `failed` / `canceled` 终态；turn 生命周期交给 dsh。

## 8. 桥插件与归一化视图

本节是**前端唯一的渲染契约**。第 5 节是最初的设计草图；实际实现以本节为准。

### 8.1 通道与生命周期

- Rust 在每次 `dsh_start` 时绑定 `127.0.0.1:0`，生成随机 token，把
  `TAPD_DSH_BRIDGE_URL`（`http://127.0.0.1:<port>`）与 `TAPD_DSH_BRIDGE_TOKEN`
  注入子进程环境；插件 `@tapd/plugin-bridge` 读取这两个变量。
- 两个变量缺失时插件完全惰性（`scripts/dsh/prepare.mjs --verify` 与独立 dsh 运行都不受影响）。
- 插件只连回环地址；Rust 只接受回环连接，并校验**每一帧**的 `token`，不匹配立即断开。
- 插件断线后按 250ms → 4s 退避重连，重连成功后**重发全部会话快照**；Rust 按事件
  `seq` 去重，重复快照不会产生重复行。
- 插件不读 stdin、不写 stdout（stdout 属于 SDK JSON-RPC 协议槽）。

### 8.2 NDJSON（插件 → Rust）

每行一个 JSON 对象；所有帧都带 `token`。字段名是 camelCase。

```jsonc
// 连接后的第一帧
{ "type": "hello", "token": "<token>" }

// 每个存活会话一帧，连接时（含重连）发送；events 是 dsh SessionEvent 原样数组
{ "type": "snapshot", "token": "<token>", "sessionId": "probe-1", "events": [ /* SessionEvent[] */ ] }

// 每个会话一帧的日志 header 身份，紧随对应 snapshot；`origin` 只会是
// "subagent"，子 agent 会话由运行时自行创建，这一帧是父会话/预设信息的唯一来路，
// 字段缺省即根会话
{ "type": "session-meta", "token": "<token>", "sessionId": "child-9",
  "origin": "subagent", "parentSession": "root-1", "agentPreset": "author" }

// 每个 agent/assistant-stream 帧一行，frame 原样透传（见 4.2 的 AssistantStreamFrame）
{ "type": "stream", "token": "<token>", "sessionId": "probe-1", "frame": { /* AssistantStreamFrame */ } }

// 每个会话的 token-meter 投影，连接时与每批已提交事件后（300ms 合并）发送
{ "type": "stats", "token": "<token>", "sessionId": "probe-1",
  "usage": { "uncachedInputTokens": 11607, "outputTokens": 197,
             "cacheReadTokens": 256, "cacheWriteTokens": 0 },
  "pressure": { "contextWindow": 1000000, "pressureTokens": 11863,
                "projectedTokens": 12060 },
  "breakdown": { "systemTokens": 1800, "toolsTokens": 8800, "messageTokens": 1460 },
  // dsh 自己的整段日志统计（sessionStats 投影），速度/TTFT 的唯一来源
  "stats": { "turns": 3, "steps": 5, "llmMs": 21000, "toolMs": 4000,
             "ttftMs": 9000, "ttftSteps": 5, "decodeMs": 20000, "decodeTokens": 1040 } }
```

`usage` / `pressure` / `breakdown` / `stats` 分别来自 dsh 的 `tokenUsage` / `contextPressure` /
`contextBreakdown` / `sessionStats` 投影，任一投影缺失时该字段省略。Rust 只取 `pressure` 与
`breakdown`（累计 token 由 transcript 自己算）；`projectedTokens` 是上下文占用的
首选值，没有时退回 `pressureTokens`。速度 `tokensPerSecond = decodeTokens ÷ decodeMs`，
TTFT 取 `ttftMs ÷ ttftSteps` —— 两者都按**整段会话**累积，单条短消息不会算成四位数的假速度。
`sessionStats` 不在 base/SDK bundle 里，`prepare_profile` 会往 profile 插一行
`@deepseek-ai/dsh-session-stats`。

`event`（单条事件）是保留类型：Rust 已能接收 `{type:"event",token,sessionId,event}`，
当前插件不发（已提交事件走 SDK 的 `session.event`，两边共用同一个 ingest）。

同一通道反向的**控制帧**（Rust → 插件，仍是一行一个 JSON，带 `token`）：

```jsonc
{ "type": "assign", "token": "<token>", "sessionId": "probe-1", "cwd": "/repo" }
{ "type": "cancel", "token": "<token>", "sessionId": "probe-1" }
// 降级 steer：客户端「立即」会先 cancel、等回合真正结束后再 prompt；
// 只有回合拒绝停止时才走这里，把这条插进正在跑的回合（下一次工具调用后生效），
// 回合已经结束则自动退化成普通 follow-up（不会丢）
{ "type": "steer", "token": "<token>", "sessionId": "probe-1",
  "contentBlocks": [{ "type": "text", "text": "交通怎么样" }] }
{ "type": "team", "token": "<token>", "sessionId": "probe-1", "enabled": true }
// 会话级模型切换；reasoningEffort 省略 = 适配器默认，不能传 null
{ "type": "select-model", "token": "<token>", "sessionId": "probe-1",
  "provider": "opencode-go", "model": "deepseek-v4.1-flash", "reasoningEffort": "high" }
// 热更新模型目录 / 团队默认 / 托管凭据；requestId 用于回执
{ "type": "models", "token": "<token>", "requestId": 1,
  "providers": { "opencode-go": { /* 与 profile 同样的字段 */ } },
  "teamDefaultEnabled": true,
  "keys": { "TAPD_DSH_API_KEY_OPENCODE_GO": "<key>" },
  "dropKeys": [] }
// 询问一个草稿供应商能提供哪些模型
{ "type": "discover-models", "token": "<token>", "requestId": 2,
  "provider": "opencode-go", "baseURL": "https://…/v1", "api": "openai-completions",
  "apiKey": "…" }
// 面板读取：Loader 实际组成的插件 / 新会话继承的工具注册表
{ "type": "plugins", "token": "<token>", "requestId": 3 }
{ "type": "tools", "token": "<token>", "requestId": 4 }
// 输入框 `/` 面板：读指令目录（省略 sessionId 即全局层）/ 执行一条命令行
{ "type": "commands", "token": "<token>", "requestId": 5, "sessionId": "probe-1" }
{ "type": "command-run", "token": "<token>", "requestId": 6, "sessionId": "probe-1",
  "line": "/compact" }
```

`models` / `discover-models` / `plugins` / `tools` 是请求帧，回复走同一通道：
`{type:"models-applied"|"models-discovered", token, requestId, error?, models?}`、
`{type:"plugins-listed", token, requestId, entries}`、`{type:"tools-listed", token, requestId, tools}`。
`tools` 读 `ctx.tools.schemas()`（全局视图，即新会话继承的集合），并把带 `when` 条件的行
（例如团队任务板工具）标成 `conditional`——它们是否可调用取决于模式，与插件是否组成无关。
插件用引擎自己的 `configEditor` 改 `llm-pi-ai` / `agent-team` 两行并等 Loader 落定，
所以新供应商、模型与团队默认都在**运行中生效**，不需要重启；`providers` 省略表示只刷新
托管凭据（启动初始化后做一次，覆盖早先运行留在 `.credentials.yaml` 里的旧 key）。
`discover-models` 走引擎的 `ctx.llm.discoverModels`：目录内的路由直接由 pi-ai 目录作答，
其它路由读端点自己的模型列表。

`commands` / `command-run` 是输入框 `/` 面板的两个请求帧：

- `commands` 读 `ctx.commands.list(agent)`（全局层 + 该 Agent 的作用域覆盖），回复
  `{type:"commands-listed", token, requestId, commands:[{name, description, inputHint?}]}`。
  `sessionId` 省略或该会话还没有 Agent 时只回全局层，所以新会话打开面板也不是空的。
- `command-run` 先按 dsh 的命令名文法校验这一行、并确认名字在目录里，然后**不等待**地启动
  `commands.execute(agent, line, [], signal)`，立刻回复
  `{type:"command-acked", token, requestId, started, name?, error?}`。执行结果不接受同步返回：
  `/compact` 可能跑几十秒，而 `command/run` / `command/done` 本来就是日志事件，行由
  `session.event` 正常流到 transcript。名字不在目录里时 `started:false` 并带回引擎侧原因。

前端对 `/` 的路由顺序是：本应用自己实现的五条（`file` / `plan` / `permission` / `model` /
`export`）→ 目录里的运行时指令（`goal` / `compact` 以及将来新增的任何名字；`feedback` 已被
本应用隐藏，见 §9.6）→
其余（含拼错的 `/foo`）当普通消息发给模型，与 dsh 的退路一致。`/plan` 在本应用是**切换**
（`/plan off` 强制退出，`/plan <文本>` 进入并把文本作为提示），`/permission` 不带参数时打开
同一张模式面板而不是直接改模式。

`assign` / `team` / `select-model` 在目标 Agent 还不存在时会排队，等 `session/created`
（Agent 发布后是 `agent/created`）再应用；`select-model` 走 `agent.model.select`，dsh 会把
选择写成持久的 `model/selection` 事件。新会话在第一条 prompt 前会先用
`session/working-directory/get` 建好 Agent（不触发 turn），应用选择并等到事件落定再发 prompt，
避免第一步仍然用运行时默认模型。

会话里或入队弹窗里选的模型/思考强度会同时通过 `agent_model_default_set` 把该供应商与模型
提到配置首位（应用规则是「顺序即默认」），后续新会话从它启动；已存在的会话保留自己的
`model/selection`，改默认值不会回写它们。

`start` / `end` / `usage` / `finish` 帧不产生增量，不向上转发；`end(committed)` 之后
必然跟一条已提交的 `assistant/message` 行，前端据此把 live 文本换成持久行。

### 8.3 持久行 `DshEntry`

按 `seq` 唯一；`at` 是事件自带 `time`（epoch ms）转成的 RFC3339 UTC（毫秒精度）。
`turn` / `step` 是 dsh 自己的 1 基计数（一步 = 一次模型请求），轨迹面板直接按它们分组，
不再从事件流里反推；`user/message` 本身不带这两个字段，取当时的计数。
计时字段都是事件自带的 epoch ms，缺哪个就省略哪个。

```jsonc
{ "kind": "user", "seq": 3, "at": "2026-11-16T12:00:00.000Z",
  "turn": 1, "step": 1, "text": "hello",
  // 可省略；prompt 带的图片，按消息顺序。字节在 dsh 的附件 store 里
  "images": [{ "attachmentId": "sha256:…", "mediaType": "image/png",
               "name": "shot.png", "width": 640, "height": 480 }] }

{ "kind": "assistant", "seq": 5, "at": "…", "turn": 1, "step": 1,
  "text": "…", "reasoning": "…",
  // 可省略。dsh 按消息上报用量，所以任何计数只会在一条回复落定时跳一次：
  "usage": { "inputTokens": 181, "outputTokens": 189, "totalTokens": 8306,
             "cacheReadTokens": 7936, "cacheWriteTokens": 0 },
  "provider": "opencode-go", "model": "deepseek-v4.1-flash",
  "startedAtMs": 1700000000000,     // 该次请求的 step/start
  "firstTokenAtMs": 1700000000250,  // 首个流式数据块
  "completedAtMs": 1700000000900 }  // assistant/message 落定

{ "kind": "tool", "seq": 6, "at": "…", "turn": 1, "step": 2,
  "callId": "call_1", "name": "bash",
  "args": "{\"cmd\":\"ls\"}",          // 模型产出的原始 JSON 字符串，由前端解析
  "status": "running",                 // running | ok | error
  "result": "file.txt",                // ok/error 后出现，字符串（工具结果的文本）
  "startedAtMs": 1700000001000,        // tool/call
  "endedAtMs": 1700000001026,          // tool/result，运行中省略
  "childSessionId": "…" }              // 仅 subagent/subagent_fork：subagent/catalog 的 childId

{ "kind": "turn", "seq": 0, "at": "…", "turn": 1, "state": "start" }   // state: start | end
{ "kind": "turn", "seq": 9, "at": "…", "turn": 1, "state": "end", "reason": "error",
  "error": "HTTP 500: upstream unavailable" } // reason = TurnEndReason.kind，error = reason.error.message

// 系统提示词（system/message）。只进轨迹，不进对话。
{ "kind": "system", "seq": 14, "at": "…", "turn": 1, "step": 1,
  "text": "You are an AI agent powered by DeepSeek Harness. …",
  "update": false }                    // 省略 = false；replace 型节点为 true

// 注入上下文（非人类来源的 user/message，或 developer/message）。只进轨迹。
{ "kind": "context", "seq": 15, "at": "…", "turn": 1, "step": 1,
  "text": "The working directory changed from …",
  "producer": "/new/cwd",              // 可省略；dsh contextProducer：变更路径 / 技能名 / 引用标签，否则 source.kind
  "form": "notice" }                   // 可省略；source.form 原样

// 请求头（request/header）：下一次请求的路由、容量与工具名（schema 不出日志）。
{ "kind": "request", "seq": 20, "at": "…", "turn": 1, "step": 1,
  "reason": "initial",                 // initial | resume | change | series
  "provider": "p1", "model": "m1", "effort": "high", "maxTokens": 4096,
  "tools": ["bash", "read"] }

// 请求级重试（llm/retry）。llm/retry-started 只标记等待结束，不产生行。
{ "kind": "retry", "seq": 21, "at": "…", "turn": 1, "step": 2,
  "provider": "p1", "retry": 1, "maxRetries": 5, "delayMs": 8000,
  "message": "HTTP 429", "code": "rate_limited", "status": 429 }

// 未产出回复的请求尝试（assistant/attempt）：失败、重试中被取消的流。
{ "kind": "attempt", "seq": 22, "at": "…", "turn": 1, "step": 2,
  "startedAtMs": 1700000000000, "endedAtMs": 1700000000500 }

// 压缩周期（compaction/start → summary → end），一行原地合并（同 tool 行）。
{ "kind": "compaction", "seq": 30, "at": "…", "turn": 2, "step": 0,
  "status": "ok",                      // running | ok | error
  "summary": "compacted summary",      // compaction/summary 到达后出现
  "shadowedTokens": 12345,             // 被替换范围的启发式 token 价
  "error": "…" }                       // compaction/end 携带错误时

// PTC 子调用（tool/ptc-dispatch-start + tool/ptc-dispatch），一行原地合并；
// parentCallId 指向父工具行的 callId。子调用不进模型上下文，只进轨迹。
{ "kind": "subcall", "seq": 40, "at": "…", "turn": 1, "step": 3,
  "callId": "run1:ptc:0", "parentCallId": "run1",
  "name": "bash", "args": "{\"cmd\":\"ls\"}",
  "status": "ok", "result": "file.txt",
  "startedAtMs": 1700000002000, "endedAtMs": 1700000002050 }

// 继承历史边界（session/end-seed）：这行之前是 fork 前缀 / 恢复的历史。
{ "kind": "seed", "seq": 4, "at": "…", "inherited": true }
```

规则（实现见 `crates/dsh-host/src/transcript.rs`）：

- `tool` 行使用 **`tool/call` 的 seq**；`tool/result` 到达时原地更新该行并以同一 `seq`
  重新发一条 `dsh://entry`。前端按 `seq` 覆盖即可，不要按到达顺序追加。
- 只有工具调用、没有文本/推理的 assistant 消息**不产生行**（对应的 `tool` 行已表达）。
- `user/message` 在 `data.source.kind == "user"`（无 `source` 的旧日志也按人类输入处理）时产生
  `user` 行；其他来源（`agent-instructions`、时间采样、工作目录变更、`host` 隐藏提示等）产生
  一行 `{ kind: "context", seq, at, turn, step, text, producer?, form? }`——对话区不渲染，
  轨迹可见（模型这一步还看到了什么）；`producer` 是 dsh `contextProducer` 的展示标签
  （变更路径 / 技能名 / 引用标签，否则 source.kind），`text` 为空不产生行。它们都**不进**
  `messageCount`、不影响标题。
- `data.source.kind == "subagent-settled"` 的 `user/message`（子 agent 结束通知落在父会话日志里）
  产生一行 `{ kind: "notice", seq, at, turn, step, text, summary, stopReason?, senderSessionId }`：
  `text` 是通知文本块，`summary` / `stopReason` / `senderSessionId` 来自 `source`（结束原因省略时
  键省略），它**不进** `messageCount`、不影响标题；`senderSessionId` 是子会话 id，前端据此把该行
  挂到子 agent 的轨迹组里。
- `developer/message`（会话增量变更，如工具集追加）同样产生 `context` 行，`turn`/`step`
  取事件自带值。
- `request/header` 产生一行 `{ kind: "request", …, reason, provider?, model?, effort?,
  maxTokens?, tools }`：`reason` 是 `initial`/`resume`/`change`/`series`；`tools` 只存工具名，
  schema/description 留在日志里。
- `llm/retry` 产生一行 `{ kind: "retry", …, provider, retry, maxRetries?, delayMs, message,
  code, status? }`（失败文本 + 等待事实）；`llm/retry-started` 与 `compaction/prune` 不产生行。
- `assistant/attempt` 产生一行 `{ kind: "attempt", …, startedAtMs?, endedAtMs? }`，计时取
  内嵌 stream 的首尾数据块时间。
- `compaction/start` 打开一行 `{ kind: "compaction", status: "running" }`（按 `compactionId`
  记录映射）；`summary` / `end` 到达时原地合并（summary 文本、`shadowedTokens`、error），
  并以各自的 seq 重发该行。start 丢失（旧日志）时 summary/end 直接触发开行。
- `tool/ptc-dispatch-start` / `tool/ptc-dispatch` 产生一行 `{ kind: "subcall", … }`，机制同
  `tool` 行（start 的 seq、dispatch 原地合并）；`arguments` 是日志里的归一化值（字符串原样，
  其他值紧凑重序列化）。
- `session/end-seed` 产生一行 `{ kind: "seed", seq, at, inherited? }`。
- `command/run` 打开一行 `{ kind: "command", seq, at, commandId, name, args?, status:
  "running" }`（按 `commandId` 记录映射）；`command/done` 到达时原地合并出
  `status: "ok" | "error"` 与引擎自己的 `text`，并以 done 的 seq 重发该行。两条事件都是
  **log-only**：没有 turn 包着它们，行也不计 `messageCount`，更不是用户气泡
  （上游 `recordInput: false` 的命令不带 `args`）。`done` 先于 `run` 出现（日志
  从中途开始）时丢弃——没有名字的行只画得出一个 `/`。
- `goal/change` 只更新会话的 `goal`（目标 id、objective、phase、轮次），**不产生行**；
  `clear` 把它清回 `None`。
- `system/message` 是一次请求实际渲染出的系统提示词，产生一行
  `{ kind: "system", seq, at, turn, step, text, update? }`：`turn` / `step` 取事件自带值，
  `surfaceOp` 不是 `append`（阶段切换或归一化重写）时 `update: true`。它**只进轨迹面板**，
  对话区按请求上下文处理（不渲染气泡、不计 `messageCount`、不影响标题）；归一化留下的
  空节点（`text` 为空）不产生行。
- `context` / `system` / `request` / `retry` / `attempt` / `compaction` / `subcall` / `seed`
  都是**轨迹专用行**：对话区（`groupTurns`）直接跳过，只有 `user` / `assistant` / `tool` /
  `turn` / `notice` / `command` 进对话。
- 文本只拼接 `text` 块；`image` 块另存为 `user` 行的 `images`（见 8.3 的 `user` 形状），
  UI 用 `dsh_attachment_image` 按 `attachmentId` 读附件 store 里的原图渲染缩略图，
  点击进全屏预览。只有图像的 prompt 也是合法输入（`text` 为空，标题退回图片文件名）。
  `file` 块仍需上传凭据，本应用不用它——文件引用一律走 `@path` 文本。
- 会话行（`DshSession`）带 `usage` 汇总：`turns` / `steps`（`turn/start`、`step/start` 计数）、
  累计四类 token、最近一次请求的 `provider` / `model` / `contextWindow`（来自 `request/context`）、
  生成速度 `tokensPerSecond`（**整段会话**的 `decodeTokens ÷ decodeMs`，来自 `sessionStats` 投影；
  不再按单条消息算，否则一次 4ms 的短回复会除出 10,000 tok/s）、
  首 token 平均等待 `ttftMs`（`ttftMs ÷ ttftSteps`，来自同一投影；投影前用
  `step/start → 数据块首帧` 的本地平均兜底）、
  模型总用时 `modelMs`（`step/start → 消息落定` 累加）。
  状态栏的缓存命中率 = `cacheRead ÷ (input + cacheRead)`，上下文占用只用运行时的
  `contextUsedTokens`（`contextPressure` 投影）。会话累计 `totalTokens` 会随轮次无限增长，
  不能当作占用估计；运行时未上报时显示待统计。
  快照重放靠 `seq` 去重，所以这些累计值不会重复计算。
- `stats` 帧另外补上 `systemTokens` / `toolsTokens` / `messageTokens`（`contextBreakdown`
  投影），三者相加就是最近一次请求的上下文构成；缺失时保持 0，由 UI 显示等待态。
- `model/selection` 只更新会话的当前路由（`DshSession.selection`），**不产生行**：它是
  「下一步用什么模型」的选择，不是已经发生的请求，所以不动 `usage` 的累计值。切换模型后
  dsh 会自动插入一条 `source.kind = "model-selection"` 的提示消息，按上面的规则也不会变成
  用户气泡。
- `plan/mode` 只更新会话的 `planActive`，**不产生行**；引擎在进入/退出计划模式时写入。
- 未知事件类型忽略，每种类型只记一条 debug 日志。
- 跨来源去重：快照与 `session.event` 可能重复同一 `seq`，只应用一次。

### 8.4 会话 `DshSession`

```jsonc
{ "id": "probe-1", "title": "hello", "updatedAt": "2026-11-16T12:00:00.000Z",
  "status": "idle", "messageCount": 1, "planActive": false,
  // 当前 todo 列表；还没有 todo/write 时为空数组
  "todos": [{ "content": "survey", "status": "in_progress" }],
  // 可省略；长期目标（goal/change），clear 后消失
  "goal": { "id": "g1", "objective": "ship v2", "phase": "active",
            "roundsStarted": 1, "maxRounds": 5 },   // phase: active | paused | blocked | complete
  // 以下两项可省略；仅子 agent 会话携带，根会话两者都不出现
  "parentSession": "root-1", "agentPreset": "author",
  // 可省略；还没有选择时为空，UI 退回 usage 或配置的默认模型
  "selection": { "provider": "opencode-go", "model": "deepseek-v4.1-flash",
                 "reasoningEffort": "high" } }   // status: idle | running | failed
```

- `title`：第一条人类 user 行的首行，最多 60 字符（超长以 `…` 结尾）；还没有 user 行时为空串，
  UI 自己渲染空态，不要伪造标题。
- `messageCount`：已提交的 user + assistant 行数（tool / turn 不计）。
- `status`：`turn/start` 或 `session.status(running)` → `running`；`turn/end` 且
  `reason.kind` 为 `error` / `blocked` → `failed`，其余 → `idle`；随后到达的
  `session.status(idle)` 是权威值，可把失败会话改回 `idle`（失败原因保留在 `turn` 行里）；
  运行时进程退出时，仍为 `running` 的会话改为 `failed`。从磁盘日志恢复（hydration）的
  会话不可能是运行中：未闭合的 `turn/start` 是崩溃残留，恢复后统一置 `idle`，否则 UI 会
  按几天前的时间戳一直计时。
- `updatedAt` 是固定宽度的 RFC3339（毫秒、UTC），字典序即时间序；列表按它降序。
- `selection`：会话当前的模型选择（`model/selection` 事件的 `data`），不带 effort 表示适配器
  默认。它是**会话级**的：切换只影响这一个会话，并随会话日志持久化；SDK 在 resume 时会把路由
  重置成运行时默认，所以 Rust 在 resume 前先快照、下一次 prompt 前再恢复。
- `planActive`：引擎原生 plan mode 的状态（`plan/mode` 事件），随会话日志持久化；批准
  `exit_plan_mode` 的 review 后自动变回 `false`。
- `todos`：会话当前 todo 列表，`todo/write` 事件整表替换（最新一次写入生效）；它是日志态，
  **不产生行**，`status` 原样是 `pending` / `in_progress` / `completed` 字符串。fold 语义与
  dsh 自己的 `todos` projection 一致：下一个 `turn/start` 清空（`turn/end` 保留已完清单可见）。
- `parentSession` / `agentPreset`：子 agent 会话（日志 header `origin === "subagent"`）的父会话
  id 与启动 preset，来源是日志 header（hydration）与桥的 `session-meta` 帧（live）；两者省略即
  根会话，`parentSession` 存在本身是子会话的判据。

### 8.5 实时增量 `DshStream`

```jsonc
{ "sessionId": "probe-1", "attemptId": "probe-1:1", "revision": 12, "index": 7,
  "delta": { "type": "text", "text": "你" } }
{ "sessionId": "probe-1", "attemptId": "probe-1:1", "revision": 13, "index": 8,
  "delta": { "type": "reasoning", "text": "…" } }
{ "sessionId": "probe-1", "attemptId": "probe-1:1", "revision": 14, "index": 9,
  "delta": { "type": "tool-call", "callId": "call_1", "name": "bash",
             "arguments": "{\"cmd\":" } }
```

- **不持久**：只用于流式渲染。live 文本按 `(sessionId, attemptId)` 分组并**追加**；
  `revision` 是每帧递增的序号，同一次尝试内持续变大，不能作为"替换"的信号。
  真正的新尝试是 `attemptId` 变化（`<sessionId>:<attempt>`），此时先清空再追加。
- 已提交的 `assistant` 行到达后丢弃对应的 live 文本，并记住该 `attemptId` 已结算；之后迟到的
  同 attempt delta（流走 TCP、提交走 stdio，跨通道可能乱序）直接丢弃，不能重建 live。
  `turn/end` 到达后清空该会话所有 live。
- live 对**所有会话**累积，不只当前选中的会话：切换任务再切回来时，已经流过的文本仍然在。
- 工具的 `tool` 行提交后，按 `callId` 把它从 live 的工具列表里移除；轨迹展开时同一个调用只留一行。
- 插件不合并 delta（每帧一行）；Rust 也不合并，`index` 保留上游含义。

### 8.6 Tauri 事件与命令

事件（UI 只渲染 `entry` / `stream` / `sessions`，不要从原始事件重建状态）：

| 事件 | 载荷 |
| --- | --- |
| `dsh://entry` | `{ sessionId, entry: DshEntry }`（tool 行更新会再次发送） |
| `dsh://stream` | `{ sessionId, stream: DshStream }` |
| `dsh://sessions` | `{ sessions: DshSession[] }`（新增会话、标题/状态/计数变化时） |
| `dsh://approval` / `dsh://question` | 见 4.4，回执按 `rpcId` |
| `dsh://request-settled` | `{ rpcId }`：该请求已在别的面（胶囊 / 手机 / 主窗口）作答，或运行时退出清空了 pending；各面据此撤卡 |
| `dsh://status` / `dsh://ready` / `dsh://error` | 运行时状态机 |

命令（桌面 `invoke` 与手机 `feature_router` 的 `dsh_*` 是同一实现）：

| 名称 | 入参 | 返回 |
| --- | --- | --- |
| `dsh_status` | — | `DshStatus`（`restartRequired: boolean` = 运行时没能热更新启动类配置，兜底提示重启） |
| `dsh_start` / `dsh_stop` | — | `DshStatus` |
| `dsh_restart` | — | `DshStatus`；持同一把启动锁执行 stop → start，兜底用（模型/团队默认已热更新） |
| `dsh_session_cancel` | `{ sessionId }` | `{ ok: true }`；只停当前回合，不改任务 workflow；同会话的 pending 请求一并结算 |
| `dsh_session_retry` | `{ sessionId }` | `{ sessionId, ok: true }`；让运行时重试上一回合（必要时先恢复会话与 cwd） |
| `dsh_sessions` | — | `{ sessions: DshSession[] }`（按 `updatedAt` 降序） |
| `dsh_session_entries` | `{ sessionId, sinceSeq? }` | `{ sessionId, known, entries: DshEntry[], lastSeq }`（`known: false` = 运行时没见过该会话，UI 回退而不是报错；带 `sinceSeq` 时返回**最后一次更新事件 seq > sinceSeq** 的行——`tool` 行保留 `tool/call` 的 seq，结果到达时原地更新，所以不能按行自身 seq 过滤，否则增量读取永远看不到工具结果；`lastSeq` 是已应用事件的最大 seq，小于本地值时说明运行时重启过，回退全量读） |
| `dsh_new_session` | `{ project?: { kind: "tapd" \| "local", id } }` | `{ sessionId }`（空会话，已进入列表；给了 project 就绑定分组与默认 cwd） |
| `dsh_projects` | — | `{ projects: [{ kind, id, name, repoPath }] }`；已配置仓库的 TAPD 项目 + 全部本地项目 |
| `dsh_chat_worktree` | `{ sessionId, enabled }` | `{ task }`；只对 `kind: chat` 生效，建 / 删该会话的 worktree |
| `dsh_session_dir` | `{ sessionId }` | `{ path, exists }`；会话实际 cwd（worktree / 项目仓库 / chat scratch） |
| `dsh_pending` | — | `{ requests: PendingRequest[] }`（见 8.7） |
| `dsh_prompt` | `{ sessionId, text, images? }` | `{ sessionId, receipt }`；必要时先启动运行时。`images` 是 `{ data, mimeType, name? }`（base64，无 `data:` 前缀），只支持 png/jpeg/webp/gif；可以只发图片不发文本 |
| `dsh_steer_prompt` | `{ sessionId, text, images? }` | `()`；「立即」的降级路径：客户端正常先 `dsh_session_cancel` 并等回合结束再 `dsh_prompt`，只有回合拒绝停止时才走 `steer` 控制帧插进正在跑的回合（下一次工具调用后生效），回合已结束则退化成普通 follow-up；桥接不在线时报错，调用方回退到 `dsh_prompt` |
| `dsh_commands` | `{ sessionId? }` | `{ commands: [{ name, description, inputHint? }] }`；引擎的指令目录（省略 `sessionId` = 全局层） |
| `dsh_command_run` | `{ sessionId, line }` | `{ sessionId, name }`；只等准入，结果按 `command` 行回来；未知名字报错而不是退回 prompt |
| `dsh_attachment_image` | `{ attachmentId, mediaType }` | `data:` URL（`<data_dir>/dsh/home/attachments/v1/objects/<sha[:2]>/<sha>`，同 24 MiB 上限） |
| `dsh_session_export` | `{ sessionId, dir }` | `{ sessionId, path, bytes, zipped }`；把原始会话日志打成 ZIP（没有 `ditto` 时保留目录） |
| `dsh_prompt_history` | `{ limit? }` | `{ prompts: string[] }`；跨会话最近的输入（`dsh_prompts` 表，去重、倒序） |
| `dsh_queue_load` | — | `{ queues: [{ sessionId, items, pause }] }`；上次运行留下的输入框队列（`dsh_queues` 表，`items` 是 UI 的 JSON 数组，图片字节在里面） |
| `dsh_queue_save` | `{ sessionId, items, pause? }` | `()`；整体替换该会话的队列，`items: "[]"` 删除该行 |
| `dsh_select_model` | `{ sessionId, provider, model, reasoningEffort? }` | `{ ok: true }`；会话级切换，写进该会话日志；路由不在运行中的目录里时报可读错误（先保存模型设置，目录会热更新） |
| `dsh_models_discover` | `{ provider?, baseUrl, api, apiKey? }` | `{ models: [{ id, name?, contextWindow?, maxTokens? }] }`；宿主直接 `GET` 端点列表，**不依赖运行时**（openai-completions / openai-responses / anthropic-messages / google-generative-ai） |
| `dsh_worktrees` | — | `{ root, worktrees: [{ sessionId, path, updatedAt, title, project, repoPath, orphan }] }`；磁盘上残留 / 使用中的 worktree |
| `dsh_worktree_remove` | `{ path }` | `{ path }`；只接受应用 worktree 根内的路径 |
| `dsh_plugins` | — | `{ entries }`；运行时 Loader 实际组成的插件（会先确保运行时就绪） |
| `dsh_tools` | — | `{ tools }`；新会话继承的工具注册表，带 `when` 条件的标 `conditional` |
| `dsh_session_mode_get` | `{ sessionId }` | `{ sessionId, mode }`；`mode: null` = 继承默认；读 `dsh_session_modes` |
| `dsh_session_mode_set` | `{ sessionId, mode?, plan? }` | `{ sessionId, mode, plan }`；`mode` 写库并推 `mode` 帧，`plan` 推 `plan` 帧；两者都在下一次工具调用/下一步生效，不需要重启 |
| `dsh_approval_answer` | `{ rpcId, outcome }` | `{ ok: true }` |
| `dsh_question_answer` | `{ rpcId, answers }`（`answers: null` = 取消） | `{ ok: true }` |
| `dsh_prepare` | — | `PayloadReport`；校验并解压 payload（桌面 Tauri 命令，不走 feature dispatch） |
| `dsh_file_target` | `{ sessionId, path }` | `FileTarget`；把会话内的相对路径解析成可打开的目标（桌面 Tauri 命令） |

补充：

- `dsh_prompt` 对 `kind: "chat"` 的会话先创建并 assign 独立目录
  `<data>/dsh/chats/<sessionId>`；没有项目的自由会话不读写任何真实仓库。运行时进程的默认
  cwd 也是 `<data>/dsh/workspace`。
- `dsh_file_target` 先剥掉 Markdown 的行号锚点（`#L497-L516` / `#lines-12`），再按会话
  当前执行目录解析相对路径；绝对路径若写的是主仓库或旧 worktree，会把同一相对路径映射到
  当前 worktree/仓库里存在的副本，找不到才回退原路径。
- 桌面专属（不在手机白名单）：`dsh_restart`、`dsh_session_retry`、`dsh_session_dir`、
  `dsh_models_discover`、`dsh_worktrees`、`dsh_worktree_remove`、`dsh_plugins`、`dsh_tools`、
  `dsh_task_delete`、`dsh_prepare`、`dsh_file_target`；手机白名单以
  `companion/feature.rs` 的 `ALLOWED_FEATURES` 为准。
- 手机会话页使用 `dsh_session_cancel`（发送键的停止态）、`dsh_select_model` +
  `dsh_session_mode_get/set`（输入框工具条上的模型/模式选择）与
  `settings_agent_models`（脱敏模型目录，无 apiKey/protocol）。

### 8.7 阻塞请求快照 `dsh_pending`

事件可能在页面打开之前到达（例如手机发起、桌面还没进 Agent 页），所以阻塞请求必须可查：

```jsonc
{ "requests": [
  { "rpcId": 12, "sessionId": "s1", "kind": "approval",
    "request": { "sessionId": "s1", "toolName": "bash", "callId": "c1", "reason": "…" } },
  { "rpcId": 13, "sessionId": "s1", "kind": "question",
    "request": { "requestId": "q1", "sessionId": "s1", "questions": [ … ] } }
] }
```

- 唯一 owner 是 `RuntimeState.pending`：请求到达时登记、`dsh_approval_answer` /
  `dsh_question_answer` 成功时移除、运行时退出或 `dsh_stop` 时清空。
- `user-question.cancelled` 是运行时撤回问题：按 `requestId` 从 pending 移除并发
  `dsh://request-settled`，否则主窗口/手机会一直挂着已经失效的问题卡片。
- `dsh_session_cancel` 停止某会话的回合时，该会话的 pending 请求一并结算。
- 桌面在 Agent 页 bootstrap 时拉一次并喂给与实时事件相同的 reducer；手机在每次会话轮询时拉取。
- 顺序：先登记再发事件，所以事件到达后立刻查快照也能看到同一条。

### 8.8 当前未实现（UI 不要假设）

- 归一化视图只在内存中；App 重启后需要等新快照/事件重建（dsh 自己仍持久化会话）。
- 没有历史分页：快照是全量 `snapshotEvents()`，大仓库会话首次连接会一次推完。
- file 内容块未实现（图片已实现，见 §8.3 的 `user.images`）。子 agent 会话树已实现：`crates/dsh-host/src/transcript.rs` 按
  `origin: "subagent"` / `parentSession` 记录子会话，把 `subagent` / `subagent_fork` 调用与
  `subagent/catalog`（`childId` 直接绑到调用行）、`subagent-settled` 通知归一化；
  `apps/shared/agent/subagents.ts` 用 `senderSessionId` 精确配对，组装成可折叠的子会话行，
  父行在子会话运行时就存在（可展开看子 transcript），
  `apps/companion/src/pages/agent/TurnStack.tsx` 复用同一视图。
- `assistant/attempt`（失败/被取消的模型尝试）与 `session/title` 被忽略：模型失败只通过
  `turn` 行的 `reason` 呈现，标题由第一条人类 user 行生成（不用 dsh 自带的标题投影）。
- 未做 token 侧合并（见 8.5），高吞吐模型下 NDJSON 行数等于 delta 帧数。

## 9. 任务工作流与权限模式（P3 / P4 契约）

> **2026-11-18 起，任务工作流以 [`docs/AGENT_TASK_FLOW.md`](AGENT_TASK_FLOW.md) 为准。**
> 统一任务列表、桥、权限、审批、团队仍按本节实现；非 Worktree 流程、旧 `awaiting_merge`
> 与自动收尾相关描述已被新契约取代。

本节描述 P3/P4 的实现；`DshTask` 的前端类型以
[`AGENT_TASK_FLOW.md` §12.1](AGENT_TASK_FLOW.md#121-前端类型) 为准，实现分别落在
`dsh/policy.rs`（P3）与 `dsh/tasks.rs`（P4）。

### 9.1 统一任务 `DshTask`

一个列表项 = 一条 dsh 会话 + 我们附加的任务元数据。运行时不再区分
「运行中 / 待审核 / 历史」三个清单，全部由 `workflow` 字段表达。

```jsonc
{
  "id": "<dsh session id>",
  "kind": "chat" | "bug" | "local_item",
  "project": { "id": "45336192", "name": "UU-Rust", "kind": "tapd" }
           | { "id": "lp_…", "name": "test", "kind": "local" }
           | null,                       // 无项目的自由会话
  "title": "登录崩溃",                    // bug 标题 / 事项标题 / 首条用户消息
  "bugId": "11223344",                   // kind=bug 才有
  "workflow": "queued" | "running" | "awaiting_review" | "finalizing"
            | "done" | "failed" | "canceled",
  "status": "idle" | "running" | "failed", // dsh 会话实时状态
  "repoPath": "/repo",
  "worktreePath": "<data>/worktrees/<session id>",  // 工作流任务与开了 Worktree 的自由会话才有
  "branch": "tapd/11223344-…",
  "jsonPath": "/…/bug.json",
  "createdAt": "RFC3339", "updatedAt": "RFC3339",
  "messageCount": 3,
  "changes": { "files": 2, "additions": 30, "deletions": 4 } | null,
  "review": { "summary": "…", "verification": "…", "risks": "…", "files": ["src/a.rs"] } | null,
  "finalize": { "step": "commit" | "merge" | "cleanup" | "writeback" | null,
                "error": "…", "instructions": "…", "notice": "…" } | null,
  "git": { "start": "…", "commit": "…", "merge": "…" },
  "writeback": { "comment": true, "statusFrom": "…", "statusTo": "…" },
  "direct": false                          // 本轮在主仓库直接工作，收尾跳过 merge
}
```

`git` / `writeback` / `direct` 由宿主在返回任务时从内部 `TaskMeta` 派生，不重复落库。

自由会话同样进这个列表：`kind: "chat"`、`project: null`，`workflow` 保持 `running`
（列表不显示 chip，只显示实时状态点），标题取第一条人类消息的首行（≤60 字）。
它在回合结束后不做 worktree / 审核判定——没有仓库可审，但仍会更新 `messageCount` /
`updatedAt`，列表排序与时间不会停在第一条消息。

`status` 是运行时覆盖后的实时值；`workflow` 只是任务生命周期。UI 判断「是否在运行 / 能否停止」
必须读 `dsh://sessions` 里的会话状态，不能读 `workflow`：任务第二轮、第三轮运行时
workflow 可能已经是 `awaiting_review`。任务行的状态点、时间和排序都用会话行的覆盖值。

迁移规则（`can_move` 单一入口，终态防回退；完整边界见 `AGENT_TASK_FLOW.md` §3）：

- 创建：`bug` / `local_item` 任务先导出（`bug.json` / `quest.json`），在独立 worktree 中
  建好分支并把会话 cwd 指过去，然后按执行槽位排队（`queued`）。自由会话没有 workflow。
- `queued → running`：调度器拿到执行槽位后发送提示词。
- `running → awaiting_review`：`task_submit` 或 `turn/end` 结算时有改动；无改动 → `done`。
- `awaiting_review → finalizing`：`dsh_task_approve` 接受审核；**approve 拒绝有活跃回合的会话**
  （`dsh.task.approve.busy`），因为提交是对当前树的快照，回合继续写会让快照之后的内容在
  合并时被丢掉。自由会话不能 approve。
- finalizing 链按 `commit → merge → cleanup → writeback` 自动执行，成功才置 `done`；
  直接轮次（`direct`，worktree 已合并删除后继续工作）跳过 merge。任一步失败停在 `finalizing`，
  `finalize.step` 记录失败步骤，`dsh_task_retry_finalize` 从该步骤幂等重试。
  `finalizing` 不允许取消（改动可能已合并）。
- `dsh_task_cancel` 取消本地事项任务会把事项退回 attach 前的状态并清掉任务链接。
- 失败只在准备阶段（导出 / worktree / 启动）置 `failed`；运行中的模型失败仍由 `turn` 行为准。
- 旧行（例如 `workflow: "awaiting_merge"`）不迁移：只反序列化当前 shape，读不出的行跳过并记日志
  （`task_store::load_all`）。

### 9.2 命令面（桌面与手机都经 `feature_command` 调同一实现）

| 名称 | 入参 | 返回 |
| --- | --- | --- |
| `dsh_tasks` | — | `{ tasks: DshTask[] }`（按 `updatedAt` 降序） |
| `dsh_task_enqueue_bug` | `{ workspaceId, bugId, extraPrompt?, attachments?, team?, model? }` | `{ task }`（可能 `queued`） |
| `dsh_task_enqueue_local` | `{ projectId, itemId, extraPrompt?, attachments?, team? }` | `{ task }` |
| `dsh_task_approve` | `{ sessionId }` | `{ task }`；`awaiting_review → finalizing`，随后 finalizing 链自动完成 |
| `dsh_task_retry_finalize` | `{ sessionId }` | `{ task }`；从 `finalize.step` 幂等重试 |
| `dsh_task_cancel` | `{ sessionId, stash? }` | `{ task }`；终态取消是 no-op |
| `dsh_task_changes` | `{ sessionId }` | `{ files: DshTaskFile[], truncated }` |
| `dsh_task_diff` | `{ sessionId, file? }` | `{ diff, truncated }`（统一 diff 文本） |
| `dsh_task_resume` | `{ sessionId }` | `{ task }`（恢复 dsh 持久化会话） |
| `dsh_task_delete` | `{ sessionId }` | `{ sessionId }`；运行中的任务拒绝；删行、日志目录与 chat scratch 目录；未完成的本地事项任务恢复 attach 前的状态 |
| `dsh_policy_get` / `dsh_policy_set` | `{ mode }` | `{ mode }`；写 `agent.json` 的默认模式并推 `default-mode` 帧，立即作用于没有会话覆盖的会话 |

事件：`dsh://tasks { tasks }`（列表变化），其余沿用第 8 节。

持久化：`cache.sqlite3` 的 `dsh_tasks` 表（当前 schema 12），元数据进库，transcript 仍由 dsh 自己保存。
重启后 `dsh_tasks` 提供列表；打开任务时按需 `dsh_task_resume`。

### 9.3 权限模式

| 模式 | 行为 | 判定 |
| --- | --- | --- |
| `auto`（默认） | 只在有风险时请求授权 | 命中「硬 / 软」规则 → `ask`；路径类规则交给引擎沙箱 |
| `notify` | 全部放行，执行前推一条通知 | 每次文件变更 → 通知；命中硬 / 软规则 → 通知（均不阻塞） |
| `full` | 除硬黑名单外全部放行 | 仅命中硬规则 → `ask` |

- 规则由 `dsh/plugins/tapd-policy` 在 `tools/pre-execute` 判定，返回
  `{kind:'allow'|'ask'|'deny'}`；`ask` 走 `user-approval` → 我们的审批卡。
- 硬规则：`rm -rf /`、`mkfs`、`dd` 写磁盘、`sudo`、`git push --force`、
  `DROP TABLE`、`curl … | sh`、写 `~/.ssh` / `~/.aws` / keychain、`chmod -R 777 /`。
- 软规则：工作区外写入、删除工作区文件、安装依赖、`git push`、网络上传。
- 写目标是按命令段取的：只有重定向的文件和写命令（`rm`/`cp`/`mv`/`tee`…）的路径参数算写入，
  `2>/dev/null`、`ls`/`find` 的操作数、`/dev/*` 都不算。
- 模式同时决定**引擎自己的沙箱**（`sandbox/mode` 事件，会话级、可重放）：`auto` 保留
  `workspace-write`，路径类规则（工作区外写入、凭证路径）因此交给沙箱去拦——它本来就会为同一
  次写入弹一次审批，我们也弹就是两张卡；`notify` / `full` 切到 `danger-full-access`，
  否则「全部放行」仍会被引擎拦下。
- 提示词只要求模型「改代码 + 跑测试」，明确不 commit、不 push、不写 TAPD：提交、合并与回写
  由宿主在审核后确定性地做。仍带 `tapd_add_bug_comment` / `tapd_update_bug_status` 等旧工具的
  模板会被判定为失效并替换成新默认模板（校验而非迁移）。
- 模式是**会话级**的：`agent.json.permissionMode` 只是默认值（启动时的
  `TAPD_DSH_PERMISSION_MODE` 与 `dsh_policy_set` 的 `default-mode` 帧），会话覆盖存在
  `dsh_session_modes`（当前 schema 12），由 `dsh_session_mode_set` 推 `mode` 控制帧。
  `tools/pre-execute` 每次调用都读当前模式，所以切换在**下一个工具调用**生效，不需要重启。
- 会话选择器另有「计划模式」：走引擎原生 plan mode（`plan` 控制帧 → `ctx.planMode.set`），
  退出由 `exit_plan_mode` 的 review 提问卡批准；plan 激活期间 `tapd-policy` 额外拒绝
  `write` / `edit` / `apply_patch` / `str_replace_editor`，bash 不拦（引擎本身是提示级约束）。
  `plan/mode` 事件进 `DshSession.planActive`，选择器据此回显。
- 默认模式改动通过 `default-mode` 帧立即作用于没有会话覆盖的会话；模型目录与
  「团队协作」默认值也通过上表的 `models` 帧热更新（`configEditor` 改写 profile 行），
  改动后不需要重启运行时；`restartRequired` 只在运行时没接住热更新时作为兜底提示。
- 不做模型审查：规则是确定性的，零 token，可单测。若以后要模型审查，
  再挂上游 `dsh-experimental-auto-review` 作为 `auto` 的一层。

### 9.4 胶囊与移动端

- 审批：胶囊 AI 卡（`notification::raise_ai`），动作「允许一次 / 拒绝」，
  回执走 `dsh_approval_answer`；超时/关闭不放行。
- 提问：单问题单选 → 直接在胶囊作答；多问题/多选 → 胶囊只提示
  「需要你选择 N 项」+「去处理」，主窗口打开对应会话的 QuestionSheet。
- 胶囊卡的动作：默认挤在底部一行；`stack_actions` 的卡（提问选项，或 MCP
  动作带了 `description`）改成**每个动作一行、固定占满卡宽**，说明作第二行
  小字。标签与说明都只占一行，放不下时靠 `ScrollingName` 在鼠标停稳 0.5 秒
  后按固定步进滚到末尾；行数会带进胶囊高度（`island_window::geometry`）。
- 提问卡最后还有「其他答案」输入框（`allow_custom`）：胶囊平时不抢键盘
  （`canBecomeKeyWindow = NO`），输入框获得焦点时由 `set_answer_focus` 临时
  放开并激活应用，提交后把键盘交还之前的应用；回包是 `answer_item.custom`，
  与主窗口 QuestionSheet 走同一条 `dsh_question_answer`。
- `notify` 模式：每次文件变更（写/改/应用补丁、带写入的 shell 或 `sed -i` 等）
  与其它风险操作执行前推一张非阻塞通知卡（不等待）。
- 手机：任务页可回答审批与提问（`dsh_approval_answer` / `dsh_question_answer`），
  Agent tab 用角标显示待处理数量；PWA 没有系统推送，进程内轮询为准。

### 9.5 Agent Teams（P5）

团队协作默认关闭；开启后按会话持久化（dsh 的 `team/mode`），重启沿用。

```jsonc
// dsh_team_get { sessionId } / dsh_team_set { sessionId, enabled } → { team }
{
  "sessionId": "…",
  "enabled": false,
  "tasks": [
    { "id": "task-1", "subject": "改登录页", "description": "…",
      "status": "pending" | "in_progress" | "completed",
      "ownerId": "<subagent session id>", "ownerName": "架构/author",
      "blockedBy": [], "writeScopes": ["src/login"], "ready": true }
  ],
  "failure": "…"                       // 投影自身报错时才有
}
```

- 事件 `dsh://team { sessionId, team }`：连接、Team 开关、任务/归属变化时推送。
- 运行行已在 `dsh-sdk-app` 的 profile 里（`agent-team` + `tool-agent-team`），
  `defaultEnabled` 由「团队协作」开关写入；P5 不新增依赖。
- 开启团队不再向会话追加任何名单消息：dsh 的 Team 没有成员名册，任务按 `ownerName`
  指向现存的子 agent；把同事写进提示词只会得到无法解析的 owner。同事通过
  §4.5.1 的 agent preset 变成可指派的子 agent，lead 在 `subagent` 里显式传 `agent_preset`。
  同事名单只在「团队协作关闭」的单人路径里进入提示词（技能包 `SKILL.md` 路径由 agent 自己读）。
- 会话优先：任务会话默认继承配置；自由会话（chat）默认关闭，输入框上方的「同事协作」
  开关按会话写入 `team/mode`，之后重启沿用；开启后同一条栏里出现「会话 / 任务板」切换，
  chat 默认停在会话（任务会话默认停在任务板）。第一次发消息前只是草稿状态，选择随新会话落盘。
- 任务板不创建独立工作目录；成员共用当前 checkout（worktree 语义不变）。

### 9.6 输入框的 `/` 与 ↑

输入框的两个键盘面板都只是前端状态，不新增后端契约（数据来自 §8.2 的 `commands` /
`command-run` 与 §8.3 的 `command` / `goal` 行）：

- **`/` 面板**：草稿匹配 `^/[^\s]*$` 时浮在卡片上方，分「添加」（`file` `goal` `plan`）与
  「指令」（`compact` `permission` `model` `export`）两组——`feedback` 由引擎注册但这里隐藏
  （`HIDDEN_COMMANDS`）。行 = 中文本地化名 + 英文命令名 + 描述（引擎行再补 `inputHint`）。`↑`/`↓` 选择、`Enter`/`Tab` 执行或插入、
  `Esc` 收起（同一个草稿不再自动弹回，继续输入才重新出现）。目录按会话懒加载，失败时只留
  本应用的七条，所以运行中/未启动都不会出现空面板。
- **执行语义**：有输入的（`goal`）只把 `/name ` 写进草稿；无输入的立即执行；
  `model` / `permission` 打开输入框下方同一个选择面板（`openSignal` 计数触发，不复制第二份
  模型/模式列表）；`file` 打开系统选择器：图片变成真正的附件（见下），其余路径按引擎的引用
  文法插入为 `@path`（会话 worktree/仓库根下的用相对路径，含空格用 `@"…"`）；`export`
  选目录后用 `ditto` 打包原始
  会话日志并在 Finder 中选中。
- **`↑` 面板**：草稿为空时按 `↑` 打开，行是本会话已提交的 user 行 + 未回显的 pending +
  `dsh_prompts` 表里的跨会话最近 50 条（按文本去重、倒序）。`↑`/`↓` 选择、`Enter`/点击填入
  草稿（只填不发）、`Esc` 关；打开后继续打字就是过滤。
- 对话区把 `command` 行渲染成一条轻量状态行（`/名字 参数` + 引擎结果文本，失败为红色），
  不折进「已工作」——命令不属于某一轮的工作；`goal` 显示在输入框下方的状态行里。
- **`@` 面板**：`@` 出现在词边界时弹出，按会话执行根（worktree → 仓库 → chat scratch）
  搜索文件并插入 `@path`（含空格自动加引号）。搜索在 Rust（`dsh/mentions.rs`，`dsh_mentions`
  命令）：git 仓库走 `git ls-files --cached --others --exclude-standard`，否则按 dsh 的排除表
  有界遍历；每个根缓存 10 秒，排序沿用 dsh 的名字/路径/子序列打分。行的 `kind` 是开放枚举，
  `plugin` / `conversation` 已预留（面板与协议无需再改），目前只有 `file` 有 provider。
- **变更卡片**：每轮结束在对话里给一张默认收起的卡片（`修改 N 个文件 +X −Y`），展开逐文件列出
  路径与增删行，点击用工作台打开。数据由前端从本轮已提交的 `write` / `edit` /
  `apply_patch` / `str_replace_editor` 调用投影（`apps/shared/agent/changes.ts`），不依赖运行时
  服务；`bash` 里的改动不计入（无法可靠归因）。
- **图片与 `@` 引用**：输入框可粘贴图片，或由 `/file`、回形针按钮挑选（不支持拖拽）；它们作为附件
  （base64 → `session/query` 的 image 块）随消息发送，回显后用户气泡里显示缩略图、点击进全屏
  预览（`dsh_attachment_image` 从附件 store 读回原图）。`@path` 引用在气泡里渲染成文件卡片，
  点击按会话根解析后用工作台打开。带图片时不能提交 `/` 指令（提示「指令不能带图片」）。
