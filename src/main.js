import { Cube3D } from './cube3d.js?v=10';
import { verifyAll } from './verify.js?v=10';
import { tokenize } from './cube.js?v=10';
import { isSoundEnabled, setSoundEnabled, unlockAudio, playTurnSound } from './sound.js?v=10';
import { t, getLang, setLang, applyStatic, localizeGroup, localizeNotes, localizeFormulaLabel } from './i18n.js?v=10';
import { TimerView } from './timer.js?v=10';
import { getTheme, toggleTheme, syncThemeColor } from './theme.js?v=10';

const SECTION_COLORS = { F2L: 'var(--f2l)', OLL: 'var(--oll)', PLL: 'var(--pll)' };
const GROUP_COLORS = {
  gA: 'var(--gA)', gB: 'var(--gB)', gC: 'var(--gC)', gD: 'var(--gD)', gE: 'var(--gE)', gF: 'var(--gF)',
};
const SECTION_LABEL = { F2L: 'F2L', OLL: 'OLL', PLL: 'PLL' };
const STORAGE_KEY = 'cfop-web-mastered-v1';
const CHOSEN_KEY = 'cfop-web-chosen-formulas-v1';

let data = null;
let cases = [];
let caseById = new Map();

const state = {
  section: 'F2L',
  view: 'cases', // cases | verify | timer
  selectedBySection: { F2L: 'f2l-1', OLL: 'oll-1', PLL: 'pll-1' },
  activeFormulaId: null,
  search: '',
  speed: 1,
  mastered: loadMastered(),
  chosenFormulas: loadChosenFormulas(),
};

let cube3d = null;
let timer = null;
let stepSession = { formulaId: null, tokens: [], index: 0 };
let stepBusy = false;
let playbackId = 0;
let statusSpec = { key: 'status.ready', vars: null, cls: '' };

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
function loadChosenFormulas() {
  try {
    const raw = JSON.parse(localStorage.getItem(CHOSEN_KEY) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return raw;
  } catch {
    return {};
  }
}
function saveChosenFormulas() {
  try { localStorage.setItem(CHOSEN_KEY, JSON.stringify(state.chosenFormulas)); } catch {}
}
function chosenFormula(c) {
  if (!c) return null;
  const id = state.chosenFormulas[c.id];
  if (!id) return null;
  return c.formulas.find((f) => f.id === id) || null;
}
function rememberFormula(c, formulaId) {
  if (!c || !c.formulas.some((f) => f.id === formulaId)) return false;
  if (state.chosenFormulas[c.id] === formulaId) return false;
  state.chosenFormulas[c.id] = formulaId;
  saveChosenFormulas();
  return true;
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function groupColor(c) { return GROUP_COLORS[c.groupColor] || SECTION_COLORS[c.section]; }
function sectionColor(sec) { return SECTION_COLORS[sec] || SECTION_COLORS.F2L; }
function currentCase() { return caseById.get(state.selectedBySection[state.section]) || cases.find((c) => c.section === state.section); }
function activeFormula(c = currentCase()) {
  if (!c) return null;
  return c.formulas.find((f) => f.id === state.activeFormulaId) || chosenFormula(c) || c.formulas[0];
}
function caseTitle(c) {
  if (c.section === 'F2L') return t('case.f2lTitle', { num: String(c.num).padStart(2, '0') });
  if (c.section === 'OLL') return `OLL ${String(c.num).padStart(2, '0')}`;
  return `PLL ${String(c.num).padStart(2, '0')} · ${c.code}`;
}
function caseSubTitle(c) {
  if (c.section === 'OLL' && c.code) return c.code;
  if (c.section === 'PLL') return c.code;
  return '';
}
function caseSubText(c) {
  const n = c.formulas.length;
  const cc = c.ccCount || 0;
  const merged = c.ccMerged || 0;
  let key;
  if (cc && merged) key = n === 1 ? 'sidebar.caseSubCCMergedOne' : 'sidebar.caseSubCCMergedMany';
  else if (cc) key = n === 1 ? 'sidebar.caseSubCCOne' : 'sidebar.caseSubCCMany';
  else key = n === 1 ? 'sidebar.caseSubOne' : 'sidebar.caseSubMany';
  return t(key, { n, cc });
}

// ---------- DOM refs ----------
const $ = (sel) => document.querySelector(sel);
const els = {
  tabs: $('#tabs'),
  topStats: $('#topStats'),
  explorer: $('#explorer'),
  verifyView: $('#verifyView'),
  timerView: $('#timerView'),
  sidebar: $('#sidebar'),
  sidebarBackdrop: $('#sidebarBackdrop'),
  btnSidebar: $('#btnSidebar'),
  btnSidebarClose: $('#btnSidebarClose'),
  langSwitch: $('#langSwitch'),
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
  btnTheme: $('#btnTheme'),
};

// ---------- Sidebar ----------
function updateProgress() {
  const total = cases.length;
  const done = state.mastered.size;
  els.progressText.textContent = t('sidebar.progress', { done, total });
  els.progressFill.style.width = `${(total ? (done / total) * 100 : 0)}%`;
}

function renderSidebar() {
  const q = state.search.trim().toLowerCase();
  const list = cases.filter((c) => c.section === state.section).filter((c) => {
    if (!q) return true;
    if (c.code && c.code.toLowerCase().includes(q)) return true;
    if (String(c.num).includes(q)) return true;
    const g = localizeGroup(c);
    if (g.title.toLowerCase().includes(q) || g.desc.toLowerCase().includes(q)) return true;
    if (c.groupTitle.toLowerCase().includes(q) || c.groupDesc.toLowerCase().includes(q)) return true;
    if (`${c.section} ${c.num}`.toLowerCase().includes(q)) return true;
    return c.formulas.some((f) => f.alg.toLowerCase().includes(q));
  });
  const groups = new Map();
  for (const c of list) {
    if (!groups.has(c.group)) {
      groups.set(c.group, { title: localizeGroup(c).title, color: groupColor(c), items: [] });
    }
    groups.get(c.group).items.push(c);
  }
  const prevScroll = els.caseList.scrollTop;
  if (!list.length) {
    els.caseList.innerHTML = `<div class="empty-formulas" style="padding:18px 10px">${esc(t('sidebar.empty'))}</div>`;
    updateProgress();
    return;
  }
  let html = '';
  for (const [, g] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    html += `<div class="group-title" style="--group-color:${g.color}">${esc(t('sidebar.group', { group: g.items[0].group, title: g.title }))}</div>`;
    for (const c of g.items) {
      const active = c.id === state.selectedBySection[state.section];
      const mastered = state.mastered.has(c.id);
      const chosen = chosenFormula(c);
      const name = c.section === 'F2L' ? '' : c.section === 'OLL' ? (c.code || '') : c.code;
      const sub = caseSubText(c);
      const dotTitle = mastered ? t('sidebar.masteredTitle') : t('sidebar.notMasteredTitle');
      const chosenTitle = chosen ? t('sidebar.chosenTitle', { label: localizeFormulaLabel(chosen) }) : '';
      html += `<button class="case-item ${active ? 'active' : ''}" type="button" data-case-id="${c.id}" style="--group-color:${g.color}">
        <span class="case-num">${String(c.num).padStart(2, '0')}</span>
        <span class="case-info"><strong>${esc(name || `Case ${c.num}`)}</strong><span>${esc(sub)}</span></span>
        ${chosen ? `<span class="chosen-mark" title="${esc(chosenTitle)}" aria-label="${esc(chosenTitle)}">★</span>` : ''}
        ${c.ccCount ? '<span class="case-badge">CC</span>' : ''}
        <span class="mastered-dot ${mastered ? 'on' : ''}" title="${esc(dotTitle)}"></span>
      </button>`;
    }
  }
  els.caseList.innerHTML = html;
  els.caseList.scrollTop = prevScroll;
  updateProgress();
}

// ---------- Detail ----------
function renderTabs() {
  for (const btn of els.tabs.querySelectorAll('.tab')) {
    const sec = btn.dataset.section;
    let active;
    if (state.view === 'verify') active = sec === 'VERIFY';
    else if (state.view === 'timer') active = sec === 'TIMER';
    else active = sec === state.section;
    btn.classList.toggle('active', active);
  }
  if (els.btnSidebar) els.btnSidebar.hidden = state.view !== 'cases';
  // On narrow screens the tab strip scrolls horizontally: keep the active tab visible.
  const activeBtn = els.tabs.querySelector('.tab.active');
  if (activeBtn && els.tabs.scrollWidth > els.tabs.clientWidth + 1) {
    const tabsRect = els.tabs.getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    const btnLeft = btnRect.left - tabsRect.left + els.tabs.scrollLeft;
    const target = btnLeft - (els.tabs.clientWidth - btnRect.width) / 2;
    const max = els.tabs.scrollWidth - els.tabs.clientWidth;
    els.tabs.scrollLeft = Math.max(0, Math.min(max, target));
  }
}

function renderCaseHeader() {
  const c = currentCase();
  if (!c) return;
  const color = groupColor(c);
  const secColor = sectionColor(c.section);
  const mastered = state.mastered.has(c.id);
  const sub = caseSubTitle(c);
  const g = localizeGroup(c);
  const tags = [];
  tags.push(`<span class="pill">${c.webCount} web</span>`);
  const ccPill = c.ccMerged ? t('case.badgeCCMerged', { n: c.ccCount }) : `${c.ccCount} CubingCompass`;
  tags.push(`<span class="pill cc">${esc(ccPill)}</span>`);
  tags.push(`<span class="pill">${esc(t('case.badgeTotal', { n: c.formulas.length }))}</span>`);
  const nameNote = c.section === 'PLL' ? '' : sub ? ` · ${esc(sub)}` : '';
  els.caseHeader.innerHTML = `
    <div class="case-header-card" style="--section-color:${secColor};--group-color:${color}">
      <div class="case-header-main">
        <div class="eyebrow" style="color:${color}">${esc(t('case.eyebrow', { section: SECTION_LABEL[c.section], group: c.group, title: g.title }))}</div>
        <h1 class="case-title">${esc(caseTitle(c).split(' · ')[0])}${nameNote ? `<small>${esc(sub)}</small>` : ''}</h1>
        <div class="case-desc">${esc(g.desc)}</div>
        <div class="pill-row">${tags.join('')}</div>
      </div>
      <button class="master-btn ${mastered ? 'on' : ''}" type="button" data-action="toggle-master">
        <span class="box">${mastered ? '✓' : ''}</span>${mastered ? esc(t('case.mastered')) : esc(t('case.markMastered'))}
      </button>
    </div>`;
}

function renderFormulaPanel() {
  const c = currentCase();
  if (!c) return;
  const color = sectionColor(c.section);
  const active = activeFormula(c);
  const chosen = chosenFormula(c);
  const chosenId = chosen ? chosen.id : null;
  const webFormulas = c.formulas.filter((f) => f.kind === 'web-main' || f.kind === 'web-alt');
  const ccFormulas = c.formulas.filter((f) => f.kind === 'cc');

  const renderCard = (f) => {
    const isActive = active && f.id === active.id;
    const isChosen = chosenId === f.id;
    const tagsHtml = [];
    if (f.kind === 'web-main') tagsHtml.push(`<span class="tag web">${esc(t('formula.tagMain'))}</span>`);
    if (f.kind === 'web-alt') tagsHtml.push(`<span class="tag">${esc(t('formula.tagAlt'))}</span>`);
    if (f.kind === 'cc') tagsHtml.push(`<span class="tag cc-tag">${esc(t('formula.tagExtra'))}</span>`);
    for (const tag of f.tags || []) {
      if (tag === 'AUF') tagsHtml.push('<span class="tag auf">AUF</span>');
      else if (tag === '≡WEB') tagsHtml.push('<span class="tag">≡WEB</span>');
      else if (tag.startsWith('≡CC#')) {
        tagsHtml.push(`<span class="tag cc-tag merged-cc" title="${esc(t('formula.ccMergedTitle'))}">${esc(tag)}</span>`);
      }
    }
    if (isChosen) {
      tagsHtml.push(`<span class="tag learning" title="${esc(t('formula.learningTitle'))}">${esc(t('formula.learningTag'))}</span>`);
    }
    const hint = isChosen ? t('formula.chosenHint') : isActive ? t('formula.selectedHint') : t('formula.selectHint');
    return `<div class="formula-card ${isActive ? 'active' : ''} ${isChosen ? 'chosen' : ''} ${f.kind === 'cc' ? 'cc' : f.kind === 'web-main' ? 'web-main' : ''}" data-formula-id="${f.id}">
      <div class="formula-head">
        <span class="formula-label">${esc(localizeFormulaLabel(f))}</span>
        ${tagsHtml.join('')}
      </div>
      <div class="formula-alg">${esc(f.alg)}</div>
      <div class="formula-actions">
        <button class="mini-play" type="button" data-action="demo-formula" data-formula-id="${f.id}">${esc(t('formula.try'))}</button>
        <span class="formula-hint">${esc(hint)}</span>
      </div>
    </div>`;
  };

  let html = `<div class="formula-group">
    <div class="formula-group-title"><span class="dot" style="background:${color}"></span>${esc(t('formula.webGroup', { n: webFormulas.length }))}</div>
    ${webFormulas.map(renderCard).join('')}
  </div>`;
  if (ccFormulas.length) {
    html += `<div class="formula-group">
      <div class="formula-group-title"><span class="dot" style="background:var(--cc)"></span>CubingCompass · ${ccFormulas.length}</div>
      ${ccFormulas.map(renderCard).join('')}
    </div>`;
  }
  const notes = localizeNotes(c);
  if (notes.length) {
    html += `<div class="case-note"><strong>${esc(t('case.note'))}</strong> ${notes.map(esc).join(' ')}</div>`;
  }
  els.formulaPanel.innerHTML = html;
}

function setStatusByKey(key, vars = null, cls = '') {
  statusSpec = { key, vars, cls };
  refreshStatus();
}

function refreshStatus() {
  els.statusText.textContent = t(statusSpec.key, statusSpec.vars);
  els.statusDot.className = `status-dot ${statusSpec.cls}`.trim();
}

function renderTokenStrip(alg, activeIndex = -1, doneAll = false) {
  let tokens = [];
  try { tokens = tokenize(alg); } catch { tokens = []; }
  if (!tokens.length) {
    els.tokenStrip.innerHTML = `<span class="tok empty">${esc(t('tokens.empty'))}</span>`;
    els.tokenProgress.textContent = '';
    return;
  }
  els.tokenStrip.innerHTML = tokens.map((tok, i) => {
    let cls = 'tok';
    if (doneAll || (activeIndex >= 0 && i < activeIndex)) cls += ' done';
    if (i === activeIndex) cls += ' active';
    return `<span class="${cls}" data-token-index="${i}">${esc(tok)}</span>`;
  }).join('');
  els.tokenProgress.textContent = activeIndex >= 0
    ? t('tokens.moveCount', { i: activeIndex + 1, n: tokens.length })
    : t('tokens.moveTotal', { n: tokens.length });
}

function highlightToken(index) {
  const elsTok = [...els.tokenStrip.querySelectorAll('.tok')];
  elsTok.forEach((el, i) => {
    el.classList.toggle('active', i === index);
    el.classList.toggle('done', i < index);
  });
  els.tokenProgress.textContent = t('tokens.moveCount', { i: index + 1, n: elsTok.length });
}

function markAllTokensDone() {
  els.tokenStrip.querySelectorAll('.tok').forEach((el) => {
    el.classList.remove('active');
    el.classList.add('done');
  });
}

function renderStepStrip(alg, doneCount = 0, activeIndex = -1) {
  let tokens = [];
  try { tokens = tokenize(alg); } catch { tokens = []; }
  if (!tokens.length) {
    els.tokenStrip.innerHTML = `<span class="tok empty">${esc(t('tokens.empty'))}</span>`;
    els.tokenProgress.textContent = '';
    return;
  }
  els.tokenStrip.innerHTML = tokens.map((tok, i) => {
    let cls = 'tok';
    if (i < doneCount) cls += ' done';
    if (i === activeIndex) cls += ' active';
    return `<span class="${cls}" data-token-index="${i}">${esc(tok)}</span>`;
  }).join('');
  els.tokenProgress.textContent = t('tokens.steps', { i: doneCount, n: tokens.length });
}

function updateStepUI() {
  const f = activeFormula();
  if (!f || !els.stepInfo) return;
  const total = stepSession.tokens.length || tokenize(f.alg).length;
  const valid = stepSession.formulaId === f.id;
  const index = valid ? stepSession.index : 0;
  els.stepInfo.textContent = t('step.info', { i: index, n: total });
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
  setStatusByKey('status.stepInit', { n: stepSession.tokens.length }, '');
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
  setStatusByKey('status.stepMove', { i: idx + 1, n: tokens.length, tok }, 'playing');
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
    setStatusByKey('status.done', null, 'done');
  } else {
    setStatusByKey('status.stepDone', { i: idx + 1, n: tokens.length, next: tokens[idx + 1] }, '');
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
    setStatusByKey('status.stepAtZero', { n: stepSession.tokens.length }, '');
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
  if (newIndex === 0) setStatusByKey('status.stepBackZero', { n: tokens.length }, '');
  else setStatusByKey('status.stepBack', { i: newIndex, n: tokens.length, next: tokens[newIndex] }, '');
}

function renderDetail({ scramble = true } = {}) {
  const c = currentCase();
  if (!c) return;
  if (!c.formulas.some((f) => f.id === state.activeFormulaId)) {
    const chosen = chosenFormula(c);
    state.activeFormulaId = chosen ? chosen.id : c.formulas[0].id;
  }
  if (els.explorer) els.explorer.style.setProperty('--section-color', sectionColor(c.section));
  renderCaseHeader();
  renderFormulaPanel();
  const f = activeFormula(c);
  if (scramble && f && cube3d) {
    cube3d.cancelPlayback();
    cube3d.scrambleToInverse(f.alg);
    setStepSession(f, { scramble: false });
    setStatusByKey('status.stepReady', { n: stepSession.tokens.length }, '');
  } else {
    invalidateStepSession(f);
    setStatusByKey('status.ready', null, '');
  }
}

function selectCase(caseId, opts = {}) {
  const c = caseById.get(caseId);
  if (!c) return;
  const previousView = state.view;
  state.section = c.section;
  state.selectedBySection[c.section] = c.id;
  const chosen = chosenFormula(c);
  const requested = opts.formulaId && c.formulas.some((f) => f.id === opts.formulaId) ? opts.formulaId : null;
  state.activeFormulaId = requested || (chosen ? chosen.id : c.formulas[0].id);
  state.view = 'cases';
  if (previousView === 'timer' && timer) timer.leave();
  cube3d.cancelPlayback();
  cube3d.setSection(c.section);
  els.verifyView.hidden = true;
  els.timerView.hidden = true;
  els.explorer.classList.remove('hidden');
  renderTabs();
  renderSidebar();
  renderDetail({ scramble: opts.scramble !== false });
  closeSidebar();
  if (previousView !== 'cases') {
    requestAnimationFrame(() => cube3d.resize());
  }
}

function selectFormula(formulaId) {
  const c = currentCase();
  if (!c || !c.formulas.some((f) => f.id === formulaId)) return;
  state.activeFormulaId = formulaId;
  if (rememberFormula(c, formulaId)) renderSidebar();
  renderFormulaPanel();
  const f = activeFormula(c);
  invalidateStepSession(f);
  setStatusByKey('status.formulaSelected', null, '');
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
  setStatusByKey(scrambleFirst ? 'status.scrambleThenPlay' : 'status.playing', null, 'playing');
  cube3d.playAlgorithm(alg, {
    ms,
    onStep: (i, tok) => {
      if (myId !== playbackId) return;
      highlightToken(i);
      setStatusByKey('status.runningMove', { tok, i: i + 1, n: total }, 'playing');
    },
    onDone: () => {
      if (myId !== playbackId) return;
      markAllTokensDone();
      setStatusByKey('status.done', null, 'done');
    },
    onCancel: () => {
      if (myId !== playbackId) return;
      setStatusByKey('status.stopped', null, '');
    },
  });
}

function demoFormula(formula) {
  if (!formula) return;
  const c = currentCase();
  state.activeFormulaId = formula.id;
  if (c && rememberFormula(c, formula.id)) renderSidebar();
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
  setStatusByKey('status.scrambleMainDone', null, '');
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
  setStatusByKey('status.resetSolved', null, '');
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
  const label = on ? t('sound.mute') : t('sound.unmute');
  els.btnSound.title = label;
  els.btnSound.setAttribute('aria-label', label);
}

function updateThemeButton() {
  if (!els.btnTheme) return;
  const dark = getTheme() === 'dark';
  const label = t(dark ? 'theme.toLight' : 'theme.toDark');
  els.btnTheme.title = label;
  els.btnTheme.setAttribute('aria-label', label);
  els.btnTheme.setAttribute('aria-pressed', String(dark));
  const moon = els.btnTheme.querySelector('.ic-moon');
  const sun = els.btnTheme.querySelector('.ic-sun');
  if (moon) moon.hidden = dark;
  if (sun) sun.hidden = !dark;
}

function onToggleTheme() {
  toggleTheme();
  updateThemeButton();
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
  els.topStats.innerHTML = t('topStats', {
    cases: cases.length,
    formulas: data.meta.totalFormulas,
    web: data.meta.totalWeb,
    cc: data.meta.totalCCStandalone ?? data.meta.totalCC,
    merged: data.meta.totalCCMerged ?? 0,
  });
}

function issueReason(iss) {
  switch (iss.code) {
    case 'roundtrip': return t('verify.reasonRoundtrip');
    case 'syntax': return t('verify.reasonSyntax', { detail: iss.detail || '' });
    case 'f2lConflict': return t('verify.reasonF2L');
    case 'exec': return t('verify.reasonExec', { detail: iss.detail || '' });
    default: return iss.reason || '';
  }
}

function renderVerify() {
  const res = verifyAll(data);
  const secs = ['F2L', 'OLL', 'PLL'];
  const secColor = (s) => SECTION_COLORS[s];
  const issues = res.issues;
  const f2lIssues = issues.filter((i) => i.kind === 'conflict');
  const hardIssues = issues.filter((i) => i.kind !== 'conflict');
  const allGood = issues.length === 0;
  const coverageSub = res.missingCC.length
    ? t('verify.coverageMissing', { list: res.missingCC.join(', ') })
    : t(res.ccMerged ? 'verify.coverageOkMerged' : 'verify.coverageOk', {
        total: res.totalCases, merged: res.ccMerged || 0,
      });
  let html = `<div class="verify-head">
    <div>
      <div class="eyebrow" style="color:${allGood ? 'var(--ok)' : 'var(--warn)'}">${esc(t('verify.eyebrow'))}</div>
      <h1>${t('verify.title', { cases: res.totalCases, formulas: res.totalFormulas })}</h1>
      <p>${esc(t('verify.desc'))}</p>
    </div>
    <button class="open-case-btn" id="btnRerunVerify" type="button">${esc(t('verify.rerun'))}</button>
  </div>
  <div class="verify-grid">
    <div class="stat-card"><div class="k">${esc(t('verify.totalCases'))}</div><div class="v">${res.totalCases}</div><div class="s">${esc(t('verify.totalCasesSub'))}</div></div>
    <div class="stat-card ${res.selfFail ? 'warn' : 'good'}"><div class="k">${esc(t('verify.roundtrip'))}</div><div class="v">${res.selfOk}/${res.totalFormulas}</div><div class="s">${esc(res.selfFail ? t('verify.roundtripFail', { n: res.selfFail }) : t('verify.roundtripPass'))}</div></div>
    <div class="stat-card ${res.missingCC.length ? 'warn' : 'good'}"><div class="k">${esc(t('verify.coverage'))}</div><div class="v">${res.totalCases - res.missingCC.length}/${res.totalCases}</div><div class="s">${esc(coverageSub)}</div></div>
    <div class="stat-card ${f2lIssues.length ? 'warn' : 'good'}"><div class="k">${esc(t('verify.f2l'))}</div><div class="v">${f2lIssues.length}</div><div class="s">${esc(t('verify.f2lSub', { checked: res.f2lChecked, skipped: res.f2lSkipped }))}</div></div>
  </div>
  <div class="verify-card">
    <h2>${esc(t('verify.bySection'))}</h2>
    <div class="table-wrap"><table class="verify-table">
      <thead><tr><th>${esc(t('verify.thSection'))}</th><th>${esc(t('verify.thCases'))}</th><th>${esc(t('verify.thWeb'))}</th><th>${esc(t('verify.thCC'))}</th><th>${esc(t('verify.thStatus'))}</th></tr></thead>
      <tbody>
        ${secs.map((s) => {
          const info = res.bySection[s];
          return `<tr>
            <td><span class="issue-badge section-tag" style="--sec-color:${secColor(s)}">${s}</span></td>
            <td>${info.cases}</td><td>${info.web}</td><td>${info.cc}</td>
            <td><span class="issue-badge pass">${esc(t('verify.withCC', { with: info.withCC, cases: info.cases }))}</span></td>
          </tr>`;
        }).join('')}
      </tbody>
    </table></div>
  </div>
  <div class="verify-card">
    <h2>${esc(t('verify.results'))}</h2>
    ${allGood ? `<p><span class="issue-badge pass">${esc(t('verify.pass'))}</span> ${esc(t('verify.allPass'))}</p>` : `
      <p>${t('verify.issuesSummary', { n: issues.length, hard: hardIssues.length, f2l: f2lIssues.length })}</p>
      <div class="table-wrap"><table class="verify-table">
        <thead><tr><th>${esc(t('verify.thCase'))}</th><th>${esc(t('verify.thFormula'))}</th><th>${esc(t('verify.thMoves'))}</th><th>${esc(t('verify.thIssue'))}</th><th></th></tr></thead>
        <tbody>
          ${issues.map((iss) => {
            const c = caseById.get(iss.caseId);
            const f = c ? c.formulas.find((x) => x.id === iss.formulaId) : null;
            const label = f ? localizeFormulaLabel(f) : iss.label;
            return `<tr>
              <td><strong>${esc(c ? caseTitle(c) : iss.caseId)}</strong><div class="formula-hint">${esc(c ? c.section : '')}</div></td>
              <td>${esc(label)}</td>
              <td class="mono">${esc(iss.alg)}</td>
              <td><span class="issue-badge">${esc(iss.kind === 'conflict' ? t('verify.issueF2L') : t('verify.issueError'))}</span><div class="formula-hint" style="margin-top:4px">${esc(issueReason(iss))}</div></td>
              <td><button class="open-case-btn" type="button" data-open-case="${esc(iss.caseId)}" data-formula-id="${esc(iss.formulaId)}">${esc(t('verify.openCase'))}</button></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>
    `}
  </div>
  <div class="verify-card">
    <h2>${esc(t('verify.howTitle'))}</h2>
    <p>${t('verify.how1', { total: res.totalFormulas })}</p>
    <p>${t('verify.how2', { checked: res.f2lChecked })}</p>
    <p>${t('verify.how3')}</p>
    <p>${t('verify.how4')}</p>
    <p class="formula-hint">${esc(t('verify.note'))}</p>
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
    if (timer) timer.leave();
    closeSidebar();
    els.explorer.classList.add('hidden');
    els.timerView.hidden = true;
    els.verifyView.hidden = false;
    renderTabs();
    renderVerify();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  if (target === 'TIMER') {
    state.view = 'timer';
    cube3d.cancelPlayback();
    closeSidebar();
    els.explorer.classList.add('hidden');
    els.verifyView.hidden = true;
    els.timerView.hidden = false;
    if (timer) timer.enter();
    renderTabs();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  state.view = 'cases';
  state.section = target;
  if (timer) timer.leave();
  closeSidebar();
  els.verifyView.hidden = true;
  els.timerView.hidden = true;
  els.explorer.classList.remove('hidden');
  renderTabs();
  state.activeFormulaId = null;
  cube3d.setSection(state.section);
  renderSidebar();
  renderDetail({ scramble: true });
  requestAnimationFrame(() => cube3d.resize());
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------- Mobile sidebar drawer ----------
function closeSidebar() {
  document.body.classList.remove('sidebar-open');
  if (els.sidebarBackdrop) els.sidebarBackdrop.hidden = true;
  if (els.btnSidebar) els.btnSidebar.setAttribute('aria-expanded', 'false');
}

function openSidebar() {
  if (window.innerWidth > 960) return;
  document.body.classList.add('sidebar-open');
  if (els.sidebarBackdrop) els.sidebarBackdrop.hidden = false;
  if (els.btnSidebar) els.btnSidebar.setAttribute('aria-expanded', 'true');
}

// ---------- Language ----------
function updateLangSwitchUI() {
  const current = getLang();
  document.documentElement.lang = current;
  document.querySelectorAll('#langSwitch [data-lang]').forEach((btn) => {
    const active = btn.dataset.lang === current;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

function refreshLanguage() {
  applyStatic(document);
  updateLangSwitchUI();
  updateTopStats();
  updateSoundButton();
  updateThemeButton();
  renderTabs();
  renderSidebar();
  renderCaseHeader();
  renderFormulaPanel();
  const f = activeFormula();
  if (f) {
    if (stepSession.formulaId === f.id) renderStepStrip(f.alg, stepSession.index);
    else renderStepStrip(f.alg, 0);
  }
  updateStepUI();
  refreshStatus();
  if (state.view === 'verify') renderVerify();
  if (timer) timer.refreshLanguage();
}

function bindEvents() {
  els.tabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.tab');
    if (!btn) return;
    setView(btn.dataset.section);
  });
  els.langSwitch.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-lang]');
    if (!btn) return;
    const next = btn.dataset.lang;
    if (next === getLang()) return;
    setLang(next);
    refreshLanguage();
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
    setStatusByKey('status.stopped', null, '');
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
  if (els.btnTheme) els.btnTheme.addEventListener('click', onToggleTheme);
  window.addEventListener('pointerdown', () => unlockAudio(), { once: true });
  window.addEventListener('keydown', () => unlockAudio(), { once: true });
  updateSoundButton();

  // Mobile sidebar drawer
  if (els.btnSidebar) els.btnSidebar.addEventListener('click', openSidebar);
  if (els.btnSidebarClose) els.btnSidebarClose.addEventListener('click', closeSidebar);
  if (els.sidebarBackdrop) els.sidebarBackdrop.addEventListener('click', closeSidebar);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('sidebar-open')) closeSidebar();
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth > 960) closeSidebar();
  });
}

function init(loadedData) {
  data = loadedData;
  cases = data.cases;
  caseById = new Map(cases.map((c) => [c.id, c]));
  document.documentElement.lang = getLang();
  syncThemeColor();
  timer = new TimerView(els.timerView);
  cube3d = new Cube3D(document.getElementById('cube3d'));
  cube3d.setSection(state.section);
  bindEvents();
  refreshLanguage();
  renderDetail({ scramble: true });
}

async function boot() {
  try {
    const res = await fetch(new URL('./data/cases.json?v=10', import.meta.url));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    init(await res.json());
  } catch (err) {
    document.getElementById('app').innerHTML = `<div style="padding:32px;font-family:sans-serif"><h2>Không tải được dữ liệu</h2><p>${esc(String(err))}</p><p>Hãy chạy web qua HTTP server, ví dụ: <code>python3 -m http.server 5173</code> trong thư mục <code>cfop-3x3-web-trainer</code>.</p></div>`;
  }
}

boot();
