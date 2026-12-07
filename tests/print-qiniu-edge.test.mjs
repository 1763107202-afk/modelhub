import assert from "node:assert/strict";
import { test } from "node:test";

import {
  printObjectKey,
  signQiniuUploadToken,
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
    "AKIAIOSFODNN7EXAMPLE:eyJzY29wZSI6ImxhYi1wcmludDpsYWItcHJpbnQvMTExMTExMTEtMTExMS00MTExLTgxMTEtMTExMTExMTExMTExLzIyMjIyMjIyLTIyMjItNDIyMi04MjIyLTIyMjIyMjIyMjIyMi5wZGYiLCJkZWFkbGluZSI6MTg5MzQ1NjAwMCwiZnNpemVNaW4iOjEyMzQ1NiwiZnNpemVMaW1pdCI6MTIzNDU2LCJtaW1lTGltaXQiOiJhcHBsaWNhdGlvbi9wZGYifQ:CaX7lWjAyfJJLYHLAFYMOGM7Juw",
  );
});
