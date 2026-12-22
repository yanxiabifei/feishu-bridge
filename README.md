# 飞书桥 · feishu-bridge

在 Windows 上运行 Claude Code 或 Codex，用手机飞书看进度、收结果、继续工作。

**[中文快速上手](docs/quickstart.md)** · [指令与常见问题](docs/faq.md) · [更新记录](CHANGELOG.md) · [下载源码](https://github.com/yanxiabifei/feishu-bridge/releases/latest)

| 我想做什么 | 从哪里开始 |
| --- | --- |
| 看电脑上 Codex 做到哪了 | 私聊机器人发 `Codex列表` → `看看第二个` → `关注这个` |
| 从手机继续同一段对话 | 桌面任务结束后私聊发 `把这个接过来` → 核对标题 → `确认接力` → 进群 @机器人 |
| 新开 Codex 任务 | 新建本人专用群，加入机器人，首条消息发 `@机器人 Codex：只回复 OK` |
| 从电脑开始并在手机上跟进 | 托盘 → 终端会话 → 新建 Claude Code 或 Codex 会话 → 选择目录 |

可用输入法口述转文字。接力通过 Codex CLI 续接本地记录，官方桌面窗口可能不会实时刷新。桥接终端默认跳过执行审批，请先阅读 [安全说明](SECURITY.md)。

Feishu (Lark) on your phone, a real terminal on your Windows PC. Send a message in a group and Claude Code or Codex runs it in a session on the machine; the output comes back to the same chat.

No public IP, no port forwarding, no relay server. Everything goes through Feishu's long-connection API.

[中文说明](#中文说明) · [MIT](LICENSE) · [Contributing](CONTRIBUTING.md) · Windows 10/11 · Node.js ≥ 22

[![test](https://github.com/yanxiabifei/feishu-bridge/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/yanxiabifei/feishu-bridge/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## Desktop console · v1.2

Open **终端会话** from the tray to start Claude Code or Codex in Windows Terminal. **网络与直连** checks Codex, DeepSeek and Feishu on demand. Optional alerts run while the tray app stays open. The separate [Windows direct component](direct/README.md) manages exact domains through system-wide hosts mappings. Installing it and changing routes require administrator approval.

| Terminal sessions | Network and routing | Optional GPT routing |
| --- | --- | --- |
| ![Terminal sessions](docs/images/sessions.png) | ![Network controls](docs/images/network.png) | ![GPT routing](docs/images/gpt.png) |

Screens use demo data. **GPT 连接** checks a locally supplied mihomo profile before changing the Windows proxy. No nodes or credentials are bundled.

Screenshots use sample data. [Release notes](https://github.com/yanxiabifei/feishu-bridge/releases/latest)

## Trying Codex

Run `codex login` under the Windows account that runs the daemon. Use `npm run doctor` to check login status. Choose “新建 Codex 会话” in the console or start a new group's first message with `codex: Reply only OK`. If the terminal asks you to trust a folder, review it on the PC. Queued messages resume when the prompt appears. The bridge skips startup update checks for its own Codex sessions, so update the CLI separately.

## What it does

The daemon keeps the PTY, so a Feishu group stays bound to one terminal session and one directory. Messages from that group are written into the running terminal, and the screen is rendered back into a card. Closing a terminal tab or the console doesn't stop the session: it keeps running in the daemon until you end it from the phone, the console, or `fb delete`.

What you see in the chat is the terminal screen itself, not a summary written by another model.

## Features

- **Start from the phone**: create a group, add the bot, send `@bot <alias> <task>`. The PC starts a session in that directory.
- **Start from the PC**: run `fb new` in a project directory, or open the 「飞书桥 · 控制台」 from the tray / desktop shortcut and click "新建 Claude Code 会话" / "新建 Codex 会话". A session starts and the Feishu group is created for you.
- **Attach on the PC**: when the phone creates a group, the PC opens a Windows Terminal tab titled `feishu · <alias>` running `fb attach`. Input and output pass through unchanged. `Ctrl+]` exits the terminal and leaves the session running.
- **DM control panel**: `列表` lists sessions, `状态` reports daemon / long-connection / session health, `结束 <alias>` closes a session, `改名 <old> <new>` renames one.
- **Reply cards updated in place**: the "working" card is replaced by the answer instead of sending a second message.
- **Console (optional)**: an Electron window listing every session. Under 「运行中的会话」, clicking a row opens that session in a native Windows Terminal tab (a dead session is restarted first) and 「删除」 asks for confirmation, then stops the process, deletes the record, and disbands the group. Under 「最近目录」, rows are directories with no live session — clicking one starts a new session there, so there is nothing to delete. Two buttons at the bottom, 「新建 Claude Code 会话」 and 「新建 Codex 会话」, pick a directory and start that agent directly. It stays in the tray, can autostart, and never pops up on its own.

## How it works

```
phone (Feishu group)
        │ long connection
        ▼
  daemon (single instance) ──ConPTY──▶ claude / codex
        │  ▲
        │  └── 127.0.0.1:47831 (console, fb attach, hooks)
        └────── cards ──────▶ group
```

One group maps to one session and one directory. The daemon is single-instance (a second copy exits by itself), and the App Secret is encrypted with Windows DPAPI.

## Requirements

- Windows 10/11 (x64)
- Node.js 22 or newer — check with `node -v`
- [Claude Code](https://docs.claude.com/en/docs/claude-code/setup) CLI: `claude` on `PATH`, or point `claudeExe` in `state/config.json` at the exe. Required for Claude sessions. For Codex sessions, install and sign in to the Codex CLI.
- A Feishu **enterprise self-built app** with the bot enabled
- Optional, only for the features named: [Codex CLI](https://github.com/openai/codex) (Codex sessions), Windows Terminal (auto-opened tabs; `winget install Microsoft.WindowsTerminal`), ~160 MB download for the Electron binary (console and packaged build)

No compiler is needed: `node-pty` ships prebuilt Windows binaries. `npm run doctor` checks all of the above after setup and says exactly what is missing.

The laziest way to set it up is to hand this repo to an AI agent and say "set it up" 🤣

## Setup

1. Create the app on the [Feishu Open Platform](https://open.feishu.cn/app), enable the bot, and configure:

   | Type | Value |
   |---|---|
   | Scopes | `im:message`, `im:message:send_as_bot`, `im:chat`, `im:chat:delete`, `cardkit:card` |
   | Event | `im.message.receive_v1`, connection mode **long connection** |

   Publish a version and make sure your account is in the app's availability scope.

2. Install and start:

   ```bash
   npm install                          # also downloads the Electron binary (console/packaged build)
   npm run setup                        # asks for App ID / App Secret, then self-checks
   npm run doctor                       # node / claude / codex / wt / Electron / credentials, item by item
   node scripts/autostart.js install    # start the daemon at login (elevated; read Safety first)
   npm start                            # or keep it in the foreground yourself
   ```

   `npm install` finishes even if the Electron download fails (blocked network, proxy); the daemon doesn't need it. Set a mirror and rerun the step to get the console: `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm run postinstall`. In PowerShell, set `$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"` first.

3. DM the bot `列表`, then create a group, add the bot, and send `@bot <alias> <task>`.

## Use

### From the phone

Group messages need to @ the bot. Send `@bot <alias> <task>` and the message goes into that project's session. Images and files don't carry an @ mention; send them in the bound group without @.

### From the PC

In any project directory:

```bash
node bin/fb.js new                 # start a Claude Code session here and enter it
node bin/fb.js list                # list running sessions
node bin/fb.js attach 卡牌          # attach by alias or ID in the current terminal
node bin/fb.js delete              # pick a session from a list and delete it (+ its Feishu group)
```

`fb new` also creates the Feishu group, so you can pick the work up from the phone right away.

`fb` is the CLI at `bin/fb.js`: run it as `node bin/fb.js …` or `npx fb …`, or `npm link` once to get a bare `fb` command.

After the phone creates a group, the daemon looks for `wt.exe` (`terminalExe` in `state/config.json`, then the Store alias directory, then `PATH`) and opens the tab for you. Without Windows Terminal nothing pops up; attach by hand from any terminal instead.

`npm run shortcut` puts a "飞书桥" shortcut on your desktop. It points at the packaged build, so run `npm run pack` first; double-clicking opens the console (the same window the tray icon opens), not a session, and a second double-click just raises the existing window.

`Ctrl+]` exits the terminal but does not end the session. Reconnecting replays the current screen plus the last `attachScrollback` lines of history (default 1000, capped at 5000, `0` for the viewport only), so output from before the disconnect is still there.

### Console app (optional)

The console is the Electron window described above: a live-session list with 「删除」, a recent-directories list, and two "new session" buttons (Claude Code / Codex). The tray icon and the desktop shortcut open this same window. Closing it hides it to the tray; the tray menu has "open console / start at login / close window (keep running)". Autostart only works in the packaged build; in dev mode the checkbox is greyed out.

```bash
npm run window   # dev mode: start the console
npm run pack     # build a portable dist/feishu-bridge-win32-x64/feishu-bridge.exe
```

Both need the Electron binary, which `npm install` fetches in a postinstall step; if that was skipped or blocked, `npm run postinstall` retries it (same `ELECTRON_MIRROR`). `npm run pack` downloads its own copy of Electron, so the mirror applies there too.

Sessions don't live in this window: clicking a row hands the session to Windows Terminal. If you only want terminal access, don't start it.

## Safety

- **Full auto permissions, owner only.** Claude runs with `--permission-mode bypassPermissions`, Codex with `--dangerously-bypass-approvals-and-sandbox`. The daemon accepts messages only from the Feishu account stored as `ownerOpenId`; messages from anyone else are logged and dropped (fail-closed, so an empty config accepts nothing). The real boundary is that account: whoever can write as it can run commands on your PC without approval. Keep the account and the App Secret to yourself, and only add the bot to groups you own.
- **Administrator rights.** `node scripts/autostart.js install` registers the scheduled task with `HighestAvailable`. If your account is an administrator, the daemon and the claude/codex processes it starts run elevated. A message from your phone is then an administrator command. If you don't want that, change `RunLevel` back to `LeastPrivilege` in `scripts/autostart.js` and reinstall the task.
- **Loopback-only IPC.** The console, `fb attach` and the Claude hooks talk to `127.0.0.1:47831` with a random token written to `state/ipc.json` (ACL-limited to your Windows user). Nothing listens on the LAN.
- **The PC must stay on.** The phone can't wake a machine that is off.
- **One group, one session, one directory.** Switching directories mid-way means a new session.
- **No takeover of existing sessions.** A `claude` you already started in Windows Terminal keeps running separately. The tab the bridge opens is a mirror of a daemon session, not your original one.

## Disclaimer

This tool runs commands on your PC by design, with approvals turned off. It is provided "as is", without warranty of any kind; you are responsible for the commands you send, for the data and machines they can reach, and for keeping the bot account, App Secret and groups private. If that trade-off doesn't fit your use case, don't run it. See [SECURITY.md](SECURITY.md) for the threat model and how to report a vulnerability.

## Docs

- [`docs/faq.md`](docs/faq.md): setup failures, no response, where the logs are
- [`docs/architecture.md`](docs/architecture.md): process model, ConPTY and the screen state machine, config, layout, tests
- [`docs/acceptance.md`](docs/acceptance.md): acceptance checklist
- [`docs/superpowers/specs/`](docs/superpowers/specs/), [`docs/superpowers/plans/`](docs/superpowers/plans/): design specs and implementation plans

## Contributing

- Can't get it working? Check [`docs/faq.md`](docs/faq.md) first. If it's a real bug, open an issue with the template.
- Changing code? Read [CONTRIBUTING.md](CONTRIBUTING.md), get `npm test` green locally, then open a PR. One PR, one thing.
- Security issues: report privately per [SECURITY.md](SECURITY.md), not in a public issue.
- Be decent to each other: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- Screenshots and recordings are always welcome. See [`docs/screenshots-guide.md`](docs/screenshots-guide.md).

## License

MIT © 2026 yanxiabifei. See [LICENSE](LICENSE); it carries the standard "as is, no warranty" terms that the disclaimer above puts in plain language.

---

## 中文说明

这个工具把手机飞书群接到电脑上一个真实的终端会话，Claude Code / Codex 在这个会话里干活，结果回到群里。走飞书长连接，不需要公网 IP 或内网穿透。

**从系统托盘打开飞书桥**，在「终端会话」选择 Claude Code 或 Codex，再选项目目录。程序会新建飞书群并打开 Windows Terminal。电脑新建的 Claude 会话会用首条有效输入和目录生成群名，可在配置中设置 `intakeEnabled` 为 `false` 关闭接待和自动命名。

**「网络与直连」** 可以独立检测 Codex、DeepSeek 和飞书，也可以开启飞书异常告警。安装[可选直连组件](direct/README.md)后，可查看中继、心跳和登录任务，搜索、添加或移除域名。白名单影响本机所有应用，修改时会重启中继。仅使用终端无需安装该组件。

日常用法：

- 手机建群、拉机器人，`@机器人 <别名> <任务>`；
- 或在项目目录跑 `node bin/fb.js new`，群会自动建好；
- 在电脑上跑 `node bin/fb.js delete`，方向键选会话，删除它同时解散飞书群；
- 私聊机器人发「列表」「状态」管理会话，`Ctrl+]` 退出终端但会话继续跑。

安全边界：机器人只接受配置里 `ownerOpenId` 那个账号的消息，别人发的一律忽略；但这个账号的话等于电脑上的全自动命令。所以账号、App Secret 和群都要自己看好，只拉进自己的群。

许可是 MIT，按「现状」提供、不附带任何担保；它会以全自动权限执行命令，风险和后果由使用者承担，详见 [LICENSE](LICENSE) 和 [SECURITY.md](SECURITY.md)。

安装步骤和英文部分相同，详见上方 Setup；装完跑 `npm run doctor` 自检（Node / Claude Code / Codex / Windows Terminal / Electron / 飞书凭据），缺什么它会直接说。更细的说明见 [`docs/faq.md`](docs/faq.md)。
