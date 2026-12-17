# 飞书桥直连组件（Windows）

飞书桥通过本地命令管理直连组件。组件单独运行，关闭飞书桥窗口不影响网络转发。
运行文件、白名单和日志位于系统 Program Files 下的 FeishuBridgeDirect 目录，登录任务名为 FeishuBridge.Direct。私有白名单和运行日志不放入 Git。

| 命令 | 用途 |
| --- | --- |
| `fb direct status` | 查看心跳、监听、hosts 和登录任务 |
| `fb direct list` | 查看直连域名 |
| `fb direct check` | 一次检查 Codex、DeepSeek API 和飞书的 HTTPS 连通性 |
| `fb direct watch` | 在当前终端每两分钟检查一次，按 Ctrl+C 结束 |
| `fb direct add example.com` | 添加单个完整域名并重载，需要管理员终端 |
| `fb direct remove example.com` | 移除域名并重载，需要管理员终端 |
| `fb direct off` | 暂停中继并撤销 hosts 映射，下次登录仍会启动，需要管理员终端 |
| `fb direct on` | 启动中继，需要管理员终端 |
| `fb direct reload` | 重启中继，会中断现有连接，需要管理员终端 |

网络检查只验证接口响应。未携带账号信息时，Codex 和 DeepSeek 接口返回 401 也表示可达。飞书网页可达不能证明机器人长连接正常。

## 可选飞书提醒

启动 watch 后，连续三次出现相同异常会向飞书桥配置的 ownerChatId 发送一次提醒。连续两次恢复时发恢复消息。发送失败会在异常持续时重试。网络完全断开期间无法保证收到提醒。此功能默认关闭，普通 status 和 check 不向聊天发消息。

## 全新安装

安装 Python 3，确认 python.exe 和 pythonw.exe 位于同一目录。在管理员 PowerShell 中从项目根目录运行 `.\direct\install.ps1`。安装器只用于首次安装，不覆盖已有目录。安装前检查 Python 和项目源码来源，组件需要管理员权限修改系统 hosts。

服务只代理白名单中明确列出的域名，使用 IPv4 和 TCP。动态域名、直接连接 IP、客户端自带 DNS 或其他端口可能不经过它。排查时查看安装目录下 logs 文件夹中的 guard.log 和 safety.log。

## 桌面控制台

托盘右键选择「网络与直连」，或在控制台顶部切换页面。未安装直连组件也可检测接口或启动飞书告警。告警需要已配置的 ownerChatId，默认关闭。关闭控制台窗口后由托盘程序继续监测，退出托盘程序即停止。独立启动的命令行 watch 需单独停止。

默认只包含 api.deepseek.com 和 open.feishu.cn。白名单是系统级路由选择，未列出的域名仍使用原网络。组件通过物理网卡向 223.5.5.5 或 223.6.6.6 查询 A 记录，白名单域名可能绕开原有代理。请先确认符合所在网络的使用要求。移除最后一条规则前请改用暂停。命令行未注册 fb 时，可用 node bin/fb.js direct status 等价调用。
