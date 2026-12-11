import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

import {
  MAX_PRINT_BYTES,
  normalizeQiniuRegion,
  printObjectKey,
  sourceFileExtension,
  signQiniuS3Url,
  signQiniuUploadToken,
} from "./core.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization,apikey,x-client-info,content-type",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
  "Cache-Control": "private, no-store",
};

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type QiniuConfig = {
  url: string;
  serviceKey: string;
  accessKey: string;
  secretKey: string;
  bucket: string;
};

function config(): QiniuConfig {
  const value = {
    url: Deno.env.get("SUPABASE_URL") || "",
    serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
    accessKey: (Deno.env.get("QINIU_ACCESS_KEY") || "").trim(),
    secretKey: (Deno.env.get("QINIU_SECRET_KEY") || "").trim(),
    bucket: (Deno.env.get("QINIU_BUCKET") || "").trim(),
  };
  if (Object.values(value).some((item) => !item)) throw new Error("七牛云打印服务未配置");
  return value;
}

async function rpc(
  name: string,
  payload: Record<string, unknown>,
  bearer?: string,
): Promise<unknown> {
  const cfg = config();
  const response = await fetch(cfg.url + "/rest/v1/rpc/" + encodeURIComponent(name), {
    method: "POST",
    headers: {
      apikey: cfg.serviceKey,
      Authorization: bearer || "Bearer " + cfg.serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  const text = await response.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch (_error) {
    throw new Error("打印服务返回了无效响应");
  }
  if (!response.ok) {
    throw new Error(String(body.message || body.error || "打印服务请求失败"));
  }
  return body;
}

async function authenticatedUser(req: Request): Promise<{ id: string; bearer: string }> {
  const bearer = req.headers.get("Authorization") || "";
  if (!bearer.startsWith("Bearer ")) throw new Response("请登录后提交打印任务", { status: 401 });
  const cfg = config();
  const admin = createClient(cfg.url, cfg.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const auth = await admin.auth.getUser(bearer.slice(7));
  if (auth.error || !auth.data.user) throw new Response("登录状态已失效", { status: 401 });
  return { id: auth.data.user.id, bearer };
}

const regionCache = new Map<string, string>();
function temporaryNetworkError(error: unknown): boolean {
  return error instanceof Error && (["TimeoutError", "AbortError", "TypeError"].includes(error.name) || /timed out|network error|connection reset/i.test(error.message));
}
async function retryQiniu<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt=0; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      if (attempt >= 1 || !temporaryNetworkError(error)) throw error;
      await new Promise(resolve => setTimeout(resolve, 400));
    }
  }
}

async function qiniuRegion(cfg: QiniuConfig): Promise<string> {
  const configured = (Deno.env.get("QINIU_REGION") || "").trim();
  if (configured) return normalizeQiniuRegion(configured);
  const cached = regionCache.get(cfg.bucket);
  if (cached) return cached;
  // Official SDK discovery hosts. First successful valid region wins.
  const hosts = ["uc.qiniuapi.com", "kodo-config.qiniuapi.com", "uc.qbox.me"];
  try {
    const region = await Promise.any(hosts.map(async (host) => {
      const query = new URL("https://" + host + "/v4/query");
      query.searchParams.set("ak", cfg.accessKey);
      query.searchParams.set("bucket", cfg.bucket);
      try {
        const response = await fetch(query, { signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const payload = await response.json();
        return normalizeQiniuRegion(String(payload?.hosts?.[0]?.region || ""));
      } catch (error) {
        console.warn("print-region-discovery", host, error instanceof Error ? error.name : "unknown");
        throw error;
      }
    }));
    regionCache.set(cfg.bucket, region);
    console.info("print-region-discovery-ok", region);
    return region;
  } catch {
    const error = new Error("七牛云存储区域查询超时或不可用");
    error.name = "TimeoutError";
    throw error;
  }
}

async function signedObjectUrl(
  cfg: QiniuConfig,
  method: "GET" | "HEAD" | "DELETE",
  key: string,
  expires = 1800,
) {
  return signQiniuS3Url({
    method,
    accessKey: cfg.accessKey,
    secretKey: cfg.secretKey,
    bucket: cfg.bucket,
    key,
    region: await qiniuRegion(cfg),
    expires,
  });
}

async function verifyUploadedFile(
  cfg: QiniuConfig,
  key: string,
  expectedSize: number,
  extension: string,
) {
  // One authenticated ranged GET verifies object length and its magic bytes.
  // Do not depend on a separate HEAD request or trust client-supplied metadata.
  const url = await signedObjectUrl(cfg, "GET", key);
  let prefixResponse: Response;
  try {
    prefixResponse = await fetch(url, {
      headers: { Range: "bytes=0-7", "Accept-Encoding": "identity" },
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    console.warn("print-object-prefix-request", error instanceof Error ? error.name : "unknown");
    throw error;
  }
  if (!prefixResponse.ok) {
    await prefixResponse.body?.cancel().catch(() => {});
    console.warn("print-object-prefix-http", prefixResponse.status);
    throw new Error("七牛云文件不存在或尚不可用");
  }
  const contentRange = prefixResponse.headers.get("content-range") || "";
  const range = /^bytes 0-([0-9]+)\/([0-9]+)$/i.exec(contentRange);
  const size = prefixResponse.status === 206
    ? (range && Number(range[1]) === Math.min(7, expectedSize - 1) ? Number(range[2]) : 0)
    : (prefixResponse.status === 200 ? Number(prefixResponse.headers.get("content-length") || 0) : 0);
  if (!Number.isSafeInteger(size) || size !== expectedSize || size < 5 || size > MAX_PRINT_BYTES) {
    await prefixResponse.body?.cancel().catch(() => {});
    throw new Error("七牛云文件大小与提交参数不一致");
  }
  // Inspect only the header even if the object server ignores Range.
  const prefix = new Uint8Array(8);
  const reader = prefixResponse.body?.getReader();
  if (!reader) throw new Error("无法读取七牛云文件头");
  let received = 0;
  try {
    while (received < prefix.length) {
      const { value, done } = await reader.read();
      if (done) break;
      const part = value.subarray(0, prefix.length - received);
      prefix.set(part, received);
      received += part.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (received < Math.min(8, size)) throw new Error("七牛云文件头不完整");
  if (extension === "pdf" && new TextDecoder().decode(prefix.slice(0, 5)) !== "%PDF-") {
    throw new Error("七牛云文件不是有效 PDF");
  }
  if (["docx", "pptx"].includes(extension) && !(
    prefix[0] === 0x50 && prefix[1] === 0x4b && prefix[2] === 0x03 && prefix[3] === 0x04
  )) {
    throw new Error("七牛云文件不是有效 Word 或 PowerPoint 文档");
  }
  if (["doc", "ppt"].includes(extension)) {
    const cfb = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    if (!cfb.every((byte, index) => prefix[index] === byte)) {
      throw new Error("七牛云文件不是有效 Word 或 PowerPoint 文档");
    }
  }
  return size;
}

async function deleteObject(cfg: QiniuConfig, key: string): Promise<boolean> {
  if (!key) return true;
  try {
    const response = await fetch(await signedObjectUrl(cfg, "DELETE", key), {
      method: "DELETE",
      signal: AbortSignal.timeout(15000),
    });
    return response.ok || response.status === 404;
  } catch (_error) {
    return false;
  }
}

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "只支持 POST" }, 405);
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");
  const cfg = config();

  if (action === "prepare") {
    const user = await authenticatedUser(req);
    const id = String(body.id || "");
    const name = String(body.name || "");
    const size = Number(body.size);
    if (!UUID.test(id) || !Number.isSafeInteger(size)) {
      return json({ error: "打印文件参数无效" }, 400);
    }
    let requestedExtension = "";
    try {
      requestedExtension = sourceFileExtension(name);
    } catch {
      return json({ error: "仅支持 PDF、Word 和 PowerPoint 文件" }, 400);
    }
    const prepared = await rpc("lab_print_prepare_qiniu_v2", {
      p_id: id,
      p_name: name,
      p_size: size,
      p_copies: Number(body.copies),
      p_duplex: Boolean(body.duplex),
      p_color: Boolean(body.color),
      p_code: String(body.code || ""),
      p_page_range: String(body.pageRange || ""),
    }, user.bearer) as Record<string, unknown>;
    const key = printObjectKey(user.id, id, requestedExtension);
    if (prepared.status === "queued" || prepared.status === "claimed") {
      return json({ ...prepared, key, committed: true });
    }
    const deadline = Math.floor(Date.now() / 1000) + 600;
    const token = await signQiniuUploadToken({
      accessKey: cfg.accessKey,
      secretKey: cfg.secretKey,
      bucket: cfg.bucket,
      key,
      size,
      deadline,
    });
    return json({
      ...prepared,
      key,
      committed: false,
      token,
      uploadUrl: "https://upload.qiniup.com",
      expiresAt: deadline,
    });
  }

  if (action === "commit") {
    const user = await authenticatedUser(req);
    const id = String(body.id || "");
    const key = String(body.key || "");
    const size = Number(body.size);
    const name = String(body.name || "");
    let extension = "";
    try {
      extension = sourceFileExtension(name);
    } catch {
      return json({ error: "仅支持 PDF、Word 和 PowerPoint 文件" }, 400);
    }
    if (!UUID.test(id) || key !== printObjectKey(user.id, id, extension) || !Number.isSafeInteger(size)) {
      return json({ error: "七牛云文件路径无效" }, 400);
    }
    const actualSize = await retryQiniu(() => verifyUploadedFile(cfg, key, size, extension));
    return json(await rpc("lab_print_commit_qiniu", {
      p_id: id,
      p_key: key,
      p_size: actualSize,
    }, user.bearer));
  }

  if (action === "abort" || action === "cancel") {
    const user = await authenticatedUser(req);
    const id = String(body.id || "");
    if (!UUID.test(id)) return json({ error: "任务编号无效" }, 400);
    const cancelled = await rpc("lab_print_cancel_qiniu", { p_id: id }, user.bearer) as {
      key?: string;
    };
    const cleaned = await deleteObject(cfg, String(cancelled.key || ""));
    await rpc("lab_print_qiniu_mark_cleaned", { p_id: id, p_cleaned: cleaned }, user.bearer);
    return json({ ok: true, id, cloudCleanup: cleaned });
  }

  if (action === "claim") {
    const token = String(body.token || "");
    if (!/^[0-9a-f]{64}$/.test(token)) return json({ error: "打印主机凭据无效" }, 403);
    const claimed = await rpc(body.pageRanges === true ? "lab_print_claim_qiniu_v2" : "lab_print_claim_qiniu", { p_token: token }) as {
      job?: Record<string, unknown> | null;
    };
    if (!claimed.job) return json({ job: null });
    const key = String(claimed.job.object_key || "");
    if (!/^lab-print\/[0-9a-f-]+\/[0-9a-f-]+\.(?:pdf|docx?|pptx?)$/i.test(key)) {
      return json({ error: "七牛云对象路径无效" }, 502);
    }
    return json({
      job: {
        ...claimed.job,
        url: await signedObjectUrl(cfg, "GET", key, 1800),
      },
    });
  }

  if (action === "cleanup") {
    const token = String(body.token || "");
    if (!/^[0-9a-f]{64}$/.test(token)) return json({ error: "打印主机凭据无效" }, 403);
    const pending = await rpc("lab_print_qiniu_cleanup_claim", { p_token: token });
    const items = Array.isArray(pending) ? pending : [];
    let cleaned = 0;
    for (const item of items) {
      const id = String(item?.id || "");
      const key = String(item?.object_key || "");
      const ok = /^lab-print\//.test(key) && await deleteObject(cfg, key);
      if (ok) cleaned += 1;
      if (UUID.test(id)) {
        await rpc("lab_print_qiniu_cleanup_done", {
          p_token: token,
          p_id: id,
          p_cleaned: ok,
        });
      }
    }
    return json({ ok: true, checked: items.length, cleaned });
  }

  return json({ error: "未知操作" }, 400);
}

Deno.serve(async (req) => {
  try {
    return await handle(req);
  } catch (error) {
    if (error instanceof Response) {
      return json({ error: (await error.text()) || "请求未通过校验" }, error.status);
    }
    console.error("lab-print-qiniu", error instanceof Error ? error.message : "unknown");
    if (temporaryNetworkError(error)) {
      return json({ error: "七牛云或后台网络确认超时，请使用原任务编号重试", retryable: true }, 503);
    }
    return json({ error: error instanceof Error ? error.message : "七牛云打印服务异常" }, 500);
  }
});
