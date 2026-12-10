#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
if [[ "$(id -u)" == 0 ]]; then echo "请以普通用户执行，安装依赖时才使用 sudo。"; exit 1; fi
if ! command -v apt-get >/dev/null; then echo "此启动脚本适用于 Debian/Ubuntu；其他系统请参照 README 手动配置。"; exit 1; fi
if [[ ! -f worker.py ]]; then echo "请将 worker.py 与本脚本放在同一目录。"; exit 1; fi
echo "将安装 Python CUPS、PDF 检查工具、Ghostscript，并设置专用打印主机不保留已完成任务文档。"
read -rp "确认这是一台专用打印主机且允许更改 CUPS 保留策略？[y/N] " confirm
[[ "$confirm" =~ ^[Yy]$ ]] || exit 1
sudo apt-get update
sudo apt-get install -y python3-cups poppler-utils cups-client ghostscript
sudo cupsctl PreserveJobFiles=No PreserveJobHistory=Yes
sudo cupsctl | grep -Ei '^PreserveJobFiles=(No|0|False)$' >/dev/null || { echo "未确认关闭 CUPS 文件保留，请手动检查 cupsd.conf。"; exit 1; }
sudo cupsctl | grep -Ei '^PreserveJobHistory=(Yes|1|True)$' >/dev/null || { echo "未确认保留 CUPS 任务历史，请手动检查 cupsd.conf。"; exit 1; }
lpstat -p -d
read -rp "输入上述实际 CUPS 队列名称：" queue
[[ -n "$queue" ]] || exit 1
lpstat -p "$queue"
read -rp "已完成该打印机本地测试页，且确认 CUPS 清理设置？[y/N] " confirm
[[ "$confirm" =~ ^[Yy]$ ]] || exit 1
exec /usr/bin/python3 worker.py --printer "$queue" --cleanup-verified
