import assert from "node:assert/strict";
import { test } from "node:test";

import {
  printObjectKey,
  signQiniuUploadToken,
  sourceFileExtension,
} from "../supabase/functions/lab-print-qiniu/core.ts";

test("restricts a print object to the submitting user and job id", () => {
  assert.equal(
    printObjectKey(
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    ),
    "lab-print/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.pdf",
  );
  assert.throws(() => printObjectKey("../../admin", "job"), /用户或任务标识无效/);
});

test("keeps supported Office formats in the private object key", () => {
  assert.equal(sourceFileExtension("实验记录.PPTX"), "pptx");
  assert.equal(
    printObjectKey(
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
      "docx",
    ),
    "lab-print/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.docx",
  );
  assert.throws(() => sourceFileExtension("program.exe"), /不支持/);
});

test("creates a size-bound Qiniu upload token", async () => {
  const token = await signQiniuUploadToken({
    accessKey: "AKIAIOSFODNN7EXAMPLE",
    secretKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    bucket: "lab-print",
    key: "lab-print/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.pdf",
    size: 123456,
    deadline: 1893456000,
  });
  assert.equal(
    token,
    "AKIAIOSFODNN7EXAMPLE:pJIi7uyC-R0NugGKdWjdA7-v-og=:eyJzY29wZSI6ImxhYi1wcmludDpsYWItcHJpbnQvMTExMTExMTEtMTExMS00MTExLTgxMTEtMTExMTExMTExMTExLzIyMjIyMjIyLTIyMjItNDIyMi04MjIyLTIyMjIyMjIyMjIyMi5wZGYiLCJkZWFkbGluZSI6MTg5MzQ1NjAwMCwiZnNpemVNaW4iOjEyMzQ1NiwiZnNpemVMaW1pdCI6MTIzNDU2fQ==",
  );
});


test("accepts exactly 100 MiB and rejects larger print uploads", async () => {
  const args = {
    accessKey: "test-ak", secretKey: "test-sk", bucket: "test-bucket",
    key: "lab-print/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.pdf",
    deadline: 1893456000,
  };
  const token = await signQiniuUploadToken({ ...args, size: 100 * 1024 * 1024 });
  const policy = JSON.parse(Buffer.from(token.split(":")[2], "base64url").toString("utf8"));
  assert.equal(policy.fsizeLimit, 104857600);
  await assert.rejects(signQiniuUploadToken({ ...args, size: 104857601 }), /大小/);
});
