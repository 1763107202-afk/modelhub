# 实验室打印中心：完整 Linux / CUPS 主机端

本目录提供完整打印任务程序 `worker.py`、连接探针 `heartbeat.py` 与 Linux 安装启动脚本 `start-linux.sh`。PDF、Word 和 PowerPoint 文件由浏览器直接上传七牛云，打印主机再从七牛云下载；Word/PPT 在本机用 LibreOffice 转为 PDF，统一向下校正 4 mm 后拆成单页，再逐页等待 CUPS 完成后送下一页。Supabase 只保存任务状态、文件名、大小和短租约，不再传输文件本体。不需要 service_role 密钥；使用网站主管理员生成的专用主机凭据。

## 现场启用

1. 打印主机先安装打印机驱动，完成操作系统测试页，确认 A4 队列正常。
2. 使用主管理员账号打开 https://jxcxsys.rqez.cn/print-center.html ，在「打印主机连接」生成连接凭据。凭据仅显示一次，不要公开。
3. 把 `worker.py` 和 `start-linux.sh` 放在打印主机同一目录；以普通用户执行 `bash start-linux.sh`。脚本安装 CUPS Python 接口与 PDF 检查工具，关闭 CUPS 已完成任务的文档文件保留（保留任务文字历史），列出队列名称，再要求输入连接凭据。
4. 网站刷新确认「主机在线 · 队列可用」。在现场测试页确认打印和 CUPS 文件清理后，主管理员点击「启用打印服务」。
5. 授权成员登录网站，选择 PDF、Word、PPT、份数和支持的打印选项，即可远程提交，无需现场打印码。旧版主机终端可能仍显示轮换码，但新打印流程不使用它；现有主机连接凭据继续有效。
6. 首次仅提交一份一页非敏感测试 PDF；确认实际出纸、网页记录、云端文件删除、主机临时目录及 CUPS spool 文件清理，以及QQ私聊通知。验收后才投入正式使用。

## 手动运行

Debian/Ubuntu：`sudo apt-get install python3-cups poppler-utils cups-client ghostscript libreoffice-writer libreoffice-impress fonts-noto-cjk`；Arch Linux：`sudo pacman -S python-pycups poppler cups ghostscript libreoffice-fresh noto-fonts-cjk`。不要以 root 运行 worker。
打印主机上设置 `sudo cupsctl PreserveJobFiles=No PreserveJobHistory=Yes`，确认配置成功。用 `lpstat -p -d` 查实际队列名并测试打印。
运行 `python3 worker.py --printer "队列名" --cleanup-verified`，按提示输入专属凭据。只有完成本地测试和清理配置检查后才使用 --cleanup-verified。
默认从七牛云 HTTPS 临时链接流式下载到 `/dev/shm`，不把整个打印文件留在内存；CUPS 接受文档后删除 PDF 与原始 Office 临时文件。保持 CUPS 任务历史，避免把消失的任务误判成成功。
每页作为独立 CUPS 任务依次发送，避免连续进纸后横向漂移；每份文件在打印前通过 Ghostscript 向下偏移 11.34 点（约 4 mm）。
通过电脑共享网络临时联网时，可设置 `LAB_PRINT_FALLBACK_PROXY=http://192.168.137.1:17890`。主机每次联网会先探测该代理；代理不可达时自动走校园网直连，因此无需在换网线后重启服务。
systemd 主机可把 `modelhub-print.service.d/proxy.conf` 安装到 `/etc/systemd/system/modelhub-print.service.d/proxy.conf`。
仅检查连接可用性时运行 `python3 heartbeat.py --printer "队列名"`，该探针不能开启任务处理。

## 首版边界

- PDF、DOC/DOCX、PPT/PPTX / A4 / 最大 5 MiB / 1–5 份 / 转换后每任务最多100页（含份数）。彩色、双面取决于 CUPS 报告能力。
- 普通成员仅查看自己的打印文字记录；主管理员查看全部并管理权限。授权成员可以远程提交，服务仍要求主机在线、队列可用并已启用。
- 单任务领取，不自动重打印不确定任务；等待15分钟或领取30分钟超时，云端清理且记录失败/待人工核对。
- PDF 本体不经过 Supabase 数据库。七牛云私有对象由打印主机下载，打印完成、取消或超时后由主机触发清理；建议同时给七牛云空间配置 1 天生命周期规则作为兜底。
- CUPS 任务完成只代表打印队列报告完成，仍需实际出纸确认；队列异常、清理不确定等显示待核对。
- QQ通知使用既有 qq_notification_outbox，要求提交人已绑定并授权私聊。网站只显示是否入队，不等同QQ已送达。
- 未部署 Windows 打印主机执行器；如果主机不是 Linux/CUPS，本版不可启用实际打印。
- 主机自动开机启动及本地实际设备验收需现场完成。启动脚本以前台运行用于首次验收。生产无人值守部署时使用受限账号及权限受控的环境变量 LAB_PRINT_TOKEN，勿将凭据写入仓库或日志。
