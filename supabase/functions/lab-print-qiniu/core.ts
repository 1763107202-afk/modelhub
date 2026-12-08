const encoder = new TextEncoder();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const MAX_PRINT_BYTES = 5 * 1024 * 1024;
export const SUPPORTED_EXTENSIONS = ["pdf", "doc", "docx", "ppt", "pptx"] as const;

export function sourceFileExtension(name: string): string {
  const match = String(name || "").match(/\.([a-z0-9]+)$/i);
  const extension = match?.[1]?.toLowerCase() || "";
  if (!SUPPORTED_EXTENSIONS.includes(extension as typeof SUPPORTED_EXTENSIONS[number])) {
    throw new Error("不支持此文件格式，请选择 PDF、Word 或 PowerPoint");
  }
  return extension;
}

export function printObjectKey(
  userId: string,
  jobId: string,
  extension = "pdf",
): string {
  if (!UUID.test(String(userId || "")) || !UUID.test(String(jobId || ""))) {
    throw new Error("用户或任务标识无效");
  }
  const normalized = String(extension || "").toLowerCase();
  if (!SUPPORTED_EXTENSIONS.includes(normalized as typeof SUPPORTED_EXTENSIONS[number])) {
    throw new Error("不支持此文件格式，请选择 PDF、Word 或 PowerPoint");
  }
  return `lab-print/${userId}/${jobId}.${normalized}`;
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function hmacSha1(secret: string, value: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}

export async function signQiniuUploadToken({
  accessKey,
  secretKey,
  bucket,
  key,
  size,
  deadline,
}: {
  accessKey: string;
  secretKey: string;
  bucket: string;
  key: string;
  size: number;
  deadline: number;
}): Promise<string> {
  if (!accessKey || !secretKey || !bucket || !key) throw new Error("七牛云上传服务未配置");
  if (!Number.isSafeInteger(size) || size < 5 || size > MAX_PRINT_BYTES) {
    throw new Error("PDF 大小无效");
  }
  const policy = JSON.stringify({
    scope: bucket + ":" + key,
    deadline,
    fsizeMin: size,
    fsizeLimit: size,
  });
  const encodedPolicy = base64url(encoder.encode(policy));
  const signature = base64url(await hmacSha1(secretKey, encodedPolicy));
  return accessKey + ":" + encodedPolicy + ":" + signature;
}

const REGION_ALIASES: Record<string, string> = {
  z0: "cn-east-1",
  "cn-east-1": "cn-east-1",
  "cn-east-2": "cn-east-2",
  z1: "cn-north-1",
  "cn-north-1": "cn-north-1",
  z2: "cn-south-1",
  "cn-south-1": "cn-south-1",
  na0: "us-north-1",
  "us-north-1": "us-north-1",
  as0: "ap-southeast-1",
  "ap-southeast-1": "ap-southeast-1",
};

export function normalizeQiniuRegion(value: string): string {
  const region = REGION_ALIASES[String(value || "")];
  if (!region) throw new Error("七牛云区域尚未映射");
  return region;
}

const encode = (value: string) =>
  encodeURIComponent(value).replace(/[!'()*]/g, (char) =>
    "%" + char.charCodeAt(0).toString(16).toUpperCase()
  );

const bytesToHex = (bytes: Uint8Array) =>
  Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

async function hmacSha256(key: Uint8Array, value: string): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, encoder.encode(value)));
}

export async function signQiniuS3Url({
  method,
  accessKey,
  secretKey,
  bucket,
  key,
  region,
  expires = 1800,
  now = new Date(),
}: {
  method: "GET" | "HEAD" | "DELETE";
  accessKey: string;
  secretKey: string;
  bucket: string;
  key: string;
  region: string;
  expires?: number;
  now?: Date;
}): Promise<string> {
  const host = "s3." + normalizeQiniuRegion(region) + ".qiniucs.com";
  const path = "/" + encode(bucket) + "/" + key.split("/").map(encode).join("/");
  const timestamp = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const date = timestamp.slice(0, 8);
  const scope = date + "/" + normalizeQiniuRegion(region) + "/s3/aws4_request";
  const parameters: Array<[string, string]> = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", accessKey + "/" + scope],
    ["X-Amz-Date", timestamp],
    ["X-Amz-Expires", String(expires)],
    ["X-Amz-SignedHeaders", "host"],
  ];
  const query = parameters
    .map(([name, value]) => [encode(name), encode(value)])
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([name, value]) => name + "=" + value)
    .join("&");
  const canonical = [
    method,
    path,
    query,
    "host:" + host + "\n",
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    timestamp,
    scope,
    bytesToHex(await sha256(canonical)),
  ].join("\n");
  const dateKey = await hmacSha256(encoder.encode("AWS4" + secretKey), date);
  const regionKey = await hmacSha256(dateKey, normalizeQiniuRegion(region));
  const serviceKey = await hmacSha256(regionKey, "s3");
  const signingKey = await hmacSha256(serviceKey, "aws4_request");
  const signature = bytesToHex(await hmacSha256(signingKey, stringToSign));
  return "https://" + host + path + "?" + query + "&X-Amz-Signature=" + signature;
}
