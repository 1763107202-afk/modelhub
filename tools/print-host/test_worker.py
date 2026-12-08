import sys
import types
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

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


class WorkerQiniuTests(unittest.TestCase):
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

            with TemporaryDirectory() as temp:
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

        old_urlopen = worker.urllib.request.urlopen
        worker.urllib.request.urlopen = lambda *_args, **_kwargs: Response()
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
            worker.urllib.request.urlopen = old_urlopen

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
