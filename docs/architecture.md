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
- 所有 PTY 都由守护进程持有；本机其他前端通过 `127.0.0.1:<ipcPort>` 上的 HTTP + WebSocket 接入，`ipcPort` 默认 `47831`。前台只有 Windows Terminal 里跑的 `bin/fb.js`（看起来就是原生终端）；Electron 桌面窗口（`app/`）常驻后台，只负责托盘、控制台与开机自启，不会自动弹到前台。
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
- 关掉标签页或终端崩了，只是这个客户端断开；daemon 和 PTY 不受影响，重新 `fb attach` 接回去即可。`fb attach` 会连历史一起回放（`attachScrollback`，默认 1000 行），往上翻能看到断线前的输出；Electron 窗口仍只要当前视口，靠 `attach` 消息里的 `scrollback` 字段区分。
- `fb list` 列出会话；目标可以写完整 ID、唯一 ID 前缀（≥4 位）或别名（忽略大小写）。列表带群名列（`chatName`），并提示删除用法。
- `fb new` 在当前目录新建一个 Claude Code 会话并直接接管，等价于「先建再 attach」；`create` 请求带上 `replyTo: 'create'`，客户端靠它从广播里认出这次新建的记录。
- `fb delete [目标]`（别名 `fb rm`）删除会话：停掉 PTY、删本地记录、**解散飞书群**，三件事等价。不写目标时在终端里列出现有会话，用 `↑/↓` 选、`Enter` 确认、`q` 取消；非交互终端必须写目标。默认还要输入 `y` 确认，`-y` 跳过；解散失败也会删本地记录，但会明确警告「群还在，发消息会重新建出会话」。会话被手机解散、机器人被移出或在本机删除时，接在上面的终端会自动退出并给出原因。
- `npm run shortcut` 在桌面写一个「飞书桥」快捷方式，直接拉起打包版 `dist/feishu-bridge-win32-x64/feishu-bridge.exe`（无参数启动即打开「飞书桥 · 控制台」）；第二次双击靠单实例锁前置同一个窗口，不再直接开会话。
- 手机建群时以 `detached` 方式由 daemon 经 `src/terminalLaunch.js` 拉起：`wt.exe -w 0 new-tab --title "feishu · <别名>" -d <cwd> -- node bin/fb.js attach <id>`。`-w 0` 表示复用最近使用的终端窗口；终端没开过就是新窗口。

### 什么时候弹

`onSessionCreated(record, source)` 的分流（`bin/daemon.js`）：

| 来源 | `terminalAutoOpen` | 行为 |
|---|---|---|
| 手机建群 | `true`（默认） | 开终端标签页 |
| 手机建群 | `false` | 不弹任何界面；需要时自己 `fb attach` |
| 电脑自己新建 | 无所谓 | 什么都不弹——用户就在终端跟前 |

「开不出来」包括：没装 Windows Terminal（`no_exe`）、打包版里没有 `bin/fb.js`（`no_entry`）、spawn 报错（`error`）。开不出来也不再有窗口兜底，每个分支都在日志里留 `terminal.opened` / `terminal.open_skipped`。

## 桌面窗口（Electron）

`npm run window` 起一个 Electron 进程。它**常驻后台，永远不自动弹到前台**，只提供「飞书桥 · 控制台」、托盘菜单与开机自启；和 Stop hook 一样只是 daemon 的普通客户端：

- 整个进程只开一条 WebSocket（`app/lib/client.js`），按 `sessionId` 把 `data`/`replay` 分给对应窗口；每个窗口自带一份 `sessionFeed`（`app/lib/sessionFeed.js`）做归约，窗口之间互不打扰。
- 控制台（`app/renderer/picker.html`）分两栏。**「运行中的会话」**是还没结束的会话：整行点击 = 打开原生终端——先发 `restart`（活着的会话后台直接返回成功，中断/出错的会重新拉起），收到 `restarted` 后由 `app/lib/terminal.js` 调起 `wt … node <root>/bin/fb.js attach <id>`；行上只有「删除」（原生确认框 → `delete` → 停 PTY、删记录、解散群）。**「最近目录（点行新建）」**是按最后活动排的目录（来自会话记录 + 别名），没有会话可删，所以没有删除按钮；点行会用该目录上次的 agent 新建会话，已经出现在上一栏的目录不再重复列出（`app/lib/pickerModel.js`）。底部是「新建 Claude Code 会话」「新建 Codex 会话」两个入口：点哪个按钮、选完目录就直接建对应 agent 的会话并弹终端，不再多问一步；控制台自己不关。会话窗口（`session.html`）用 xterm 渲染，`input`/`resize` 原样转给 daemon，现在只留给 `--session` 启动参数，不再从控制台进入。
- 错误回包本身不带窗口身份，主进程用 `app/lib/errorRoute.js` 按 `sessionId` + `replyTo` 认领到具体窗口；认不出时只报给控制台并记一条 `bridge.unrouted_error`，不往会话窗口里塞。
- 渲染进程 `contextIsolation: true`、`sandbox: true`，只能通过 `app/preload.js` 的窄接口和主进程说话；页面 CSP 是 `default-src 'self'`。
- 关会话窗口弹二选一：结束会话（发 `close`，解散群）或只关窗口（发 `detach`，群里告知「电脑窗口已关，手机照常可发」）。

### 常驻与拉起

这个进程是**常驻**的，不是用完就走：关掉所有窗口只是收进托盘（`window-all-closed` 空实现），WebSocket 一直连着，真正的退出来自托盘菜单的「关闭窗口（后台继续）」（`app/main.js` 的 `quitApp()` 置 `quitting` 再 `app.quit()`）。常驻是为了你随时能从托盘打开控制台，不再承担「手机建群自动弹窗」的职责。

注意「关闭窗口」只结束窗口进程，daemon 和会话都不受影响；手机建群本来也不会弹它，所以不需要额外恢复动作。`src/windowPause.js` 的暂停标记随旧兜底路径一起退役，现在只剩写入、没有读取方。

- **在线判据 = WebSocket 连接数**（`ipc.clientCount()`）。`src/ipc.js` 已有的 30 秒 ping/pong 就是心跳：窗口进程被杀、崩溃、连接断了，连接数会掉到 0，不需要另一套存活检测。
- **新会话不再弹窗**：daemon 建好会话后照常广播，但窗口收到 `session` 事件不再 `show()/focus()`；只有用户从托盘点「打开控制台」后才露面。
- **不再由 daemon 拉起**：`src/windowLaunch.js` 与 `windowAutoLaunch` 只为旧的兜底路径服务，已不在守护进程里接线；窗口只靠开机自启或用户手动启动。日志里的 `window.launched` / `window.launch_skipped` 只可能来自旧版本。
- **开机自启**：HKCU `Software\Microsoft\Windows\CurrentVersion\Run` 下的 `FeishuBridge.Window`，值为 `"<exe>" --hidden`，不需要管理员权限。打包版每次启动时幂等补写一次（免安装文件夹没有安装器可挂），托盘菜单的「开机启动」勾选项直接读写这个值；用户的取消记在 `state/config.json` 的 `windowAutostart`，下次启动不会"好心"再装回去。开发模式不碰注册表（勾选框置灰）。
- **不是前台界面**：手机建群只开 Windows Terminal 标签页（见上文「电脑终端」），窗口即使在线也不会自己弹出来。想看窗口就从托盘点「打开控制台」。
- **端点晚到不算故障**：开机自启比 daemon 早时 `state/ipc.json` 还不存在。`createClient()` 照建客户端，`url()` 每次重连都重读端点文件，界面显示「连接中」；daemon 起来后自动接上，不需要人工点「重试」。

## 会话

- 一个 `chat_id` ↔ 一个会话 ↔ 一个目录。中途换目录等于开新会话。
- 别名（`state/projects.json`）最长 20 个字符（`router.js` 的 `ALIAS_MAX`，改名校验同源），群里用别名指代目录。
- 手机建群时群名来自无头接待（`src/session/intake.js`）；电脑新建的会话没有「第一句话」，就用终端里敲的第一条起名（≤20 字，空行与 `/` 开头的命令跳过，只试一次），改掉飞书群名并广播给控制台。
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
- `terminalAutoOpen`: `true`（手机建群时开终端标签页；`false` 就什么界面都不弹，需要时自己 `fb attach`）
- `attachScrollback`: `1000`（`fb attach` 回放的历史行数，0 表示只要当前视口，上限 5000）
- `windowExe`: 空（打包版首次运行时把 `process.execPath` 写进来；开发模式留空，退回 `node_modules/electron`）
- `windowAutoLaunch`: 已退役（旧版窗口兜底开关，守护进程不再读取；留着只为兼容旧配置文件）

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
app/        Electron 主进程（托盘 / 开机自启）、预加载与渲染页（控制台 / 会话窗口）、lib/terminal.js（在控制台里调起原生终端）
src/
  agent/    launcher（信任目录、启动参数）、tools（工具调用摘要）
  feishu/   ws（长连接+去重）、events、cards、api
  session/  manager、ptySession、queue、router
  screen.js ipc.js control.js doctor.js config.js store.js projects.js paths.js secrets.js log.js
  windowLaunch.js terminalLaunch.js（终端标签页）
test/       38 个测试文件，含 pty 泄漏、屏幕真实解析、e2e
scripts/    autostart（计划任务）、check-logs、doctor（环境自检）、install-electron（补 Electron 二进制）
```

## 开发

```bash
npm run doctor      # 环境自检：Node / Claude Code / Codex / wt / Electron / dist / 凭据
npm test            # 666 个用例，离线，约 9 秒
npm run test:e2e    # 离线端到端（假 agent，不需要真 claude）
```

`npm install` 的 `postinstall` 会补下载 Electron 二进制（electron 45 起 npm 包不再自带），失败只警告、不中断——守护进程和终端不依赖它。

CI 在 `.github/workflows/test.yml`，`windows-latest` × Node 22/24。

## 已知限制

1. 电脑必须开机并已登录。装了窗口开机自启的话窗口进程不用手动开，但机器关了/睡眠了就没人接消息。
2. 一个会话一个目录。
3. Codex 的回复是终端画面文本，格式不如 Claude 干净。
4. 不能接管已在 Windows Terminal 里运行的 claude 会话。
5. 群解散事件丢失时最坏约 30 秒才收尾（长连接断开时巡检自动提速到 5 秒）。
6. macOS / Linux 未验证：依赖 ConPTY、DPAPI、PowerShell。

## 网络与直连

控制台通过受限 IPC 调用 app/lib/network.js。状态读取使用安装目录中的 ctl.py，修改操作经本机确认后单独请求管理员权限。检测与飞书告警复用 src/direct.js，托盘进程退出时停止它创建的 watch 子进程。中继由独立登录任务启动，生命周期与会话、控制台分离。
