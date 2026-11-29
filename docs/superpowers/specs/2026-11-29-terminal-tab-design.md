# 电脑端：原生终端标签页 + 管理员权限

**目标**：PC 侧看起来就是「自己开的一个 Claude Code 窗口」，但本质上是 daemon 持有 PTY 的另一个客户端。
手机建群时，电脑自动开一个 Windows Terminal 标签页跑 `fb attach <id>`，不用面板 UI；daemon 由计划任务以管理员权限启动。

**不做**（本次）：删除/关闭会话的电脑端同步、历史管理页、接管已在跑的外部 claude 会话、打包版的 `fb` 入口。

## 一、`bin/fb.js`：透明终端客户端

一个 IPC 客户端，和 Electron 窗口平级，只多一个 `attach` 字节管道。

```
fb attach <sessionId|别名>   # 接管会话，Ctrl+] 退出
fb list                      # 打印会话表
```

- 连接：读 `state/ipc.json`，`ws://127.0.0.1:<port>/?token=<token>`，与 `app/lib/client.js` 同一个端点。
- 消息归约直接复用 `app/lib/sessionFeed.js`（纯逻辑、无 Electron 依赖）：`attach` → 收到 `session` + `replay` → 先 `\x1bc`（RIS，等价 xterm `term.reset()`）再整屏写入 → 之后的 `data` 原样写 stdout。
- 输入：`stdin.setRawMode(true)`，每个 chunk 原样 `{type:'input'}`。Ctrl+C 以 `\x03` 到达 Claude，和原生一致；不打印回显、不做行缓冲。多字节字符用 `StringDecoder` 拼接，避免 IME 输入被 chunk 劈开。
- 尺寸：attach 后立刻发一次 `resize`（`process.stdout.columns/rows`），并订阅 `resize` 事件继续转发。
- 退出：Ctrl+]（`\x1d`）→ 关 WS，恢复终端模式，不向 PTY 发任何东西（等价 detach）。WS 断开 → 打印提示后退出。
- 非 TTY（stdin 被管道）时不进 raw 模式，只做转发，便于脚本化。

会话找不到时 daemon 回 `{type:'error', replyTo:'attach'}`，`fb` 打印中文提示并以 1 退出——标签页里能看到原因，不会静默一片黑。

## 二、`src/terminalLaunch.js`：手机建群开标签页

镜像 `src/windowLaunch.js` 的结构（注入 spawn/existsSync/env，纯函数可单测）。

```
wt.exe -w 0 new-tab --title <别名·目录> -d <cwd> -- <node> <root>\bin\fb.js attach <id>
```

- `-w 0` = 加到最近使用的 Windows Terminal 窗口；WT 没在跑时它就是新窗口，行为一致。
- `-d <cwd>`：标签页工作目录 = 会话目录，和原生用法一致。
- 找 `wt.exe`：`config.terminalExe` → `%LOCALAPPDATA%\Microsoft\WindowsApps\wt.exe` → PATH 扫描。都没有 → 记 `terminal.open_skipped`（`reason:'no_exe'`），手机侧照常可用。
- `bin/fb.js` 不存在（例如 asar 打包版）→ `reason:'no_entry'`，不 spawn。
- 冷却：不需要。每条会话只开一次，不是单例窗口。

## 三、谁弹什么：`onSessionCreated(record, source)`

`manager.js` 的 `notifyCreated` 带上来源（`'phone'` / `'pc'`），daemon 里分流：

| 来源 | `terminalAutoOpen` | 行为 |
|---|---|---|
| phone | true（默认） | 开 WT 标签页；**不**拉起 Electron 窗口进程 |
| phone | false | 旧行为：离线时拉起 Electron 窗口 |
| pc（选择器新建） | 任意 | 什么都不弹——窗口本来就在用户眼前 |

`terminalAutoOpen` 取代 `windowAutoLaunch` 成为手机建群时的首选表现；`windowAutoLaunch` 只在 `terminalAutoOpen:false` 时继续生效，保持向后兼容。两个都关 = 只广播。

> 实施时发现的偏差：上表只管「谁主动拉起谁」，管不到**已在线的** Electron 窗口。窗口常驻时会自己收到 daemon 的 `session` 广播（首个 `spawned` 事件比 `notifyCreated` 更早广播），于是同一个会话既开终端标签页、也在窗口里弹出来。要抑制它得改广播协议（先广播、再显式 `open`），会影响在线弹窗和选择器流程，风险大于收益——本次决定**不抑制**，文档写清「两个界面同时出现是预期，看同一块屏」。只想留终端就把托盘里的窗口关掉（或在 `state/config.json` 把 `windowAutoLaunch` 设成 `false` 并退出窗口进程；后者只挡离线拉起，在线弹窗仍需关窗口）。

## 四、管理员权限

`scripts/autostart.js` 的 `buildXml`：`<RunLevel>LeastPrivilege</RunLevel>` → `<RunLevel>HighestAvailable</RunLevel>`。

- 账号是管理员时，计划任务登录即为提权进程，不弹 UAC；`--permission-mode bypassPermissions` 本来就有，缺的是进程自身的完整性级别。
- **范围**：daemon 及其拉起的 claude/codex、Electron 窗口、WT 标签页全部提权。这是「手机消息 → 管理员命令」的直通车，和 README 已有的「谁能发消息谁就能在你机器上跑命令」是同一条边界，只是更强。文档必须写明。
- **现网生效需要重装任务**：`node scripts/autostart.js install` 会覆盖同一任务名；已在跑的 daemon 仍是旧权限，要等它重启（关掉再触发任务）。

## 五、风险与取舍

1. **完整性级别边界**：提权后的 daemon 用 `wt.exe` 无法把标签页加进非提权的 WT 实例，Windows 会开一个**新的提权窗口**。能用，只是不是同一个窗口。想落在原窗口里，就得让 daemon 保持非提权，两者不可兼得，按用户要求取提权。
2. **replay 只有当前画面**：`replayFor()` 返回 `screen.serialize()` 的快照，没有回滚历史。新开的标签页看到的是「此刻的屏幕」，和 Electron 窗口一致；往上滚是空的。要补得改 screen 层，超出本次范围。
3. **多端抢尺寸**：手机卡片、Electron 窗口、WT 标签页都可能发 `resize`，后到的赢。终端刚接手时会把 PTY 改成自己的尺寸，画面会重排一次——和原生窗口被拖动一样，不额外处理。
4. **标签页随进程退出而关闭**：`fb` 退出（detach、断线、会话结束）后 WT 自动关标签页，和原生终端一致，不做「按任意键继续」。

## 六、测试

- `test/terminalLaunch.test.js`：找 exe 的三级回退；命令行拼装（`-w 0`、`--title`、`--`、`attach <id>`）；`terminalAutoOpen:false` / 无 exe / 无 `bin/fb.js` 时跳过；spawn 抛错只记 warn。
- `test/fb.test.js`：`parseArgs`（attach/list/别名校验）、`readEndpoint` 缺文件/坏 JSON；`createSessionFeed` 复用的消息顺序（replay 前丢弃 data）不重复测。
- `test/manager.test.js`：`onSessionCreated` 收到 `source:'phone'` / `'pc'`。
- `test/daemon.test.js`：phone 来源走 terminalLauncher 且不调 windowLauncher；`terminalAutoOpen:false` 时回落到 windowLauncher；pc 来源两者都不调。
- `test/autostart.test.js`：XML 含 `HighestAvailable`，不含 `LeastPrivilege`。
