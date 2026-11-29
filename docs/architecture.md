# 架构与实现

> 面向要改这个项目的人，不是面向上手的人。上手看根目录 `README.md`。

## 进程模型

单个 Node 守护进程（`bin/daemon.js`）持有全部状态：

```
手机飞书群 ──长连接──▶ 守护进程（单例） ──ConPTY──▶ claude / codex 进程
     ▲                    │
     └────── 卡片消息 ─────┘
```

- 守护进程通过飞书 SDK 的长连接接收 `im.message.receive_v1`，出站走 Open API。
- 所有 PTY 都由守护进程持有；本机其他前端通过 `127.0.0.1:<ipcPort>` 上的 HTTP + WebSocket 接入，`ipcPort` 默认 `47831`。前端有两个：Windows Terminal 里跑的 `bin/fb.js`（首选，看起来就是原生终端）和 Electron 桌面窗口（`app/`，兜底）。
- 单例：重复 `npm start` 会检测到已在运行的实例并退出。

## 数据流

1. 群消息经长连接进入 `src/feishu/ws.js`（带 TTL 去重，避免重复投递）。
2. `src/session/router.js` 解析首句：先认项目别名，再看是否明确指名 agent（「用 codex」「codex：」这类），正文里顺口提到 codex 不算。
3. `src/session/manager.js` 按 `chat_id` 找到/创建会话，落到别名对应的目录。
4. `src/session/ptySession.js` 在 ConPTY 里起进程；`src/screen.js` 用 `@xterm/headless` 解析屏幕，判定「输入框是否就绪」后再写消息，避免把字打进 shell 或菜单里。
5. 写入走 `src/session/queue.js` 的队列（有上限、有溢出回调），保证连发不粘连、不丢。
6. 每轮结束由 Stop hook（`bin/hook-stop.js` → `src/ipc.js`）回填 Claude 会话号与 transcript 路径，用于续接和统计工具调用。
7. `src/feishu/cards.js` 原地更新同一张卡片：先「处理中」，答完更新结果。

## 屏幕状态机

`src/screen.js` 是整个项目最脆的一层，改之前先看它的测试：

- 提示符锚定行首：Claude Code 用 `❯`(U+276F)，Codex 用 `›`(U+203A)。
- 页脚/状态栏形状允许出现在提示符行下方——判断「输入框就绪」时要一并考虑。
- 括号粘贴序列（`\x1b[200~` / `\x1b[201~`）用于整段写入。
- 对应测试：`test/screen.test.js`、`test/screen-real.test.js`。

## 电脑终端（`bin/fb.js`）

手机建群后，电脑上弹出的首选界面是一个 Windows Terminal 标签页，里面跑 `node bin/fb.js attach <会话ID>`：

- 它和 Electron 窗口一样是纯 IPC 客户端，但**不渲染**：PTY 的字节原样写进终端，键盘原样转成 `input`。所以看上去和直接开一个 `claude` 完全一样，只是进程其实在 daemon 手里。
- 重放和排序直接复用 `app/lib/sessionFeed.js`——和窗口共用一套逻辑，行为不会跑偏：先丢弃 `replay` 之前到达的 `data`，收到快照时写 RIS（`\x1bc`，等价于 xterm 的 `term.reset()`）再整屏写入。
- `Ctrl+]`（`0x1d`）退出终端，只 `detach` 不结束会话，会话继续在后台跑、手机照常收发。
- 关掉标签页或终端崩了，只是这个客户端断开；daemon 和 PTY 不受影响，重新 `fb attach` 接回去即可。注意 `replay` 只有当前屏幕快照，**没有回滚历史**，重连后往上翻不到断线前的输出。
- `fb list` 列出会话；目标可以写完整 ID、唯一 ID 前缀（≥4 位）或别名（忽略大小写）。
- 以 `detached` 方式由 daemon 经 `src/terminalLaunch.js` 拉起：`wt.exe -w 0 new-tab --title "feishu · <别名>" -d <cwd> -- node bin/fb.js attach <id>`。`-w 0` 表示复用最近使用的终端窗口；终端没开过就是新窗口。

### 什么时候弹

`onSessionCreated(record, source)` 的分流（`bin/daemon.js`）：

| 来源 | `terminalAutoOpen` | 行为 |
|---|---|---|
| 手机建群 | `true`（默认） | 开终端标签页；开不出来才退回桌面窗口 |
| 手机建群 | `false` | 退回桌面窗口（0.3.4 的旧行为） |
| 电脑自己新建 | 无所谓 | 什么都不弹——用户就在窗口跟前 |

「开不出来」包括：没装 Windows Terminal（`no_exe`）、打包版里没有 `bin/fb.js`（`no_entry`）、spawn 报错（`error`）。每个分支都在日志里留 `terminal.opened` / `terminal.open_skipped`。

## 桌面窗口（Electron）

`npm run window` 起一个 Electron 进程，它是手机建群时的**兜底**界面（终端开不出来时才用），和 Stop hook 一样只是 daemon 的普通客户端：

- 整个进程只开一条 WebSocket（`app/lib/client.js`），按 `sessionId` 把 `data`/`replay` 分给对应窗口；每个窗口自带一份 `sessionFeed`（`app/lib/sessionFeed.js`）做归约，窗口之间互不打扰。
- 选择器（`app/renderer/picker.html`）负责新建会话或接回正在跑的会话；会话窗口（`session.html`）用 xterm 渲染，`input`/`resize` 原样转给 daemon。
- 错误回包本身不带窗口身份，主进程用 `app/lib/errorRoute.js` 按 `sessionId` + `replyTo` 认领到具体窗口；认不出时只报给选择器并记一条 `bridge.unrouted_error`，不往会话窗口里塞。
- 渲染进程 `contextIsolation: true`、`sandbox: true`，只能通过 `app/preload.js` 的窄接口和主进程说话；页面 CSP 是 `default-src 'self'`。
- 关会话窗口弹二选一：结束会话（发 `close`，解散群）或只关窗口（发 `detach`，群里告知「电脑窗口已关，手机照常可发」）。

### 常驻与拉起

这个进程是**常驻**的，不是用完就走：关掉所有窗口只是收进托盘（`window-all-closed` 空实现），WebSocket 一直连着，真正的退出来自托盘菜单的「关闭窗口（后台继续）」（`app/main.js` 的 `quitApp()` 置 `quitting` 再 `app.quit()`）。这样 daemon 眼里窗口始终「在线」，手机建群不用等冷启动。

注意「关闭窗口」只结束窗口进程，daemon 和会话都不受影响。它还会往 `state/window.json` 写 `{"autoLaunchPaused":true}`，离线拉起见标记就跳过（`src/windowPause.js`）；窗口下次启动时清掉，自动弹窗恢复。否则用户刚关掉的窗口会被下一条手机消息重新拉起来。

- **在线判据 = WebSocket 连接数**（`ipc.clientCount()`）。`src/ipc.js` 已有的 30 秒 ping/pong 就是心跳：窗口进程被杀、崩溃、连接断了，连接数会掉到 0，不需要另一套存活检测。
- **在线时**：daemon 建好会话后照常广播，窗口收到 `session` 事件自己 `show()/focus()`（`raiseWindow()` 顺带 `restore()` 最小化窗口并短暂置顶），不看当前焦点在哪。
- **离线时**：`src/windowLaunch.js` 以 `--session <id>` 直接 `spawn` 窗口进程（`detached`，30 秒冷却，`config.windowAutoLaunch === false` 时不动），窗口起来后自动接进该会话。这里刻意不弹 Windows 系统 toast：省掉 AUMID + 自定义协议的注册，也少一个「点了没反应」的失败环节；daemon 在日志里留 `window.launched` / `window.launch_skipped` 便于排查。
- **开机自启**：HKCU `Software\Microsoft\Windows\CurrentVersion\Run` 下的 `FeishuBridge.Window`，值为 `"<exe>" --hidden`，不需要管理员权限。打包版每次启动时幂等补写一次（免安装文件夹没有安装器可挂），托盘菜单的「开机启动」勾选项直接读写这个值；用户的取消记在 `state/config.json` 的 `windowAutostart`，下次启动不会"好心"再装回去。开发模式不碰注册表（勾选框置灰）。
- **不是首选界面**：手机建群默认开 Windows Terminal 标签页（见上文「电脑终端」），窗口只在终端开不出来时兜底。但窗口只要在线，仍会收到 daemon 的 `session` 广播并自己弹出来——这一点没做抑制，两个界面同时出现是预期行为，看同一块屏、输入哪边都行。
- **端点晚到不算故障**：开机自启比 daemon 早时 `state/ipc.json` 还不存在。`createClient()` 照建客户端，`url()` 每次重连都重读端点文件，界面显示「连接中」；daemon 起来后自动接上，不需要人工点「重试」。

## 会话

- 一个 `chat_id` ↔ 一个会话 ↔ 一个目录。中途换目录等于开新会话。
- 别名（`state/projects.json`）最长 20 个字符（`router.js` 的 `ALIAS_MAX`，改名校验同源），群里用别名指代目录。
- 私聊是总控面板（`src/control.js`），只读状态、发消息，不建会话、不碰 PTY。
- 群解散事件可能延迟或丢失：长连接正常时事件即时到达，巡检只是保险（30 秒一查）；长连接断开时事件收不到，巡检就是唯一手段（5 秒一查）。

## 配置与状态

运行时状态都在 `state/`（`.gitignore` 已排除）：

| 文件 | 内容 |
|---|---|
| `state/config.json` | `claudeExe` / `codexEntry` / `defaultCwd` / `ipcPort` / `terminalExe` / `terminalAutoOpen` / `windowExe` / `windowAutostart` 等 |
| `state/projects.json` | 项目别名 → 目录 |
| `state/secret.bin` | App Secret，DPAPI 加密，只有当前 Windows 用户能解 |
| `state/ipc.json` | daemon 的端口与 token，窗口和 hook 靠它找入口 |

默认值见 `src/config.js`：

- `claudeExe`: `claude`（从 `PATH` 找；不在 `PATH` 就改成完整路径）
- `defaultCwd`: `~/feishu-workspace`
- `ipcPort`: `47831`
- `terminalExe`: 空（按 Store 别名目录 → `PATH` 找 `wt.exe`；写了就只认这个路径，不存在按「开不出来」处理）
- `terminalAutoOpen`: `true`（手机建群时开终端标签页；`false` 就退回桌面窗口，等价于 0.3.4 的行为）
- `windowExe`: 空（打包版首次运行时把 `process.execPath` 写进来；开发模式留空，退回 `node_modules/electron`）
- `windowAutoLaunch`: `true`（窗口离线时手机建群自动拉起窗口；置 `false` 就只剩 IPC 广播，不弹任何窗口）

## 权限与安全边界

- Claude 以 `--permission-mode bypassPermissions` 启动；Codex 以 `--dangerously-bypass-approvals-and-sandbox` 启动。这是产品设计，不是疏漏。
- **管理员权限**：`scripts/autostart.js` 用 `<RunLevel>HighestAvailable</RunLevel>` 注册计划任务。账号在 Administrators 组时，任务以提权方式运行，daemon 以及它拉起的 claude / codex / 终端标签页都是管理员身份。这把「手机消息 → 任意命令」放大成了「手机消息 → 管理员命令」，真正的边界只剩飞书侧的「谁能给机器人发消息」。不需要时把 `RunLevel` 改回 `LeastPrivilege` 并重新 install。
- 提权的副作用：管理员进程 spawn 的 `wt.exe` 进不了普通权限的 Windows Terminal 实例（Windows 的完整性级别隔离），会单独开一个管理员窗口；Electron 窗口同理。功能不受影响，只是不在原来那个窗口/进程组里。
- IPC 只监听回环地址，并且有 token 校验；`src/secrets.js` 的 `restrictAcl` 会把状态文件 ACL 收紧到当前用户。
- 日志脱敏（`src/log.js`）：按 key 名匹配 `secret|token|passwd|password|authorization|api_key` 等，同时把已知明文凭据加入字面量黑名单。`npm run check:logs` 扫描历史日志里是否出现泄漏。
- 守护进程从 Claude Code 终端里被拉起时会继承 `CLAUDE_CODE_CHILD_SESSION` 一类环境变量，导致子会话页脚异常；`src/session/ptySession.js` 的 `childEnv()` 负责剔除。

## 目录

```
bin/        daemon / setup / stop hook 三个入口，外加 fb.js（电脑终端客户端）
app/        Electron 主进程（托盘 / 开机自启 / 离线拉起）、预加载与渲染页（选择器 / 会话窗口）
src/
  agent/    launcher（信任目录、启动参数）、tools（工具调用摘要）
  feishu/   ws（长连接+去重）、events、cards、api
  session/  manager、ptySession、queue、router
  screen.js ipc.js control.js config.js store.js projects.js paths.js secrets.js log.js
  windowLaunch.js terminalLaunch.js（终端标签页）
test/       34 个文件，含 pty 泄漏、屏幕真实解析、e2e
scripts/    autostart（计划任务）、check-logs
```

## 开发

```bash
npm test            # 617 个用例，离线，约 9 秒
npm run test:e2e    # 离线端到端（假 agent，不需要真 claude）
```

CI 在 `.github/workflows/test.yml`，`windows-latest` × Node 22/24。

## 已知限制

1. 电脑必须开机并已登录。装了窗口开机自启的话窗口进程不用手动开，但机器关了/睡眠了就没人接消息。
2. 一个会话一个目录。
3. Codex 的回复是终端画面文本，格式不如 Claude 干净。
4. 不能接管已在 Windows Terminal 里运行的 claude 会话。
5. 群解散事件丢失时最坏约 30 秒才收尾（长连接断开时巡检自动提速到 5 秒）。
6. macOS / Linux 未验证：依赖 ConPTY、DPAPI、PowerShell。
