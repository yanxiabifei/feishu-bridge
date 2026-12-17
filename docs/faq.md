# 常见问题

> 绝大多数"没反应"都出在飞书应用配置，而不是代码。先跑 `npm run setup`——它会一步步自检，卡在第几步就对应看第几节。

## 安装与启动

### `npm start` 报「缺少飞书凭据：先运行 npm run setup」

还没有初始化，或者 `state/config.json` 被删了。跑：

```bash
npm run setup
```

### 控制台没输出，进程直接退出

大概率是已经在运行了。守护进程是单例，重复启动只会在日志里写一行 `daemon.already_running` 然后退出。看 `logs/`，或者在私聊里给机器人发「列表」确认它还活着。

### `npm test` 报找不到测试文件

Node.js 版本太低。测试脚本依赖 `node --test` 的 glob 展开，需要 **Node 22 或 24**。`node -v` 确认一下。

### 换台电脑 / 重新 clone 后，怎么确认环境齐了

```bash
npm run doctor
```

逐项检查 Node、Windows、Claude Code CLI、Codex CLI、Windows Terminal、Electron 二进制、打包版 `dist/`、飞书凭据。必需项（Node / Claude Code / 凭据）缺了退出码 1；⚠️ 只是对应的可选功能用不了。装完 `npm run setup` 之后再跑一遍最准。

### `npm run window` 报 `Electron failed to install correctly`

Electron 45 起 npm 包不再自带 postinstall，`npm install` 只装 JS 包、不下载 ~160 MB 的运行时。本项目在 `postinstall` 里补了这一步（`scripts/install-electron.js`）：下载失败只警告、不中断安装，因为守护进程和终端不依赖它。

网络不通时设镜像重试：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm run postinstall
```

PowerShell 先 `$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"`，再 `npm run postinstall`。桌面快捷方式和 `npm run pack` 依赖同一个二进制；`npm run pack` 会另外下一份，镜像同样生效。

### 能不能开机自启

分两部分，都是可选的：

**守护进程**（真正干活的那个）：

```bash
npm run autostart            # 等价于 node scripts/autostart.js install
node scripts/autostart.js status
node scripts/autostart.js uninstall
```

它注册一个名为 `FeishuBridge.Daemon` 的 Windows 计划任务，登录后延迟 15 秒启动，失败会隔 60 秒重试。任务用 `HighestAvailable` 提权：账号是管理员时，守护进程（以及它拉起的 claude / codex / 终端标签页）都以管理员身份运行。**这意味着手机上发的消息等于管理员命令**，请只把自己的群和应用凭证留在自己手里；不想要提权就把 `scripts/autostart.js` 里的 `RunLevel` 改回 `LeastPrivilege`，重新 `install` 一次。

**桌面窗口**：打包版的托盘菜单里有「开机启动」，勾上后写 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 的 `FeishuBridge.Window`（`"<exe>" --hidden`），登录后窗口静默常驻托盘，不弹界面。取消勾选就删掉这一项，你的选择会记在 `state/config.json` 的 `windowAutostart`，下次启动不会自己装回去。开发模式（`npm run window`）不碰注册表，这个勾选框是灰的。

## 飞书侧：配好了但没反应

### `npm run setup` 卡在「长连接收到消息」

自检在等你**用手机私聊机器人**发一句话。如果发了还是超时，逐项核对：

1. 事件订阅里有 `im.message.receive_v1`；
2. 这个事件的**连接方式选的是「长连接」**，不是「将事件发送至开发者服务器」；
3. 应用**已创建版本并发布**，不是停在草稿；
4. 你自己在应用的**可用范围**里（自建应用常见坑：只加了部门没加人）；
5. App ID / App Secret 是最新的（重置过 Secret 要重新 `npm run setup`）。

### 自检卡在「换取 tenant_access_token」

App ID / Secret 不对，或者应用被停用。去开放平台后台重新复制一次。

### 自检报权限不足

按 README 里的表核对权限：`im:message`、`im:message:send_as_bot`、`im:chat`、`im:chat:delete`、`cardkit:card`。加完权限**要重新发版**才生效。

### 群里 @机器人 没反应，私聊正常

机器人不在这个群里，或者群里 @ 的不是它。私聊发「列表」看不到这个群，就说明群还没绑定会话——在群里发第一条带别名的消息即可创建。

### 回复卡片一直显示「处理中」

说明消息收到了、agent 起来了，但没等到结束。依次检查：

1. `claude --version` 在你启动守护进程的那个终端里能跑吗？（PATH 是启动时继承的）
2. 别名对应的目录还在吗？
3. `logs/` 里最近一条错误是什么？

### 能看到文字回复，但卡片按钮/「当前画面」不可用

卡片通道（`cardkit:card`）权限没开。文字回复不受影响。

## 电脑终端（`bin/fb.js`）

### 手机建群了，电脑没有弹出终端标签页

开不出终端时不会再退回桌面窗口，所以电脑上什么都不弹是可能的。按这个顺序查 `logs/`：

1. `terminal.open_skipped` 且 `reason: "no_exe"`：找不到 `wt.exe`。确认装了 Windows Terminal；装在非默认位置就在 `state/config.json` 里加 `"terminalExe": "D:\\路径\\wt.exe"`。
2. `terminal.open_skipped` 且 `reason: "no_entry"`：打包版（`app.asar`）里没有 `bin/fb.js`。这是已知限制，用 `node bin/fb.js attach <别名>` 手动接进任意终端即可。
3. `terminal.open_skipped` 且 `reason: "error"`：`wt.exe` 启动失败，`detail.error` 里有原因。
4. 日志里连 `terminal.` 都没有：`state/config.json` 的 `terminalAutoOpen` 被设成了 `false`，或者这条会话是你在电脑上自己新建的（那种情况本来就不弹）。
5. 弹出了单独的窗口而不是新标签页：守护进程是管理员权限、你的 Windows Terminal 是普通权限时会这样，两者不能在同一个窗口里混——见下方「终端权限」。

### 怎么退出终端但不结束会话

`Ctrl+]`（Control 加右方括号）。会话继续在后台跑，手机照常收发。直接关标签页也一样，只是没有提示语。

### 接回去之后能往上翻历史吗

能。`fb attach` 默认回放最近 `attachScrollback` 行（默认 1000，上限 5000，设 0 就只要当前视口），断线前的输出还在；daemon 重启后缓冲才丢。Electron 窗口只要当前屏幕，不拉历史。

### 怎么在电脑上删除会话

直接跑 `fb delete`（不带目标）最省事：终端里会列出所有会话，`↑/↓` 选、`Enter` 确认、`q` 取消；也可以写全 `fb delete <会话ID|唯一前缀|别名>`（别名 `fb rm`）。确认后停掉会话、删本地记录并**解散飞书群**，不可恢复；`-y` 跳过确认。这和手机上「解散群」是同一个意思。只关终端标签页不算删除，会话还在后台，随时 `fb attach` 接回来。

### `fb attach` 提示找不到会话

`node bin/fb.js list` 看完整 ID。目标可以写完整 ID、唯一前缀（≥ 4 位）或别名（忽略大小写）；别名/前缀撞车时会让你写全。

### 终端权限

守护进程用 `HighestAvailable` 提权，所以它拉起的终端标签页也是管理员权限。你的 Windows Terminal 如果是普通权限，Windows 会拒绝跨权限级别塞标签页，结果是一个单独的 `wt.exe` 窗口——功能一样，只是不在原来的窗口里。

### 桌面窗口还会自动弹出来吗

不会。控制台只在你从托盘点「打开控制台」、双击桌面快捷方式或手动 `npm run window` 时才露面；手机建群只开终端标签页。

## 桌面窗口

### 控制台提示「先运行 npm start」

窗口只是守护进程的客户端，会话和终端进程都归守护进程管。先把 `npm start` 跑起来。如果守护进程刚起、`state/ipc.json` 还没写出来，界面会显示「连接中」，等几秒会自动接上，不用手动点。

### 控制台显示「连接断开」

守护进程挂了或者重启过。重新 `npm start` 后点「重试」即可，不用关窗口。端口在 `state/config.json` 的 `ipcPort`（默认 47831），守护进程和窗口读的是同一份 `state/ipc.json`，不要手改。

### 关掉窗口后程序还在跑？

是的，这是有意的。关掉控制台只是收进托盘，窗口进程继续连着守护进程，随时可以从托盘再打开。真要退出，右键托盘图标选「关闭窗口（后台继续）」；任务管理器里也能结束它，没有防杀机制。托盘图标单击/双击都会重新打开控制台，双击桌面「飞书桥」也一样，而且只会前置同一个窗口。

注意「关闭窗口」只关窗口：守护进程照常在跑，手机收发消息不受影响。窗口本来也不会因为手机建群自动弹出来，所以关掉之后不需要额外恢复什么。

### 手机建了群，电脑没弹窗

控制台按设计就不会自动弹，只会开终端标签页。先按上一节查终端；终端没出来时，用 `node bin/fb.js list` 找到会话，再 `node bin/fb.js attach <别名>` 手动接进任意终端。也可以从托盘点「打开控制台」，点会话行让它重新开终端。

## 使用中

### 一个群能绑定多个项目吗

不能。一个群 ↔ 一个会话 ↔ 一个目录，这是刻意的设计，避免串话。要多项目就多拉几个群。

### 能接管我已经开着的 Claude Code 窗口吗

不能。桥只会新起进程，两边并行、互不干扰。

### 电脑睡眠/关机后会怎样

手机唤不醒电脑。守护进程跟着系统睡眠一起停，醒来后飞书长连接会自动重连；控制台进程如果被杀掉，daemon 不会把它拉起来，从桌面快捷方式重新启动即可（开着开机自启的话下次登录会自己回来），这段时间手机收发不受影响。

### 怎么彻底卸载

```bash
node scripts/autostart.js uninstall   # 如果装过守护进程自启
# 然后在飞书开放平台停用/删除这个自建应用
```

窗口的开机自启如果是开着的，先在托盘菜单里取消勾选，或者直接删掉注册表值：

```powershell
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v FeishuBridge.Window /f
```

再删掉项目目录即可。`state/` 里有加密后的 App Secret，跟着目录一起删。

## 日志与隐私

### 日志在哪

项目目录下的 `logs/`（已被 `.gitignore` 排除）。

### 日志里会有我的命令内容吗

会。日志用于排障，可能包含消息正文、目录名、工具调用摘要。**贴到 issue 之前先删私人信息**，并跑一遍：

```bash
npm run check:logs
```

它用本机保存的 App Secret 和当前环境里的 `ANTHROPIC_AUTH_TOKEN` 做精确匹配，扫 `logs/` 下的日志，能挡住误贴这两类凭据的情况；读不到凭据或没配置时会报错/跳过，不算通过。它不能替代人工检查。

### 消息会不会经过第三方服务器

不会。出站只走飞书开放平台的 Open API，入站是飞书的长连接。没有公网 IP、没有内网穿透、没有中转服务。但请注意：**飞书本身能看到消息内容**，这是它的产品链路。

## 怎么验证 Codex 已经接通？首条消息一直排队怎么办？

1. 在运行守护进程的 Windows 账号下执行 `codex login`，然后运行 `npm run doctor`。自检会检查 CLI 登录状态，模型可用性需要实际发一条消息验证。
2. 在控制台点「新建 Codex 会话」选目录，或在新群首条消息里写 `codex：只回复 OK`。指定项目时把别名放前面，例如 `卡牌 用 codex 只回复 OK`。
3. 如果收到排队提醒，在电脑上打开对应终端，检查登录或目录信任提示。只确认自己信任的目录。进入输入框后会自动发送，无需重发。
4. 群里应收到包含 OK 的「Codex 输出」卡片。卡片截取最近的终端画面，长回复可能只显示末尾。

桥接启动的 Codex 默认跳过启动更新检查。请单独更新 CLI。桥接默认允许 Codex 无需逐条批准就执行命令，请妥善保护飞书账号。
