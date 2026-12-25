# PeerBridge — DeepSeek & Codex 双向协作桥

只在 **DeepSeek Harness 安装一次**的标准插件，连接本机 Codex 与 DSH，提供双向消息、工程与会话管理，以及双向的会话模型和推理强度选择。启用时自动登记 Codex HTTP MCP，使用宿主运行时；无需第二个应用、常驻 Hub、全局 Node.js 或手工复制网关 token。

原名 DSH Codex Bridge，来自 [Codex DeepSeek Bridge](https://github.com/qiuYliangM/codex-deepseek-bridge) 的插件分支。当前版本 **0.8.0**，包名继续使用 `peerbridge-dsh-plugin`，便于原插件升级；旧系统安装器不包含在本项目中。

## 安装

需要两个客户端安装在同一台机器、同一 OS 用户下，且 Codex CLI 可用。兼容 DSH `>=0.2.2-rc.4 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0`、Node.js 22.19+ 的宿主。其他宿主版本会由安装器检查兼容性，不建议强制跳过。

```sh
dsh plugin --profile desktop add github:qiuYliangM/dsh-codex-bridge#v0.8.0
```

Web 版把 `desktop` 改成 `web`。此仓库根目录就是可安装的 bundle，没有安装期构建脚本。首次启用后重载 Codex 工具；宿主提示需要重启时重启 DSH。安装过程不发送模型消息。

也可下载 [发布包](https://github.com/qiuYliangM/dsh-codex-bridge/releases)。DSH Desktop 0.31.7 启动时会误清理本地 `.tgz` 依赖，请先解压到长期保留的目录，再通过插件页或 CLI 安装目录：

```sh
mkdir -p ~/.local/share/dsh-codex-bridge/0.8.0
tar -xzf /path/to/peerbridge-dsh-plugin-0.8.0.tgz --strip-components=1 -C ~/.local/share/dsh-codex-bridge/0.8.0
dsh plugin --profile desktop add ~/.local/share/dsh-codex-bridge/0.8.0
```

保留该目录，升级使用新版本目录。不要同时启用旧 stdio 桥与新 bundle；旧安装器拥有的标记 patch 会迁移。源代码和发布包均不包含两个客户端或账户凭据。

在 DSH 发现页添加维护者插件源的方法，以及社区收录状态说明，见 [插件中心](docs/market.md)。

## 使用

从 0.7.2 起，两端的工具描述会提示 Agent 优先复用用户为当前任务或目标会话明确选择的可用模型。没有可用选择，或要求切换但未指定新模型时，先展示模型和服务商供用户选择。仅继承默认值不算用户选择。弹窗依赖宿主和 Agent 的支持，无法弹窗时提示在聊天中询问。

从 0.8.0 起，两端各提供 14 个工具。Codex 通过 MCP 服务 `deepseek-peer` 调用 DeepSeek Harness，工具名为 `peer_*`。DSH 调用 Codex 的工具名为 `codex_peer_*`，例如 `codex_peer_send`。以下表格使用 Codex 端的名称。

升级后请刷新两端的工具列表，并将 DSH 自动化脚本中的 `peer_*` 改为 `codex_peer_*`。Codex 侧引用旧服务名的规则也需改用 `deepseek-peer`。自动配置只迁移能验证归属的旧连接。自定义服务名仍可使用，手动配置的用户可显式设置 `mcpServerName: peerbridge` 保留原路径。

已知目标时直接传入精确工程和会话：

```json
{"workspace":"对方 workspaceId 或精确绝对路径","session":"该工程下的 sessionId","text":"请检查当前工程"}
```

`peer_send`、`peer_ask` 必须同时提供工程和会话。目标不存在、已归档或会话不属于该工程时返回错误；用查询/创建工具自行处理，不猜测默认目标或自动创建。

| 工具 | 用途 |
| --- | --- |
| `peer_status` | 查看连接与能力 |
| `peer_workspaces` / `peer_create_workspace` / `peer_rename_workspace` | 列出、新建、改名工程 |
| `peer_sessions` / `peer_create_session` / `peer_rename_session` / `peer_archive_session` | 列出、新建、改名、归档或恢复会话 |
| `peer_send` | 将消息排队；回执不代表模型已完成任务 |
| `peer_ask` / `peer_answer` | 有超时、取消和问题 ID 关联的问答 |
| `peer_events` | 查看共享时间线 |

原生 Codex MCP 每次请求的 `_meta.threadId` 和 DSH 工具执行上下文自动提供来源会话。手填 `sourceSession` 与宿主来源冲突会报错。HTTP MCP 的连接会话 ID 不用于识别聊天。来源标签不是身份认证；返回目标仍需显式传入，结构化收件箱与 `peer_reply` 尚未实现。

新工程不会生成代码或发开场消息。Codex 桌面登记通过现有目录入口，可能选中工程并需要用户信任；不修改客户端二进制或状态文件。后台登记和桌面名称同步分开报告，未完成时不会声称成功。详情见 [运行边界](docs/behavior.md)。

Codex 新建空会话可能不进入原生聊天列表。创建回执的 `created: true` 只表示后台创建，`completed: false` 与 `session.desktopSync` 单独说明界面尚未确认；桥接列表补全出的空会话会标为 `not-listed`。匹配本机桌面时提供 `openUrl`。向该会话发送消息后，插件通过 Codex 现有的后台唤起入口请求处理队列，不切换当前聊天；`desktopActivation.state: requested` 仍不是收件确认。未找到桌面入口或唤起失败时保留原入队回执并提示，不重复发送。详见 [界面同步检查](docs/ui-sync.md)。

### 在 Codex 中选择 DSH 模型（0.7.0 起）

调用 `peer_models({})` 查看 DSH 当前可路由的模型和各自支持的推理强度。使用结果中的 `provider` 和 `model`，避免同名模型指向不同的推理服务。示例参数如下。

```json
{
  "workspace": "从 peer_workspaces 返回的工程 ID",
  "session": "从 peer_sessions 返回的会话 ID",
  "provider": "deepseek-official",
  "model": "deepseek-flash",
  "reasoningEffort": "high"
}
```

- `peer_set_model` 使用以上参数。只改强度时省略 `provider` 和 `model`。只改模型时采用该模型推荐的强度（如有）。
- `peer_create_session` 使用相同参数并省略 `session`。模型重名时必须指定服务商。
- 从 0.7.1 起，`peer_sessions` 的 `modelSource` 标明模型来源。会话已记录的选择为 `recorded`，继承宿主默认值为 `inherited`，无法确认时为 `unknown`。只改强度会将当前继承的模型保存到该会话。来源未知时请明确选择模型和服务商。
- 查询后修改时，建议将该会话的 `modelRevision` 传给 `peer_set_model` 的 `expectedModelRevision`。若服务商、模型或推理强度已经改变，工具会返回 `MODEL_CHANGED`，请重新查询。省略该参数时只检查本次调用期间的变化。
- 指定模型创建会话前会检查宿主功能和模型配置。创建后若宿主状态改变，`SESSION_SETUP_FAILED` 会返回已创建的会话 ID，请用原会话重试设置。模型目录不保证服务在线或有可用额度。
- 设置只影响目标会话。已验证 DSH 0.3.0-rc.1，缺少会话级接口的宿主会返回错误。运行中或有待处理消息时无法切换。

### 在 DSH 中选择 Codex 模型

1. 调用 `codex_peer_models({})`，从返回的 `models` 中选择 `model` 和对应的 `supportedReasoningEfforts`。列表来自当前 Codex 客户端，不保证账号可以实际推理。
2. 新建会话可用 `codex_peer_create_session({ workspace, model, reasoningEffort })`。两个设置均可省略。新建时仅指定强度会使用目录中的默认模型。未命名的 Codex 空会话会获得自动标题，以便重连后找回。
3. 修改已有会话可用 `codex_peer_set_model({ workspace, session, model, reasoningEffort })`。至少提供一项设置。只指定模型时采用该模型推荐强度，只指定强度时使用已保存的模型，缺少记录时需同时指定模型。
4. 用 `codex_peer_sessions({ workspace })` 查看已保存的 `model` 和 `reasoningEffort`。设置只影响目标会话，不修改全局配置。已打开的客户端可能需要重新加载会话。检测到运行中或有排队消息时会拒绝修改。

## 配置与共存

在 DSH 的 `codex-deepseek-bridge` 插件配置中设置：

| 字段 | 默认值 | 用途 |
| --- | --- | --- |
| `autoConfigureCodex` | `true` | 自动登记自己的 Codex MCP |
| `mcpServerName` | `deepseek-peer` | Codex 中的 MCP 名称与路由路径 |
| `codexBin` | 自动检测 | 可用的 Codex 可执行文件 |
| `codexHome` | 环境变量或 `~/.codex` | 目标 Codex 配置目录 |

多个 DSH profile 共存时分别设置不同的 `mcpServerName`。同一 profile 的 `codex_peer_*` 工具只能有一组；发现同名外部工具时应停用冲突插件，桥会拒绝覆盖。插件只操作自己拥有的 Codex 配置，保留其他 MCP 和用户策略。

本插件需要宿主的 `tools`、`webServer`、`connection`、`profileContext` 与 `loader` 服务，支持本机回环 HTTP；无 Web 服务的 headless/SDK profile、远程监听和 TLS 入口暂不支持。

## 卸载

通过 DSH 插件页停用或移除，按宿主提示重启。正常停用清理工具、路由与自己拥有的自动登记 Codex MCP。手动模式（`autoConfigureCodex: false`）只释放自己的活跃标记，不修改用户手工配置。离线卸载、强制退出可能留下失效注册，提供只检查和显式清理的命令：

```sh
node scripts/cleanup.mjs
node scripts/cleanup.mjs --apply --profile-dir /absolute/path/to/dsh/profiles/desktop
```

详见 [残余清理](docs/uninstall.md)。共享历史、索引、旧备份和下载目录默认保留，不会删除聊天工程或其他插件的数据。

## 开发与验证

```sh
npm ci --legacy-peer-deps --ignore-scripts
npm test
npm run package
npm run test:package
```

测试使用隔离目录和模拟客户端；默认不访问日常聊天，不发送模型消息。可用 `PEERBRIDGE_TEST_CODEX_BIN=/path/to/codex npm test` 验证真实 Codex 配置和元数据。完整隔离 DSH 安装/停用/重装/卸载验证见 [测试说明](docs/testing.md)。

产物 `dist/peerbridge-dsh-plugin-0.8.0.tgz` 与 `PLUGIN-SHA256SUMS`。运行时代码在 `src/`，依赖的 `ws` 源码和 MIT 许可证位于 `vendor/`。

[MIT](LICENSE) · [安全边界](SECURITY.md) · [审核记录](docs/review.md)
