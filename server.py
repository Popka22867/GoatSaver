import json
import os
import random
import re
import shutil
import subprocess
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, unquote, urlparse

# =========================================================
# КОНФИГУРАЦИЯ СЕРВЕРА GOATSAVER (ОБЛАЧНЫЙ РЕЖИМ)
# =========================================================
CFG = {
    "HOST": "0.0.0.0",
    "PORT": int(os.environ.get("PORT", "3000")),
    "FRONTEND_DIR": os.path.abspath(os.path.join(os.path.dirname(__file__), "frontend")),
    "TEMP_DIR": "/tmp/goatsaver_temp",
    "OUT_DIR": "/tmp/goatsaver_out",
    "YTDLP_BIN": "yt-dlp",
    "FILE_PREFIX": "GoatSaver_",
    "FILE_DIGITS": 8,
    "DEFAULT_QUALITY": "best",
    "JOB_TIMEOUT_SEC": 300,
    "YT_PLAYER_CLIENTS": "android,web,mweb",
}

os.makedirs(CFG["TEMP_DIR"], exist_ok=True)
os.makedirs(CFG["OUT_DIR"], exist_ok=True)

MIME = {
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
    ".ico": "image/x-icon",
}

JOBS = {}
JOBS_LOCK = threading.Lock()


def detect_platform(url: str):
    try:
        parsed = urlparse((url or "").strip())
        if parsed.scheme not in ("http", "https"):
            return None
        host = (parsed.hostname or "").lower()
        if host in ("youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"):
            return "youtube"
        if host in ("tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"):
            return "tiktok"
        return None
    except Exception:
        return None


def strip_ansi(text: str) -> str:
    return re.sub(r"\x1b\[[0-9;]*m", "", text or "").strip()


def generate_goat_filename(ext: str) -> str:
    clean_ext = ext.lower() if ext.startswith(".") else f".{ext.lower()}"
    if clean_ext in ("", "."):
        clean_ext = ".mp4"
    digits = "".join(str(random.randint(0, 9)) for _ in range(CFG["FILE_DIGITS"]))
    return f"{CFG['FILE_PREFIX']}{digits}{clean_ext}"


def cleanup_job_files(job_id: str):
    if not os.path.isdir(CFG["TEMP_DIR"]):
        return
    for fname in os.listdir(CFG["TEMP_DIR"]):
        if fname.startswith(f"{job_id}_"):
            try:
                os.remove(os.path.join(CFG["TEMP_DIR"], fname))
            except OSError:
                pass


def find_downloaded_file(job_id: str, reported_path: str, fmt: str):
    if reported_path and os.path.isfile(reported_path) and os.path.getsize(reported_path) > 0:
        return reported_path

    matches = []
    for fname in os.listdir(CFG["TEMP_DIR"]):
        if fname.startswith(f"{job_id}_"):
            full = os.path.join(CFG["TEMP_DIR"], fname)
            if os.path.isfile(full) and os.path.getsize(full) > 0:
                matches.append(full)

    if fmt == "mp3":
        mp3s = [f for f in matches if f.lower().endswith(".mp3")]
        if mp3s:
            return mp3s[0]
    else:
        mp4s = [f for f in matches if f.lower().endswith(".mp4")]
        if mp4s:
            return mp4s[0]

    return matches[0] if matches else None


def build_ytdlp_cmd(job_id: str, url: str, platform: str, fmt: str, format_id: str | None) -> list[str]:
    temp_tpl = os.path.join(CFG["TEMP_DIR"], f"{job_id}_%(id)s.%(ext)s")
    cmd = [
        CFG["YTDLP_BIN"],
        "--no-playlist",
        "--no-warnings",
        "--newline",
        "-o",
        temp_tpl,
    ]

    if platform == "youtube":
        cmd += [
            "--extractor-args",
            f"youtube:player_client={CFG['YT_PLAYER_CLIENTS']}",
        ]

    quality = (format_id or CFG["DEFAULT_QUALITY"]).strip().lower()
    if quality in ("", "max"):
        quality = CFG["DEFAULT_QUALITY"]

    if fmt == "mp3":
        cmd += ["-x", "--audio-format", "mp3", "--audio-quality", "0"]
    else:
        if quality in ("1080", "720", "480"):
            cmd += ["-f", f"bv*[height<={quality}]+ba/b[height<={quality}]/best"]
        else:
            cmd += ["-f", "best/bv*+ba/b"]
        cmd += ["--merge-output-format", "mp4"]

    cmd += ["--print", "after_move:filepath", url]
    return cmd


def run_download_worker(job_id: str, url: str, platform: str, fmt: str, format_id: str | None):
    cmd = build_ytdlp_cmd(job_id, url, platform, fmt, format_id)

    with JOBS_LOCK:
        JOBS[job_id]["statusText"] = "Загрузка..."
        JOBS[job_id]["progress"] = 10

    try:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )
        lines = []
        for raw_line in proc.stdout:
            clean = strip_ansi(raw_line)
            if not clean:
                continue
            lines.append(clean)
            m = re.search(r"(\d{1,3}(?:\.\d+)?)%", clean)
            if m:
                pct = max(15, min(95, int(round(float(m.group(1))))))
                with JOBS_LOCK:
                    JOBS[job_id]["progress"] = pct
                    JOBS[job_id]["statusText"] = "Загрузка..."

        rc = proc.wait(timeout=CFG["JOB_TIMEOUT_SEC"])
        if rc != 0:
            cleanup_job_files(job_id)
            with JOBS_LOCK:
                JOBS[job_id]["status"] = "failed"
                JOBS[job_id]["error"] = "Ошибка загрузки"
            return

        reported = lines[-1] if lines else ""
        src_file = find_downloaded_file(job_id, reported, fmt)
        if not src_file:
            cleanup_job_files(job_id)
            with JOBS_LOCK:
                JOBS[job_id]["status"] = "failed"
                JOBS[job_id]["error"] = "Ошибка загрузки"
            return

        ext = os.path.splitext(src_file)[1] or (".mp3" if fmt == "mp3" else ".mp4")
        target_name = generate_goat_filename(ext)
        final_file = os.path.join(CFG["OUT_DIR"], target_name)

        while os.path.exists(final_file):
            target_name = generate_goat_filename(ext)
            final_file = os.path.join(CFG["OUT_DIR"], target_name)

        shutil.move(src_file, final_file)
        cleanup_job_files(job_id)

        with JOBS_LOCK:
            JOBS[job_id]["filePath"] = final_file
            JOBS[job_id]["fileName"] = target_name
            JOBS[job_id]["title"] = target_name
            JOBS[job_id]["fileSize"] = os.path.getsize(final_file)
            JOBS[job_id]["progress"] = 100
            JOBS[job_id]["status"] = "completed"
            JOBS[job_id]["statusText"] = "Загрузка успешна"

    except Exception:
        cleanup_job_files(job_id)
        with JOBS_LOCK:
            JOBS[job_id]["status"] = "failed"
            JOBS[job_id]["error"] = "Ошибка загрузки"


class GoatSaverHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def _cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _send_json(self, code: int, payload: dict):
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self._cors_headers()
        self.end_headers()
        self.wfile.write(raw)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length).decode("utf-8", errors="replace") if length > 0 else "{}"
        return json.loads(raw) if raw.strip() else {}

    def _serve_static(self, pathname: str):
        if pathname.startswith("/api/"):
            return False
        root = os.path.abspath(CFG["FRONTEND_DIR"])
        if not os.path.isdir(root):
            return False
        rel = "/index.html" if pathname == "/" else unquote(pathname)
        full = os.path.abspath(os.path.join(root, "." + rel))
        if not (full == root or full.startswith(root + os.sep)):
            return False
        if not os.path.isfile(full):
            return False
        ext = os.path.splitext(full)[1].lower()
        ctype = MIME.get(ext, "application/octet-stream")
        size = os.path.getsize(full)
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        with open(full, "rb") as f:
            while True:
                chunk = f.read(65536)
                if not chunk:
                    break
                self.wfile.write(chunk)
        return True

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors_headers()
        self.end_headers()

    def do_GET(self):
        pathname = urlparse(self.path).path

        if pathname == "/api/health":
            return self._send_json(200, {"success": True, "status": "ok"})

        if self._serve_static(pathname):
            return

        if pathname.startswith("/api/status/"):
            job_id = unquote(pathname[len("/api/status/") :])
            with JOBS_LOCK:
                job = JOBS.get(job_id)
            if not job:
                return self._send_json(404, {"success": False, "error": "Задача не найдена"})
            safe_job = {k: v for k, v in job.items() if k != "filePath"}
            return self._send_json(200, {"success": True, "job": safe_job})

        if pathname.startswith("/api/download/"):
            job_id = unquote(pathname[len("/api/download/") :])
            with JOBS_LOCK:
                job = JOBS.get(job_id)
            file_path = job.get("filePath") if job else None
            if not job or job.get("status") != "completed" or not file_path or not os.path.isfile(file_path):
                return self._send_json(404, {"success": False, "error": "Файл не найден"})

            size = os.path.getsize(file_path)
            if size <= 0:
                return self._send_json(400, {"success": False, "error": "Файл пуст"})

            fname = os.path.basename(file_path)
            ext = os.path.splitext(fname)[1].lower()
            ctype = MIME.get(ext, "application/octet-stream")
            encoded_name = quote(fname, safe="")
            ascii_name = re.sub(r"[^A-Za-z0-9._-]", "_", fname)

            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(size))
            self.send_header(
                "Content-Disposition",
                f'attachment; filename="{ascii_name}"; filename*=UTF-8\'\'{encoded_name}',
            )
            self._cors_headers()
            self.end_headers()

            try:
                with open(file_path, "rb") as f:
                    while True:
                        chunk = f.read(65536)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass
            return

        return self._send_json(404, {"success": False, "error": "Маршрут не найден"})

    def do_POST(self):
        pathname = urlparse(self.path).path

        try:
            data = self._read_json()
        except Exception:
            return self._send_json(400, {"success": False, "error": "Некорректный JSON"})

        if pathname in ("/api/prepare/mp4", "/api/prepare/mp3"):
            url = (data.get("url") or "").strip()
            platform = detect_platform(url)
            if not platform:
                return self._send_json(400, {"success": False, "error": "Только YouTube и TikTok"})
            fmt = "mp3" if pathname.endswith("/mp3") else "mp4"
            fmt_id = data.get("formatId") or CFG["DEFAULT_QUALITY"]
            job_id = f"job_{int(time.time())}_{uuid.uuid4().hex[:6]}"
            with JOBS_LOCK:
                JOBS[job_id] = {
                    "id": job_id,
                    "url": url,
                    "platform": platform,
                    "format": fmt,
                    "quality": fmt_id,
                    "status": "processing",
                    "progress": 5,
                    "statusText": "Загрузка...",
                    "filePath": None,
                    "fileName": None,
                    "title": None,
                    "error": None,
                }
            threading.Thread(
                target=run_download_worker,
                args=(job_id, url, platform, fmt, fmt_id),
                daemon=True,
            ).start()
            return self._send_json(200, {"success": True, "jobId": job_id})

        return self._send_json(404, {"success": False, "error": "Маршрут не найден"})


if __name__ == "__main__":
    srv = ThreadingHTTPServer((CFG["HOST"], CFG["PORT"]), GoatSaverHandler)
    print(f"GoatSaver cloud server listening on {CFG['HOST']}:{CFG['PORT']}")
    srv.serve_forever()
