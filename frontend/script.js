/* =========================================================
   КОНФИГУРАЦИЯ ФРОНТЕНДА GOATSAVER (ТОЛЬКО TIKTOK)
   ========================================================= */
const GS_CFG = {
  CLOUD_ORIGIN: "https://goatsaver.onrender.com",
  API_BASE:
    window.location.origin.startsWith("http") &&
    !window.location.origin.includes(":5500") &&
    !window.location.origin.includes("127.0.0.1") &&
    !window.location.origin.includes("localhost")
      ? "/api"
      : "https://goatsaver.onrender.com/api",
  POLL_MS: 750,
  REQUEST_TIMEOUT_MS: 20000,
  MAX_POLL_ERRORS: 8,
  SPLASH_MIN_MS: 2000,
  SPLASH_STEPS: [
    { pct: 25, status: "Подключение...", step: "Установка соединения" },
    { pct: 60, status: "Загрузка...", step: "Запуск интерфейса и эффектов" },
    { pct: 90, status: "Почти готово...", step: "Проверка канала TikTok" },
    { pct: 100, status: "Готово", step: "GoatSaver запущен" }
  ],
  DOWNLOAD_STEPS: [
    { until: 25, status: "Связь...", detail: "Подключение к узлу загрузки" },
    { until: 60, status: "Поток...", detail: "Получение медиапотока TikTok" },
    { until: 90, status: "Сборка...", detail: "Формирование итогового файла" },
    { until: 100, status: "Отправка...", detail: "Передача файла в браузер" }
  ],
  SETTINGS_KEY: "goatsaver_settings_v1",
  HISTORY_KEY: "goatsaver_history_v1",
  MAX_HISTORY: 100,
  PARTICLE_COUNT: 26,
  EQ_BAR_COUNT: 16
};

const DEFAULT_SETTINGS = {
  mode: "dark",
  accent: "violet",
  loader: "orb",
  bgLive: true,
  particles: true,
  confetti: true,
  haptics: true,
  glass: true,
  anim: true
};

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(GS_CFG.SETTINGS_KEY) || "{}");
    return { ...DEFAULT_SETTINGS, ...raw };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(GS_CFG.SETTINGS_KEY, JSON.stringify(state.settings));
  } catch {}
}

function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(GS_CFG.HISTORY_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveHistory() {
  try {
    localStorage.setItem(GS_CFG.HISTORY_KEY, JSON.stringify(state.history.slice(0, GS_CFG.MAX_HISTORY)));
  } catch {}
}

const state = {
  settings: loadSettings(),
  history: loadHistory(),
  activeTab: "download",
  historyFilter: "all",
  historyQuery: "",
  format: "mp4",
  quality: "best",
  isRunning: false,
  pollTimer: null,
  pollErrors: 0,
  visualPct: 0,
  targetPct: 0,
  smoothTimer: null,
  particles: [],
  particleRaf: null,
  eqRaf: null,
  eqTick: 0
};

const els = {
  splashScreen: document.getElementById("splashScreen"),
  splashBar: document.getElementById("splashBar"),
  splashPct: document.getElementById("splashPct"),
  splashStatus: document.getElementById("splashStatus"),
  splashStep: document.getElementById("splashStep"),
  toastBox: document.getElementById("toastBox"),
  appLogo: document.getElementById("appLogo"),
  screenTitle: document.getElementById("screenTitle"),
  sourcePill: document.getElementById("sourcePill"),
  sourceText: document.getElementById("sourceText"),
  themeBtn: document.getElementById("themeBtn"),
  urlInput: document.getElementById("urlInput"),
  clearLinkBtn: document.getElementById("clearLinkBtn"),
  pasteBtn: document.getElementById("pasteBtn"),
  linkHintWrap: document.getElementById("linkHintWrap"),
  linkHint: document.getElementById("linkHint"),
  hintUse: document.getElementById("hintUse"),
  hintText: document.getElementById("hintText"),
  leadUse: document.getElementById("leadUse"),
  modeSwitch: document.getElementById("modeSwitch"),
  formatSelect: document.getElementById("formatSelect"),
  qualityBlock: document.getElementById("qualityBlock"),
  qualityGrid: document.getElementById("qualityGrid"),
  qualitySelect: document.getElementById("qualitySelect"),
  qualityHint: document.getElementById("qualityHint"),
  progressCard: document.getElementById("progressCard"),
  statusText: document.getElementById("statusText"),
  detailStepText: document.getElementById("detailStepText"),
  progressPercent: document.getElementById("progressPercent"),
  orbText: document.getElementById("orbText"),
  barBig: document.getElementById("barBig"),
  progressBar: document.getElementById("progressBar"),
  eq: document.getElementById("eq"),
  stages: document.getElementById("stages"),
  downloadBtn: document.getElementById("downloadBtn"),
  downloadBtnLabel: document.getElementById("downloadBtnLabel"),
  actionDock: document.getElementById("actionDock"),
  bottomNav: document.getElementById("bottomNav"),
  historyBadge: document.getElementById("historyBadge"),
  statTotal: document.getElementById("statTotal"),
  statMp4: document.getElementById("statMp4"),
  statMp3: document.getElementById("statMp3"),
  historySearch: document.getElementById("historySearch"),
  filterRow: document.getElementById("filterRow"),
  historyList: document.getElementById("historyList"),
  clearHistoryBtn: document.getElementById("clearHistoryBtn"),
  settingsClearHistory: document.getElementById("settingsClearHistory"),
  resetSettingsBtn: document.getElementById("resetSettingsBtn"),
  fxCanvas: document.getElementById("fxCanvas"),
  confettiCanvas: document.getElementById("confettiCanvas")
};

function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GS_CFG.REQUEST_TIMEOUT_MS);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

function haptic(pattern = 12) {
  if (!state.settings.haptics || !navigator.vibrate) return;
  try {
    navigator.vibrate(pattern);
  } catch {}
}

function showToast(text, type = "info") {
  if (!els.toastBox) return;
  const div = document.createElement("div");
  div.className = `toast toast-${type}`;
  div.textContent = text;
  els.toastBox.appendChild(div);
  requestAnimationFrame(() => div.classList.add("show"));
  setTimeout(() => {
    div.classList.remove("show");
    setTimeout(() => div.remove(), 250);
  }, 2500);
}

function initParticles() {
  const w = window.innerWidth || 360;
  const h = window.innerHeight || 640;
  state.particles = Array.from({ length: GS_CFG.PARTICLE_COUNT }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    r: Math.random() * 2.2 + 1,
    vx: (Math.random() - 0.5) * 0.45,
    vy: -Math.random() * 0.55 - 0.15,
    a: Math.random() * 0.55 + 0.2
  }));
}

function syncParticlesLoop() {
  const canvas = els.fxCanvas;
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const active = Boolean(state.settings.particles && state.settings.anim);
  if (!active) {
    if (state.particleRaf) {
      cancelAnimationFrame(state.particleRaf);
      state.particleRaf = null;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }

  if (state.particles.length === 0) initParticles();
  if (state.particleRaf) return;

  const accentHex =
    getComputedStyle(document.documentElement).getPropertyValue("--accent-b").trim() || "#d946ef";

  function renderFrame() {
    if (!state.settings.particles || !state.settings.anim) {
      state.particleRaf = null;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const w = window.innerWidth || 360;
    const h = window.innerHeight || 640;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = accentHex;

    for (const p of state.particles) {
      p.x += p.vx;
      p.y += p.vy;
      if (p.y < -10) {
        p.y = h + 10;
        p.x = Math.random() * w;
      }
      if (p.x < -10) p.x = w + 10;
      if (p.x > w + 10) p.x = -10;

      ctx.globalAlpha = p.a;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    state.particleRaf = requestAnimationFrame(renderFrame);
  }

  state.particleRaf = requestAnimationFrame(renderFrame);
}

function buildEqualizer() {
  if (!els.eq) return;
  els.eq.innerHTML = "";
  for (let i = 0; i < GS_CFG.EQ_BAR_COUNT; i++) {
    const bar = document.createElement("i");
    bar.style.height = "14px";
    els.eq.appendChild(bar);
  }
}

function stopEqualizerLoop() {
  if (state.eqRaf) {
    cancelAnimationFrame(state.eqRaf);
    state.eqRaf = null;
  }
}

function syncEqualizerLoop(isRunning, isDone) {
  const bars = els.eq ? Array.from(els.eq.querySelectorAll("i")) : [];
  if (bars.length === 0) return;

  if (!isRunning || !state.settings.anim) {
    stopEqualizerLoop();
    const restHeight = isDone ? 26 : 12;
    bars.forEach((b) => {
      b.style.height = `${restHeight}px`;
      b.style.opacity = isDone ? "1" : "0.55";
    });
    return;
  }

  if (state.eqRaf) return;

  function stepEq() {
    if (!state.isRunning || !state.settings.anim) {
      state.eqRaf = null;
      return;
    }
    state.eqTick += 0.16;
    bars.forEach((b, idx) => {
      const waveA = Math.sin(state.eqTick * 1.45 + idx * 0.65);
      const waveB = Math.cos(state.eqTick * 0.85 - idx * 0.42);
      const norm = (waveA * 0.65 + waveB * 0.35 + 1) * 0.5;
      const hPx = Math.round(10 + norm * 38);
      b.style.height = `${hPx}px`;
      b.style.opacity = String((0.55 + norm * 0.45).toFixed(2));
    });
    state.eqRaf = requestAnimationFrame(stepEq);
  }

  state.eqRaf = requestAnimationFrame(stepEq);
}

function detectPlatform(raw) {
  try {
    const u = new URL((raw || "").trim());
    if (!["http:", "https:"].includes(u.protocol)) return null;
    const h = u.hostname.toLowerCase();
    if (
      h === "tiktok.com" ||
      h === "www.tiktok.com" ||
      h === "m.tiktok.com" ||
      h === "vm.tiktok.com" ||
      h === "vt.tiktok.com"
    ) {
      return { id: "tiktok", label: "TikTok" };
    }
    return null;
  } catch {
    return null;
  }
}

function updateLinkStatus() {
  const val = (els.urlInput?.value || "").trim();
  if (!val) {
    if (els.sourcePill) els.sourcePill.dataset.source = "";
    if (els.sourceText) els.sourceText.textContent = "Нет ссылки";
    if (els.leadUse) els.leadUse.setAttribute("href", "#i-link");
    els.linkHintWrap?.classList.add("is-off");
    return;
  }

  const plat = detectPlatform(val);
  if (plat) {
    if (els.sourcePill) els.sourcePill.dataset.source = plat.id;
    if (els.sourceText) els.sourceText.textContent = plat.label;
    if (els.leadUse) els.leadUse.setAttribute("href", "#i-tiktok");
    if (els.hintUse) els.hintUse.setAttribute("href", "#i-check");
    if (els.linkHint) els.linkHint.dataset.state = "ok";
    if (els.hintText) els.hintText.textContent = `Ссылка ${plat.label}`;
    els.linkHintWrap?.classList.remove("is-off");
  } else {
    if (els.sourcePill) els.sourcePill.dataset.source = "invalid";
    if (els.sourceText) els.sourceText.textContent = "Неверная";
    if (els.leadUse) els.leadUse.setAttribute("href", "#i-link");
    if (els.hintUse) els.hintUse.setAttribute("href", "#i-alert");
    if (els.linkHint) els.linkHint.dataset.state = "err";
    if (els.hintText) els.hintText.textContent = "Только ссылки TikTok";
    els.linkHintWrap?.classList.remove("is-off");
  }
}

function setFormat(fmt) {
  if (state.isRunning) return;
  state.format = fmt === "mp3" ? "mp3" : "mp4";
  if (els.formatSelect) els.formatSelect.value = state.format;
  if (els.modeSwitch) els.modeSwitch.dataset.v = state.format;

  document.querySelectorAll("#modeSwitch .mode-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.format === state.format);
  });

  els.qualityBlock?.classList.toggle("is-off", state.format === "mp3");
  if (els.downloadBtnLabel) {
    els.downloadBtnLabel.textContent = state.format === "mp3" ? "Скачать MP3" : "Скачать";
  }
}

function setQuality(q) {
  if (state.isRunning) return;
  const allowed = ["best", "1080", "720", "480"];
  state.quality = allowed.includes(String(q)) ? String(q) : "best";
  if (els.qualitySelect) els.qualitySelect.value = state.quality;

  document.querySelectorAll("#qualityGrid .quality-chip").forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.quality === state.quality);
  });

  if (els.qualityHint) {
    els.qualityHint.textContent =
      state.quality === "best" ? "Автовыбор лучшего" : `До ${state.quality}p`;
  }
}

function stopSmoothProgress() {
  if (state.smoothTimer) {
    clearInterval(state.smoothTimer);
    state.smoothTimer = null;
  }
}

function resolveStageMeta(pct, stateName, customStatus, customDetail) {
  if (stateName === "done") {
    return {
      status: customStatus || "Загрузка успешна",
      detail: customDetail || "Файл отправлен",
      stageIdx: 3
    };
  }
  if (stateName === "error") {
    return {
      status: customStatus || "Ошибка загрузки",
      detail: customDetail || "Проверь ссылку и попробуй снова",
      stageIdx: 0
    };
  }
  if (stateName === "idle") {
    return {
      status: customStatus || "Готов к скачиванию",
      detail: customDetail || "Ожидание ссылки TikTok",
      stageIdx: 0
    };
  }

  let matched = GS_CFG.DOWNLOAD_STEPS[GS_CFG.DOWNLOAD_STEPS.length - 1];
  let stageIdx = 2;
  for (let i = 0; i < GS_CFG.DOWNLOAD_STEPS.length; i++) {
    if (pct <= GS_CFG.DOWNLOAD_STEPS[i].until) {
      matched = GS_CFG.DOWNLOAD_STEPS[i];
      stageIdx = Math.min(2, i);
      break;
    }
  }
  return {
    status: customStatus || matched.status,
    detail: customDetail || matched.detail,
    stageIdx
  };
}

function applyVisualProgress(pct, stateName, customStatus, customDetail) {
  const safePct = Math.max(0, Math.min(100, Math.round(pct)));
  state.visualPct = safePct;

  if (els.progressCard) {
    els.progressCard.dataset.state = stateName;
    els.progressCard.style.setProperty("--p", String(safePct));
  }

  const meta = resolveStageMeta(safePct, stateName, customStatus, customDetail);
  if (els.statusText) els.statusText.textContent = meta.status;
  if (els.detailStepText) els.detailStepText.textContent = meta.detail;
  if (els.progressPercent) els.progressPercent.textContent = `${safePct}%`;
  if (els.orbText) els.orbText.textContent = `${safePct}%`;
  if (els.barBig) els.barBig.textContent = `${safePct}%`;
  if (els.progressBar) els.progressBar.style.width = `${safePct}%`;

  syncEqualizerLoop(stateName === "running", stateName === "done");

  const stageItems = els.stages ? Array.from(els.stages.querySelectorAll(".stage")) : [];
  stageItems.forEach((li, idx) => {
    li.classList.toggle("done", stateName === "done" ? true : idx < meta.stageIdx);
    li.classList.toggle("active", stateName !== "done" && stateName !== "idle" && idx === meta.stageIdx);
  });
}

function setProgressUI(pct, statusLabel, stateName = "running", detailLabel = "") {
  const safeTarget = Math.max(0, Math.min(100, Number(pct) || 0));
  state.targetPct = safeTarget;

  if (stateName !== "running") {
    stopSmoothProgress();
    applyVisualProgress(safeTarget, stateName, statusLabel, detailLabel);
    return;
  }

  applyVisualProgress(Math.max(state.visualPct, Math.min(safeTarget, 8)), "running", statusLabel, detailLabel);

  if (state.smoothTimer) return;
  state.smoothTimer = setInterval(() => {
    if (!state.isRunning) {
      stopSmoothProgress();
      return;
    }
    const ceiling = Math.min(94, Math.max(state.targetPct, state.visualPct + 2));
    if (state.visualPct < ceiling) {
      const step = ceiling - state.visualPct > 12 ? 3 : 1;
      applyVisualProgress(Math.min(ceiling, state.visualPct + step), "running", statusLabel, detailLabel);
    }
  }, 110);
}

function burstConfetti() {
  if (!state.settings.confetti || !state.settings.anim || !els.confettiCanvas) return;
  const ctx = els.confettiCanvas.getContext("2d");
  if (!ctx) return;

  els.confettiCanvas.width = window.innerWidth;
  els.confettiCanvas.height = window.innerHeight;
  const colors = ["#a855f7", "#38bdf8", "#f472b6", "#34d399", "#fbbf24"];
  const pieces = Array.from({ length: 50 }, () => ({
    x: els.confettiCanvas.width * 0.5 + (Math.random() - 0.5) * 140,
    y: els.confettiCanvas.height * 0.45,
    vx: (Math.random() - 0.5) * 9,
    vy: -Math.random() * 8 - 3,
    size: Math.random() * 7 + 4,
    color: colors[Math.floor(Math.random() * colors.length)],
    rot: Math.random() * Math.PI * 2,
    vr: (Math.random() - 0.5) * 0.25
  }));

  let frame = 0;
  function tick() {
    frame++;
    ctx.clearRect(0, 0, els.confettiCanvas.width, els.confettiCanvas.height);
    pieces.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.28;
      p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
      ctx.restore();
    });
    if (frame < 70) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, els.confettiCanvas.width, els.confettiCanvas.height);
  }
  requestAnimationFrame(tick);
}

function stopPolling() {
  if (state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
  state.pollErrors = 0;
}

function setRunning(running) {
  state.isRunning = Boolean(running);
  if (els.downloadBtn) {
    els.downloadBtn.disabled = state.isRunning;
    els.downloadBtn.classList.toggle("loading", state.isRunning);
  }
  if (els.urlInput) els.urlInput.disabled = state.isRunning;
  if (els.pasteBtn) els.pasteBtn.disabled = state.isRunning;
  if (els.clearLinkBtn) els.clearLinkBtn.disabled = state.isRunning;
  if (!state.isRunning) {
    stopSmoothProgress();
    stopEqualizerLoop();
  }
}

async function triggerFileDownload(jobId, fileName) {
  const dlUrl = `${GS_CFG.API_BASE}/download/${encodeURIComponent(jobId)}`;
  const fallbackName = fileName || `GoatSaver_${Math.floor(10000000 + Math.random() * 90000000)}.mp4`;
  try {
    const resp = await fetch(dlUrl);
    if (!resp.ok) throw new Error("download failed");
    const blob = await resp.blob();
    if (!blob || blob.size === 0) throw new Error("empty blob");
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = fallbackName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
  } catch {
    const iframe = document.createElement("iframe");
    iframe.style.display = "none";
    iframe.src = dlUrl;
    document.body.appendChild(iframe);
    setTimeout(() => iframe.remove(), 8000);
  }
}

function addHistoryRecord(item) {
  state.history.unshift({
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: item.title || item.url,
    url: item.url,
    platform: "TikTok",
    format: item.format,
    quality: item.quality,
    jobId: item.jobId,
    createdAt: Date.now()
  });
  saveHistory();
  renderHistory();
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, "&#39;");
}

function renderHistory() {
  const total = state.history.length;
  const mp4Count = state.history.filter((x) => x.format === "mp4").length;
  const mp3Count = state.history.filter((x) => x.format === "mp3").length;

  if (els.statTotal) els.statTotal.textContent = String(total);
  if (els.statMp4) els.statMp4.textContent = String(mp4Count);
  if (els.statMp3) els.statMp3.textContent = String(mp3Count);
  if (els.historyBadge) {
    els.historyBadge.textContent = String(total);
    els.historyBadge.classList.toggle("has-items", total > 0);
  }

  if (!els.historyList) return;
  const q = state.historyQuery.trim().toLowerCase();
  const filtered = state.history.filter((item) => {
    const byPlatform = state.historyFilter === "all" || item.platform === state.historyFilter;
    const byQuery = !q || (item.title || "").toLowerCase().includes(q);
    return byPlatform && byQuery;
  });

  if (filtered.length === 0) {
    els.historyList.innerHTML = `<li class="history-empty">История пока пуста</li>`;
    return;
  }

  els.historyList.innerHTML = filtered
    .map(
      (item) => `
      <li class="history-item flex items-center justify-between gap-2 surface r-md" data-id="${escapeAttr(item.id)}">
        <div class="flex col gap-1 min-w-0">
          <strong class="text-md truncate">${escapeHtml(item.title)}</strong>
          <span class="text-xs text-muted">TikTok • ${item.format.toUpperCase()}${
        item.format === "mp4" ? ` (${escapeHtml(item.quality)})` : ""
      }</span>
        </div>
        <div class="flex gap-1 shrink-0">
          <button type="button" class="mini-btn surface-2 r-sm text-xs font-bold pointer" data-action="reuse" data-url="${escapeAttr(item.url)}">Повтор</button>
          <button type="button" class="mini-btn danger r-sm text-xs font-bold pointer" data-action="delete" data-id="${escapeAttr(item.id)}">Удалить</button>
        </div>
      </li>`
    )
    .join("");
}

function pollJob(jobId, meta) {
  stopPolling();

  state.pollTimer = setInterval(async () => {
    try {
      const resp = await fetchWithTimeout(`${GS_CFG.API_BASE}/status/${encodeURIComponent(jobId)}`);
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        throw new Error(data.error || "Ошибка загрузки");
      }

      state.pollErrors = 0;
      const job = data.job || {};
      const pct = Number(job.progress || 0);
      const isDone = job.status === "completed";

      if (isDone) {
        stopPolling();
        setRunning(false);
        setProgressUI(100, "Загрузка успешна", "done", "Файл готов");
        haptic([20, 40, 25]);
        burstConfetti();
        showToast("Загрузка успешна", "ok");

        const finalName =
          job.fileName ||
          job.title ||
          `GoatSaver_${Math.floor(10000000 + Math.random() * 90000000)}.${meta.format}`;

        addHistoryRecord({
          title: finalName,
          url: meta.url,
          platform: "TikTok",
          format: meta.format,
          quality: meta.quality,
          jobId
        });

        triggerFileDownload(jobId, finalName);
      } else if (job.status === "failed") {
        stopPolling();
        setRunning(false);
        setProgressUI(0, "Ошибка загрузки", "error", "Проверь ссылку TikTok и попробуй снова");
        showToast("Ошибка загрузки", "err");
      } else {
        const guidedPct = Math.max(state.targetPct, Math.min(92, pct > 0 ? pct : state.targetPct + 10));
        setProgressUI(guidedPct, "", "running", "");
      }
    } catch {
      state.pollErrors += 1;
      if (state.pollErrors >= GS_CFG.MAX_POLL_ERRORS) {
        stopPolling();
        setRunning(false);
        setProgressUI(0, "Ошибка загрузки", "error", "Связь прервалась, попробуй ещё раз");
        showToast("Ошибка загрузки", "err");
      }
    }
  }, GS_CFG.POLL_MS);
}

async function startDownload() {
  if (state.isRunning) return;
  const rawUrl = (els.urlInput?.value || "").trim();
  if (!rawUrl) {
    showToast("Вставь ссылку на TikTok", "err");
    els.urlInput?.focus();
    return;
  }

  const plat = detectPlatform(rawUrl);
  if (!plat) {
    showToast("Только ссылки TikTok", "err");
    return;
  }

  state.visualPct = 0;
  setRunning(true);
  setProgressUI(20, "Связь...", "running", "Подключение к узлу загрузки");
  haptic(15);

  const endpoint = state.format === "mp3" ? "/prepare/mp3" : "/prepare/mp4";
  try {
    const resp = await fetchWithTimeout(`${GS_CFG.API_BASE}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: rawUrl,
        formatId: state.format === "mp4" ? state.quality : null
      })
    });
    const payload = await resp.json();
    if (!resp.ok || !payload.success || !payload.jobId) {
      throw new Error(payload.error || "Ошибка загрузки");
    }

    setProgressUI(45, "Поток...", "running", "Получение медиапотока TikTok");
    pollJob(payload.jobId, {
      url: rawUrl,
      platformLabel: "TikTok",
      format: state.format,
      quality: state.quality
    });
  } catch {
    setRunning(false);
    setProgressUI(0, "Ошибка загрузки", "error", "Не удалось запустить скачивание");
    showToast("Ошибка загрузки", "err");
  }
}

function switchTab(tabName) {
  const valid = ["download", "history", "settings"];
  const next = valid.includes(tabName) ? tabName : "download";
  state.activeTab = next;

  document.querySelectorAll(".screen").forEach((sec) => {
    sec.classList.toggle("active", sec.id === `tab-${next}`);
  });

  const navItems = Array.from(document.querySelectorAll("#bottomNav .nav-item"));
  const idx = navItems.findIndex((btn) => btn.dataset.tab === next);
  navItems.forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === next));
  if (els.bottomNav && idx >= 0) {
    els.bottomNav.style.setProperty("--tab-i", String(idx));
  }

  els.actionDock?.classList.toggle("is-hidden", next !== "download");

  if (els.screenTitle) {
    if (next === "download") els.screenTitle.textContent = "GoatSaver";
    if (next === "history") els.screenTitle.textContent = "История";
    if (next === "settings") els.screenTitle.textContent = "Настройки";
  }
}

function applySettings() {
  const s = state.settings;
  const root = document.documentElement;
  let resolvedMode = s.mode;
  if (resolvedMode === "auto") {
    resolvedMode = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  root.dataset.mode = resolvedMode;
  root.dataset.accent = s.accent || "violet";
  root.dataset.glass = s.glass ? "on" : "off";
  root.dataset.anim = s.anim ? "on" : "off";
  root.dataset.bgLive = s.bgLive ? "on" : "off";
  root.dataset.particles = s.particles ? "on" : "off";

  if (els.progressCard) {
    els.progressCard.dataset.loader = s.loader || "orb";
  }

  document.querySelectorAll("#modeTiles .tile").forEach((tile) => {
    tile.classList.toggle("active", tile.dataset.setMode === s.mode);
  });
  document.querySelectorAll("#accentSwatches .swatch").forEach((sw) => {
    sw.classList.toggle("active", sw.dataset.accent === s.accent);
  });
  document.querySelectorAll("#loaderOpts .ld-opt").forEach((opt) => {
    opt.classList.toggle("active", opt.dataset.loader === s.loader);
  });
  document.querySelectorAll('.set-row .switch[data-key]').forEach((sw) => {
    const key = sw.dataset.key;
    const on = Boolean(s[key]);
    sw.setAttribute("aria-checked", on ? "true" : "false");
    sw.classList.toggle("on", on);
  });

  syncParticlesLoop();
  syncEqualizerLoop(state.isRunning, els.progressCard?.dataset.state === "done");
  saveSettings();
}

function runSplashSequence() {
  const steps = GS_CFG.SPLASH_STEPS;
  const stepInterval = Math.max(300, Math.floor(GS_CFG.SPLASH_MIN_MS / steps.length));
  let idx = 0;

  function applySplashStep(item) {
    if (els.splashBar) els.splashBar.style.width = `${item.pct}%`;
    if (els.splashPct) els.splashPct.textContent = `${item.pct}%`;
    if (els.splashStatus) els.splashStatus.textContent = item.status;
    if (els.splashStep) els.splashStep.textContent = item.step;
  }

  applySplashStep(steps[0]);

  const timer = setInterval(() => {
    idx += 1;
    if (idx < steps.length) {
      applySplashStep(steps[idx]);
    } else {
      clearInterval(timer);
      if (els.splashScreen) {
        els.splashScreen.classList.add("done");
        setTimeout(() => {
          if (els.splashScreen) els.splashScreen.style.display = "none";
        }, 320);
      }
    }
  }, stepInterval);
}

function bindEvents() {
  els.pasteBtn?.addEventListener("click", async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (!txt || !txt.trim()) {
        showToast("Буфер обмена пуст", "err");
        return;
      }
      if (els.urlInput) {
        els.urlInput.value = txt.trim();
        updateLinkStatus();
        haptic(10);
      }
    } catch {
      showToast("Вставь ссылку вручную в поле", "info");
      els.urlInput?.focus();
    }
  });

  els.clearLinkBtn?.addEventListener("click", () => {
    if (els.urlInput) els.urlInput.value = "";
    updateLinkStatus();
    setProgressUI(0, "Готов к скачиванию", "idle", "Ожидание ссылки TikTok");
    haptic(8);
  });

  els.urlInput?.addEventListener("input", updateLinkStatus);
  els.urlInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      startDownload();
    }
  });

  document.querySelectorAll("#modeSwitch .mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      setFormat(btn.dataset.format);
      haptic(10);
    });
  });

  document.querySelectorAll("#qualityGrid .quality-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      setQuality(chip.dataset.quality);
      haptic(10);
    });
  });

  els.downloadBtn?.addEventListener("click", startDownload);

  els.appLogo?.addEventListener("click", () => {
    switchTab("download");
    haptic(8);
  });

  els.themeBtn?.addEventListener("click", () => {
    state.settings.mode = state.settings.mode === "light" ? "dark" : "light";
    applySettings();
    haptic(10);
  });

  document.querySelectorAll("#bottomNav .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchTab(btn.dataset.tab);
      haptic(10);
    });
  });

  els.historySearch?.addEventListener("input", (e) => {
    state.historyQuery = e.target.value || "";
    renderHistory();
  });

  document.querySelectorAll("#filterRow .filter-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.historyFilter = chip.dataset.filter || "all";
      document.querySelectorAll("#filterRow .filter-chip").forEach((c) => {
        c.classList.toggle("active", c === chip);
      });
      renderHistory();
    });
  });

  els.historyList?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "reuse" && btn.dataset.url) {
      if (els.urlInput) {
        els.urlInput.value = btn.dataset.url;
        updateLinkStatus();
      }
      switchTab("download");
      showToast("Ссылка подставлена", "info");
    } else if (action === "delete" && btn.dataset.id) {
      state.history = state.history.filter((item) => item.id !== btn.dataset.id);
      saveHistory();
      renderHistory();
    }
  });

  const wipeHistory = () => {
    state.history = [];
    saveHistory();
    renderHistory();
    showToast("История очищена", "info");
  };
  els.clearHistoryBtn?.addEventListener("click", wipeHistory);
  els.settingsClearHistory?.addEventListener("click", wipeHistory);

  document.querySelectorAll("#modeTiles .tile").forEach((tile) => {
    tile.addEventListener("click", () => {
      state.settings.mode = tile.dataset.setMode || "dark";
      applySettings();
      haptic(10);
    });
  });

  document.querySelectorAll("#accentSwatches .swatch").forEach((sw) => {
    sw.addEventListener("click", () => {
      state.settings.accent = sw.dataset.accent || "violet";
      applySettings();
      haptic(10);
    });
  });

  document.querySelectorAll("#loaderOpts .ld-opt").forEach((opt) => {
    opt.addEventListener("click", () => {
      state.settings.loader = opt.dataset.loader || "orb";
      applySettings();
      haptic(10);
    });
  });

  document.querySelectorAll('.set-row .switch[data-key]').forEach((sw) => {
    sw.addEventListener("click", () => {
      const key = sw.dataset.key;
      state.settings[key] = !state.settings[key];
      applySettings();
      haptic(10);
    });
  });

  els.resetSettingsBtn?.addEventListener("click", () => {
    state.settings = { ...DEFAULT_SETTINGS };
    applySettings();
    showToast("Настройки сброшены", "info");
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initParticles();
  buildEqualizer();
  applySettings();
  setFormat("mp4");
  setQuality("best");
  setProgressUI(0, "Готов к скачиванию", "idle", "Ожидание ссылки TikTok");
  updateLinkStatus();
  renderHistory();
  switchTab("download");
  bindEvents();
  runSplashSequence();
});
