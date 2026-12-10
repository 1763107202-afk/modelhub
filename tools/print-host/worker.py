#!/usr/bin/env python3
"""Lab print worker for a local CUPS queue. Runs without a service-role key."""
import argparse
import fcntl
import getpass
import hashlib
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import urllib.request
import urllib.error
from pathlib import Path
from urllib.parse import urlsplit

ROOT = "https://qqkudaaxudxbfyeepyqw.supabase.co/rest/v1/rpc/"
QINIU_PRINT_FUNCTION = "https://qqkudaaxudxbfyeepyqw.supabase.co/functions/v1/lab-print-qiniu"
PUBLIC_KEY = "sb_publishable_Fc_a5wM_PDh_FsaCW2UjzQ_oI98Dhef"
MAX_BYTES = 5 * 1024 * 1024
MAX_PAGES = 100
TERMINAL = {7, 8, 9}
OFFICE_EXTENSIONS = {"doc", "docx", "ppt", "pptx"}
SUPPORTED_EXTENSIONS = {"pdf", *OFFICE_EXTENSIONS}
PRINT_VERTICAL_OFFSET_POINTS = -11.34
FALLBACK_PROXY_ENV = "LAB_PRINT_FALLBACK_PROXY"


def open_network_url(request, timeout):
    proxy_url = os.environ.get(FALLBACK_PROXY_ENV, "").strip()
    if proxy_url:
        parsed = urlsplit(proxy_url)
        try:
            connection = socket.create_connection(
                (parsed.hostname, parsed.port or 80),
                timeout=0.5,
            )
            connection.close()
        except (OSError, ValueError):
            proxy_url = ""
    proxies = (
        {"http": proxy_url, "https": proxy_url}
        if proxy_url
        else {}
    )
    opener = urllib.request.build_opener(urllib.request.ProxyHandler(proxies))
    return opener.open(request, timeout=timeout)

def rpc(name, data, timeout=35):
    req = urllib.request.Request(ROOT + name, data=json.dumps(data).encode(),
        headers={"apikey": PUBLIC_KEY, "Content-Type": "application/json"}, method="POST")
    with open_network_url(req, timeout) as res:
        return json.load(res)


def print_function(action, data, timeout=35):
    payload = {**data, "action": action}
    req = urllib.request.Request(QINIU_PRINT_FUNCTION, data=json.dumps(payload).encode(),
        headers={"apikey": PUBLIC_KEY, "Content-Type": "application/json"}, method="POST")
    with open_network_url(req, timeout) as res:
        return json.load(res)


def qiniu_download_url(value):
    parsed = urlsplit(value)
    if (
        parsed.scheme != "https" or parsed.port not in (None, 443)
        or parsed.username is not None or parsed.password is not None
        or not re.fullmatch(r"s3\.[a-z0-9-]+\.qiniucs\.com", parsed.hostname or "")
        or parsed.path in ("", "/") or parsed.fragment
    ):
        raise ValueError("七牛云下载链接无效")
    return parsed.geturl()


def download_qiniu_file(value, destination):
    request = urllib.request.Request(qiniu_download_url(value), headers={"Accept-Encoding": "identity"})
    with open_network_url(request, 30) as response:
        length = response.headers.get("Content-Length")
        if length and int(length) > MAX_BYTES:
            raise ValueError("打印文件超过 5 MiB")
        remaining = MAX_BYTES
        with open(destination, "xb") as file:
            while data := response.read(min(65536, remaining + 1)):
                remaining -= len(data)
                if remaining < 0:
                    raise ValueError("打印文件超过 5 MiB")
                file.write(data)


def check_queue(printer):
    try:
        import cups
        c = cups.Connection()
        a = c.getPrinterAttributes(name=printer)
        reasons = a.get("printer-state-reasons", [])
        if isinstance(reasons, str):
            reasons = [reasons]
        bad = any(any(k in str(x).lower() for k in ("offline", "media-empty", "media-jam", "toner-empty", "door-open", "paused", "stopped")) for x in reasons)
        media = a.get("media-supported", [])
        if isinstance(media, str): media = [media]
        a4 = any(str(x).lower() in ("iso_a4_210x297mm", "a4") for x in media)
        accepting = bool(a.get("printer-is-accepting-jobs", False)) and a.get("printer-state") in (3, 4) and not bad and a4
        sides = a.get("sides-supported", [])
        colors = a.get("print-color-mode-supported", [])
        if isinstance(sides, str): sides = [sides]
        if isinstance(colors, str): colors = [colors]
        return accepting, "two-sided-long-edge" in sides, "color" in colors
    except Exception:
        return False, False, False

def pdf_pages(path):
    env = dict(os.environ, LC_ALL="C")
    r = subprocess.run(["pdfinfo", path], capture_output=True, text=True, timeout=20, env=env)
    if r.returncode:
        raise ValueError("PDF 无法解析或已加密")
    m = re.search(r"^Pages:\s*(\d+)\s*$", r.stdout, re.M)
    if not m or int(m.group(1)) < 1:
        raise ValueError("无法确认 PDF 页数")
    return int(m.group(1))


def prepare_print_pages(document, page_count, workdir):
    ghostscript = shutil.which("gs") or shutil.which("gswin64c")
    if not ghostscript:
        raise ValueError("打印主机未安装 Ghostscript")
    separator = shutil.which("pdfseparate")
    if not separator:
        raise ValueError("打印主机未安装 PDF 分页工具")
    shifted = Path(workdir) / "print-shifted.pdf"
    shift_result = subprocess.run(
        [
            ghostscript,
            "-q",
            "-dBATCH",
            "-dNOPAUSE",
            "-sDEVICE=pdfwrite",
            f"-sOutputFile={shifted}",
            "-dCompatibilityLevel=1.7",
            "-dAutoRotatePages=/None",
            "-dFIXEDMEDIA",
            "-dDEVICEWIDTHPOINTS=595.304",
            "-dDEVICEHEIGHTPOINTS=841.89",
            "-c",
            f"<</PageOffset [0 {PRINT_VERTICAL_OFFSET_POINTS}]>> setpagedevice",
            "-f",
            str(document),
        ],
        capture_output=True,
        text=True,
        errors="replace",
        timeout=120,
    )
    if shift_result.returncode or not shifted.is_file():
        raise ValueError("PDF 打印位置调整失败")
    pages_dir = Path(workdir) / "page-jobs"
    pages_dir.mkdir(mode=0o700, exist_ok=True)
    pattern = pages_dir / "page-%d.pdf"
    result = subprocess.run(
        [separator, str(shifted), str(pattern)],
        capture_output=True,
        text=True,
        errors="replace",
        timeout=120,
    )
    if result.returncode:
        raise ValueError("PDF 分页失败")
    page_files = sorted(
        pages_dir.glob("page-*.pdf"),
        key=lambda path: int(re.search(r"(\d+)$", path.stem).group(1)),
    )
    if len(page_files) != page_count:
        raise ValueError("PDF 分页数量校验失败")
    try:
        shifted.unlink()
    except OSError:
        pass
    return page_files


def prepare_document(source, extension, workdir):
    extension = str(extension or "").lower()
    if extension not in SUPPORTED_EXTENSIONS:
        raise ValueError("不支持此文件格式")
    if extension == "pdf":
        with open(source, "rb") as file:
            if file.read(5) != b"%PDF-":
                raise ValueError("下载内容不是有效 PDF")
        return source, pdf_pages(source)

    with open(source, "rb") as file:
        header = file.read(8)
    if extension in {"docx", "pptx"} and not header.startswith(b"PK\x03\x04"):
        raise ValueError("下载内容不是有效 Office 文件")
    if extension in {"doc", "ppt"} and header != b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        raise ValueError("下载内容不是有效 Office 文件")

    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        raise ValueError("打印主机未安装 LibreOffice")
    profile = Path(workdir) / "libreoffice-profile"
    profile.mkdir(mode=0o700, exist_ok=True)
    env = {
        **os.environ,
        "HOME": str(profile),
        "XDG_CONFIG_HOME": str(profile),
        "LC_ALL": "C.UTF-8",
    }
    command = [
        soffice,
        "-env:UserInstallation=" + profile.resolve().as_uri(),
        "--headless", "--nologo", "--nodefault", "--nofirststartwizard",
        "--nolockcheck", "--convert-to", "pdf", "--outdir", str(workdir),
        str(source),
    ]
    result = subprocess.run(
        command, capture_output=True, text=True, errors="replace",
        timeout=120, env=env,
    )
    converted = Path(workdir) / (Path(source).stem + ".pdf")
    if result.returncode or not converted.is_file():
        raise ValueError("Office 文件转换 PDF 失败")
    with open(converted, "rb") as file:
        if file.read(5) != b"%PDF-":
            raise ValueError("Office 转换结果不是有效 PDF")
    return converted, pdf_pages(converted)

def job_state(conn, jid):
    a = conn.getJobAttributes(jid)
    reasons = a.get("job-state-reasons", [])
    if isinstance(reasons, str): reasons = [reasons]
    return int(a.get("job-state", 0)), [str(x) for x in reasons]

def process(job, printer, tmp_root, download=download_qiniu_file):
    attempted_spool = False
    all_jobs_terminal = True
    result = "failed"
    detail = "未进入打印队列"
    local_paths = []
    try:
        copies = int(job["copies"])
        if not 1 <= copies <= 5:
            raise ValueError("打印份数无效")
        file_url = str(job.get("url") or "")
        extension = str(job.get("source_format") or "").lower()
        if not extension:
            extension = Path(urlsplit(file_url).path).suffix.lower().lstrip(".")
        if extension not in SUPPORTED_EXTENSIONS:
            raise ValueError("不支持此打印文件格式")
        with tempfile.TemporaryDirectory(prefix="lab-print-", dir=tmp_root) as temp:
            path = Path(temp) / ("source." + extension)
            local_paths.append(path)
            download(file_url, path)
            document, pages = prepare_document(path, extension, Path(temp))
            local_paths.append(Path(document))
            if pages * copies > MAX_PAGES:
                raise ValueError("单任务总页数超过100页")
            page_files = prepare_print_pages(Path(document), pages, Path(temp))
            local_paths.extend(page_files)
            opts = {"media": "iso_a4_210x297mm", "copies": "1",
                    "sides": "two-sided-long-edge" if job["duplex"] else "one-sided",
                    "print-color-mode": "color" if job["color"] else "monochrome"}
            import cups
            conn = cups.Connection()
            deadline = time.monotonic() + 20 * 60
            completed_jobs = 0
            expected_jobs = pages * copies
            sequence_failed = False
            for copy_number in range(1, copies + 1):
                for page_number, page_file in enumerate(page_files, 1):
                    title = (
                        f"Lab print {job['id']} "
                        f"copy {copy_number} page {page_number}"
                    )
                    jid = conn.printFile(printer, str(page_file), title, opts)
                    attempted_spool = True
                    page_terminal = False
                    while time.monotonic() < deadline:
                        try:
                            st, reasons = job_state(conn, jid)
                            if st in TERMINAL:
                                page_terminal = True
                                if st == 9 and not any(
                                    "error" in reason or "warning" in reason
                                    for reason in reasons
                                ):
                                    completed_jobs += 1
                                elif st == 9:
                                    result = "unknown"
                                    detail = "CUPS 报告完成但伴随警告或错误，请现场核对。"
                                    sequence_failed = True
                                else:
                                    result = "failed"
                                    detail = "CUPS 报告任务取消或中止，可能已打印部分页面。"
                                    sequence_failed = True
                                break
                        except cups.IPPError:
                            # Never infer success from a missing spool job.
                            pass
                        time.sleep(3)
                    if not page_terminal:
                        all_jobs_terminal = False
                        result = "unknown"
                        sequence_failed = True
                        detail = (
                            "打印任务超时，已请求取消，请人工核对；不自动重打。"
                        )
                        try:
                            conn.cancelJob(jid)
                        except Exception:
                            pass
                    if sequence_failed:
                        break
                if sequence_failed:
                    break
            if completed_jobs == expected_jobs and all_jobs_terminal:
                result = "completed"
                detail = "CUPS 报告任务完成，请现场确认出纸。"
        job.pop("url", None)
    except ValueError as e:
        result, detail = "failed", str(e)
    except Exception:
        result = "unknown" if attempted_spool else "failed"
        detail = (
            "打印服务异常，可能已经提交到设备，请人工核对。"
            if attempted_spool
            else "文件校验或打印准备失败。"
        )
    finally:
        job.pop("url", None)
        source_removed = True
        for local_path in local_paths:
            if local_path.exists():
                try:
                    local_path.unlink()
                except OSError:
                    source_removed = False
        if any(local_path.exists() for local_path in local_paths):
            source_removed = False
    # Job file retention has to be disabled in CUPS by the operator.
    cleaned = source_removed and (not attempted_spool or all_jobs_terminal)
    if result == "completed" and not cleaned:
        result, detail = "unknown", "打印队列报告完成，但清理尚未确认。"
    return result, detail, cleaned

def heartbeat_loop(args, token, stop, ready):
    code = ""
    changed = 0
    while not stop.is_set():
        if not code or time.monotonic() - changed >= 300:
            code = secrets.token_hex(6)
            changed = time.monotonic()
            print("现场打印码（5分钟轮换）：", code, flush=True)
        accepting, duplex, color = check_queue(args.printer)
        try:
            r = rpc("lab_print_worker_ping", {"p_token": token, "p_host": args.host,
                "p_printer": args.printer, "p_queue_available": accepting,
                "p_worker_ready": args.cleanup_verified,
                "p_onsite_hash": hashlib.sha256(code.encode()).hexdigest(),
                "p_duplex": duplex, "p_color": color}, timeout=15)
            if r.get("accepting"): ready.set()
            else: ready.clear()
        except Exception as e:
            ready.clear()
            print("心跳失败:", type(e).__name__, flush=True)
        stop.wait(30)

def main():
    p = argparse.ArgumentParser(description="实验室独立 CUPS 打印主机")
    p.add_argument("--printer", required=True, help="精确 CUPS 队列名")
    p.add_argument("--host", default=socket.gethostname())
    p.add_argument("--cleanup-verified", action="store_true", help="已配置 PreserveJobFiles No、PreserveJobHistory Yes 并完成本地测试")
    p.add_argument("--tmp-dir", default="/dev/shm", help="临时 PDF 目录，默认 Linux 内存文件系统")
    args = p.parse_args()
    if not os.path.isdir(args.tmp_dir) or not os.access(args.tmp_dir, os.W_OK):
        p.error("指定的临时目录不可写")
    if not 1 <= len(args.host.strip()) <= 80 or not 1 <= len(args.printer.strip()) <= 120:
        p.error("主机或打印队列名称长度无效")
    token = os.environ.get("LAB_PRINT_TOKEN") or getpass.getpass("打印主机连接凭据：")
    if not re.fullmatch(r"[0-9a-f]{64}", token):
        p.error("连接凭据格式无效")
    # Per-user lock prevents two foreground workers on the same host.
    lock_path = os.path.join(args.tmp_dir, "lab-print-worker-" + str(os.getuid()) + ".lock")
    with open(lock_path, "a") as lock:
        try: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError: p.error("已存在运行中的打印进程")
        stop, ready = threading.Event(), threading.Event()
        thread = threading.Thread(target=heartbeat_loop, args=(args, token, stop, ready), daemon=True)
        thread.start()
        print("打印主机已启动；等待网站主管理员启用。", flush=True)
        next_cleanup = 0.0
        try:
            while not stop.is_set():
                if time.monotonic() >= next_cleanup:
                    next_cleanup = time.monotonic() + 120
                    try:
                        cleaned = print_function("cleanup", {"token": token}, timeout=45)
                        if cleaned.get("checked"):
                            print("七牛云清理:", cleaned.get("cleaned", 0), "/", cleaned.get("checked"), flush=True)
                    except Exception as e:
                        print("七牛云清理异常:", type(e).__name__, flush=True)
                if not ready.wait(3):
                    continue
                try:
                    job = print_function("claim", {"token": token}, timeout=45).get("job")
                except Exception as e:
                    print("领取任务异常:", type(e).__name__, flush=True)
                    stop.wait(5)
                    continue
                if not job:
                    stop.wait(15)
                    continue
                result, detail, cleaned = process(job, args.printer, args.tmp_dir)
                payload = {"p_token": token, "p_id": job["id"], "p_lease": job["lease"],
                    "p_status": result, "p_detail": detail, "p_cleanup": cleaned}
                until = time.monotonic() + 180
                while True:
                    try:
                        r = rpc("lab_print_finish", payload, timeout=15)
                        if r.get("ok"):
                            print("任务", job["id"], "状态", r.get("status"), flush=True)
                            break
                    except Exception as e:
                        print("回传失败:", type(e).__name__, flush=True)
                    if time.monotonic() >= until:
                        print("结果回传超时；云端将清理并标记待人工核对。", flush=True)
                        break
                    stop.wait(5)
        except KeyboardInterrupt:
            pass
        finally:
            stop.set()
            thread.join(timeout=2)

if __name__ == "__main__":
    main()
