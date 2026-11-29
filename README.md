# feishu-bridge

Feishu (Lark) on your phone, a real terminal on your Windows PC. Send a message in a group and Claude Code or Codex runs it in a session on the machine; the output comes back to the same chat.

No public IP, no port forwarding, no relay server. Everything goes through Feishu's long-connection API.

[中文说明](#中文说明) · [MIT](LICENSE) · [Contributing](CONTRIBUTING.md) · Windows 10/11 · Node.js ≥ 22

[![test](https://github.com/yanxiabifei/feishu-bridge/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/yanxiabifei/feishu-bridge/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## What it does

The daemon holds the PTY, so a Feishu group is bound to one terminal session. What you see in the chat is the terminal screen itself, not a summary written by another model.

## Features

- **Start from the phone**: create a group, add the bot, send `@bot <alias> <task>`. The PC starts a session in that directory.
- **Start from the PC**: run `fb new` in a project directory, or open the 「飞书桥 · 控制台」 from the tray / desktop shortcut and click "新建会话…". A session starts and the Feishu group is created for you.
- **Attach on the PC**: when the phone creates a group, the PC opens a Windows Terminal tab titled `feishu · <alias>` running `fb attach`. Input and output pass through unchanged. `Ctrl+]` exits the terminal and leaves the session running.
- **DM control panel**: `列表` lists sessions, `状态` reports daemon / long-connection / session health, `结束 <alias>` closes a session, `改名 <old> <new>` renames one.
- **Reply cards updated in place**: the "working" card is replaced by the answer instead of sending a second message.
- **Console (optional)**: an Electron window listing every session. Clicking a row opens that session in a native Windows Terminal tab (a dead session is restarted first); the only other control is 「删除」, which asks for confirmation and then stops the process, deletes the record, and disbands the group. It stays in the tray, can autostart, and never pops up on its own.

## How it works

```
phone (Feishu group)
        │ long connection
        ▼
  daemon (single instance) ──ConPTY──▶ claude / codex
        │  ▲
        │  └── 127.0.0.1:47831 (window, fb attach, hooks)
        └────── cards ──────▶ group
```

One group maps to one session and one directory. The daemon is single-instance (a second copy exits by itself), and the App Secret is encrypted with Windows DPAPI.

## Requirements

- Windows 10/11
- Node.js 22 or newer
- A Feishu **enterprise self-built app** with the bot enabled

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
   npm install
   npm run setup                        # asks for App ID / App Secret, then self-checks
   node scripts/autostart.js install    # start the daemon at login (elevated; read Safety first)
   npm start                            # or keep it in the foreground yourself
   ```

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

After the phone creates a group, the daemon looks for `wt.exe` (Store alias directory, then `PATH`) and opens the tab for you. Without Windows Terminal nothing pops up; attach by hand from any terminal instead.

`npm run shortcut` puts a "飞书桥" shortcut on your desktop. It opens the console (the same window the tray icon opens), not a session; a second double-click just raises the existing window.

`Ctrl+]` exits the terminal but does not end the session. Reconnecting replays the current screen plus the last `attachScrollback` lines of history (default 1000, capped at 5000, `0` for the viewport only), so output from before the disconnect is still there.

### Desktop window (optional)

```bash
npm run window   # dev mode, start the window directly
npm run pack     # build a portable dist/feishu-bridge-win32-x64/feishu-bridge.exe
```

Closing the window hides it to the tray. The tray menu has "open console / start at login / close window (keep running)". Autostart only works in the packaged build; in dev mode the checkbox is greyed out. If you only want terminal access, close the window to the tray or don't start it.

## Safety

- **Full auto permissions.** Claude runs with `--permission-mode bypassPermissions`, Codex with `--dangerously-bypass-approvals-and-sandbox`. Anyone who can message the bot can run commands on your PC. Only add it to your own groups, and never share the App Secret.
- **Administrator rights.** `node scripts/autostart.js install` registers the scheduled task with `HighestAvailable`. If your account is an administrator, the daemon and the claude/codex processes it starts run elevated. A message from your phone is then an administrator command. If you don't want that, change `RunLevel` back to `LeastPrivilege` in `scripts/autostart.js` and reinstall the task.
- **The PC must stay on.** The phone can't wake a machine that is off.
- **One group, one session, one directory.** Switching directories mid-way means a new session.
- **No takeover of existing sessions.** A `claude` you already started in Windows Terminal keeps running separately. The tab the bridge opens is a mirror of a daemon session, not your original one.

## What it looks like

<!-- TODO: phone screenshots — @bot in a group → reply card; DM "状态" / "列表".
     Shooting and redaction requirements: docs/screenshots-guide.md; put them in docs/images/ and reference them here. -->

## Docs

- [`docs/faq.md`](docs/faq.md): setup failures, no response, where the logs are
- [`docs/architecture.md`](docs/architecture.md): process model, ConPTY and the screen state machine, config, layout, tests
- [`docs/acceptance.md`](docs/acceptance.md): acceptance checklist
- [`docs/superpowers/specs/`](docs/superpowers/specs/), [`docs/superpowers/plans/`](docs/superpowers/plans/): design specs and implementation plans

## Contributing

- Can't get it working? Check [`docs/faq.md`](docs/faq.md) first. If it's a real bug, open an issue with the template.
- Changing code? Read [CONTRIBUTING.md](CONTRIBUTING.md), get `npm test` green locally, then open a PR. One PR, one thing.
- Security issues: report privately per [SECURITY.md](SECURITY.md), not in a public issue.
- Screenshots and recordings are always welcome. See [`docs/screenshots-guide.md`](docs/screenshots-guide.md).

## License

MIT

---

## 中文说明

这个工具把手机飞书群接到电脑上一个真实的终端会话，Claude Code / Codex 在这个会话里干活，结果回到群里。走飞书长连接，不需要公网 IP 或内网穿透。

日常用法：

- 手机建群、拉机器人，`@机器人 <别名> <任务>`；
- 或在项目目录跑 `fb new`，群会自动建好；
- 在电脑上跑 `fb delete`，方向键选会话，删除它同时解散飞书群；
- 私聊机器人发「列表」「状态」管理会话，`Ctrl+]` 退出终端但会话继续跑。

安全边界只有一条：消息权限等于电脑权限。Claude 和 Codex 都是全自动模式，只拉自己的群、保管好 App Secret。

安装步骤和英文部分相同，详见上方 Setup；更细的说明见 [`docs/faq.md`](docs/faq.md)。
