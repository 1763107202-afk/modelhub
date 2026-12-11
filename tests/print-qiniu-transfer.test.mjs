import assert from "node:assert/strict";
import { test } from "node:test";

import { uploadPrintPdfToQiniu } from "../print-qiniu-transfer.js";

class FakeXhr {
  static last = null;

  constructor() {
    FakeXhr.last = this;
    this.upload = {};
    this.status = 200;
    this.responseText = "{}";
  }

  open(method, url) {
    this.method = method;
    this.url = url;
  }

  send(body) {
    this.body = body;
    this.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 });
    this.onload?.();
  }
}

test("uploads the PDF directly to Qiniu and submits only object metadata", async () => {
  const file = new Blob(["%PDF-1.4 test"], { type: "application/pdf" });
  Object.defineProperty(file, "name", { value: "实验记录.pdf" });
  const calls = [];
  const api = {
    functions: {
      invoke: async (name, { body }) => {
        calls.push({ name, body });
        if (body.action === "prepare") {
          return {
            data: {
              id: body.id,
              key: "lab-print/user-id/job-id.pdf",
              token: "qiniu-upload-token",
              uploadUrl: "https://upload.qiniup.com",
            },
            error: null,
          };
        }
        return {
          data: {
            ok: true,
            id: body.id,
            status: "queued",
          },
          error: null,
        };
      },
    },
  };
  const progress = [];
  const result = await uploadPrintPdfToQiniu({
    api,
    file,
    job: {
      id: "3c5b7df8-2450-4b55-bc97-649a63ea9cc9",
      copies: 2,
      duplex: false,
      color: false,
    },
    xhrFactory: () => new FakeXhr(),
    onProgress: (value) => progress.push(value),
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].name, "lab-print-qiniu");
  assert.equal(calls[0].body.action, "prepare");
  assert.equal(calls[0].body.p_data, undefined);
  assert.equal(Object.hasOwn(calls[0].body, "code"), false);
  assert.equal(calls[1].name, "lab-print-qiniu");
  assert.equal(calls[1].body.action, "commit");
  assert.equal(calls[1].body.key, "lab-print/user-id/job-id.pdf");
  assert.equal(calls[1].body.size, file.size);

  assert.equal(FakeXhr.last.method, "POST");
  assert.equal(FakeXhr.last.url, "https://upload.qiniup.com");
  assert.equal(FakeXhr.last.body.get("token"), "qiniu-upload-token");
  assert.equal(FakeXhr.last.body.get("key"), "lab-print/user-id/job-id.pdf");
  const uploadedFile = FakeXhr.last.body.get("file");
  assert.equal(uploadedFile.name, file.name);
  assert.equal(uploadedFile.size, file.size);
  assert.equal(uploadedFile.type, file.type);
  assert.deepEqual(progress, [50, 100]);
  assert.equal(result.status, "queued");
});

test("refuses a Qiniu upload URL outside the official upload domains", async () => {
  const file = new Blob(["%PDF-1.4 test"], { type: "application/pdf" });
  Object.defineProperty(file, "name", { value: "test.pdf" });
  const api = {
    functions: {
      invoke: async () => ({
        data: {
          key: "lab-print/u/j.pdf",
          token: "token",
          uploadUrl: "https://attacker.example/upload",
        },
        error: null,
      }),
    },
  };

  await assert.rejects(
    uploadPrintPdfToQiniu({
      api,
      file,
      job: {
        id: "3c5b7df8-2450-4b55-bc97-649a63ea9cc9",
        copies: 1,
        duplex: false,
        color: false,
      },
      xhrFactory: () => new FakeXhr(),
    }),
    /上传域名/,
  );
});

test("does not upload again when the idempotent job was already committed", async () => {
  const file = new Blob(["%PDF-1.4 test"], { type: "application/pdf" });
  Object.defineProperty(file, "name", { value: "test.pdf" });
  let uploads = 0;
  const api = {
    functions: {
      invoke: async (_name, { body }) => {
        assert.equal(body.action, "prepare");
        return {
          data: {
            id: body.id,
            key: "lab-print/user-id/job-id.pdf",
            status: "queued",
            committed: true,
          },
          error: null,
        };
      },
    },
  };
  const result = await uploadPrintPdfToQiniu({
    api,
    file,
    job: {
      id: "3c5b7df8-2450-4b55-bc97-649a63ea9cc9",
      copies: 1,
      duplex: false,
      color: false,
    },
    xhrFactory: () => {
      uploads += 1;
      return new FakeXhr();
    },
  });
  assert.equal(result.status, "queued");
  assert.equal(uploads, 0);
});

test("accepts Word and PowerPoint files for direct upload", async () => {
  for (const name of ["实验记录.docx", "汇报材料.pptx"]) {
    const file = new Blob(["office document"], { type: "application/octet-stream" });
    Object.defineProperty(file, "name", { value: name });
    const calls = [];
    const api = {
      functions: {
        invoke: async (_name, { body }) => {
          calls.push(body);
          if (body.action === "prepare") {
            return {
              data: {
                id: body.id,
                key: `lab-print/user-id/job-id.${name.split(".").at(-1)}`,
                token: "qiniu-upload-token",
                uploadUrl: "https://upload.qiniup.com",
              },
              error: null,
            };
          }
          return { data: { ok: true, id: body.id, status: "queued" }, error: null };
        },
      },
    };
    const result = await uploadPrintPdfToQiniu({
      api,
      file,
      job: {
        id: "3c5b7df8-2450-4b55-bc97-649a63ea9cc9",
        copies: 1,
        duplex: false,
        color: false,
      },
      xhrFactory: () => new FakeXhr(),
    });
    assert.equal(result.status, "queued");
    assert.equal(calls[1].name, name);
  }
});

test("retries transient commit errors without uploading again", async () => {
  const file=new Blob(["%PDF-1.4 test"],{type:"application/pdf"});
  Object.defineProperty(file,"name",{value:"test.pdf"});
  let commits=0,uploads=0;const attempts=[];
  const api={functions:{invoke:async(_name,{body})=>{
    if(body.action==="prepare")return {data:{key:"lab-print/u/j.pdf",token:"token",uploadUrl:"https://upload.qiniup.com"}};
    assert.equal(body.action,"commit");assert.equal(body.id,"3c5b7df8-2450-4b55-bc97-649a63ea9cc9");
    if(++commits<3)return {error:{message:"temporary failure",context:new Response(JSON.stringify({retryable:true}),{status:503})}};
    return {data:{ok:true,status:"queued"}};
  }}};
  const result=await uploadPrintPdfToQiniu({api,file,job:{id:"3c5b7df8-2450-4b55-bc97-649a63ea9cc9",copies:1,duplex:false,color:false},xhrFactory:()=>{uploads++;return new FakeXhr()},wait:async()=>{},onConfirm:n=>attempts.push(n)});
  assert.equal(result.status,"queued");assert.equal(uploads,1);assert.equal(commits,3);assert.deepEqual(attempts,[1,2,3]);
});
