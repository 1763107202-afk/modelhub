const MAX_PRINT_BYTES = 5 * 1024 * 1024;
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
    xhr.timeout = 120000;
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

export async function uploadPrintPdfToQiniu({
  api,
  file,
  job,
  onProgress,
  xhrFactory = () => new XMLHttpRequest(),
}) {
  if (!validPrintFile(file)) {
    throw new Error("请选择有效的 5 MiB 以内 PDF、Word 或 PowerPoint 文件");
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
      code: job.code,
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

  return responseValue(await api.functions.invoke("lab-print-qiniu", {
    body: {
      action: "commit",
      id: job.id,
      key: prepared.key,
      size: file.size,
      name: file.name,
    },
  }), "七牛云文件已上传，但打印任务登记失败");
}

export async function cancelPrintTask({ api, id }) {
  return responseValue(await api.functions.invoke("lab-print-qiniu", {
    body: { action: "cancel", id },
  }), "取消打印任务失败");
}
