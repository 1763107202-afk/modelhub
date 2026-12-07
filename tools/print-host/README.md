# 实验室打印主机联机（第一阶段）

本脚本只验证独立打印主机与网站的连接，以及操作系统打印队列是否可用。**不领取任务、不打印、不上传文件。** 网站提交入口仍关闭，直到完整打印、内网验证、任务去重、清理和通知流程完成验收。

## 操作

1. 使用主管理员账号打开网站「打印中心」，在底部「打印主机连接」生成连接凭据。只在打印主机保存，不公开或转发。
2. 在打印主机安装 Python 3，确保打印机已通过操作系统安装并能正常打印测试页。
3. 确认队列名称：Linux/macOS 使用 `lpstat -p -d`（需要 CUPS 客户端）；Windows 使用 PowerShell `Get-Printer | Select-Object Name,PrinterStatus`。
4. 将 `heartbeat.py` 复制到主机，运行：Linux/macOS `python3 heartbeat.py --printer "实际队列名称"`；Windows `py -3 heartbeat.py --printer "实际队列名称"`。
5. 按提示输入凭据（不回显），保持进程运行。网站刷新后应显示主机在线。90 秒未收到心跳即视为离线。

使用 `--once` 可测试单次连接。队列可用并不等于设备实际出纸成功。凭据不得写入仓库；无人值守运行时可通过主机权限受控的环境变量 `LAB_PRINT_TOKEN` 提供。重置凭据会立即使旧凭据失效。

## 接口

`POST /rest/v1/rpc/lab_print_host_heartbeat`，使用 Supabase publishable key 和专属配对凭据，无需部署 service_role key。参数 p_token、p_host、p_printer、p_queue_available。该接口只允许更新主机状态，不允许读取成员信息、打印文件或修改任务。
