# feishu-bridge

**One session, one terminal screen — shared between a Feishu/Lark group on your phone and Claude Code / Codex on your PC.** Not two AIs talking to each other.

[中文文档](README.md) · [MIT](LICENSE) · [Contributing](CONTRIBUTING.md) · Windows 10/11 · Node.js ≥ 22

[![test](https://github.com/yanxiabifei/feishu-bridge/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/yanxiabifei/feishu-bridge/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> No public IP, no tunneling, no third-party relay — it rides Feishu's long-connection API.

## What it is

A real terminal runs on your PC. The daemon owns the PTY, so your phone sees the actual output of that process; send a message in the group and it works inside that same session, then posts the result back.

## What you can do

- **Start from your phone**: create a group, add the bot, `@bot <alias> <task>`, and a new session starts on the PC.
- **See the same screen**: the “current screen” card is the terminal itself, not a summary.
- **Run projects in parallel**: one group per project, no cross-talk.
- **Same terminal on the PC**: when your phone creates a group, the PC opens a Windows Terminal tab titled `feishu · <alias>` running `fb attach` — bytes in and out unchanged, so it looks like a native terminal, except the process lives in the daemon. `Ctrl+]` leaves the terminal but keeps the session running; `fb list` / `fb attach <alias>` reconnect any time.
- **Desktop window (optional)**: sits in the background and only handles tray residency and autostart; it never pops up automatically. Run `npm run window` yourself when you want the graphical UI.
- **DM control panel**: `列表` to list sessions, `结束 <alias>` to close, `改名 <old> <new>` to rename.
- **In-place reply cards**: “working” first, updated with the answer on the same card.

## Why this one

Most bridges turn the conversation into Feishu cards: you see words, not the terminal. Here the daemon owns the PTY, so the phone receives the actual byte stream from the terminal process — no relaying, no summarising.

> It does **not** attach to a `claude` you already started in a console; it only manages sessions it started. See step 4 under “How to use” for the terminal tab it opens on the PC.
>
> Single-instance daemon; App Secret encrypted with Windows DPAPI.

## Is this for you?

**Yes** if you keep Claude Code / Codex running on a Windows box and want to hand it tasks while away from the keyboard.

**No** if you use macOS/Linux (untested), or are uncomfortable with "one chat message → arbitrary command execution on my machine".

## How to use

Just hand it to an AI 🤣～

1. Create an **enterprise self-built app** on the [Feishu Open Platform](https://open.feishu.cn/app), enable the bot, and grant:

   | Type | Value |
   |---|---|
   | Scopes | `im:message`, `im:message:send_as_bot`, `im:chat`, `im:chat:delete`, `cardkit:card` |
   | Events | `im.message.receive_v1` (connection mode: **long connection**) |

   Publish a version and make sure you are in the app's availability scope.

2. Install and run:

   ```bash
   npm install
   npm run setup        # prompts for App ID / App Secret, then self-checks
   node scripts/autostart.js install   # run the daemon at login (elevated, see the warnings below)
   npm start            # or keep it in the foreground manually
   ```

3. DM the bot `列表` (list) to see sessions. Add the bot to a group, then `@bot <alias> <task>`.

4. Carry on from the PC (optional, recommended):

   Once your phone creates a group, the PC opens a Windows Terminal tab titled `feishu · <alias>` with that session inside — no setup needed. The daemon looks for `wt.exe` itself (Store alias directory, then `PATH`); without Windows Terminal nothing is opened, so attach by hand from any terminal. You can also attach by hand:

   ```bash
   node bin/fb.js new               # start a Claude Code session in the current directory and enter it
   node bin/fb.js list              # which sessions are running
   node bin/fb.js attach 卡牌        # attach by alias or ID in the current terminal
   ```

   Want to start from the desktop? `npm run shortcut` puts a “飞书桥” shortcut on your desktop — equivalent to running `fb new` in `~/feishu-workspace`.

   `Ctrl+]` exits the terminal **without ending the session** — it keeps running in the background and the phone carries on. Note that reconnecting only replays the current screen, not the scrollback.

   If you don't have Windows Terminal, or you'd rather have a graphical window (tray / autostart):

   ```bash
   npm run window   # dev mode: start the window directly
   npm run pack     # or build a portable dist/feishu-bridge-win32-x64/feishu-bridge.exe
   ```

   Closing a window only hides it to the tray; the tray menu has “open picker / autostart / close window (keep running)”. **Autostart only fully works in the packaged build** — dev mode never touches the registry and the autostart checkbox is greyed out. The window always stays in the background and never pops up when your phone creates a group; if you only want the terminal, close it to the tray (or don't start it).

## Read before use

- **Fully automatic permissions.** Claude runs with `--permission-mode bypassPermissions`, Codex with `--dangerously-bypass-approvals-and-sandbox`. **Anyone who can message the bot can run commands on your machine.** Only add it to your own groups; never share the App Secret.
- **Administrator rights.** `node scripts/autostart.js install` registers the scheduled task with `HighestAvailable` — when your account is an administrator, the daemon and the claude/codex processes it starts all run elevated instead of being demoted by UAC. In other words, **a message from your phone is an administrator command**. The real boundary is “who can message the bot”, so keep the groups and app credentials to yourself; if you don't want this, set `RunLevel` back to `LeastPrivilege` in `scripts/autostart.js` and reinstall the task.
- Your PC must stay on.
- One group ↔ one session ↔ one directory.
- It cannot take over a `claude` session you already have running in Windows Terminal — the two run side by side. The tab the bridge opens is a mirror of a daemon session, not your original one.

## Docs

Engineering details live in [`docs/`](docs/) (Chinese):

- [`docs/faq.md`](docs/faq.md) — common failures, no response, where the logs are (Chinese)
- [`docs/architecture.md`](docs/architecture.md) — process model, ConPTY + screen state machine, config, layout, tests
- [`docs/acceptance.md`](docs/acceptance.md) — acceptance checklist

## Contributing

- Stuck? Read [`docs/faq.md`](docs/faq.md) first, then open an issue using the template.
- Code changes: read [CONTRIBUTING.md](CONTRIBUTING.md), make sure `npm test` passes locally, one PR per thing.
- Security issues: report privately, see [SECURITY.md](SECURITY.md).
- What's planned: [ROADMAP.md](ROADMAP.md).

## License

MIT
