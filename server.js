/* =========================================================
   КОНФИГУРАЦИЯ СЕРВЕРА GOATSAVER (ТОЛЬКО TIKTOK И YOUTUBE)
   ========================================================= */
const SERVER_CFG = {
  HOST: "0.0.0.0",
  PORT: 3000,
  FRONTEND_DIR: "/storage/emulated/0/РАБОЧЕЕ ФАЙЛЫ/APP(download)/frontend",
  TEMP_DIR: "/storage/emulated/0/РАБОЧЕЕ ФАЙЛЫ/APP(download)/backend/temp",
  OUT_DIR: "/storage/emulated/0/Download/GoatSaver",
  YTDLP_BIN: "yt-dlp",
  FFMPEG_BIN: "ffmpeg"
};

const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { URL } = require("url");

fs.mkdirSync(SERVER_CFG.TEMP_DIR, { recursive: true });
fs.mkdirSync(SERVER_CFG.OUT_DIR, { recursive: true });

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
  ".ico": "image/x-icon"
};

const jobs = new Map();

function detectPlatform(rawUrl) {
  try {
    const u = new URL(String(rawUrl || "").trim());
    if (!["http:", "https:"].includes(u.protocol)) return null;
    const h = u.hostname.toLowerCase();
    if (
      h === "youtube.com" ||
      h === "www.youtube.com" ||
      h === "m.youtube.com" ||
      h === "music.youtube.com" ||
      h === "youtu.be"
    ) {
      return "youtube";
    }
    if (
      h === "tiktok.com" ||
      h === "www.tiktok.com" ||
      h === "m.tiktok.com" ||
      h === "vm.tiktok.com" ||
      h === "vt.tiktok.com"
    ) {
      return "tiktok";
    }
    return null;
  } catch {
    return null;
  }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body, "utf8"),
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk.toString("utf8");
      if (raw.length > 1e6) {
        reject(new Error("Слишком большой запрос"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Некорректный JSON"));
      }
    });
    req.on("error", reject);
  });
}

function serveStatic(req, res, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  if (pathname.startsWith("/api/")) return false;

  const rel = pathname === "/" ? "/index.html" : decodeURIComponent(pathname);
  const fullPath = path.resolve(SERVER_CFG.FRONTEND_DIR, "." + rel);
  const rootPath = path.resolve(SERVER_CFG.FRONTEND_DIR);

  if (!fullPath.startsWith(rootPath + path.sep) && fullPath !== rootPath) {
    return false;
  }
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    return false;
  }

  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream"
  });
  if (req.method === "HEAD") {
    res.end();
  } else {
    fs.createReadStream(fullPath).pipe(res);
  }
  return true;
}

function runYtDlp(args, onLine) {
  return new Promise((resolve, reject) => {
    const proc = spawn(SERVER_CFG.YTDLP_BIN, args);
    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stdout += text;
      if (onLine) onLine(text);
    });

    proc.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stderr += text;
      if (onLine) onLine(text);
    });

    proc.on("error", (err) => reject(err));
    proc.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error((stderr || stdout || `yt-dlp вышел с кодом ${code}`).trim()));
    });
  });
}

async function handleAnalyze(req, res) {
  const { url } = await readJsonBody(req);
  const cleanUrl = String(url || "").trim();
  const platform = detectPlatform(cleanUrl);

  if (!platform) {
    return sendJson(res, 400, {
      success: false,
      error: "Поддерживаются только ссылки на YouTube и TikTok."
    });
  }

  const { stdout } = await runYtDlp(["--no-playlist", "--dump-single-json", cleanUrl]);
  const info = JSON.parse(stdout);

  const videoFormats = [
    { formatId: "best", label: "Макс качество", filesize: info.filesize || info.filesize_approx || 0 },
    { formatId: "1080", label: "1080p Full HD", filesize: 0 },
    { formatId: "720", label: "720p HD", filesize: 0 },
    { formatId: "480", label: "480p", filesize: 0 }
  ];

  return sendJson(res, 200, {
    success: true,
    data: {
      platform,
      title: info.title || `${platform.toUpperCase()} медиа`,
      thumbnail: info.thumbnail || "",
      videoFormats,
      audio: { filesize: 0 }
    }
  });
}

function startDownloadJob(url, platform, format, formatId) {
  const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const job = {
    id: jobId,
    url,
    platform,
    format,
    status: "processing",
    progress: 10,
    statusText: "Подключение к источнику...",
    filePath: null,
    error: null
  };
  jobs.set(jobId, job);

  const outTemplate = path.join(SERVER_CFG.OUT_DIR, "%(title).120s.%(ext)s");
  const args = ["--no-playlist", "-o", outTemplate];

  if (format === "mp3") {
    args.push("-x", "--audio-format", "mp3", "--audio-quality", "0");
  } else {
    if (formatId && ["1080", "720", "480"].includes(String(formatId))) {
      args.push("-f", `bestvideo[height<=${formatId}]+bestaudio/best[height<=${formatId}]/best`);
    } else {
      args.push("-f", "bestvideo+bestaudio/best");
    }
    args.push("--merge-output-format", "mp4");
  }

  args.push("--print", "after_move:filepath", url);

  runYtDlp(args, (chunk) => {
    const pctMatch = chunk.match(/(\d{1,3}(?:\.\d+)?)%/);
    if (pctMatch) {
      const val = Math.min(95, Math.max(15, Math.round(parseFloat(pctMatch[1]))));
      job.progress = val;
      job.statusText = `Скачивание (${val}%)...`;
    }
  })
    .then(({ stdout }) => {
      const lines = stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const finalFile = lines[lines.length - 1] || "";
      job.filePath = finalFile && fs.existsSync(finalFile) ? finalFile : null;
      job.progress = 100;
      job.status = "completed";
      job.statusText = "Готово! Сохранено в Download/GoatSaver";
    })
    .catch((err) => {
      job.status = "failed";
      job.error = err.message || "Ошибка при загрузке медиафайла.";
    });

  return jobId;
}

async function handlePrepare(req, res, format) {
  const { url, formatId } = await readJsonBody(req);
  const cleanUrl = String(url || "").trim();
  const platform = detectPlatform(cleanUrl);

  if (!platform) {
    return sendJson(res, 400, {
      success: false,
      error: "Поддерживаются только ссылки на YouTube и TikTok."
    });
  }

  const jobId = startDownloadJob(cleanUrl, platform, format, formatId);
  return sendJson(res, 200, { success: true, jobId });
}

function handleStatus(res, jobId) {
  const job = jobs.get(jobId);
  if (!job) {
    return sendJson(res, 404, { success: false, error: "Задача не найдена." });
  }
  return sendJson(res, 200, { success: true, job });
}

function handleDownload(res, jobId) {
  const job = jobs.get(jobId);
  if (!job || job.status !== "completed" || !job.filePath || !fs.existsSync(job.filePath)) {
    return sendJson(res, 404, { success: false, error: "Файл ещё не готов или не найден." });
  }

  const fileName = path.basename(job.filePath);
  const ext = path.extname(fileName).toLowerCase();
  const stat = fs.statSync(job.filePath);

  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Content-Length": stat.size,
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "Access-Control-Allow-Origin": "*"
  });
  fs.createReadStream(job.filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    });
    return res.end();
  }

  const parsed = new URL(req.url, `http://localhost:${SERVER_CFG.PORT}`);
  const pathname = parsed.pathname;

  try {
    if (serveStatic(req, res, pathname)) return;

    if (req.method === "POST" && pathname === "/api/analyze") {
      return await handleAnalyze(req, res);
    }
    if (req.method === "POST" && pathname === "/api/prepare/mp4") {
      return await handlePrepare(req, res, "mp4");
    }
    if (req.method === "POST" && pathname === "/api/prepare/mp3") {
      return await handlePrepare(req, res, "mp3");
    }
    if (req.method === "GET" && pathname.startsWith("/api/status/")) {
      const jobId = decodeURIComponent(pathname.replace("/api/status/", ""));
      return handleStatus(res, jobId);
    }
    if (req.method === "GET" && pathname.startsWith("/api/download/")) {
      const jobId = decodeURIComponent(pathname.replace("/api/download/", ""));
      return handleDownload(res, jobId);
    }

    return sendJson(res, 404, { success: false, error: "Маршрут не найден." });
  } catch (err) {
    return sendJson(res, 500, { success: false, error: err.message || "Внутренняя ошибка сервера." });
  }
});

server.listen(SERVER_CFG.PORT, SERVER_CFG.HOST, () => {
  console.log(`GoatSaver запущен на порту ${SERVER_CFG.PORT}: http://localhost:${SERVER_CFG.PORT}`);
});

