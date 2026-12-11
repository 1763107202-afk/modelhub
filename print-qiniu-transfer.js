const MAX_PRINT_BYTES = 100 * 1024 * 1024;
const UPLOAD_HOST = /^https:\/\/upload\.(?:qiniup|qiniu)\.com(?:\/|$)/;
const PRINT_EXTENSIONS = new Set(["pdf", "doc", "docx", "ppt", "pptx"]);

function extensionOf(name) {
  return String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || "";
}

function validPrintFile(file) {
  return Boolean(
    file
      && PRINT_EXTENSIONS.has(extensionOf(file.name))
      && Number.isSafeInteger(file.size)
      && file.size >= 5
      && file.size <= MAX_PRINT_BYTES
      && String(file.name).length <= 180,
  );
}

function responseValue(response, fallback) {
  if (response?.error) throw new Error(response.error.message || fallback);
  if (response?.data?.error) throw new Error(response.data.error);
  return response?.data || {};
}

function uploadWithXhr({ uploadUrl, token, key, file, onProgress, xhrFactory }) {
  return new Promise((resolve, reject) => {
    const xhr = xhrFactory();
    xhr.open("POST", uploadUrl, true);
    xhr.timeout = 480000;
    xhr.upload.onprogress = (event) => {
      if (onProgress && event.lengthComputable && event.total > 0) {
        onProgress(Math.round(event.loaded / event.total * 100));
      }
    };
    xhr.onerror = () => reject(new Error("七牛云上传网络异常"));
    xhr.ontimeout = () => reject(new Error("七牛云上传超时，请重试"));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
        return;
      }
      let message = "七牛云上传失败";
      try {
        message = JSON.parse(xhr.responseText || "{}").error || message;
      } catch (_error) {
        // Keep the stable user-facing message when Qiniu returns a non-JSON page.
      }
      reject(new Error(message + "（HTTP " + xhr.status + "）"));
    };
    const form = new FormData();
    form.append("token", token);
    form.append("key", key);
    form.append("file", file, file.name);
    xhr.send(form);
  });
}

async function confirmPrintUpload(api, body, onConfirm, wait) {
  for (let attempt = 0; attempt < 3; attempt++) {
    onConfirm?.(attempt + 1);
    let response;
    try {
      response = await api.functions.invoke("lab-print-qiniu", { body });
    } catch (error) {
      response = { error };
    }
    if (!response?.error) return responseValue(response, "打印任务登记失败");
    const context = response.error.context;
    let detail;
    try { detail = await context?.clone?.().json(); } catch (_error) {}
    const code = context?.status;
    const retryable = detail?.retryable === true || [502, 503, 504].includes(code)
      || (!code && /network|fetch|timeout|timed out|failed to send/i.test(String(response.error.message)));
    if (!retryable || attempt === 2) {
      throw new Error(detail?.error || (retryable ? "上传确认暂时超时，请保留原文件直接重试" : response.error.message || "打印任务登记失败"));
    }
    await wait(1000 * (attempt + 1));
  }
}
export async function uploadPrintPdfToQiniu({
  api,
  file,
  job,
  onProgress,
  onConfirm,
  wait = ms => new Promise(resolve => setTimeout(resolve, ms)),
  xhrFactory = () => new XMLHttpRequest(),
}) {
  if (!validPrintFile(file)) {
    throw new Error("请选择有效的 100 MiB 以内 PDF、Word 或 PowerPoint 文件");
  }
  const prepared = responseValue(await api.functions.invoke("lab-print-qiniu", {
    body: {
      action: "prepare",
      id: job.id,
      name: file.name,
      size: file.size,
      copies: job.copies,
      duplex: job.duplex,
      color: job.color,
      pageRange: job.pageRange || "",
    },
  }), "无法获取七牛云上传凭证");
  if (!prepared.token || !prepared.key || !UPLOAD_HOST.test(String(prepared.uploadUrl || ""))) {
    if (prepared.committed === true && prepared.key) {
      return {
        ok: true,
        id: job.id,
        status: prepared.status,
        key: prepared.key,
      };
    }
    throw new Error("七牛云上传凭证或上传域名无效");
  }

  try {
    await uploadWithXhr({
      uploadUrl: prepared.uploadUrl,
      token: prepared.token,
      key: prepared.key,
      file,
      onProgress,
      xhrFactory,
    });
  } catch (error) {
    try {
      await api.functions.invoke("lab-print-qiniu", {
        body: { action: "abort", id: job.id, key: prepared.key },
      });
    } catch (_cleanupError) {
      // The database lease expires and removes the reservation if cleanup is unavailable.
    }
    throw error;
  }

  return confirmPrintUpload(api, {
    action: "commit",
    id: job.id,
    key: prepared.key,
    size: file.size,
    name: file.name,
  }, onConfirm, wait);
}

export async function cancelPrintTask({ api, id }) {
  return responseValue(await api.functions.invoke("lab-print-qiniu", {
    body: { action: "cancel", id },
  }), "取消打印任务失败");
}
