# feishu-bridge

**English** · [中文](#中文) · [MIT](LICENSE) · [Contributing](CONTRIBUTING.md) · Windows 10/11 · Node.js ≥ 22

[![test](https://github.com/yanxiabifei/feishu-bridge/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/yanxiabifei/feishu-bridge/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> No public IP, no port forwarding, no third-party relay — it rides Feishu's long-connection API.

## What it is

A real terminal runs on your PC. The daemon owns the PTY, so your phone sees the actual output of that terminal process; say something in the group and it works inside that same session, then posts the result back to the group.

## What you can do

- **Start from your phone**: create a group, add the bot, send `@bot <alias> <task>`, and the PC starts a new session.
- **Start from your PC, group created for you**: run `fb new` (or the “飞书桥” desktop shortcut) in a project directory — it starts a session there and creates the Feishu group on your phone automatically, so you can pick it up from the phone right away.
- **The same screen**: the “current screen” card is the terminal itself, not a summary.
- **Run projects in parallel**: one group per project, no cross-talk.
- **Attach on the PC, byte for byte**: when your phone creates a group, the PC opens a Windows Terminal tab titled `feishu · <alias>` running `fb attach` — bytes in and out unchanged, so it looks like a terminal you opened yourself, except the process lives in the daemon. `Ctrl+]` leaves the terminal and keeps the session running; `fb list` / `fb attach <alias>` reconnect any time.
- **Desktop mirror window (optional)**: shows the same screen as your phone in an Electron window. It stays in the background, handling tray residency and autostart, and never pops up on its own; run `npm run window` when you want the GUI.
- **DM control panel**: send `列表` to list sessions, `状态` to check daemon / long-connection / session health, `结束 <alias>` to close, `改名 <old> <new>` to rename.
- **In-place reply cards**: “working” first, then the answer is written into the same card — no message spam.

## Why this one

Most bridges turn the conversation into Feishu cards: you see words, not the terminal screen. Here the daemon owns the PTY, so your phone receives the actual byte stream of the terminal process — not a relay, not a summary.

> Note: it does **not** take over a `claude` you already started in a console; it only manages sessions it started. PC-side attach is covered in step 4 under “How to use”.
>
> The daemon is single-instance (a second copy exits by itself); the App Secret is encrypted with Windows DPAPI.

## Is this for you?

**Yes** if you keep Claude Code / Codex running on a PC, are often away from the keyboard, and want to hand it tasks and check the results at any time.

**No** if you use macOS / Linux (untested), or cannot accept “one message from the phone → a command runs on my PC”.

## How to use

Just hand it to an AI 🤣～

Requires Node.js ≥ 22.

1. Create an **enterprise self-built app** on the [Feishu Open Platform](https://open.feishu.cn/app), enable the bot, and configure:

   | Type | Value |
   |---|---|
   | Scopes | `im:message`, `im:message:send_as_bot`, `im:chat`, `im:chat:delete`, `cardkit:card` |
   | Events | `im.message.receive_v1` (connection mode: **long connection**) |

   Then publish a version and make sure you are in the app's availability scope.

2. Install, initialize, start:

   ```bash
   npm install
   npm run setup        # prompts for App ID / App Secret, and self-checks
   node scripts/autostart.js install   # start the daemon at login (elevated — see the warning below)
   npm start            # or keep it in the foreground manually
   ```

3. DM the bot `列表`; create a group, add the bot, and `@bot what to do` to get to work.

4. Carry on from the PC (optional, recommended):

   After your phone creates a group, the PC automatically opens a Windows Terminal tab titled `feishu · <alias>` with that session inside — no extra setup. The daemon finds `wt.exe` itself (Store alias directory → `PATH`); without Windows Terminal nothing pops up, and you can attach from any terminal by hand. You can also attach by hand:

   ```bash
   node bin/fb.js new                      # start a Claude Code session in the current directory and enter it
   node bin/fb.js list                     # which sessions are running
   node bin/fb.js attach 卡牌               # attach by alias or ID in the current terminal
   ```

   Want to start with a click? `npm run shortcut` puts a “飞书桥” shortcut on your desktop — equivalent to running `fb new` in `~/feishu-workspace`.

   `Ctrl+]` exits the terminal but **does not end the session**; it keeps running in the background and the phone keeps working. Note that reconnecting only replays the current screen — no scrollback.

   Without Windows Terminal, or if you'd rather have a graphical window (tray / autostart):

   ```bash
   npm run window   # dev mode: start the window directly
   npm run pack     # or build a portable dist/feishu-bridge-win32-x64/feishu-bridge.exe
   ```

   Closing the window only hides it to the tray; the tray menu has “open picker / start at login / close window (keep running in the background)”. **Autostart only fully works in the packaged build** — dev mode never touches the registry and the checkbox is greyed out. The window always stays in the background and never pops up when your phone creates a group; if you only want the terminal, close it to the tray (or don't start it).

## ⚠️ Read before use

- **Fully automatic permissions**: Claude runs with `--permission-mode bypassPermissions`, Codex with `--dangerously-bypass-approvals-and-sandbox`. **Anyone who can see messages sent to the bot can run commands on your PC.** Only add it to your own groups; never share the App Secret.
- **Administrator rights**: `node scripts/autostart.js install` registers a scheduled task with `HighestAvailable` — when your account is an administrator, the daemon and the claude/codex processes it starts all run elevated and are no longer demoted to a normal user by UAC. In other words, **a message from your phone is an administrator command**. That boundary already lives in “who can message the bot”, so keep your groups and app credentials to yourself; if you don't need this, set `RunLevel` back to `LeastPrivilege` and reinstall the task (`node scripts/autostart.js install` after editing `scripts/autostart.js`).
- **The PC must stay on** — the phone cannot wake a machine that is off.
- One group binds one session and one directory; switching directories mid-way means a new session.
- It cannot take over a `claude` session you already have running in Windows Terminal — the two paths run side by side. The tab the bridge opens is a mirror of a daemon session, not your original one.

## What it looks like

<!-- TODO: phone screenshots — @bot in a group → reply card; DM “状态” / “列表”.
     Shooting and redaction requirements: docs/screenshots-guide.md; put them in docs/images/ and reference them here. -->

## Deep dive

Engineering details live in `docs/`; you don't need them to use the project:

- [`docs/faq.md`](docs/faq.md) — FAQ: setup failures, no response, where the logs are
- [`docs/architecture.md`](docs/architecture.md) — process model, ConPTY and the screen state machine, config, layout, dev & tests
- [`docs/acceptance.md`](docs/acceptance.md) — acceptance checklist
- [`docs/superpowers/specs/`](docs/superpowers/specs/) · [`docs/superpowers/plans/`](docs/superpowers/plans/) — design specs and implementation plans

## Contributing

- Can't get it working? Read [`docs/faq.md`](docs/faq.md); if it's a real bug, open an issue using the template.
- Want to change code? Read [CONTRIBUTING.md](CONTRIBUTING.md), make sure `npm test` passes locally, then open a PR. One PR, one thing.
- Security issues: don't post publicly; report privately per [SECURITY.md](SECURITY.md).
- Have real screenshots or a screen recording? Shoot them per [`docs/screenshots-guide.md`](docs/screenshots-guide.md) — more convincing than any copy.
- What might come next: [ROADMAP.md](ROADMAP.md).

## License

MIT

---

# 中文

[English ↑](#feishu-bridge) · [MIT](LICENSE) · [参与贡献](CONTRIBUTING.md) · Windows 10/11 · Node.js ≥ 22

**手机飞书群和电脑上的 Claude Code / Codex，是同一个会话、同一块终端屏幕** —— 不是两个 AI 互相转述。

> 不用公网 IP，不用内网穿透，不走任何境外服务器 —— 只靠飞书开放平台的长连接。

## 它是什么

电脑上真的开着一个终端。守护进程攥着 PTY，手机看到的就是这台终端进程的真实输出；群里说一句话，它就在那个会话里干活，答完把结果发回群里。

## 能干什么

- **手机拉群开工**：新建群、拉机器人，`@机器人 <别名> <任务>`，电脑起新会话
- **电脑开工，手机自动建群**：`fb new`（或桌面「飞书桥」快捷方式）在当前目录起一个会话，同时在飞书里把群建好——不用先在手机上建群
- **同一块屏幕**：卡片里的「当前画面」截的是终端画面本身，不是摘要
- **多项目并行**：一个项目一个群，互不串话
- **电脑上原样接入**：手机拉群后，电脑自动弹出一个 Windows Terminal 标签页，跑 `fb attach`，字节原样进出——看起来就是你自己开的终端，只是进程在守护进程手里。`Ctrl+]` 退出但会话继续跑；`fb list` / `fb attach <别名>` 随时接回去
- **桌面镜像窗口（可选）**：和手机看同一块屏，平时待在后台，只负责托盘常驻和开机自启，不自动弹到前台；想用图形界面时手动 `npm run window`
- **私聊总控**：发「列表」看所有会话，发「状态」看守护进程和长连接健不健康，「结束 <别名>」关掉，「改名 <旧> <新>」改别名
- **回复卡片原地更新**：先出「处理中」，答完在同一张卡片上更新，不刷屏

## 凭什么用它

多数桥接只把对话转成飞书卡片：你看得到字，看不到终端屏幕。这个项目让守护进程攥着 PTY，手机看到的就是电脑上那个终端进程发出来的字节流——不是转述，也不是摘要。

> 注：不接管你从控制台已经开着的 `claude`，只管自己新开的会话。电脑端接入见「怎么用」第 4 步。
>
> 守护进程是单例，重复启动自己退出；App Secret 用 Windows DPAPI 加密存放。

## 这东西适合我吗

**适合**：电脑上常驻 Claude Code / Codex，人经常不在电脑前，但想随时派活、看结果。

**不适合**：用 macOS / Linux（未验证），或者不能接受「手机发一句话，电脑就执行命令」。

## 怎么用

直接扔给 AI 🤣～

需要 Node.js ≥ 22。

1. 在[飞书开放平台](https://open.feishu.cn/app)建一个**企业自建应用**，开启机器人能力，配好：

   | 类型 | 内容 |
   |---|---|
   | 权限 | `im:message`、`im:message:send_as_bot`、`im:chat`、`im:chat:delete`、`cardkit:card` |
   | 事件 | `im.message.receive_v1`（连接方式选**长连接**） |

   然后发版，确认自己在该应用的可用范围内。

2. 安装、初始化、启动：

   ```bash
   npm install
   npm run setup        # 填 App ID / App Secret，顺带自检
   node scripts/autostart.js install   # 登录后自动起守护进程（最高权限，见下方警告）
   npm start            # 或手动常驻前台
   ```

3. 私聊机器人发「列表」；建个群把机器人拉进去，`@机器人 要做什么` 就能开工。

4. 在电脑上接着看 / 接着操作（可选，推荐）：

   手机建群后，电脑会自动弹出一个 Windows Terminal 标签页，标题是 `feishu · <别名>`，里面就是那个会话。不需要额外设置——守护进程自己找 `wt.exe`（Store 别名目录 → `PATH`）；没装 Windows Terminal 就什么都不弹，手动接进任意终端即可。手动接入也行：

   ```bash
   node bin/fb.js new                      # 在当前目录新建 Claude Code 会话并直接进来
   node bin/fb.js list                     # 有哪些会话
   node bin/fb.js attach 卡牌               # 按别名或 ID 接进当前终端
   ```

   想在桌面点一下就开工：`npm run shortcut` 会在桌面放一个「飞书桥」快捷方式，等价于在 `~/feishu-workspace` 里跑 `fb new`。

   `Ctrl+]` 退出终端但**不结束会话**，会话继续在后台跑、手机照常收发。注意重连只重放当前屏幕，没有回滚历史。

   没装 Windows Terminal、或者就想要个图形窗口（托盘常驻 / 开机自启）时：

   ```bash
   npm run window   # 开发模式，直接起窗口
   npm run pack     # 或者打成免安装的 dist/feishu-bridge-win32-x64/feishu-bridge.exe
   ```

   窗口关掉只是收进托盘，托盘右键有「打开选择器 / 开机启动 / 关闭窗口（后台继续）」。**开机自启只在这个打包版里完整生效** —— 开发模式不写注册表，勾选框是灰的。窗口始终在后台，不会因为手机建群自动弹出来；只想看终端就把它关进托盘（或干脆不启动它）。

## ⚠️ 用之前必须知道

- **全自动权限**：Claude 跑在 `--permission-mode bypassPermissions`，Codex 跑在 `--dangerously-bypass-approvals-and-sandbox`。**能让机器人看到消息的人，就能在你电脑上执行命令。** 只拉自己的群，别分享 App Secret。
- **管理员权限**：`node scripts/autostart.js install` 注册的计划任务用 `HighestAvailable` 提权——账号是管理员时，守护进程和它拉起的 claude/codex 都以管理员身份运行，不再被 UAC 拦成普通用户。换句话说，**手机上的消息直接等于管理员命令**。这层边界本来就在「谁能给机器人发消息」，请务必只把自己的群和应用凭证留在自己手里；不需要时把 `RunLevel` 改回 `LeastPrivilege` 重装任务即可（改 `scripts/autostart.js` 后 `node scripts/autostart.js install`）。
- **电脑必须开着**，手机唤醒不了关机的机器。
- 一个群绑定一个会话、一个目录；中途换目录等于开新会话。
- 不能接管你已经在 Windows Terminal 里跑着的 claude 会话 —— 两条路并行，互不干扰。桥接自己弹出的标签页是守护进程会话的镜像，不是你原来那个。

## 它长什么样

<!-- 待补：手机端截图 —— 群里 @机器人 → 回复卡片、私聊「状态」「列表」。
     拍摄与脱敏要求见 docs/screenshots-guide.md，拍好放 docs/images/ 后在这里引用。 -->

## 深入

工程细节都在 `docs/`，不需要为了用它而读：

- [`docs/faq.md`](docs/faq.md) —— 常见问题：配置失败、没反应、日志在哪
- [`docs/architecture.md`](docs/architecture.md) —— 进程模型、ConPTY 与屏幕状态机、配置项、目录结构、开发与测试
- [`docs/acceptance.md`](docs/acceptance.md) —— 验收清单
- [`docs/superpowers/specs/`](docs/superpowers/specs/) · [`docs/superpowers/plans/`](docs/superpowers/plans/) —— 设计规格与实现计划

## 参与贡献

- 用不起来？先看 [`docs/faq.md`](docs/faq.md)；确实是 bug 就按模板开 issue。
- 想改代码？读 [CONTRIBUTING.md](CONTRIBUTING.md)，本地 `npm test` 全绿再开 PR。一个 PR 做一件事。
- 安全问题不要公开提，按 [SECURITY.md](SECURITY.md) 私密报告。
- 有真机截图或录屏？按 [`docs/screenshots-guide.md`](docs/screenshots-guide.md) 拍 —— 比任何文案都直观。
- 接下来可能做什么，写在 [ROADMAP.md](ROADMAP.md)。

## 许可

MIT
