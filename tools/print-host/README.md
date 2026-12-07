# 实验室打印中心：完整 Linux / CUPS 主机端

本目录提供完整打印任务程序 `worker.py`、连接探针 `heartbeat.py` 与 Debian/Ubuntu 安装启动脚本 `start-linux.sh`。不需要 service_role 密钥；使用网站主管理员生成的专用主机凭据。打印主机和通知主机各自连接 Supabase，不需要互相开放端口。

## 现场启用

1. 打印主机先安装打印机驱动，完成操作系统测试页，确认 A4 队列正常。
2. 使用主管理员账号打开 https://jxcxsys.rqez.cn/print-center.html ，在「打印主机连接」生成连接凭据。凭据仅显示一次，不要公开。
3. 把 `worker.py` 和 `start-linux.sh` 放在打印主机同一目录；以普通用户执行 `bash start-linux.sh`。脚本安装 CUPS Python 接口与 PDF 检查工具，关闭 CUPS 已完成任务的文档文件保留（保留任务文字历史），列出队列名称，再要求输入连接凭据。
4. 网站刷新确认「主机在线 · 队列可用」。在现场测试页确认打印和 CUPS 文件清理后，主管理员点击「启用打印服务」。
5. 将主机终端中的12位现场打印码在实验室现场展示给获授权成员（每5分钟轮换）。授权成员登录网站，选择 PDF、份数和支持的打印选项，输入现场码并提交。
6. 首次仅提交一份一页非敏感测试 PDF；确认实际出纸、网页记录、云端文件删除、主机临时目录及 CUPS spool 文件清理，以及QQ私聊通知。验收后才投入正式使用。

## 手动运行

Debian/Ubuntu：`sudo apt-get install python3-cups poppler-utils cups-client`（若未安装 CUPS 服务，另安装 cups）。不要以 root 运行 worker。
打印主机上设置 `sudo cupsctl PreserveJobFiles=No PreserveJobHistory=Yes`，确认配置成功。用 `lpstat -p -d` 查实际队列名并测试打印。
运行 `python3 worker.py --printer "队列名" --cleanup-verified`，按提示输入专属凭据。只有完成本地测试和清理配置检查后才使用 --cleanup-verified。
默认在 /dev/shm 内存文件系统创建短时 PDF；CUPS 接受文档后删除该临时源文件。保持 CUPS 任务历史，避免把消失的任务误判成成功。
仅检查连接可用性时运行 `python3 heartbeat.py --printer "队列名"`，该探针不能开启任务处理。

## 首版边界

- PDF / A4 / 最大 5 MiB / 1–5 份 / 每任务最多100页（含份数）。彩色、双面取决于 CUPS 报告能力。
- 普通成员仅查看自己的打印文字记录；主管理员查看全部并管理权限。现场码是物理在场约束，不是硬性的局域网 IP 校验，不能阻止现场人员转发代码。
- 单任务领取，不自动重打印不确定任务；等待15分钟或领取30分钟超时，云端清理且记录失败/待人工核对。
- 云端临时文件存放在独立的私有临时数据表；任务完成、失败、取消、超时后删除在线文件数据。数据库备份或底层介质不等于即时物理擦除，不应用于机密文档。
- CUPS 任务完成只代表打印队列报告完成，仍需实际出纸确认；队列异常、清理不确定等显示待核对。
- QQ通知使用既有 qq_notification_outbox，要求提交人已绑定并授权私聊。网站只显示是否入队，不等同QQ已送达。
- 未部署 Windows 打印主机执行器；如果主机不是 Linux/CUPS，本版不可启用实际打印。
- 主机自动开机启动及本地实际设备验收需现场完成。启动脚本以前台运行用于首次验收。生产无人值守部署时使用受限账号及权限受控的环境变量 LAB_PRINT_TOKEN，勿将凭据写入仓库或日志。
