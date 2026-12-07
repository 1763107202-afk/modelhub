#!/usr/bin/env python3
"""Report the configured local print queue to the lab website. No file or print-job handling."""
import argparse
import getpass
import json
import os
import platform
import socket
import subprocess
import time
import urllib.error
import urllib.request

URL = "https://qqkudaaxudxbfyeepyqw.supabase.co/rest/v1/rpc/lab_print_host_heartbeat"
PUBLIC_KEY = "sb_publishable_Fc_a5wM_PDh_FsaCW2UjzQ_oI98Dhef"

def probe(printer):
    env = dict(os.environ, LC_ALL="C", LAB_PRINT_QUEUE=printer)
    try:
        if platform.system() == "Windows":
            cmd = ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                   "$p=Get-Printer -ErrorAction Stop | Where-Object {$_.Name -ceq $env:LAB_PRINT_QUEUE}; "
                   "if ($p -and $p.PrinterStatus -notmatch 'Offline|Error|NotAvailable|PaperJam|PaperOut') {exit 0}; exit 1"]
            return subprocess.run(cmd, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=12).returncode == 0
        cmd = ["lpstat", "-a", printer]
        proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=12)
        return proc.returncode == 0 and any(line.startswith(printer + " accepting requests") for line in proc.stdout.splitlines())
    except (OSError, subprocess.SubprocessError):
        return False

def heartbeat(token, host, printer, available):
    body = json.dumps({"p_token": token, "p_host": host, "p_printer": printer, "p_queue_available": available}).encode("utf-8")
    req = urllib.request.Request(URL, data=body, headers={"apikey": PUBLIC_KEY, "Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=15) as res:
        response = json.load(res)
    if not response.get("ok"):
        raise RuntimeError("Heartbeat not acknowledged")

def main():
    p = argparse.ArgumentParser(description="Lab print-host connection check")
    p.add_argument("--printer", required=True, help="Exact OS print queue name")
    p.add_argument("--host", default=socket.gethostname(), help="Host label")
    p.add_argument("--once", action="store_true", help="Send one heartbeat and exit")
    p.add_argument("--interval", type=int, default=25)
    args = p.parse_args()
    if not 5 <= args.interval <= 50 or not 1 <= len(args.host.strip()) <= 80 or not 1 <= len(args.printer.strip()) <= 120:
        p.error("Interval must be 5–50 seconds; host/printer labels must be valid.")
    token = os.environ.get("LAB_PRINT_TOKEN") or getpass.getpass("Print-host pairing token: ")
    if len(token) != 64 or any(c not in "0123456789abcdef" for c in token):
        p.error("Invalid pairing token format.")
    while True:
        available = probe(args.printer)
        try:
            heartbeat(token, args.host, args.printer, available)
            print(time.strftime("%Y-%m-%d %H:%M:%S"), "heartbeat acknowledged; queue available:", available, flush=True)
        except (urllib.error.URLError, OSError, RuntimeError, ValueError) as e:
            print(time.strftime("%Y-%m-%d %H:%M:%S"), "heartbeat failed:", type(e).__name__, flush=True)
            if args.once:
                return 1
        if args.once:
            return 0
        time.sleep(args.interval)

if __name__ == "__main__":
    raise SystemExit(main())
