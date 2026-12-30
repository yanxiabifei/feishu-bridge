# 飞书桥 · Feishu Bridge

用手机飞书查看 Windows 上的 AI 编程任务，收取结果，离开电脑后继续工作。支持 Claude Code 和 Codex。

[![Windows tests](https://github.com/yanxiabifei/feishu-bridge/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/yanxiabifei/feishu-bridge/actions/workflows/test.yml)
**[下载 v1.2.0 源码](https://github.com/yanxiabifei/feishu-bridge/releases/latest)** · [中文上手指南](docs/quickstart.md) · [常见问题](docs/faq.md) · [安全说明](SECURITY.md)

> **使用前请确认**　桥接终端默认跳过执行审批和沙箱。只绑定本人的飞书账号，在仅有自己和机器人的群中使用。电脑需要保持开机联网。

## 从手机开始

| 你想做什么 | 在飞书里怎么说 |
| --- | --- |
| 检查连接 | 私聊机器人发 `状态`，再发 `列表` 查看桥接会话 |
| 查看 Codex 桌面任务 | 私聊发 `Codex列表`，再说「看看第二个」。也可以直接描述任务 |
| 等任务完成 | 说「关注这个」，完成后收到私聊推送。发 `Codex停止关注` 可取消 |
| 接手已结束的任务 | 说「把这个接过来」，核对标题，60 秒内回复「确认接力」，然后进群 @机器人 |
| 新建 Codex 任务 | 新建本人专用群，加入机器人，第一条消息 @机器人并发送 `Codex：只回复 OK` |
| 新建 Claude Code 任务 | 新群中 @机器人并发送 `草稿 只回复 OK`。已绑定的群会沿用原工具 |

可以用手机输入法口述转文字。暂不识别飞书语音气泡。接力通过本机 Codex CLI 恢复原会话，官方客户端可能不会实时刷新。请等桌面任务结束再接力，避免两边同时输入。

## 从电脑开始

打开托盘里的「终端会话」，选择工具和工作目录。飞书桥会创建专用群，电脑和手机可以操作同一桥接终端。普通终端自行启动的 Claude 会话不会自动加入。

| 终端会话 | 网络与直连 | GPT 连接 |
| --- | --- | --- |
| ![终端会话](docs/images/sessions.png) | ![网络检测与域名白名单](docs/images/network.png) | ![GPT 分流状态](docs/images/gpt.png) |

截图使用演示数据。基础桥接只需要飞书应用和至少一个可用的 CLI。智能接待、直连和 GPT 分流都可以独立选择。

## Setup

1. 使用 Windows 10/11 和 Node.js 22 或更高版本。安装所需的 Claude Code CLI 或 Codex CLI，使用运行后台的 Windows 账号登录。建议安装 Windows Terminal。
2. 在[飞书开放平台](https://open.feishu.cn/app)创建自建应用，添加机器人，首次绑定前将可用范围限制为本人。配置下表权限和长连接事件，发布应用版本。
3. 下载并解压源码，进入包含 package.json 的目录，按顺序执行下方命令。配置时按提示用自己的账号私聊机器人。

| 飞书后台设置 | 内容 |
| --- | --- |
| 权限 | `im:message`、`im:message:send_as_bot`、`im:chat`、`im:chat:delete`、`cardkit:card` |
| 事件 | `im.message.receive_v1`，使用长连接 |

```powershell
npm ci
npm run setup
npm run doctor
npm start
```

保持后台运行，在另一个终端执行 `npm run window` 打开控制台。先在电脑上确认登录和目录信任，再从手机发一条只读任务。[打包、登录自启与升级](docs/quickstart.md#安装与升级)

## 哪些功能需要额外配置

| 功能 | 自备内容与影响 |
| --- | --- |
| 智能接待 | 默认调用 CLI。可切换到按量计费的 DeepSeek Flash API。首条输入、目录或候选标题可能发给模型，详见[数据范围与关闭方式](docs/faq.md) |
| 网络与直连 | 可单独测试接口连通性。[直连组件](direct/README.md)需要 Python 和管理员权限，白名单修改会影响整台电脑 |
| GPT 连接 | 自备 mihomo、节点和分流配置。启用会更改 Windows 系统代理。已有正常网络可跳过，[配置说明](docs/quickstart.md#可选设置) |

请勿分享整个运行目录。应用凭据、个人项目、节点和聊天记录均应保存在本机。报告问题前请删除账号标识、路径、终端内容和密钥。

## English

Use Feishu (Lark) to follow Claude Code or Codex tasks on a Windows PC. The bridge uses an outbound long connection. No public IP or inbound port is required. Install Node.js 22+, sign in to your preferred CLI, configure a private Feishu bot with the scopes above and run the setup commands. DM `状态` to check the connection. Bridged sessions run with approvals bypassed. Keep the bot, groups and projects private.

[命令与排障](docs/faq.md) · [架构](docs/architecture.md) · [验收清单](docs/acceptance.md) · [参与开发](CONTRIBUTING.md) · [MIT](LICENSE)
