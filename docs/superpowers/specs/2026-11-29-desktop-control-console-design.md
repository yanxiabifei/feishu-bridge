# 桌面「会话控制台」设计

> 2026-11-29 · 状态：设计稿（待用户批准）· 取代 0.3.x 的一次性选择器

## 背景

用户定的前台规则是「电脑前台只出原生终端，Electron 只常驻后台」。但托盘图标点开的是
一次性选择器，点完就关——和这条规则冲突。实际表现（已核对代码）：

- 选择器里点目录建会话：`createFromPc` 走 `notifyCreated(record, 'pc')`，daemon 直接
  return，不弹终端；同时 `onSessionMessage` 把选择器关掉。结果屏幕上什么都不剩。
- 选择器里点「接回」：开的是 Electron 的 xterm 镜像窗口，不是原生终端。

用户要的是：托盘/桌面图标打开的是**一个常驻的控制台**，在里面新建、接回都**弹原生
Windows Terminal**，控制台自己不关；删除也要在这个控制台里做（图形化）。

## 目标

1. 托盘单击、托盘菜单、桌面快捷方式，打开的是同一个「飞书桥 · 控制台」窗口（单例，
   再点只是前置）。
2. 控制台常驻：新建/接回/删除之后都不自动关闭，列表实时跟着 daemon 广播更新。
3. 每个会话一行：状态、别名（群名）、目录；**整行点击就是打开终端**，右侧只有一个
   「删除」。
4. 「新建」→ 选目录和 agent → 弹 Windows Terminal 标签页（`fb attach <新 id>`），
   控制台不关。
5. 点某个会话行 → 弹 Windows Terminal 标签页，控制台不关。后台进程还活着就直接接；
   已经中断/出错就先把进程重新拉起来再开（对活着的会话，这个「重来」是空操作，不会
   多拉进程）。
6. 「删除」→ 原生确认对话框（默认「取消」）→ daemon 删除（停 PTY、删记录、解散群）
   → 该行消失，顶部提示结果。

## 不做

- 不改 daemon、不改 IPC 协议：0.3.9 已有 `create` / `delete` / `restart` / `list`，
  本次是纯 Electron 客户端改动，**不需要重启 daemon**。
- 不把 Electron xterm 会话窗口当作接回方式（保留代码给 `--session` 用，不再从控制台进入）。
- 不做历史/归档、批量删除、重命名（私聊面板已有）。
- 不做「聚焦已有终端标签页」：Windows Terminal 没有可靠的 API，接回一律新开标签页；
  同一个会话开两个标签页会互相重绘，属已知限制。

## 交互

```
┌ 飞书桥 · 控制台 ─────────────────────────────────────┐
│ [提示条：已在新终端打开 / 已删除「草稿」并解散群]      │
│                                                      │
│ 运行中的会话                                          │
│ ● 卡牌        运行中   D:\★CardGame\demo44      [删除] │
│ ○ 草稿        已中断   D:\feishu-workspace      [删除] │
│                                                      │
│ 最近使用                                              │
│   ★CardGame\demo44          Claude                   │
│                                                      │
│ ＋ 新建会话…                                          │
└──────────────────────────────────────────────────────┘
```

- 状态文案：`starting` 启动中、`running`/`working` 运行中、`idle` 空闲、`interrupted`
  已中断、`error` 出错；`closed`/`closing` 不显示（沿用 `pickerModel` 的过滤）。
- **点会话行 = 打开终端**：一律先发 `restart`（活着的会话后台直接返回成功，不多拉
  PTY；中断/出错会重新拉起，再 `attach` 才不会是一块死屏），收到 `restarted ok`
  后弹终端。行上只多一个「删除」，没有「接回」「重来」两个按钮。
- 「最近使用」一行点击 = 直接新建（维持现状，少一步）。
- 键盘：↑/↓ 选行，Enter = 打开终端，Delete = 删除，Esc = 关闭窗口。沿用现有实现。
- 删除确认对话框由主进程弹（`dialog.showMessageBox`），文案：
  「删除会话「〈别名〉」？会结束它的终端进程、删掉本地记录，并解散飞书群。此操作不可恢复。」，
  按钮 `['取消', '删除']`，`defaultId: 0`、`cancelId: 0`。

## 技术设计

### 1. 新模块 `app/lib/terminal.js`

只做一件事：在 Electron 里调起 `wt … node <root>/bin/fb.js attach <id>`。

- `locateRoot()`：`path.dirname(locateStateDir(...))`，并校验 `bin/fb.js` 存在。
  打包版从 `dist/…/feishu-bridge.exe` 起，`app.asar` 不能当 node 脚本跑，必须用真实
  源码目录。
- `resolveNodeExe()`：`findOnPath('node.exe')`；Electron 的 `process.execPath` 是
  `feishu-bridge.exe`，不能沿用 daemon 的默认值。
- `createTerminalBridge({ config, spawn, env, existsSync, lstatSync })` 返回两个方法：
  - `probe()` → `{ ok, reason }`：只检查 wt.exe / node.exe / `bin/fb.js` 是否就位；
  - `open(record)` → `{ opened, reason }`：复用 `src/terminalLaunch.js` 的
    `resolveTerminalCommand` / `buildWtArgs`，`spawn` 时 `detached + stdio:ignore + unref`。
- 显式点击不受 `terminalAutoOpen` 限制（那个开关只管手机建群时是否自动弹）。
- `reason` → 给用户看的文案：`no_exe`（没找到 Windows Terminal，可在
  `state/config.json` 写 `terminalExe`）、`no_node`（PATH 里没有 node.exe）、
  `no_entry`（找不到 `bin/fb.js`，多半是从 asar 里起的）、`error`。

**先探测后建房**：控制台在发 `create` 之前先调 `probe()`；开不出终端就不建会话，
避免又造出一个「看不见的会话」。「接回」不需要探测，失败直接报提示条。

### 2. `app/main.js`

- 选择器相关标识保留（`picker`），只改行为，避免大范围重命名：
  - `bridge:picker` 的 `create`：成功后不再 `closePicker`；收到带 `replyTo:'create'`
    的 `session` 时调用 `terminalBridge.open(record)`，顶部提示「已在新终端打开」。
  - `attach`：不再 `openSessionWindow`。改为记下 `entry.awaiting='restart'` 和
    `entry.pendingAttach=sessionId`，发 `{type:'restart'}`；收到 `restarted ok:true`
    后开终端；`ok:false` 提示「会话恢复失败，目录可能已不存在」。活着的会话后台本来就
    直接返回成功，所以不需要在客户端区分「接回」和「重来」。
  - 新增 `delete`：先弹确认框，确认后 `entry.awaiting='delete'`，发
    `{type:'delete', sessionId}`；收到 `{type:'deleted'}` 把 `message` 放提示条，
    行由随后的广播自动消失。
  - `onSessionMessage` 删掉「新会话 → 关选择器」那段。
  - 60 秒 create 看门狗、`routeError` 的 replyTo 匹配保持不变。
- 托盘菜单文案「打开选择器」→「打开控制台」；窗口标题同步。
- 启动参数、单实例锁、`--hidden`、`--session` 均不变。

### 3. `app/renderer/picker.{html,js,css}`

- 标题改「飞书桥 · 控制台」，宽度略增（约 640）容纳两个按钮。
- 会话行加状态徽标和「接回/重来」「删除」两个按钮；操作期间行置忙（禁点），防止
  连点重复 `restart`/`delete`。
- 顶部提示条：显示最近一次操作结果，下一次操作时替换。
- 空列表文案：「还没有会话。点下面新建，或让手机建群。」

### 4. 桌面快捷方式 `scripts/make-shortcut.js`

- 目标从 `wt … fb new` 改成打包版 `dist/feishu-bridge-win32-x64/feishu-bridge.exe`，
  无参数启动即 `showPicker()`（已有行为）。第二次双击走单实例锁 `second-instance`
  → 前置同一个窗口。
- 打包版不存在时报错并提示先 `npm run pack`，不再生成指向源码的快捷方式。
- 现有 `C:\Users\含一\Desktop\飞书桥.lnk` 用 `npm run shortcut` 重建。

## 边界与错误处理

| 场景 | 表现 |
|---|---|
| daemon 没起 / 断线 | 顶部提示条报原因；不发无效请求 |
| 开不出终端（无 wt / 无 node / 无 fb.js） | 不建房，提示条说明缺什么 |
| 删除时群解散失败 | 行照样消失，提示条显示 `deleted.message`（0.3.9 已保证删记录） |
| 正在接的会话被删/群解散 | `fb attach` 打印原因后退出（0.3.9 已有） |
| 手机端解散群 | 广播 `closed`，行自动消失，无需刷新 |
| 同一会话点两次 | 行置忙挡住连点；即便开了两个标签页也只是镜像，不影响会话 |
| 控制台被关掉 | 只是窗口关闭，后台常驻和托盘不变；再点图标重新打开 |

## 测试

- 新增 `test/app-terminal.test.js`：`locateRoot` 的 asar/正常目录、`resolveNodeExe`
  找不到时返回 null、`open()` 各 `reason` 分支、显式点击忽略 `terminalAutoOpen`
  （全部注入 `spawn/existsSync/env`，不真开窗口）。
- `test/make-shortcut.test.js` 按新目标更新。
- `npm test` 全绿后再打包。

## 手动验收（补进 docs/acceptance.md）

1. 托盘单击 → 控制台；再点托盘 → 同一个窗口前置，不新开。
2. 「新建会话…」选目录 → Windows Terminal 标签页出现并显示 `❯`，控制台仍在。
3. 点某个会话行 → 新标签页接上该会话，控制台仍在。
4. 点一个「已中断」的会话行 → 标签页里能继续对话（后台先自动重来）。
5. 「删除」→ 确认框默认停在「取消」；确认后行消失、飞书群解散、正在接的终端打印
   「会话已删除：飞书群已解散。」后退出。
6. 双击桌面「飞书桥」→ 控制台（而不是直接开会话）。
7. 关掉控制台 → 托盘仍在，手机收发不受影响。

## 风险与取舍

- **需要重新打包并重启 Electron 进程**（daemon 不动）。打包走本地缓存的 electron zip。
- 控制台是一个普通窗口，用户忘了关就一直开着；这是「常驻」的代价，比每开一个会话都
  重新点程序更符合直觉。
- 「接回」一律新开标签页，反复点会堆标签页；行置忙只能挡住连点，挡不住隔一会儿再点。
- Electron 里调 `wt` 依赖 `wt.exe` 仍在 PATH / WindowsApps；找不到时给出明确文案，
  而不是静默失败。

## 实施顺序

1. `app/lib/terminal.js` + 单测（TDD）
2. `app/main.js` 接线（create / attach+restart / delete）
3. 控制台 UI（html/js/css）
4. `scripts/make-shortcut.js` + 重建桌面快捷方式
5. `npm test`
6. 重新打包 `dist/`，只重启 Electron 进程（PID 1656），不动 daemon
7. 文档：README / README.en / docs/architecture.md / docs/acceptance.md / CHANGELOG `[未发布]`
