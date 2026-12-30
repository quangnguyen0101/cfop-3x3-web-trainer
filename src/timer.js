// cstimer-style 3x3 timer: random scramble, Space/touch controls,
// optional 15s WCA inspection, localStorage history, stats and JSON import/export.
import { t, getLang } from './i18n.js?v=10';
import { CubeState } from './cube.js?v=10';
import { isWakeLockSupported, setWakeLock } from './wakelock.js?v=10';

const HISTORY_KEY = 'cfop-web-timer-history-v1';
const SETTINGS_KEY = 'cfop-web-timer-settings-v1';
const HOLD_MS = 300;
const KEY_BOUNCE_MS = 150;
const INSPECT_LIMIT_MS = 15000;
const INSPECT_DNF_MS = 17000;
const SCRAMBLE_LENGTH = 20;
const PENALTIES = ['none', '+2', 'dnf'];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function makeId() {
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function randomInt(n) {
  try {
    if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
      const arr = new Uint32Array(1);
      globalThis.crypto.getRandomValues(arr);
      return arr[0] % n;
    }
  } catch {}
  return Math.floor(Math.random() * n);
}

const SCRAMBLE_FACES = ['U', 'D', 'L', 'R', 'F', 'B'];
const SCRAMBLE_AXIS = { U: 0, D: 0, L: 1, R: 1, F: 2, B: 2 };
const SCRAMBLE_MODS = ['', "'", '2'];

export function generateScramble(length = SCRAMBLE_LENGTH) {
  const moves = [];
  let lastAxis = -1;
  while (moves.length < length) {
    const face = SCRAMBLE_FACES[randomInt(SCRAMBLE_FACES.length)];
    const axis = SCRAMBLE_AXIS[face];
    if (axis === lastAxis) continue;
    const mod = SCRAMBLE_MODS[randomInt(SCRAMBLE_MODS.length)];
    moves.push(face + mod);
    lastAxis = axis;
  }
  return moves.join(' ');
}

// Coordinates for reading each face in a standard unfolded cube net:
//         U
//     L   F   R   B
//         D
const FACE_VIEW = {
  U: { normal: [0, 1, 0], at: (r, c) => [c - 1, 1, r - 1] },
  D: { normal: [0, -1, 0], at: (r, c) => [c - 1, -1, 1 - r] },
  F: { normal: [0, 0, 1], at: (r, c) => [c - 1, 1 - r, 1] },
  B: { normal: [0, 0, -1], at: (r, c) => [1 - c, 1 - r, -1] },
  L: { normal: [-1, 0, 0], at: (r, c) => [-1, 1 - r, c - 1] },
  R: { normal: [1, 0, 0], at: (r, c) => [1, 1 - r, 1 - c] },
};

export function scrambleFaceColors(scramble) {
  const st = new CubeState();
  try {
    st.applyAlg(scramble || '');
  } catch {
    return null;
  }
  const faces = {};
  for (const [face, spec] of Object.entries(FACE_VIEW)) {
    const cells = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        cells.push(st.colorAt(spec.at(r, c), spec.normal) || 'D');
      }
    }
    faces[face] = cells;
  }
  return faces;
}

export function formatTime(ms) {
  const totalCs = Math.max(0, Math.floor((Number(ms) || 0) / 10));
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  const csStr = String(cs).padStart(2, '0');
  if (min > 0) return `${min}:${String(sec).padStart(2, '0')}.${csStr}`;
  return `${sec}.${csStr}`;
}

export function effectiveMs(solve) {
  if (!solve || solve.penalty === 'dnf') return Infinity;
  return Math.max(0, Number(solve.ms) || 0) + (solve.penalty === '+2' ? 2000 : 0);
}

export function formatSolveResult(solve) {
  if (!solve) return formatTime(0);
  if (solve.penalty === 'dnf') return 'DNF';
  return formatTime(effectiveMs(solve));
}

function averageOfLast(list, n) {
  if (list.length < n) return null;
  const recent = list.slice(-n);
  const values = recent.map(effectiveMs).sort((a, b) => a - b);
  const trimmed = values.slice(1, n - 1);
  if (trimmed.some((v) => !Number.isFinite(v))) return 'dnf';
  const sum = trimmed.reduce((a, b) => a + b, 0);
  return sum / trimmed.length;
}

export function computeStats(list) {
  const valid = list.filter((s) => s.penalty !== 'dnf');
  const best = valid.length ? Math.min(...valid.map(effectiveMs)) : null;
  const mean = valid.length ? valid.reduce((acc, s) => acc + effectiveMs(s), 0) / valid.length : null;
  return {
    best,
    mean,
    ao5: averageOfLast(list, 5),
    ao12: averageOfLast(list, 12),
  };
}

export function sanitizeSolves(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const ms = Number(raw.ms);
    if (!Number.isFinite(ms) || ms < 0 || ms > 86_400_000) continue;
    const penalty = PENALTIES.includes(raw.penalty) ? raw.penalty : 'none';
    const scramble = typeof raw.scramble === 'string' ? raw.scramble.slice(0, 300) : '';
    const ts = Number(raw.timestamp);
    const timestamp = Number.isFinite(ts) && ts > 0 ? ts : Date.now();
    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.slice(0, 80) : makeId();
    out.push({ id, ms: Math.round(ms), penalty, scramble, timestamp });
  }
  return out;
}

function loadSolves() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return sanitizeSolves(raw);
  } catch {
    return [];
  }
}

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {};
    return { inspection: !!raw.inspection, keepAwake: raw.keepAwake !== false };
  } catch {
    return { inspection: false, keepAwake: true };
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      inspection: !!settings.inspection,
      keepAwake: settings.keepAwake !== false,
    }));
  } catch {}
}

function isTypingTarget(target) {
  if (!target || !(target instanceof Element)) return false;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (target.getAttribute('type') || 'text').toLowerCase();
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file'].includes(type);
  }
  return target.isContentEditable;
}

function pluralKey(oneKey, manyKey, n) {
  return n === 1 ? oneKey : manyKey;
}

export class TimerView {
  constructor(root) {
    this.root = root;
    this.solves = loadSolves();
    this.settings = loadSettings();
    this.wakeSupported = isWakeLockSupported();
    this.currentScramble = generateScramble();
    this.phase = 'idle'; // idle | inspect | hold | ready | running
    this.holdTimer = null;
    this.holdSource = null;
    this.swallowRelease = null;
    this.activePointerId = null;
    this.inspectStart = 0;
    this.runStart = 0;
    this.keyIgnoreUntil = 0;
    this.pendingPenalty = 'none';
    this.idleResult = null;
    this.tickTimer = 0;
    this.active = false;
    this.clearArmed = false;
    this.clearTimer = null;
    this.notice = '';
    this.noticeTimer = null;
    this.copyState = 'idle';
    this.copyTimer = null;
    this.els = {};
    this.renderShell();
    this.bindEvents();
  }

  renderShell() {
    this.root.innerHTML = `
      <div class="timer-head">
        <div>
          <div class="eyebrow" style="color:var(--ok)">${esc(t('timer.eyebrow'))}</div>
          <h1>${esc(t('timer.title'))}</h1>
          <p>${esc(t('timer.desc'))}</p>
        </div>
      </div>
      <div class="timer-grid">
        <div class="timer-main">
          <div class="timer-card">
            <div class="scramble-head">
              <div class="scramble-label">${esc(t('timer.scrambleLabel'))} <span>${esc(t('timer.scrambleSub'))}</span></div>
              <div class="scramble-actions">
                <button class="btn btn-soft btn-small" id="btnNewScramble" data-action="new-scramble" type="button">${esc(t('timer.newScramble'))}</button>
                <button class="btn btn-soft btn-small" id="btnCopyScramble" data-action="copy-scramble" type="button">${esc(t('timer.copy'))}</button>
              </div>
            </div>
            <div class="timer-scramble" id="timerScramble">${esc(this.currentScramble)}</div>
            <div class="timer-stage phase-idle" id="timerStage" role="button" tabindex="0" aria-describedby="timerHint">
              <div class="timer-display" id="timerDisplay">0.00</div>
              <div class="timer-hint" id="timerHint"></div>
            </div>
            <div class="timer-options">
              <div class="timer-toggles">
                <label class="timer-check">
                  <input type="checkbox" id="inspectToggle" ${this.settings.inspection ? 'checked' : ''} />
                  <span>${esc(t('timer.inspection'))}</span>
                </label>
                <label class="timer-check ${this.wakeSupported ? '' : 'is-disabled'}" title="${esc(this.wakeSupported ? t('timer.keepAwakeTitle') : t('timer.keepAwakeUnsupported'))}">
                  <input type="checkbox" id="wakeToggle" ${this.wakeSupported && this.settings.keepAwake ? 'checked' : ''} ${this.wakeSupported ? '' : 'disabled'} />
                  <span>${esc(t('timer.keepAwake'))}</span>
                </label>
              </div>
              <button class="btn btn-ghost btn-small" id="btnTimerReset" data-action="reset-timer" type="button">${esc(t('timer.reset'))}</button>
            </div>
          </div>
          <div class="timer-stats" id="timerStats"></div>
          <div class="cube-net-card">
            <div class="cube-net-head">
              <h2>${esc(t('timer.netTitle'))}</h2>
              <span class="cube-net-sub">${esc(t('timer.netHint'))}</span>
            </div>
            <div class="cube-net-body">
              <div class="cube-net" id="timerNet" role="img"></div>
              <div class="net-legend">
                ${['U', 'D', 'F', 'B', 'R', 'L'].map((f) => `<span class="legend-item"><i class="legend-swatch c-${f}"></i><b>${f}</b><span>${esc(t(`color.${f}`))}</span></span>`).join('')}
              </div>
            </div>
          </div>
        </div>
        <div class="timer-history-card">
          <div class="history-head">
            <h2>${esc(t('timer.history'))}</h2>
            <span class="history-count" id="timerHistoryCount"></span>
          </div>
          <div class="history-actions">
            <button class="btn btn-soft btn-small" id="btnExportHistory" data-action="export-history" type="button">${esc(t('timer.export'))}</button>
            <button class="btn btn-soft btn-small" id="btnImportHistory" data-action="import-history" type="button">${esc(t('timer.import'))}</button>
            <button class="btn btn-ghost btn-small btn-danger-ghost" id="btnClearHistory" data-action="clear-history" type="button"></button>
            <input type="file" id="timerImportInput" accept=".json,application/json" hidden />
          </div>
          <div class="timer-notice" id="timerNotice" role="status" aria-live="polite"></div>
          <div class="history-list" id="timerHistoryList"></div>
        </div>
      </div>`;
    const q = (sel) => this.root.querySelector(sel);
    this.els = {
      stage: q('#timerStage'),
      display: q('#timerDisplay'),
      hint: q('#timerHint'),
      scramble: q('#timerScramble'),
      btnNew: q('#btnNewScramble'),
      btnCopy: q('#btnCopyScramble'),
      inspectToggle: q('#inspectToggle'),
      btnReset: q('#btnTimerReset'),
      stats: q('#timerStats'),
      net: q('#timerNet'),
      historyList: q('#timerHistoryList'),
      historyCount: q('#timerHistoryCount'),
      clearBtn: q('#btnClearHistory'),
      notice: q('#timerNotice'),
      importInput: q('#timerImportInput'),
    };
    this.updateScrambleUI();
    this.updateStatsUI();
    this.renderHistory();
    this.updateNoticeUI();
    this.updatePhaseUI();
  }

  bindEvents() {
    this.root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      this.handleAction(btn.dataset.action, btn.dataset.id);
    });

    this.root.addEventListener('change', (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.id === 'inspectToggle') {
        this.settings.inspection = !!target.checked;
        saveSettings(this.settings);
        if (this.phase !== 'idle') this.cancelCurrent();
        else this.updatePhaseUI();
      } else if (target.id === 'wakeToggle') {
        this.settings.keepAwake = !!target.checked;
        saveSettings(this.settings);
        this.syncWakeLock();
      } else if (target.id === 'timerImportInput') {
        const file = target.files && target.files[0];
        target.value = '';
        this.importFile(file);
      }
    });

    this.root.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      const stage = e.target.closest && e.target.closest('#timerStage');
      if (!stage) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try { stage.setPointerCapture(e.pointerId); } catch {}
      this.primaryDown('pointer', e.pointerId);
    });

    window.addEventListener('pointerup', (e) => {
      if (!this.active) return;
      this.primaryUp('pointer', e.pointerId);
    });
    window.addEventListener('pointercancel', (e) => {
      if (!this.active) return;
      if (this.swallowRelease && this.swallowRelease.source === 'pointer' && this.swallowRelease.pointerId === e.pointerId) {
        this.swallowRelease = null;
        return;
      }
      if (this.holdSource && this.holdSource.source === 'pointer' && this.holdSource.pointerId === e.pointerId) {
        this.cancelHold();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (isTypingTarget(e.target)) return;
      if (e.key === 'Escape' || e.code === 'Escape') {
        if (this.phase !== 'idle' && this.phase !== 'running') {
          e.preventDefault();
          this.cancelCurrent();
        }
        return;
      }
      if (e.code !== 'Space' && e.key !== ' ') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if (e.repeat) return;
      this.primaryDown('key', null);
    });

    window.addEventListener('keyup', (e) => {
      if (!this.active) return;
      if (isTypingTarget(e.target)) return;
      if (e.code !== 'Space' && e.key !== ' ') return;
      e.preventDefault();
      this.primaryUp('key', null);
    });

    window.addEventListener('blur', () => {
      if (!this.active) return;
      this.swallowRelease = null;
      if (this.phase === 'hold' || this.phase === 'ready') this.cancelHold();
    });
  }

  enter() {
    this.active = true;
    this.updatePhaseUI();
    this.syncWakeLock();
  }

  leave() {
    this.active = false;
    this.syncWakeLock();
    if (this.phase === 'running') {
      this.stopRunning();
    } else {
      this.stopTicker();
      this.clearHoldTimer();
      this.phase = 'idle';
      this.holdSource = null;
      this.swallowRelease = null;
      this.activePointerId = null;
      this.inspectStart = 0;
      this.runStart = 0;
      this.pendingPenalty = 'none';
      this.updatePhaseUI();
    }
  }

  refreshLanguage() {
    this.clearNotice();
    this.renderShell();
    if (this.phase === 'running' || this.phase === 'inspect') this.startTicker();
  }

  syncWakeLock() {
    if (!this.wakeSupported) return;
    const shouldHold = !!(this.active && this.settings.keepAwake);
    setWakeLock(shouldHold);
  }

  // ---------- state helpers ----------
  clearHoldTimer() {
    if (this.holdTimer) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
  }

  clearNotice() {
    if (this.noticeTimer) {
      clearTimeout(this.noticeTimer);
      this.noticeTimer = null;
    }
    this.notice = '';
    this.updateNoticeUI();
  }

  setNotice(text) {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.notice = text || '';
    this.updateNoticeUI();
    if (text) {
      this.noticeTimer = setTimeout(() => {
        this.notice = '';
        this.noticeTimer = null;
        this.updateNoticeUI();
      }, 4000);
    }
  }

  updateNoticeUI() {
    if (!this.els.notice) return;
    this.els.notice.textContent = this.notice;
    this.els.notice.classList.toggle('show', !!this.notice);
  }

  hintText() {
    switch (this.phase) {
      case 'inspect': return t('timer.hintInspect');
      case 'hold': return t('timer.hintHold');
      case 'ready': return t('timer.hintReady');
      case 'running': return t('timer.hintRunning');
      default: return this.settings.inspection ? t('timer.hintIdleInspect') : t('timer.hintIdle');
    }
  }

  updatePhaseUI() {
    const focus = !!(this.active && this.phase === 'running');
    this.root.classList.toggle('focus-mode', focus);
    if (typeof document !== 'undefined') document.body.classList.toggle('timer-focus', focus);
    if (!this.els.stage) return;
    this.els.stage.className = `timer-stage phase-${this.phase}`;
    this.els.stage.dataset.phase = this.phase;
    if (this.els.hint) this.els.hint.textContent = this.hintText();
    if (this.els.btnNew) this.els.btnNew.disabled = this.phase !== 'idle';
    this.updateDisplay();
  }

  updateDisplay() {
    if (!this.els.display) return;
    let text = '0.00';
    if (this.phase === 'inspect') {
      const elapsed = performance.now() - this.inspectStart;
      if (elapsed > INSPECT_DNF_MS) text = 'DNF';
      else if (elapsed > INSPECT_LIMIT_MS) text = '+2';
      else text = String(Math.max(0, Math.ceil((INSPECT_LIMIT_MS - elapsed) / 1000)));
    } else if (this.phase === 'running') {
      text = formatTime(performance.now() - this.runStart);
    } else if (this.phase === 'idle' && this.idleResult) {
      text = formatSolveResult(this.idleResult);
    }
    this.els.display.textContent = text;
    this.els.display.classList.toggle('is-dnf', text === 'DNF');
    this.els.display.classList.toggle('is-penalty', text === '+2' && this.phase === 'inspect');
  }

  startTicker() {
    if (this.tickTimer) return;
    this.updateDisplay();
    this.tickTimer = setInterval(() => {
      if (this.phase !== 'running' && this.phase !== 'inspect') return;
      this.updateDisplay();
    }, 16);
  }

  stopTicker() {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = 0;
    }
  }

  // ---------- timer state machine ----------
  primaryDown(source, pointerId) {
    const pid = pointerId ?? null;
    this.syncWakeLock();
    // Ignore bounce keydowns right after releasing Space (HE / rapid-trigger keyboards).
    if (source === 'key' && performance.now() < this.keyIgnoreUntil) return;
    if (this.phase === 'idle') {
      if (this.settings.inspection) {
        this.startInspection(source, pid);
      } else {
        this.activePointerId = pid;
        this.beginHold(source, pid);
      }
      return;
    }
    if (this.phase === 'inspect') {
      this.activePointerId = pid;
      this.beginHold(source, pid);
      return;
    }
    if (this.phase === 'running') {
      if (source === 'key') this.keyIgnoreUntil = performance.now() + KEY_BOUNCE_MS;
      this.stopRunning();
    }
    // hold / ready: ignore additional presses
  }

  primaryUp(source, pointerId) {
    const pid = pointerId ?? null;
    if (this.swallowRelease && this.swallowRelease.source === source && this.swallowRelease.pointerId === pid) {
      this.swallowRelease = null;
      return;
    }
    if (this.phase !== 'hold' && this.phase !== 'ready') return;
    if (!this.holdSource || this.holdSource.source !== source || this.holdSource.pointerId !== pid) return;
    const wasReady = this.phase === 'ready';
    const wasInspecting = !!this.inspectStart;
    this.clearHoldTimer();
    this.holdSource = null;

    if (!wasReady) {
      if (wasInspecting) {
        this.phase = 'inspect';
        this.startTicker();
      } else {
        this.phase = 'idle';
      }
      this.updatePhaseUI();
      return;
    }

    let penalty = 'none';
    if (wasInspecting) {
      const elapsed = performance.now() - this.inspectStart;
      if (elapsed > INSPECT_DNF_MS) penalty = 'dnf';
      else if (elapsed > INSPECT_LIMIT_MS) penalty = '+2';
      this.inspectStart = 0;
    }
    this.pendingPenalty = penalty;
    this.phase = 'running';
    this.runStart = performance.now();
    if (source === 'key') this.keyIgnoreUntil = this.runStart + KEY_BOUNCE_MS;
    this.idleResult = null;
    this.updatePhaseUI();
    this.startTicker();
  }

  startInspection(source, pointerId) {
    this.clearHoldTimer();
    this.idleResult = null;
    this.inspectStart = performance.now();
    this.phase = 'inspect';
    this.swallowRelease = { source, pointerId };
    this.updatePhaseUI();
    this.startTicker();
  }

  beginHold(source, pointerId) {
    this.clearHoldTimer();
    this.swallowRelease = null;
    this.phase = 'hold';
    this.holdSource = { source, pointerId };
    this.stopTicker();
    this.holdTimer = setTimeout(() => {
      this.holdTimer = null;
      if (this.phase !== 'hold') return;
      this.phase = 'ready';
      this.updatePhaseUI();
    }, HOLD_MS);
    this.updatePhaseUI();
  }

  cancelHold() {
    this.clearHoldTimer();
    this.holdSource = null;
    this.activePointerId = null;
    if (this.phase === 'hold' || this.phase === 'ready') {
      if (this.phase === 'ready' || this.inspectStart) {
        // if it was an inspection, return to inspection; otherwise idle
        this.phase = this.inspectStart ? 'inspect' : 'idle';
        if (this.phase === 'inspect') this.startTicker();
      } else {
        this.phase = 'idle';
      }
      this.updatePhaseUI();
    }
  }

  stopRunning() {
    const elapsed = Math.max(0, performance.now() - this.runStart);
    this.stopTicker();
    this.clearHoldTimer();
    this.phase = 'idle';
    this.runStart = 0;
    this.inspectStart = 0;
    this.holdSource = null;
    this.swallowRelease = null;
    this.activePointerId = null;
    const penalty = this.pendingPenalty || 'none';
    this.pendingPenalty = 'none';
    const solve = {
      id: makeId(),
      ms: Math.round(elapsed),
      penalty,
      scramble: this.currentScramble,
      timestamp: Date.now(),
    };
    this.solves.push(solve);
    this.saveSolves();
    this.idleResult = solve;
    this.currentScramble = generateScramble();
    this.updateScrambleUI();
    this.updateStatsUI();
    this.renderHistory();
    this.updatePhaseUI();
  }

  cancelCurrent() {
    this.stopTicker();
    this.clearHoldTimer();
    this.phase = 'idle';
    this.holdSource = null;
    this.swallowRelease = null;
    this.activePointerId = null;
    this.inspectStart = 0;
    this.runStart = 0;
    this.pendingPenalty = 'none';
    this.idleResult = null;
    this.updatePhaseUI();
  }

  // ---------- scramble / copy ----------
  newScramble() {
    if (this.phase !== 'idle') return;
    this.currentScramble = generateScramble();
    this.idleResult = null;
    this.updateScrambleUI();
    this.updatePhaseUI();
  }

  async copyScramble() {
    const text = this.currentScramble;
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch {
        ok = false;
      }
    }
    this.copyState = ok ? 'copied' : 'failed';
    this.updateCopyButton();
    if (this.copyTimer) clearTimeout(this.copyTimer);
    this.copyTimer = setTimeout(() => {
      this.copyState = 'idle';
      this.copyTimer = null;
      this.updateCopyButton();
    }, 1600);
  }

  updateScrambleUI() {
    if (this.els.scramble) this.els.scramble.textContent = this.currentScramble;
    this.updateCopyButton();
    this.updateNetUI();
  }

  updateNetUI() {
    if (!this.els.net) return;
    const faces = scrambleFaceColors(this.currentScramble);
    const faceHtml = (face) => {
      const colors = faces?.[face] || Array(9).fill('U');
      return `<div class="net-face-slot" style="grid-area:${face.toLowerCase()}">
        <span class="net-face-label">${face}</span>
        <div class="net-face">${colors.map((c) => `<span class="net-sticker c-${c}"></span>`).join('')}</div>
      </div>`;
    };
    this.els.net.setAttribute('aria-label', t('timer.netAria', { scramble: this.currentScramble }));
    this.els.net.innerHTML = ['U', 'L', 'F', 'R', 'B', 'D'].map(faceHtml).join('');
  }

  updateCopyButton() {
    if (!this.els.btnCopy) return;
    const text = this.copyState === 'copied' ? t('timer.copied') : this.copyState === 'failed' ? t('timer.copyFailed') : t('timer.copy');
    this.els.btnCopy.textContent = text;
  }

  // ---------- stats / history ----------
  updateStatsUI() {
    if (!this.els.stats) return;
    const s = computeStats(this.solves);
    const fmt = (v) => {
      if (v === 'dnf') return 'DNF';
      if (v == null) return t('timer.noSolves');
      return formatTime(v);
    };
    const cards = [
      ['best', t('timer.statBest'), fmt(s.best)],
      ['mean', t('timer.statMean'), fmt(s.mean)],
      ['ao5', t('timer.statAo5'), fmt(s.ao5)],
      ['ao12', t('timer.statAo12'), fmt(s.ao12)],
    ];
    this.els.stats.innerHTML = cards.map(([key, label, value]) => `
      <div class="timer-stat ${value === 'DNF' ? 'is-dnf' : ''}">
        <div class="k">${esc(label)}</div>
        <div class="v" data-stat="${key}">${esc(value)}</div>
      </div>`).join('');
  }

  updateClearButton() {
    if (!this.els.clearBtn) return;
    if (!this.solves.length && this.clearArmed) this.clearArmed = false;
    this.els.clearBtn.textContent = this.clearArmed ? t('timer.clearConfirm') : t('timer.clear');
    this.els.clearBtn.classList.toggle('armed', this.clearArmed);
    this.els.clearBtn.disabled = this.solves.length === 0;
  }

  formatDate(ts) {
    try {
      const locale = getLang() === 'vi' ? 'vi-VN' : 'en-US';
      return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(ts));
    } catch {
      return new Date(ts).toLocaleString();
    }
  }

  renderHistory() {
    if (!this.els.historyList) return;
    const prevScroll = this.els.historyList.scrollTop;
    if (this.els.historyCount) {
      const n = this.solves.length;
      this.els.historyCount.textContent = t(pluralKey('timer.historyCountOne', 'timer.historyCountMany', n), { n });
    }
    if (!this.solves.length) {
      this.els.historyList.innerHTML = `<div class="history-empty">${esc(t('timer.historyEmpty'))}</div>`;
      this.updateClearButton();
      return;
    }
    const rows = [];
    for (let i = this.solves.length - 1; i >= 0; i--) {
      const s = this.solves[i];
      const plus2 = s.penalty === '+2';
      const dnf = s.penalty === 'dnf';
      const titlePlus = plus2 ? t('timer.removePlus2') : t('timer.addPlus2');
      const titleDnf = dnf ? t('timer.unmarkDnf') : t('timer.markDnf');
      const deleteLabel = t('timer.deleteSolve');
      const timeText = formatSolveResult(s);
      rows.push(`<div class="solve-row ${dnf ? 'is-dnf' : ''}" data-solve-id="${esc(s.id)}">
        <div class="solve-index">#${i + 1}</div>
        <div class="solve-main">
          <div class="solve-time">${esc(timeText)}${plus2 ? '<span class="solve-pen">+2</span>' : ''}</div>
          <div class="solve-scramble" title="${esc(s.scramble)}">${esc(s.scramble)}</div>
          <div class="solve-date">${esc(this.formatDate(s.timestamp))}</div>
        </div>
        <div class="solve-actions">
          <button class="solve-btn ${plus2 ? 'active' : ''}" type="button" data-action="penalty-plus2" data-id="${esc(s.id)}" title="${esc(titlePlus)}" aria-label="${esc(titlePlus)}" aria-pressed="${plus2}">+2</button>
          <button class="solve-btn ${dnf ? 'active' : ''}" type="button" data-action="penalty-dnf" data-id="${esc(s.id)}" title="${esc(titleDnf)}" aria-label="${esc(titleDnf)}" aria-pressed="${dnf}">DNF</button>
          <button class="solve-btn solve-del" type="button" data-action="delete-solve" data-id="${esc(s.id)}" title="${esc(deleteLabel)}" aria-label="${esc(deleteLabel)}">✕</button>
        </div>
      </div>`);
    }
    this.els.historyList.innerHTML = rows.join('');
    this.els.historyList.scrollTop = prevScroll;
    this.updateClearButton();
  }

  saveSolves() {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(this.solves)); } catch {}
  }

  // ---------- history actions ----------
  handleAction(action, id) {
    switch (action) {
      case 'new-scramble':
        this.newScramble();
        break;
      case 'copy-scramble':
        this.copyScramble();
        break;
      case 'reset-timer':
        this.cancelCurrent();
        break;
      case 'export-history':
        this.exportHistory();
        break;
      case 'import-history':
        if (this.els.importInput) this.els.importInput.click();
        break;
      case 'clear-history':
        this.handleClearHistory();
        break;
      case 'penalty-plus2':
        this.togglePenalty(id, '+2');
        break;
      case 'penalty-dnf':
        this.togglePenalty(id, 'dnf');
        break;
      case 'delete-solve':
        this.deleteSolve(id);
        break;
    }
  }

  handleClearHistory() {
    if (!this.solves.length) return;
    if (!this.clearArmed) {
      this.clearArmed = true;
      this.updateClearButton();
      if (this.clearTimer) clearTimeout(this.clearTimer);
      this.clearTimer = setTimeout(() => {
        this.clearArmed = false;
        this.clearTimer = null;
        this.updateClearButton();
      }, 3500);
      return;
    }
    if (this.clearTimer) {
      clearTimeout(this.clearTimer);
      this.clearTimer = null;
    }
    this.clearArmed = false;
    this.solves = [];
    this.idleResult = null;
    this.saveSolves();
    this.updateStatsUI();
    this.renderHistory();
    this.updatePhaseUI();
    this.setNotice(t('timer.cleared'));
  }

  togglePenalty(id, penalty) {
    const solve = this.solves.find((s) => s.id === id);
    if (!solve) return;
    if (penalty === '+2') {
      solve.penalty = solve.penalty === '+2' ? 'none' : '+2';
    } else if (penalty === 'dnf') {
      solve.penalty = solve.penalty === 'dnf' ? 'none' : 'dnf';
    }
    this.saveSolves();
    this.updateStatsUI();
    this.renderHistory();
    if (this.phase === 'idle' && this.idleResult && this.idleResult.id === id) this.updateDisplay();
    this.updateClearButton();
  }

  deleteSolve(id) {
    const idx = this.solves.findIndex((s) => s.id === id);
    if (idx < 0) return;
    this.solves.splice(idx, 1);
    if (this.idleResult && this.idleResult.id === id) this.idleResult = null;
    this.saveSolves();
    this.updateStatsUI();
    this.renderHistory();
    this.updatePhaseUI();
  }

  exportHistory() {
    const payload = {
      app: 'cfop-3x3-web-trainer',
      type: 'timer-session',
      version: 1,
      exportedAt: new Date().toISOString(),
      solves: this.solves,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cfop-timer-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    const n = this.solves.length;
    this.setNotice(t(pluralKey('timer.exportedOne', 'timer.exportedMany', n), { n }));
  }

  importFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let parsed;
      try {
        parsed = JSON.parse(String(reader.result || ''));
      } catch {
        this.setNotice(t('timer.importInvalid'));
        return;
      }
      const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.solves) ? parsed.solves : null;
      if (!rawList) {
        this.setNotice(t('timer.importInvalid'));
        return;
      }
      const cleaned = sanitizeSolves(rawList);
      if (!cleaned.length) {
        this.setNotice(t('timer.importEmpty'));
        return;
      }
      const ids = new Set(this.solves.map((s) => s.id));
      let added = 0;
      for (const s of cleaned) {
        if (ids.has(s.id)) continue;
        ids.add(s.id);
        this.solves.push(s);
        added++;
      }
      this.solves.sort((a, b) => a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      this.saveSolves();
      this.updateStatsUI();
      this.renderHistory();
      this.setNotice(added ? t(pluralKey('timer.importedOne', 'timer.importedMany', added), { n: added }) : t('timer.importNone'));
    };
    reader.onerror = () => this.setNotice(t('timer.importInvalid'));
    reader.readAsText(file);
  }
}
