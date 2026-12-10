import sys
import types
import unittest
from os import environ
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))

if "fcntl" not in sys.modules:
    sys.modules["fcntl"] = types.SimpleNamespace(
        flock=lambda *_args, **_kwargs: None,
        LOCK_EX=2,
        LOCK_NB=4,
    )

import worker


class FakePrinter:
    def __init__(self):
        self.source = b""

    def printFile(self, _name, path, _title, _opts):
        self.source = Path(path).read_bytes()
        return 42

    def getJobAttributes(self, _job_id):
        return {"job-state": 9, "job-state-reasons": []}


class RecordingPrinter:
    next_job_id = 40
    latest = None

    def __init__(self):
        self.sources = []
        self.__class__.latest = self

    def printFile(self, _name, path, _title, _opts):
        self.sources.append(Path(path).read_bytes())
        self.__class__.next_job_id += 1
        return self.__class__.next_job_id

    def getJobAttributes(self, _job_id):
        return {"job-state": 9, "job-state-reasons": []}


class WorkerQiniuTests(unittest.TestCase):
    def test_rpc_uses_pc_proxy_when_fallback_proxy_is_reachable(self):
        proxy = "http://192.168.137.1:17890"

        class Response:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self):
                return b'{"accepting": true}'

        class Opener:
            def open(self, _request, timeout):
                self.timeout = timeout
                return Response()

        opener = Opener()
        with patch.dict(environ, {"LAB_PRINT_FALLBACK_PROXY": proxy}), patch.object(
            worker.socket,
            "create_connection",
            return_value=types.SimpleNamespace(close=lambda: None),
        ), patch.object(
            worker.urllib.request,
            "urlopen",
            return_value=Response(),
        ), patch.object(
            worker.urllib.request,
            "build_opener",
            return_value=opener,
        ) as build_opener:
            self.assertEqual(worker.rpc("lab_print_worker_ping", {}), {
                "accepting": True,
            })

        proxy_handler = build_opener.call_args.args[0]
        self.assertEqual(proxy_handler.proxies, {"http": proxy, "https": proxy})

    def test_rpc_uses_direct_connection_when_fallback_proxy_is_unreachable(self):
        proxy = "http://192.168.137.1:17890"

        class Response:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self):
                return b'{"accepting": true}'

        class Opener:
            def open(self, _request, timeout):
                self.timeout = timeout
                return Response()

        with patch.dict(environ, {"LAB_PRINT_FALLBACK_PROXY": proxy}), patch.object(
            worker.socket,
            "create_connection",
            side_effect=OSError,
        ), patch.object(
            worker.urllib.request,
            "urlopen",
            return_value=Response(),
        ), patch.object(
            worker.urllib.request,
            "build_opener",
            return_value=Opener(),
        ) as build_opener:
            self.assertEqual(worker.rpc("lab_print_worker_ping", {}), {
                "accepting": True,
            })

        proxy_handler = build_opener.call_args.args[0]
        self.assertEqual(proxy_handler.proxies, {})

    def test_rejects_non_qiniu_download_hosts(self):
        with self.assertRaises(ValueError):
            worker.qiniu_download_url("https://example.com/private.pdf")
        self.assertTrue(
            worker.qiniu_download_url(
                "https://s3.cn-east-1.qiniucs.com/lab-print/user/job.pdf?"
                "X-Amz-Signature=abc"
            ).startswith("https://s3.cn-east-1.qiniucs.com/")
        )

    def test_downloads_qiniu_url_directly_into_memory_tmp(self):
        old_pages = worker.pdf_pages
        worker.pdf_pages = lambda _path: 1
        fake_cups = types.SimpleNamespace(Connection=FakePrinter, IPPError=RuntimeError)
        previous_cups = sys.modules.get("cups")
        sys.modules["cups"] = fake_cups
        try:
            def download(url, path):
                self.assertEqual(
                    url,
                    "https://s3.cn-east-1.qiniucs.com/lab-print/user/job.pdf?"
                    "X-Amz-Signature=abc",
                )
                Path(path).write_bytes(b"%PDF-1.4\n%%EOF\n")

            def prepare_pages(document, page_count, _workdir):
                self.assertEqual(page_count, 1)
                return [Path(document)]

            with TemporaryDirectory() as temp, patch.object(
                worker,
                "prepare_print_pages",
                side_effect=prepare_pages,
            ):
                result = worker.process(
                    {
                        "id": "job",
                        "url": (
                            "https://s3.cn-east-1.qiniucs.com/lab-print/user/job.pdf?"
                            "X-Amz-Signature=abc"
                        ),
                        "copies": 1,
                        "duplex": False,
                        "color": False,
                    },
                    "LJ2400L",
                    Path(temp),
                    download=download,
                )
            self.assertEqual(result, ("completed", "CUPS 报告任务完成，请现场确认出纸。", True))
        finally:
            worker.pdf_pages = old_pages
            if previous_cups is None:
                sys.modules.pop("cups", None)
            else:
                sys.modules["cups"] = previous_cups

    def test_prints_every_page_as_an_independent_cups_job(self):
        fake_cups = types.SimpleNamespace(
            Connection=RecordingPrinter,
            IPPError=RuntimeError,
        )
        previous_cups = sys.modules.get("cups")
        sys.modules["cups"] = fake_cups
        try:
            with TemporaryDirectory() as temp:
                temp_path = Path(temp)

                def download(_url, path):
                    Path(path).write_bytes(b"%PDF-1.4\n%%EOF\n")

                def make_pages(_document, page_count, workdir):
                    self.assertEqual(page_count, 3)
                    paths = []
                    for page_number in range(1, 4):
                        path = Path(workdir) / f"page-{page_number}.pdf"
                        path.write_bytes(f"page-{page_number}".encode())
                        paths.append(path)
                    return paths

                with patch.object(
                    worker,
                    "prepare_document",
                    return_value=(temp_path / "source.pdf", 3),
                ), patch.object(
                    worker,
                    "prepare_print_pages",
                    side_effect=make_pages,
                    create=True,
                ):
                    result = worker.process(
                        {
                            "id": "job",
                            "url": (
                                "https://s3.cn-east-1.qiniucs.com/lab-print/"
                                "user/job.pdf?X-Amz-Signature=abc"
                            ),
                            "copies": 1,
                            "duplex": False,
                            "color": False,
                        },
                        "LJ2400L",
                        temp_path,
                        download=download,
                    )
                self.assertEqual(
                    RecordingPrinter.latest.sources,
                    [b"page-1", b"page-2", b"page-3"],
                )
                self.assertEqual(
                    result,
                    ("completed", "CUPS 报告任务完成，请现场确认出纸。", True),
                )
        finally:
            if previous_cups is None:
                sys.modules.pop("cups", None)
            else:
                sys.modules["cups"] = previous_cups

    def test_prepare_print_pages_applies_verified_down_4mm_offset(self):
        with TemporaryDirectory() as temp:
            workdir = Path(temp)
            source = workdir / "source.pdf"
            source.write_bytes(b"%PDF-1.4\n%%EOF\n")
            calls = []

            def fake_run(command, **_kwargs):
                calls.append(command)
                executable = Path(command[0]).name
                if executable == "gs":
                    output = next(
                        Path(argument.split("=", 1)[1])
                        for argument in command
                        if argument.startswith("-sOutputFile=")
                    )
                    output.write_bytes(b"shifted")
                elif executable == "pdfseparate":
                    pattern = command[-1]
                    for page_number in range(1, 4):
                        Path(pattern.replace("%d", str(page_number))).write_bytes(
                            f"page-{page_number}".encode()
                        )
                return types.SimpleNamespace(returncode=0, stdout="", stderr="")

            def fake_which(name):
                return {
                    "gs": "/usr/bin/gs",
                    "pdfseparate": "/usr/bin/pdfseparate",
                }.get(name)

            with patch.object(worker.shutil, "which", side_effect=fake_which), patch.object(
                worker.subprocess,
                "run",
                side_effect=fake_run,
            ):
                pages = worker.prepare_print_pages(source, 3, workdir)

            self.assertEqual([path.read_bytes() for path in pages], [
                b"page-1",
                b"page-2",
                b"page-3",
            ])
            gs_command = next(command for command in calls if command[0] == "/usr/bin/gs")
            self.assertIn(
                "<</PageOffset [0 -11.34]>> setpagedevice",
                gs_command,
            )
            separate_command = next(
                command for command in calls if command[0] == "/usr/bin/pdfseparate"
            )
            self.assertEqual(separate_command[1], str(workdir / "print-shifted.pdf"))

    def test_repeats_each_single_page_job_for_requested_copies(self):
        fake_cups = types.SimpleNamespace(
            Connection=RecordingPrinter,
            IPPError=RuntimeError,
        )
        previous_cups = sys.modules.get("cups")
        sys.modules["cups"] = fake_cups
        try:
            with TemporaryDirectory() as temp:
                temp_path = Path(temp)

                def download(_url, path):
                    Path(path).write_bytes(b"%PDF-1.4\n%%EOF\n")

                def make_pages(_document, page_count, workdir):
                    self.assertEqual(page_count, 2)
                    paths = []
                    for page_number in range(1, 3):
                        path = Path(workdir) / f"page-{page_number}.pdf"
                        path.write_bytes(f"page-{page_number}".encode())
                        paths.append(path)
                    return paths

                with patch.object(
                    worker,
                    "prepare_document",
                    return_value=(temp_path / "source.pdf", 2),
                ), patch.object(
                    worker,
                    "prepare_print_pages",
                    side_effect=make_pages,
                ):
                    result = worker.process(
                        {
                            "id": "job",
                            "url": (
                                "https://s3.cn-east-1.qiniucs.com/lab-print/"
                                "user/job.pdf?X-Amz-Signature=abc"
                            ),
                            "copies": 2,
                            "duplex": False,
                            "color": False,
                        },
                        "LJ2400L",
                        temp_path,
                        download=download,
                    )
            self.assertEqual(
                result,
                ("completed", "CUPS 报告任务完成，请现场确认出纸。", True),
            )
            self.assertEqual(
                RecordingPrinter.latest.sources,
                [b"page-1", b"page-2", b"page-1", b"page-2"],
            )
        finally:
            if previous_cups is None:
                sys.modules.pop("cups", None)
            else:
                sys.modules["cups"] = previous_cups

    def test_downloader_does_not_reject_office_before_conversion(self):
        class Response:
            headers = {"Content-Length": "16"}

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self, _size):
                if getattr(self, "sent", False):
                    return b""
                self.sent = True
                return b"PK\x03\x04office-data"

        old_open_url = worker.open_network_url
        worker.open_network_url = lambda *_args, **_kwargs: Response()
        try:
            with TemporaryDirectory() as temp:
                destination = Path(temp) / "source.docx"
                worker.download_qiniu_file(
                    "https://s3.cn-east-1.qiniucs.com/lab-print/user/job.docx?"
                    "X-Amz-Signature=abc",
                    destination,
                )
                self.assertEqual(destination.read_bytes(), b"PK\x03\x04office-data")
        finally:
            worker.open_network_url = old_open_url

    def test_converts_office_document_to_pdf_before_printing(self):
        with TemporaryDirectory() as temp:
            source = Path(temp) / "report.docx"
            source.write_bytes(b"PK\x03\x04office")
            calls = []

            class Result:
                returncode = 0
                stdout = ""
                stderr = ""

            def fake_run(command, **_kwargs):
                calls.append(command)
                (Path(temp) / "report.pdf").write_bytes(b"%PDF-1.4\n%%EOF\n")
                return Result()

            old_which = worker.shutil.which
            old_run = worker.subprocess.run
            old_pages = worker.pdf_pages
            worker.shutil.which = lambda name: "/usr/bin/soffice" if name == "soffice" else None
            worker.subprocess.run = fake_run
            worker.pdf_pages = lambda _path: 4
            try:
                converted, pages = worker.prepare_document(source, "docx", Path(temp))
            finally:
                worker.shutil.which = old_which
                worker.subprocess.run = old_run
                worker.pdf_pages = old_pages

        self.assertEqual(converted.name, "report.pdf")
        self.assertEqual(pages, 4)
        self.assertIn("--headless", calls[0])
        self.assertIn("pdf", calls[0])


if __name__ == "__main__":
    unittest.main()
