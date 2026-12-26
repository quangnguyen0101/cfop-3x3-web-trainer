import { Cube3D } from './cube3d.js';
import { verifyAll } from './verify.js';
import { tokenize } from './cube.js';
import { isSoundEnabled, setSoundEnabled, unlockAudio, playTurnSound } from './sound.js';

const SECTION_COLORS = { F2L: '#2563eb', OLL: '#d97706', PLL: '#7c3aed' };
const GROUP_COLORS = {
  gA: '#2563eb', gB: '#0891b2', gC: '#d97706', gD: '#7c3aed', gE: '#e11d48', gF: '#059669',
};
const SECTION_LABEL = { F2L: 'F2L', OLL: 'OLL', PLL: 'PLL' };
const STORAGE_KEY = 'cfop-web-mastered-v1';

let data = null;
let cases = [];
let caseById = new Map();

const state = {
  section: 'F2L',
  view: 'cases',
  selectedBySection: { F2L: 'f2l-1', OLL: 'oll-1', PLL: 'pll-1' },
  activeFormulaId: null,
  search: '',
  speed: 1,
  mastered: loadMastered(),
};

let cube3d = null;
let stepSession = { formulaId: null, tokens: [], index: 0 };
let stepBusy = false;
let playbackId = 0;

function loadMastered() {
  try {
    return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'));
  } catch {
    return new Set();
  }
}
function saveMastered() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...state.mastered])); } catch {}
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function groupColor(c) { return GROUP_COLORS[c.groupColor] || SECTION_COLORS[c.section]; }
function sectionColor(sec) { return SECTION_COLORS[sec] || SECTION_COLORS.F2L; }
function currentCase() { return caseById.get(state.selectedBySection[state.section]) || cases.find((c) => c.section === state.section); }
function activeFormula(c = currentCase()) {
  if (!c) return null;
  return c.formulas.find((f) => f.id === state.activeFormulaId) || c.formulas[0];
}
function caseTitle(c) {
  if (c.section === 'F2L') return `Trường hợp ${String(c.num).padStart(2, '0')}`;
  if (c.section === 'OLL') return `OLL ${String(c.num).padStart(2, '0')}`;
  return `PLL ${String(c.num).padStart(2, '0')} · ${c.code}`;
}
function caseSubTitle(c) {
  if (c.section === 'OLL' && c.code) return c.code;
  if (c.section === 'PLL') return c.code;
  return '';
}

// ---------- DOM refs ----------
const $ = (sel) => document.querySelector(sel);
const els = {
  tabs: $('#tabs'),
  topStats: $('#topStats'),
  explorer: $('#explorer'),
  verifyView: $('#verifyView'),
  searchInput: $('#searchInput'),
  progressText: $('#progressText'),
  progressFill: $('#progressFill'),
  caseList: $('#caseList'),
  caseHeader: $('#caseHeader'),
  formulaPanel: $('#formulaPanel'),
  statusDot: $('#statusDot'),
  statusText: $('#statusText'),
  tokenStrip: $('#tokenStrip'),
  tokenProgress: $('#tokenProgress'),
  btnDemo: $('#btnDemo'),
  btnStop: $('#btnStop'),
  btnScrambleMain: $('#btnScrambleMain'),
  btnPlayCurrent: $('#btnPlayCurrent'),
  btnReset: $('#btnReset'),
  speedSlider: $('#speedSlider'),
  speedValue: $('#speedValue'),
  stepInfo: $('#stepInfo'),
  btnStepStart: $('#btnStepStart'),
  btnStepPrev: $('#btnStepPrev'),
  btnStepNext: $('#btnStepNext'),
  btnSound: $('#btnSound'),
};

// ---------- Sidebar ----------
function updateProgress() {
  const total = cases.length;
  const done = state.mastered.size;
  els.progressText.textContent = `Đã thuộc ${done}/${total} case`;
  els.progressFill.style.width = `${(done / total) * 100}%`;
}

function renderSidebar() {
  const q = state.search.trim().toLowerCase();
  const list = cases.filter((c) => c.section === state.section).filter((c) => {
    if (!q) return true;
    if (c.code && c.code.toLowerCase().includes(q)) return true;
    if (String(c.num).includes(q)) return true;
    if (c.groupTitle.toLowerCase().includes(q)) return true;
    if (`${c.section} ${c.num}`.toLowerCase().includes(q)) return true;
    return c.formulas.some((f) => f.alg.toLowerCase().includes(q));
  });
  const groups = new Map();
  for (const c of list) {
    if (!groups.has(c.group)) groups.set(c.group, { title: c.groupTitle, color: groupColor(c), items: [] });
    groups.get(c.group).items.push(c);
  }
  if (!list.length) {
    els.caseList.innerHTML = `<div class="empty-formulas" style="padding:18px 10px">Không tìm thấy case phù hợp.</div>`;
    updateProgress();
    return;
  }
  let html = '';
  for (const [, g] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    html += `<div class="group-title" style="--group-color:${g.color}">Nhóm ${g.items[0].group} · ${esc(g.title)}</div>`;
    for (const c of g.items) {
      const active = c.id === state.selectedBySection[state.section];
      const mastered = state.mastered.has(c.id);
      const name = c.section === 'F2L' ? '' : c.section === 'OLL' ? (c.code || '') : c.code;
      const sub = `${c.formulas.length} công thức${c.ccCount ? ` · ${c.ccCount} CC` : ''}`;
      html += `<button class="case-item ${active ? 'active' : ''}" data-case-id="${c.id}" style="--group-color:${g.color}">
        <span class="case-num">${String(c.num).padStart(2, '0')}</span>
        <span class="case-info"><strong>${esc(name || `Case ${c.num}`)}</strong><span>${esc(sub)}</span></span>
        ${c.ccCount ? '<span class="case-badge">CC</span>' : ''}
        <span class="mastered-dot ${mastered ? 'on' : ''}" title="${mastered ? 'Đã thuộc' : 'Chưa đánh dấu'}"></span>
      </button>`;
    }
  }
  els.caseList.innerHTML = html;
  updateProgress();
}

// ---------- Detail ----------
function renderTabs() {
  for (const btn of els.tabs.querySelectorAll('.tab')) {
    const active = state.view === 'verify' ? btn.dataset.section === 'VERIFY' : btn.dataset.section === state.section;
    btn.classList.toggle('active', active);
  }
}

function renderCaseHeader() {
  const c = currentCase();
  if (!c) return;
  const color = groupColor(c);
  const secColor = sectionColor(c.section);
  const mastered = state.mastered.has(c.id);
  const sub = caseSubTitle(c);
  const tags = [];
  tags.push(`<span class="pill">${c.webCount} web</span>`);
  tags.push(`<span class="pill cc">${c.ccCount} CubingCompass</span>`);
  tags.push(`<span class="pill">${c.formulas.length} tổng công thức</span>`);
  const nameNote = c.section === 'PLL' ? '' : sub ? ` · ${esc(sub)}` : '';
  els.caseHeader.innerHTML = `
    <div class="case-header-card" style="--section-color:${secColor};--group-color:${color}">
      <div class="case-header-main">
        <div class="eyebrow" style="color:${color}">${SECTION_LABEL[c.section]} · Nhóm ${c.group} · ${esc(c.groupTitle)}</div>
        <h1 class="case-title">${esc(caseTitle(c).split(' · ')[0])}${nameNote ? `<small>${esc(sub)}</small>` : ''}</h1>
        <div class="case-desc">${esc(c.groupDesc)}</div>
        <div class="pill-row">${tags.join('')}</div>
      </div>
      <button class="master-btn ${mastered ? 'on' : ''}" data-action="toggle-master">
        <span class="box">${mastered ? '✓' : ''}</span>${mastered ? 'Đã thuộc' : 'Đánh dấu đã thuộc'}
      </button>
    </div>`;
}

function renderFormulaPanel() {
  const c = currentCase();
  if (!c) return;
  const color = sectionColor(c.section);
  const active = activeFormula(c);
  const webFormulas = c.formulas.filter((f) => f.kind === 'web-main' || f.kind === 'web-alt');
  const ccFormulas = c.formulas.filter((f) => f.kind === 'cc');

  const renderCard = (f) => {
    const isActive = active && f.id === active.id;
    const tagsHtml = [];
    if (f.kind === 'web-main') tagsHtml.push('<span class="tag web">Chính</span>');
    if (f.kind === 'web-alt') tagsHtml.push('<span class="tag">Thay thế</span>');
    if (f.kind === 'cc') tagsHtml.push('<span class="tag cc-tag">Bổ sung</span>');
    for (const t of f.tags || []) {
      if (t === 'AUF') tagsHtml.push('<span class="tag auf">AUF</span>');
      else if (t === '≡WEB') tagsHtml.push('<span class="tag">≡WEB</span>');
    }
    return `<div class="formula-card ${isActive ? 'active' : ''} ${f.kind === 'cc' ? 'cc' : f.kind === 'web-main' ? 'web-main' : ''}" data-formula-id="${f.id}">
      <div class="formula-head">
        <span class="formula-label">${esc(f.label)}</span>
        ${tagsHtml.join('')}
      </div>
      <div class="formula-alg">${esc(f.alg)}</div>
      <div class="formula-actions">
        <button class="mini-play" data-action="demo-formula" data-formula-id="${f.id}">▶ Chạy thử</button>
        <span class="formula-hint">${isActive ? 'Đang chọn · ' : ''}Bấm để chọn công thức</span>
      </div>
    </div>`;
  };

  let html = `<div class="formula-group">
    <div class="formula-group-title"><span class="dot" style="background:${color}"></span>Công thức web · ${webFormulas.length}</div>
    ${webFormulas.map(renderCard).join('')}
  </div>`;
  if (ccFormulas.length) {
    html += `<div class="formula-group">
      <div class="formula-group-title"><span class="dot" style="background:var(--cc)"></span>CubingCompass · ${ccFormulas.length}</div>
      ${ccFormulas.map(renderCard).join('')}
    </div>`;
  }
  if (c.notes && c.notes.length) {
    html += `<div class="case-note"><strong>Ghi chú:</strong> ${c.notes.map(esc).join(' ')}</div>`;
  }
  els.formulaPanel.innerHTML = html;
}

function setStatus(text, cls = '') {
  els.statusText.textContent = text;
  els.statusDot.className = `status-dot ${cls}`.trim();
}

function renderTokenStrip(alg, activeIndex = -1, doneAll = false) {
  let tokens = [];
  try { tokens = tokenize(alg); } catch { tokens = []; }
  if (!tokens.length) {
    els.tokenStrip.innerHTML = '<span class="tok empty">Không có move</span>';
    els.tokenProgress.textContent = '';
    return;
  }
  els.tokenStrip.innerHTML = tokens.map((t, i) => {
    let cls = 'tok';
    if (doneAll || (activeIndex >= 0 && i < activeIndex)) cls += ' done';
    if (i === activeIndex) cls += ' active';
    return `<span class="${cls}" data-token-index="${i}">${esc(t)}</span>`;
  }).join('');
  els.tokenProgress.textContent = activeIndex >= 0 ? `· ${activeIndex + 1}/${tokens.length} move` : `· ${tokens.length} move`;
}

function highlightToken(index) {
  const elsTok = [...els.tokenStrip.querySelectorAll('.tok')];
  elsTok.forEach((el, i) => {
    el.classList.toggle('active', i === index);
    el.classList.toggle('done', i < index);
  });
  els.tokenProgress.textContent = `· ${index + 1}/${elsTok.length} move`;
}

function markAllTokensDone() {
  els.tokenStrip.querySelectorAll('.tok').forEach((el) => {
    el.classList.remove('active');
    el.classList.add('done');
  });
}

function resetPlaybackUI(message = 'Sẵn sàng') {
  const f = activeFormula();
  if (f) renderTokenStrip(f.alg);
  setStatus(message, '');
}

function renderStepStrip(alg, doneCount = 0, activeIndex = -1) {
  let tokens = [];
  try { tokens = tokenize(alg); } catch { tokens = []; }
  if (!tokens.length) {
    els.tokenStrip.innerHTML = '<span class="tok empty">Không có move</span>';
    els.tokenProgress.textContent = '';
    return;
  }
  els.tokenStrip.innerHTML = tokens.map((t, i) => {
    let cls = 'tok';
    if (i < doneCount) cls += ' done';
    if (i === activeIndex) cls += ' active';
    return `<span class="${cls}" data-token-index="${i}">${esc(t)}</span>`;
  }).join('');
  els.tokenProgress.textContent = `· ${doneCount}/${tokens.length} bước`;
}

function updateStepUI() {
  const f = activeFormula();
  if (!f || !els.stepInfo) return;
  const total = stepSession.tokens.length || tokenize(f.alg).length;
  const valid = stepSession.formulaId === f.id;
  const index = valid ? stepSession.index : 0;
  els.stepInfo.textContent = `Bước ${index} / ${total}`;
  els.btnStepNext.disabled = stepBusy || total === 0 || (valid && index >= total);
  els.btnStepPrev.disabled = stepBusy || !valid || index <= 0;
  els.btnStepStart.disabled = stepBusy || total === 0;
}

function invalidateStepSession(f = activeFormula()) {
  stepSession = { formulaId: null, tokens: f ? tokenize(f.alg) : [], index: 0 };
  if (f) renderStepStrip(f.alg, 0);
  updateStepUI();
}

function setStepSession(f, { scramble = false } = {}) {
  if (scramble && cube3d) {
    cube3d.cancelPlayback();
    cube3d.scrambleToInverse(f.alg);
  }
  stepSession = { formulaId: f.id, tokens: tokenize(f.alg), index: 0 };
  renderStepStrip(f.alg, 0);
  updateStepUI();
}

function startSteps() {
  const f = activeFormula();
  if (!f || !cube3d) return;
  stepBusy = false;
  cube3d.cancelPlayback();
  setStepSession(f, { scramble: true });
  setStatus(`Bước 0 / ${stepSession.tokens.length} · Đã tua về trạng thái case — bấm “Bước tiếp ▶”`, '');
}

async function stepNext() {
  if (stepBusy) return;
  const f = activeFormula();
  if (!f || !cube3d) return;
  if (stepSession.formulaId !== f.id) {
    cube3d.cancelPlayback();
    setStepSession(f, { scramble: true });
  }
  const tokens = stepSession.tokens;
  const idx = stepSession.index;
  if (idx >= tokens.length) { updateStepUI(); return; }
  const tok = tokens[idx];
  stepBusy = true;
  const myId = ++playbackId;
  renderStepStrip(f.alg, idx, idx);
  updateStepUI();
  setStatus(`Bước ${idx + 1}/${tokens.length}: ${tok}`, 'playing');
  const ok = await cube3d.playAlgorithm(tok, { ms: currentSpeedMs() });
  stepBusy = false;
  if (myId !== playbackId) {
    updateStepUI();
    return;
  }
  if (stepSession.formulaId !== f.id) {
    updateStepUI();
    return;
  }
  stepSession.index = idx + 1;
  renderStepStrip(f.alg, stepSession.index);
  updateStepUI();
  if (!ok) return;
  if (stepSession.index >= tokens.length) {
    setStatus('Hoàn tất — cube đã giải ✓', 'done');
  } else {
    setStatus(`Đã xong bước ${idx + 1}/${tokens.length} · Bước tiếp theo: ${tokens[idx + 1]}`, '');
  }
}

function stepPrev() {
  if (stepBusy) return;
  const f = activeFormula();
  if (!f || !cube3d) return;
  if (stepSession.formulaId !== f.id) {
    startSteps();
    return;
  }
  if (stepSession.index <= 0) {
    setStatus(`Đang ở bước 0 / ${stepSession.tokens.length}`, '');
    return;
  }
  cube3d.cancelPlayback();
  const newIndex = stepSession.index - 1;
  const tokens = stepSession.tokens;
  cube3d.scrambleToInverse(f.alg);
  const prefix = tokens.slice(0, newIndex);
  if (prefix.length) cube3d.applyAlgorithmInstant(prefix.join(' '));
  stepSession.index = newIndex;
  renderStepStrip(f.alg, newIndex);
  updateStepUI();
  setStatus(newIndex === 0 ? `Đã về bước 0 / ${tokens.length}` : `Đã lùi về bước ${newIndex} / ${tokens.length} · Bước tiếp theo: ${tokens[newIndex]}`, '');
}

function renderDetail({ scramble = true } = {}) {
  const c = currentCase();
  if (!c) return;
  if (!c.formulas.some((f) => f.id === state.activeFormulaId)) {
    state.activeFormulaId = c.formulas[0].id;
  }
  if (els.explorer) els.explorer.style.setProperty('--section-color', sectionColor(c.section));
  renderCaseHeader();
  renderFormulaPanel();
  const f = activeFormula(c);
  if (scramble && f && cube3d) {
    cube3d.cancelPlayback();
    cube3d.scrambleToInverse(f.alg);
    setStepSession(f, { scramble: false });
    setStatus(`Bước 0 / ${stepSession.tokens.length} · Cube ở trạng thái case — bấm “Bước tiếp ▶” để đi từng bước`, '');
  } else {
    invalidateStepSession(f);
    setStatus('Sẵn sàng', '');
  }
}

function selectCase(caseId, opts = {}) {
  const c = caseById.get(caseId);
  if (!c) return;
  state.section = c.section;
  state.selectedBySection[c.section] = c.id;
  state.activeFormulaId = opts.formulaId || c.formulas[0].id;
  cube3d.cancelPlayback();
  cube3d.setSection(c.section);
  renderTabs();
  renderSidebar();
  renderDetail({ scramble: opts.scramble !== false });
  if (state.view !== 'cases') {
    state.view = 'cases';
    els.verifyView.hidden = true;
    els.explorer.classList.remove('hidden');
    requestAnimationFrame(() => cube3d.resize());
  }
}

function selectFormula(formulaId) {
  const c = currentCase();
  if (!c || !c.formulas.some((f) => f.id === formulaId)) return;
  state.activeFormulaId = formulaId;
  renderFormulaPanel();
  const f = activeFormula(c);
  invalidateStepSession(f);
  setStatus('Đã chọn công thức — bấm “Bước tiếp ▶” để đi từng bước, “Phát toàn bộ công thức” để chạy hết, hoặc dùng “Tua về case chuẩn” + “Chạy thử công thức này” để đối chiếu', '');
}

function currentSpeedMs() {
  // Lower factor = slower. Base 300ms for one quarter turn.
  return Math.round(300 / state.speed);
}

function playAlg(alg, { scrambleFirst = false, label = '' } = {}) {
  if (!alg) return;
  const myId = ++playbackId;
  stepBusy = false;
  if (scrambleFirst) {
    cube3d.cancelPlayback();
    cube3d.scrambleToInverse(alg);
  }
  const f = activeFormula();
  if (f) {
    stepSession = { formulaId: null, tokens: tokenize(f.alg), index: 0 };
    updateStepUI();
  }
  renderTokenStrip(alg);
  const total = tokenize(alg).length;
  const ms = currentSpeedMs();
  setStatus(scrambleFirst ? 'Đã tua về case · bắt đầu chạy…' : 'Đang chạy…', 'playing');
  cube3d.playAlgorithm(alg, {
    ms,
    onStep: (i, tok) => {
      if (myId !== playbackId) return;
      highlightToken(i);
      setStatus(`Đang chạy: ${tok} (${i + 1}/${total})`, 'playing');
    },
    onDone: () => {
      if (myId !== playbackId) return;
      markAllTokensDone();
      setStatus('Hoàn tất — cube đã giải ✓', 'done');
    },
    onCancel: () => {
      if (myId !== playbackId) return;
      setStatus('Đã dừng', '');
    },
  });
}

function demoFormula(formula) {
  if (!formula) return;
  const c = currentCase();
  state.activeFormulaId = formula.id;
  renderFormulaPanel();
  playAlg(formula.alg, { scrambleFirst: true });
}

function scrambleMain() {
  const c = currentCase();
  if (!c) return;
  const main = c.formulas.find((f) => f.kind === 'web-main') || c.formulas[0];
  cube3d.cancelPlayback();
  cube3d.scrambleToInverse(main.alg);
  const f = activeFormula(c);
  if (f.id === main.id) {
    setStepSession(f, { scramble: false });
  } else {
    invalidateStepSession(f);
  }
  setStatus('Đã tua về case chuẩn (theo công thức chính) — chọn công thức khác rồi bấm “Chạy thử công thức này” để đối chiếu', '');
}

function playCurrentState() {
  const f = activeFormula();
  if (!f) return;
  playAlg(f.alg, { scrambleFirst: false });
}

function resetSolved() {
  cube3d.cancelPlayback();
  cube3d.reset();
  const f = activeFormula();
  if (f) invalidateStepSession(f);
  setStatus('Cube đã về trạng thái giải', '');
}

function toggleMastered() {
  const c = currentCase();
  if (!c) return;
  if (state.mastered.has(c.id)) state.mastered.delete(c.id);
  else state.mastered.add(c.id);
  saveMastered();
  renderCaseHeader();
  renderSidebar();
}

function updateSoundButton() {
  const on = isSoundEnabled();
  if (!els.btnSound) return;
  els.btnSound.classList.toggle('off', !on);
  els.btnSound.setAttribute('aria-pressed', String(on));
  const label = on ? 'Tắt âm thanh' : 'Bật âm thanh';
  els.btnSound.title = label;
  els.btnSound.setAttribute('aria-label', label);
}

function toggleSound() {
  const next = !isSoundEnabled();
  setSoundEnabled(next);
  updateSoundButton();
  if (next) {
    // Short confirmation click when turning sound back on
    setTimeout(() => playTurnSound(1), 30);
  }
}

// ---------- Tabs / verify view ----------
function updateTopStats() {
  els.topStats.innerHTML = `<b>${cases.length}</b> case · <b>${data.meta.totalFormulas}</b> công thức<br>${data.meta.totalWeb} web + ${data.meta.totalCC} CubingCompass`;
}

function renderVerify() {
  const res = verifyAll(data);
  const secs = ['F2L', 'OLL', 'PLL'];
  const secColor = (s) => SECTION_COLORS[s];
  const issues = res.issues;
  const f2lIssues = issues.filter((i) => i.kind === 'conflict');
  const hardIssues = issues.filter((i) => i.kind !== 'conflict');
  const allGood = issues.length === 0;
  let html = `<div class="verify-head">
    <div>
      <div class="eyebrow" style="color:${allGood ? 'var(--ok)' : '#b45309'}">CHẨN ĐOÁN CÔNG THỨC</div>
      <h1>Kiểm chứng ${res.totalCases} case &amp; ${res.totalFormulas} công thức</h1>
      <p>Chạy trực tiếp bằng simulator JavaScript: kiểm tra cú pháp, round-trip nghịch đảo, độ phủ CubingCompass và đối chiếu F2L trên cùng trạng thái scramble.</p>
    </div>
    <button class="open-case-btn" id="btnRerunVerify">↻ Chạy lại kiểm chứng</button>
  </div>
  <div class="verify-grid">
    <div class="stat-card"><div class="k">Tổng case</div><div class="v">${res.totalCases}</div><div class="s">F2L 41 · OLL 57 · PLL 21</div></div>
    <div class="stat-card ${res.selfFail ? 'warn' : 'good'}"><div class="k">Round-trip parser</div><div class="v">${res.selfOk}/${res.totalFormulas}</div><div class="s">${res.selfFail ? `${res.selfFail} công thức lỗi` : 'Tất cả công thức giải được sau khi tua nghịch đảo'}</div></div>
    <div class="stat-card ${res.missingCC.length ? 'warn' : 'good'}"><div class="k">Phủ CubingCompass</div><div class="v">${res.totalCases - res.missingCC.length}/${res.totalCases}</div><div class="s">${res.missingCC.length ? `Thiếu: ${res.missingCC.join(', ')}` : `${res.totalCases}/${res.totalCases} case có công thức CC`}</div></div>
    <div class="stat-card ${f2lIssues.length ? 'warn' : 'good'}"><div class="k">Đối chiếu F2L</div><div class="v">${f2lIssues.length}</div><div class="s">${res.f2lChecked} công thức kiểm tra · ${res.f2lSkipped} bỏ qua do AUF</div></div>
  </div>
  <div class="verify-card">
    <h2>Độ phủ theo phần</h2>
    <div class="table-wrap"><table class="verify-table">
      <thead><tr><th>Phần</th><th>Case</th><th>Web</th><th>CubingCompass</th><th>Trạng thái</th></tr></thead>
      <tbody>
        ${secs.map((s) => {
          const info = res.bySection[s];
          return `<tr>
            <td><span class="issue-badge" style="background:${secColor(s)}18;color:${secColor(s)}">${s}</span></td>
            <td>${info.cases}</td><td>${info.web}</td><td>${info.cc}</td>
            <td><span class="issue-badge pass">${info.withCC}/${info.cases} case có CC</span></td>
          </tr>`;
        }).join('')}
      </tbody>
    </table></div>
  </div>
  <div class="verify-card">
    <h2>Kết quả kiểm tra</h2>
    ${allGood ? `<p><span class="issue-badge pass">PASS</span> Tất cả kiểm tra tự động đều đạt.</p>` : `
      <p><strong>${issues.length}</strong> vấn đề cần xem xét (${hardIssues.length} lỗi kỹ thuật, ${f2lIssues.length} công thức F2L không khớp thế chính).</p>
      <div class="table-wrap"><table class="verify-table">
        <thead><tr><th>Case</th><th>Công thức</th><th>Chuỗi move</th><th>Vấn đề</th><th></th></tr></thead>
        <tbody>
          ${issues.map((iss) => {
            const c = caseById.get(iss.caseId);
            return `<tr>
              <td><strong>${esc(c ? caseTitle(c) : iss.caseId)}</strong><div class="formula-hint">${esc(c ? c.section : '')}</div></td>
              <td>${esc(iss.label)}</td>
              <td class="mono">${esc(iss.alg)}</td>
              <td><span class="issue-badge">${esc(iss.kind === 'conflict' ? 'Không khớp thế chính' : 'Lỗi')}</span><div class="formula-hint" style="margin-top:4px">${esc(iss.reason)}</div></td>
              <td><button class="open-case-btn" data-open-case="${iss.caseId}" data-formula-id="${iss.formulaId}">Mở case →</button></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>
    `}
  </div>
  <div class="verify-card">
    <h2>Cách kiểm chứng hoạt động</h2>
    <p><strong>1. Round-trip parser (${res.totalFormulas}/${res.totalFormulas}):</strong> tua cube về trạng thái nghịch đảo của công thức rồi thực thi công thức — phải quay về cube giải. Bước này bắt lỗi cú pháp move, ký hiệu lạ hoặc lỗi parser.</p>
    <p><strong>2. Đối chiếu F2L (${res.f2lChecked} công thức):</strong> lấy trạng thái scramble từ <em>công thức chính web</em>, sau đó chạy từng công thức thay thế / CubingCompass. Công thức phải giải xong cross + cả 4 slot F2L (các mảnh tầng cuối được phép chưa giải). Các công thức CC có nhãn AUF được bỏ qua tự động.</p>
    <p><strong>3. Phủ CubingCompass:</strong> kiểm tra mỗi case F2L/OLL/PLL đều có công thức bổ sung CC và đúng số lượng 119 cặp.</p>
    <p><strong>4. OLL / PLL:</strong> kiểm tra cú pháp, round-trip và độ phủ CC tự động; để đối chiếu trực quan, mở từng case, bấm <em>“Tua về case chuẩn”</em> rồi chọn công thức khác và bấm <em>“Chạy thử công thức này”</em> trên cube 3D.</p>
    <p class="formula-hint">Lưu ý: dữ liệu nguồn F2L case 6 và 7 đã được đối chiếu và chỉnh sửa (bỏ công thức thay thế sai ở case 6, sửa công thức thay thế ở case 7). Mọi sai lệch phát hiện thêm sẽ hiển thị trong bảng cảnh báo phía trên; bạn có thể xác nhận trực tiếp trên cube 3D trước khi sửa file PDF.</p>
  </div>`;
  els.verifyView.innerHTML = html;
  const rerun = $('#btnRerunVerify');
  if (rerun) rerun.addEventListener('click', renderVerify);
  els.verifyView.querySelectorAll('[data-open-case]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openCase(btn.dataset.openCase, btn.dataset.formulaId);
    });
  });
}

function openCase(caseId, formulaId) {
  selectCase(caseId, { formulaId, scramble: true });
}

function setView(target) {
  if (target === 'VERIFY') {
    state.view = 'verify';
    cube3d.cancelPlayback();
    els.explorer.classList.add('hidden');
    els.verifyView.hidden = false;
    renderTabs();
    renderVerify();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  state.view = 'cases';
  state.section = target;
  els.verifyView.hidden = true;
  els.explorer.classList.remove('hidden');
  renderTabs();
  state.activeFormulaId = null;
  cube3d.setSection(state.section);
  renderSidebar();
  renderDetail({ scramble: true });
  requestAnimationFrame(() => cube3d.resize());
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function bindEvents() {
  els.tabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.tab');
    if (!btn) return;
    setView(btn.dataset.section);
  });
  els.searchInput.addEventListener('input', () => {
    state.search = els.searchInput.value;
    renderSidebar();
  });
  els.caseList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-case-id]');
    if (!btn) return;
    selectCase(btn.dataset.caseId);
  });
  els.caseHeader.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="toggle-master"]');
    if (btn) toggleMastered();
  });
  els.formulaPanel.addEventListener('click', (e) => {
    const mini = e.target.closest('[data-action="demo-formula"]');
    if (mini) {
      e.stopPropagation();
      const f = currentCase().formulas.find((x) => x.id === mini.dataset.formulaId);
      if (f) demoFormula(f);
      return;
    }
    const card = e.target.closest('.formula-card');
    if (card) selectFormula(card.dataset.formulaId);
  });
  els.btnDemo.addEventListener('click', () => {
    const f = activeFormula();
    if (f) demoFormula(f);
  });
  els.btnStop.addEventListener('click', () => {
    cube3d.cancelPlayback();
    stepBusy = false;
    updateStepUI();
    setStatus('Đã dừng', '');
  });
  els.btnStepStart.addEventListener('click', startSteps);
  els.btnStepNext.addEventListener('click', stepNext);
  els.btnStepPrev.addEventListener('click', stepPrev);
  els.btnScrambleMain.addEventListener('click', scrambleMain);
  els.btnPlayCurrent.addEventListener('click', playCurrentState);
  els.btnReset.addEventListener('click', resetSolved);
  const syncSpeedUI = () => {
    const v = parseFloat(els.speedSlider.value) || 1;
    state.speed = v;
    const min = parseFloat(els.speedSlider.min) || 0.1;
    const max = parseFloat(els.speedSlider.max) || 2;
    const pct = ((v - min) / (max - min)) * 100;
    els.speedSlider.style.setProperty('--fill', `${pct}%`);
    els.speedValue.textContent = `${v.toFixed(2).replace(/\.?0+$/, '')}×`;
  };
  els.speedSlider.addEventListener('input', syncSpeedUI);
  syncSpeedUI();
  els.btnSound.addEventListener('click', toggleSound);
  window.addEventListener('pointerdown', () => unlockAudio(), { once: true });
  window.addEventListener('keydown', () => unlockAudio(), { once: true });
  updateSoundButton();
}

function init(loadedData) {
  data = loadedData;
  cases = data.cases;
  caseById = new Map(cases.map((c) => [c.id, c]));
  updateTopStats();
  cube3d = new Cube3D(document.getElementById('cube3d'));
  cube3d.setSection(state.section);
  bindEvents();
  renderTabs();
  renderSidebar();
  renderDetail({ scramble: true });
}

async function boot() {
  try {
    const res = await fetch(new URL('./data/cases.json', import.meta.url));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    init(await res.json());
  } catch (err) {
    document.getElementById('app').innerHTML = `<div style="padding:32px;font-family:sans-serif"><h2>Không tải được dữ liệu</h2><p>${String(err)}</p><p>Hãy chạy web qua HTTP server, ví dụ: <code>python3 -m http.server 5173</code> trong thư mục <code>cfop-web</code>.</p></div>`;
  }
}

boot();
