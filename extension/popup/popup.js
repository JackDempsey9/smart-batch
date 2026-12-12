// ============================================
// Smart Batch - Popup Logic
// Flow: Connect -> Configure -> Hours -> (pre-flight checks) -> Review -> Result, plus Info and "How it's calculated".
// ============================================

// --- State ---
// Diagnostics: kept in memory only (no storage permission) and sent by the user, never automatically.
const SUPPORT_EMAIL = 'jack@seysolutions.com.au';
// 200 lines (v1.4.1; 50 before): a 44-card batch that failed card by card pushed the load line out of a 50-line log.
const diag = [], DIAG_MAX = 200;
function logDiag(event, detail) {
  diag.push(`${new Date().toISOString()} ${event}${detail ? ' ' + String(detail).slice(0, 500) : ''}`);
  if (diag.length > DIAG_MAX) diag.shift();
}
// Save the log as a text file (also copied to the clipboard); the user emails it to us.
// Optional, anonymous research file (see buildPointsSample in content.js): hours and points by work area, support level and activity set.
function downloadPointsSample(link) {
  if (!state.pointsSample) { if (link) link.textContent = 'Open Smart Batch on your eProfiling tab first, then try again'; return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(state.pointsSample, null, 1)], { type: 'application/json' }));
  a.download = 'smart-batch-points-data.json';
  a.click();
  URL.revokeObjectURL(a.href);
  if (link) link.textContent = `Saved smart-batch-points-data.json. Email it to ${SUPPORT_EMAIL}`;
}
async function sendLog(link) {
  const text = [`Smart Batch v${chrome.runtime.getManifest().version}`, navigator.userAgent, '', ...diag].join('\n');
  try { await navigator.clipboard.writeText(text); } catch (e) { /* the file is the main route */ }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = 'smart-batch-log.txt';
  a.click();
  URL.revokeObjectURL(a.href);
  if (link) link.textContent = `Saved smart-batch-log.txt. Email it to ${SUPPORT_EMAIL}`;
}

let state = {
  user: null,
  userId: null,
  gapData: null,        // eProfiling's own progress + exact unmet requirements
  hasRichData: false,
  qualifications: { details: null, index: 0, all: [] },
  supervisors: {},      // { id: name }: people who approve cards (SUPERVISOR)
  adminAccounts: {},    // { id: name }: EMPLOYER_ADMIN accounts, which pass cards on to a supervisor (never the default unless the only choice)
  employerState: '',    // employer org's state code (lowercase), pre-selects the holiday calendar
  totalApproved: 0,
  totalSubmitted: 0,
  missingWeeks: [],
  config: null,
  calendarAttempted: false,
  calendarFailed: false,
  batchResult: null,
  catalogue: null,      // eProfiling's own work areas + activities (GET /users/{id}/cards/work-areas), or null
  orgRules: null,       // { noteRequired, locationRequired, nominationRequired } from the user's organisations, or null
  constantRate: null,   // { rate, areas } when CONSTANT was measured on this account's own approved cards
  cardDuration: null,   // { value, known, supported, ... } (lib/algorithm.js readCardDuration): weekly cards only work when supported
  preflight: null,      // { taken: [week starts], unknown: n, problems: [...] } from the checks before Review
  // v1.5.0 card periods (lib/algorithm.js detectCardPeriod): weekly, fortnightly or monthly, from the setting and the account's own cards
  recentCards: [],      // [{ start, end, status, hours }] newest first (content.js cardSpans): dates and hours only
  missingMonths: [],    // [{ start, end }] from eProfiling's missing_month_values
  cardPeriod: null,     // the decision: { period, blocked, confidence, decision, setting, history, anchor, reason, notes, message }
  periodChoice: 'auto', // Plan options override ('auto' | 'week' | 'month'), only offered when the RTO accepts any dates
  hourCap: null,        // periodHourCap for the period
  periodSources: null,  // { weeks, months, notAfter, trainingStart }: what the periods were built from (self-healing rebuild)
  cal: null,            // the holiday calendar of the last scan (or null)
  healed: null          // the pre-flight's self-heal, when it had to rebuild the cards with the right period
};
// v1.5.0 (v1.4.1 was weekly only): true unless the card period could not be worked out (an unknown setting with no clear history).
const periodOk = () => !state.cardPeriod || !state.cardPeriod.blocked;
// The detected period, with the Plan options choice applied where eProfiling allows it, and the hour cap for it.
function refreshPeriod() {
  state.cardPeriod = overridePeriod(detectCardPeriod({ cardDuration: state.cardDuration, recentCards: state.recentCards }), state.periodChoice);
  state.hourCap = periodHourCap(state.cardPeriod.period, state.recentCards);
  return state.cardPeriod;
}
const periodKind = () => (state.cardPeriod && state.cardPeriod.period) || 'week';
// "week" / "fortnight" / "month", plural with n
const periodNoun = (n, kind) => { const k = kind || periodKind(); return `${k}${n === 1 ? '' : 's'}`; };
// a long period's Hours/Review label: "OCT 2026" for a month, "FN 7 SEP" for a fortnight, the old "WK 7 SEP" for a week
function formatPeriod(p) {
  if (p && p.kind === 'month') { const [y, m] = String(p.start).split('-'); return `${['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][+m - 1] || ''} ${y}`; }
  if (p && p.kind === 'fortnight') return formatWeek(p.start).replace(/^WK/, 'FN');
  return formatWeek(p && p.start);
}

// --- Days off (bundled calendar, v1.7.0) ---
// Public holidays, RDOs and shutdowns ship inside the extension (lib/calendar-data.js, built from DataQuoll by
// tools/build-calendar.js once a year). Smart Batch only fills past weeks, so nothing is fetched: no key, no request,
// nothing leaves the browser. Weeks outside every edition stay `uncovered` and Review says so, as before.
function loadCalendar(jurisdiction) {
  return (typeof CALENDAR_DATA !== 'undefined' && CALENDAR_DATA[jurisdiction]) || null;
}
try { localStorage.removeItem('sb-cal'); localStorage.removeItem('sb-cal-hold'); } catch (e) { /* the v1.6 network cache, no longer used */ }

// Remembered Configure settings (popup localStorage: extension origin, no permission needed).
const SETTINGS = {
  'cfg-state': 'sb-state', 'cfg-skip-ph': 'sb-skip-ph', 'cfg-skip-rdo': 'sb-skip-rdo', 'cfg-skip-shut': 'sb-skip-shut',
  'cfg-hours': 'sb-hours', 'cfg-hours-mode': 'sb-hours-mode', 'cfg-sat': 'sb-sat', 'cfg-sun': 'sb-sun', 'cfg-lines': 'sb-lines'
};
function restoreSettings() {
  Object.entries(SETTINGS).forEach(([id, key]) => {
    const el = document.getElementById(id);
    let v = null;
    try { v = localStorage.getItem(key); } catch (e) { /* storage unavailable: keep defaults */ }
    const isOption = (val) => [...(el.options || [])].some(o => o.value === val); // never leave a select with no option selected
    if (v === null) {
      if (id === 'cfg-state' && isOption(state.employerState)) el.value = state.employerState;
      return;
    }
    if (el.type === 'checkbox') el.checked = v === '1'; else if (!el.options || isOption(v)) el.value = v;
  });
}
function rememberSetting(e) {
  const el = e.target;
  try { localStorage.setItem(SETTINGS[el.id], el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value); } catch (e2) { /* ignore */ }
}

// --- Screen Navigation ---
let previousScreen = 'connect';
let calcReturn = 'info'; // where the "How it's calculated" screen's Back goes

const STEP_MAP = { connect: 1, configure: 2, hours: 3, review: 4, result: 5 };

function showScreen(id) {
  // Track where we came from (for info back button)
  const current = document.querySelector('.screen.active');
  if (current && id === 'info' && current.id !== 'screen-calc') {
    previousScreen = current.id.replace('screen-', '');
  }
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(`screen-${id}`).classList.add('active');

  // Update step indicator
  updateStepIndicator(id);

  // Each screen opens at its top with focus on the screen itself: Tab starts from the first control, and no control
  // (a unit square, a radio) is ringed for no reason.
  window.scrollTo(0, 0);
  requestAnimationFrame(() => {
    const screen = document.getElementById(`screen-${id}`);
    screen.setAttribute('tabindex', '-1');
    screen.focus({ preventScroll: true });
  });
}

// --- Step Indicator (five segments + "Step n of 5 · Name"; hidden on Info and the calculation page) ---
const STEP_NAMES = ['Connect', 'Configure', 'Hours', 'Review', 'Send'];
function updateStepIndicator(screenId) {
  const stepBar = document.getElementById('step-bar');
  const currentStep = STEP_MAP[screenId];
  stepBar.classList.toggle('hidden', !currentStep);
  if (!currentStep) return;
  document.querySelectorAll('#step-segs i').forEach((seg, i) => {
    seg.className = i + 1 < currentStep ? 'done' : i + 1 === currentStep ? 'now' : '';
  });
  document.getElementById('step-text').textContent = `Step ${currentStep} of 5 · ${STEP_NAMES[currentStep - 1]}`;
}

// --- Message Helpers ---
async function sendToBackground(payload) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ target: 'background', payload }, resolve);
  });
}

async function findExemplarTab() {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ type: 'FIND_EXEMPLAR_TAB' }, resolve);
  });
}

// --- Screen 1: Connect ---
async function initConnect() {
  const el = {
    loading: document.getElementById('connect-loading'),
    notFound: document.getElementById('connect-not-found'),
    found: document.getElementById('connect-found'),
    qualUnsupported: document.getElementById('qual-unsupported'),
    btnConfigure: document.getElementById('btn-configure')
  };

  el.loading.style.display = 'block';
  el.notFound.style.display = 'none';
  el.found.style.display = 'none';

  // Check if eProfiling tab exists
  const tab = await findExemplarTab();
  if (!tab || !tab.found) {
    logDiag('no_eprofiling_tab', JSON.stringify(tab));
    el.loading.style.display = 'none';
    el.notFound.style.display = 'block';
    return;
  }

  // Load all data in one call (user + quals + cards + supervisors)
  const allDataResp = await sendToBackground({ type: 'LOAD_ALL_DATA' });
  if (!allDataResp || !allDataResp.ok) {
    el.loading.style.display = 'none';
    el.notFound.style.display = 'block';
    const errMsg = allDataResp?.error || 'Could not load data';
    logDiag('load_failed', errMsg);
    document.querySelector('#connect-not-found p').textContent =
      errMsg.includes('Not authenticated') ? 'Please log into eProfiling first' : errMsg;
    return;
  }

  const d = allDataResp.data;
  state.user = d.user;
  state.userId = d.user.id;
  state.supervisors = d.supervisors || {};
  state.adminAccounts = d.adminAccounts || {};
  state.gapData = d.gapData;
  state.hasRichData = d.hasRichData;
  state.qualifications = d.qualifications || state.qualifications;
  state.totalApproved = d.totalApproved || 0;
  state.totalSubmitted = d.totalSubmitted || 0;
  state.missingWeeks = d.missingWeeks || [];
  state.draftWeeks = d.draftWeeks || [];
  state.pointsSample = d.pointsSample || null;
  state.cardStatusCounts = d.cardStatusCounts || [];
  state.employerState = d.user._resolvedState || '';
  state.catalogue = d.catalogue || null;
  state.orgRules = d.orgRules || null;
  state.constantRate = d.constantRate || null;
  if (state.constantRate) setMeasuredRate('CONSTANT', state.constantRate.rate); // measured on this account (content.js), same rate here
  state.cardDuration = d.cardDuration || readCardDuration(null);
  state.recentCards = d.recentCards || [];
  state.missingMonths = d.missingMonths || [];
  refreshPeriod();
  logDiag('loaded', `catalogue ${state.catalogue ? 'yes' : 'no'}, rules ${JSON.stringify(state.orgRules)}, constant ${state.constantRate ? state.constantRate.rate.toFixed(4) : 'assumed'}, points ${ptsModel()}`);
  logDiag('account', diagAccountLine({
    qualification: (state.qualifications.details || {}).code, cardDuration: state.cardDuration, orgFlags: d.orgFlags, summaryFields: d.summaryFields,
    missingWeeks: d.missingWeeksCount, pointsModel: ptsModel(), pointsCheck: ptsCheck()
  }));
  logDiag('period', diagPeriodLine(state.cardPeriod, state.hourCap));
  logDiag('records', diagRecordsLine(state.gapData && state.gapData.records));   // v1.6.0: every record read, its core units and what is open
  logDiag('names', diagNamesLine(state.gapData && state.gapData.names));         // v1.6.1: record names mapped onto the card form's

  // User info + REAL progress numbers (from eProfiling, not a local model)
  const firstName = state.user.first_name || state.user.firstName || '';
  const lastName = state.user.last_name || state.user.lastName || '';
  const qualName = (state.qualifications.details && state.qualifications.details.description) || '';
  document.getElementById('user-name').textContent = `${firstName} ${lastName}`.trim() || state.user.email || 'User';
  document.getElementById('user-qual').textContent = qualName || 'Unknown';
  document.getElementById('user-employer').textContent = d.user._resolvedEmployer || 'Unknown';
  document.getElementById('user-avatar').textContent = (`${firstName}${lastName}`.trim().charAt(0) || '?').toUpperCase();

  el.loading.style.display = 'none';
  el.found.style.display = 'block';

  // Pre-configure rundown: where you stand now, so before/after is visible.
  if (state.gapData) renderProgressOverview();

  renderConnectStatus();

  // Gate on whether eProfiling returned the rich progress payload for this qualification.
  if (!state.hasRichData) {
    document.getElementById('progress-overview').style.display = 'none';
    el.qualUnsupported.style.display = 'block';
    el.btnConfigure.disabled = true;
  } else {
    el.qualUnsupported.style.display = 'none';
    el.btnConfigure.disabled = false;
  }
  applyCardDurationGate();
}

// v1.4.1 stopped every non-weekly account here. v1.5.0 builds weekly, fortnightly and monthly cards (lib/algorithm.js
// detectCardPeriod), so only an account whose period cannot be worked out stops: a calm note with eProfiling's own setting, "Set up
// the batch" off, and the log to send. Any other non-weekly or uncertain decision gets a calm info note saying what was detected and why.
// checkCards (period rule), the self-healing pre-flight and the send's canary (content.js) are the next lines of defence.
function applyCardDurationGate() {
  const box = document.getElementById('duration-unsupported');
  const det = state.cardPeriod || refreshPeriod();
  const blocked = !periodOk();
  box.style.display = blocked ? 'block' : 'none';
  const pn = document.getElementById('period-note');
  const say = !blocked && (det.period !== 'week' || det.confidence !== 'high');
  pn.textContent = say ? [det.reason, ...det.notes].join(' ') : '';
  pn.style.display = say ? 'block' : 'none';
  if (!blocked) return;
  document.getElementById('duration-msg').textContent = `${det.message} Nothing has been sent.`;
  document.getElementById('duration-ask').textContent = `Please download the log below and email it to ${SUPPORT_EMAIL}, so your card period can be added.`;
  document.getElementById('btn-configure').disabled = true;
  const n = state.cardDuration.missingMonths; // the weekly "N weeks with no card, set up a batch" line would contradict the note
  document.getElementById('missing-note').textContent = n > 0 ? `eProfiling lists ${n} ${n === 1 ? 'month' : 'months'} with no card.` : '';
  logDiag('card_period_unsupported', `${state.cardDuration.value}: batch stopped before Configure`);
}
// The periods the Connect preview plans: eProfiling's missing weeks for a weekly account (unchanged), else its months or paired
// fortnights at the normal week's hours (no days off, as the weekly preview).
function previewPeriods(config) {
  const det = state.cardPeriod;
  if (!det || det.blocked || det.period === 'week') return state.missingWeeks || [];
  const t = String((state.user && state.user.training_start_date) || '').slice(0, 10);
  return applyCalendar(buildPeriods(det, { weeks: state.missingWeeks, months: state.missingMonths, notAfter: yesterdayIso(), trainingStart: t }), null, config);
}

// A labelled meter (Result screen projections).
function progressBar(container, label, current, max, extra) {
  const pct = max ? Math.min(100, Math.round((current / max) * 100)) : 0;
  const row = elWith('div', 'proj');
  const head = elWith('div', 'proj-h');
  head.append(elWith('span', '', label), elWith('span', '', `${Math.round(current).toLocaleString()} / ${max.toLocaleString()}${extra || ''}`));
  const track = elWith('div', 'meter');
  const fill = elWith('div', 'meter-fill' + (pct >= 100 ? ' go' : ''));
  fill.style.width = `${pct}%`;
  track.appendChild(fill);
  row.append(head, track);
  container.appendChild(row);
}

// Short "what's left" summary for one unit.
function unitGapSummary(gd, unit) {
  const exp = gd.experienceGaps.filter(g => g.unit === unit).length;
  const demo = gd.demonstrationGaps.filter(g => g.unit === unit && g.occurrencesMet < g.minimumOccurrences).length;
  const parts = [];
  if (exp) parts.push(`${exp} point ${exp === 1 ? 'criterion' : 'criteria'}`);
  if (demo) parts.push(`${demo} demonstration${demo === 1 ? '' : 's'}`);
  return parts.join(' + ') || 'almost there';
}

// v1.6.0: the account's records of its qualification (lib/algorithm.js gapDataFromRecords), or null when there is only one.
const multiRecords = (gd) => (gd && gd.records && gd.records.length > 1 ? gd.records : null);
// One line per record under the hero, so 100 % on one record can't hide units still short on another.
function recordsBlock(recs) {
  const box = elWith('div', 'recs');
  recs.forEach(r => {
    const done = !r.openCore.length;
    const row = elWith('div', 'rec');
    const name = elWith('span', 'rec-name', r.label);
    name.appendChild(elWith('span', 'rec-code', r.code));
    const n = r.openCore.length;
    row.append(elWith('span', 'left-dot ' + (done ? 'done' : 'todo')), name,
      elWith('span', 'rec-st' + (done ? ' ok' : ''), done ? `Complete, ${r.coreComplete} of ${r.coreTotal}` : `${n} core ${n === 1 ? 'unit' : 'units'} short`));
    row.title = done ? `${r.code}: every core unit is complete.` : `${r.code}: ${r.coreComplete} of ${r.coreTotal} core units done. Still short: ${r.openCore.join(', ')}.`;
    box.appendChild(row);
  });
  box.appendChild(elWith('p', 'rec-note', 'eProfiling counts each record on its own. Smart Batch plans the core units of every record.'));
  return box;
}
// Which records a unit is still short in (experience or demonstration, waiting cards counted), for hover text. '' with one record.
function shortIn(gd, unit) {
  if (!multiRecords(gd)) return '';
  const recs = new Set([...gd.experienceGaps.filter(g => g.unit === unit), ...gd.demonstrationGaps.filter(g => g.unit === unit && g.occurrencesMet < g.minimumOccurrences)].map(g => g.record));
  return gd.records.filter(r => recs.has(r.code)).map(r => r.label).join(' and ');
}

// Screen 1 rundown: the core-progress hero, benchmark bar, and what's left.
function renderProgressOverview() {
  const gd = state.gapData;
  const p = gd.progress;
  document.getElementById('progress-overview').style.display = 'block';

  // The headline is the percentage the RTO quotes (per unit: floor of the average of experience %
  // and demonstration %, then averaged over the core units - exactly eProfiling's report bars).
  // Total core points can pass the last benchmark while units are still short, so points are a
  // sub-line, and the B1-B4 ticks light only when EVERY core area has hit that tier.
  const coreMax = (p.coreThresholds || []).slice(-1)[0] || 0;
  const unitsTotal = p.coreUnitsTotal || 0, unitsDone = p.coreUnitsComplete || 0;
  const areasAtTier = p.coreAreasAtBenchmark || []; // index = benchmark - 1, computed (and tested) in extractGapData
  const areaCount = (p.coreAreaBenchmarks || []).length;
  const tiersKnown = areasAtTier.length > 0 && areaCount > 0;
  const pct = unitsTotal ? Math.min(100, p.corePercent || 0)
    : (coreMax ? Math.min(100, Math.round((p.corePoints / coreMax) * 100)) : 0);

  // Hero: RTO percentage + units/points line + benchmark-segmented bar
  const coreEl = document.getElementById('core-progress');
  coreEl.innerHTML = '';
  const hero = elWith('div', 'hero');
  const big = elWith('div', 'big');
  big.appendChild(elWith('span', 'pct mono', `${pct}%`));
  const recs = multiRecords(gd);
  big.appendChild(elWith('span', 'of', unitsTotal ? (recs ? `core progress, ${recs.length === 2 ? 'both' : 'all ' + recs.length} records` : 'core progress') : 'of benchmark points'));
  hero.appendChild(big);

  const sub = elWith('div', 'sub');
  if (unitsTotal) sub.append(elWith('b', 'mono', `${unitsDone} of ${unitsTotal}`), document.createTextNode(' units done · '));
  sub.append(
    elWith('b', 'mono', Math.round(p.corePoints).toLocaleString()),
    document.createTextNode(` core points · working on benchmark ${p.currentBenchmark || '-'}`)
  );
  if (tiersKnown) sub.append(document.createTextNode(` · ${areasAtTier[areasAtTier.length - 1]} of ${areaCount} areas at the final benchmark`));
  hero.appendChild(sub);

  const bar = elWith('div', 'bar');
  const track = elWith('div', 'track');
  const fill = elWith('div', 'fill');
  fill.style.width = Math.min(100, pct) + '%';
  track.appendChild(fill);
  bar.appendChild(track);
  const ticks = elWith('div', 'ticks');
  (p.coreThresholds || []).forEach((t, i) => {
    const hit = tiersKnown ? areasAtTier[i] === areaCount : p.corePoints >= t;
    ticks.appendChild(elWith('span', hit ? 'hit' : '', 'B' + (i + 1)));
  });
  bar.appendChild(ticks);
  hero.appendChild(bar);
  coreEl.appendChild(hero);
  if (recs) coreEl.appendChild(recordsBlock(recs));

  // What's left
  const incompleteCore = p.units.filter(u => !u.complete && u.isCore);
  document.getElementById('core-left-count').textContent = String(incompleteCore.length);

  renderUnitsLeft(document.getElementById('incomplete-list'), gd, null, state.config || {});

  // Missing-weeks note
  const note = document.getElementById('missing-note');
  const w = periodKind() === 'week' ? state.missingWeeks.length : previewPeriods({ hoursPerWeek: 40 }).length;   // v1.5.0: months or fortnights
  note.innerHTML = '';
  if (incompleteCore.length === 0) {
    note.textContent = 'All your core units are done. Nice work.';
  } else if (w > 0) {
    note.append(
      document.createTextNode("You've got "),
      elWith('b', '', `${w} ${periodNoun(w)}`),
      document.createTextNode(' with no card. Set up a batch and Smart Batch aims every one at the gaps above.')
    );
  } else {
    note.textContent = `Set up a batch to fill any missing ${periodNoun(2)} and chip away at these.`;
  }
}

// --- Screen 2: Configure ---
// Plan options: tick-lists built from this account's own open units and the work areas its requirements use.
function checkedValues(id) { return [...document.querySelectorAll(`#${id} input:checked`)].map(i => i.value); }
// v1.6.0 round 2: the full record's open electives, all unticked unless the user ticked them before (sb-electives). Started ones
// (experience or demonstration above 0 %) show first; "Show all electives" adds the rest. A ticked one is planned after the core units.
const ELECTIVES_KEY = 'sb-electives';
function savedElectives() { try { const v = JSON.parse(localStorage.getItem(ELECTIVES_KEY) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch (e) { return []; } }
function initElectives(gd) {
  const box = document.getElementById('cfg-electives-box'), list = document.getElementById('cfg-electives'), more = document.getElementById('cfg-electives-all');
  const all = ((gd.optIn && gd.optIn.units) || []).slice().sort((a, b) => (b.started - a.started) || (b.percent - a.percent) || (a.unit < b.unit ? -1 : 1));
  box.hidden = !all.length; list.innerHTML = '';
  if (!all.length) return;
  const saved = new Set(savedElectives());
  let showAll = false;   // a saved unstarted elective still shows (it is ticked)
  const draw = () => {
    const keep = new Set(checkedValues('cfg-electives').concat(list.childElementCount ? [] : [...saved]));
    list.innerHTML = '';
    const shown = all.filter(u => showAll || u.started || keep.has(u.unit));
    if (!shown.length) list.appendChild(elWith('span', 'muted', 'None started yet'));
    shown.forEach(u => {
      const l = elWith('label', 'check el');
      const i = document.createElement('input'); i.type = 'checkbox'; i.value = u.unit; i.checked = keep.has(u.unit);
      i.addEventListener('change', () => { try { localStorage.setItem(ELECTIVES_KEY, JSON.stringify(checkedValues('cfg-electives'))); } catch (e) { /* storage unavailable */ } });
      const t = elWith('span', '', `${u.unit} (${Math.min(100, Math.floor(u.percent || 0))} %)`);
      if (u.name) t.appendChild(elWith('span', 'el-name', u.name));
      l.append(i, t); list.appendChild(l);
    });
    const rest = all.length - all.filter(u => u.started).length;
    more.hidden = !rest;
    more.textContent = showAll ? 'Show started electives only' : `Show all electives (${rest} not started)`;
  };
  more.onclick = () => { showAll = !showAll; draw(); };
  draw();
}
// The gapData Review plans from: the loaded one plus the electives ticked in Plan options (withElectives: the same object when none).
const planGd = () => withElectives(state.gapData, (state.config && state.config.electives) || []);
function fillOptionList(id, values, labelOf) {
  const box = document.getElementById(id); box.innerHTML = '';
  if (!values.length) { box.appendChild(elWith('span', 'muted', 'None needed')); return; }
  values.forEach(v => {
    const l = elWith('label', 'check');
    const i = document.createElement('input'); i.type = 'checkbox'; i.value = v;
    l.append(i, document.createTextNode(' ' + (labelOf ? labelOf(v) : v)));
    box.appendChild(l);
  });
}
function initPlanOptions() {
  const gd = state.gapData; if (!gd) return;
  fillOptionList('cfg-focus', gd.progress.units.filter(u => !u.complete && u.isCore).map(u => u.unit));
  initElectives(gd);
  const areas = new Set();
  gd.experienceGaps.forEach(c => c.options.forEach(o => { if (!o.notOffered) areas.add(o.workArea); }));   // v1.6.1: only areas the card form offers
  gd.demonstrationGaps.forEach(d => (d.workAreas && d.workAreas.length ? d.workAreas : [d.workArea]).forEach(a => a && areas.add(a)));
  fillOptionList('cfg-exclude', [...areas].sort());
}
// Weeks: "All missing weeks" runs from the apprenticeship start (eProfiling's training_start_date) to last Sunday, so the
// week still being worked is never filled. "Pick dates" is the old manual range, pre-filled with the same span.
const WEEKS_MODE_KEY = 'sb-weeks-mode', NOTE_KEY = 'sb-note';
function localIso(d) { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
// local calendar arithmetic (setDate), so a daylight-saving change never skips or repeats a day (content check 11); `now` is for tests
function lastSundayIso(now) { const d = now ? new Date(now) : new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 1); return localIso(d); }
// v1.5.0: a month or fortnight is only filled once it has ended (yesterday or earlier), so the period still being worked never is
function yesterdayIso(now) { const d = now ? new Date(now) : new Date(); d.setDate(d.getDate() - 1); return localIso(d); }
function autoRange() {
  const start = String((state.user && state.user.training_start_date) || '').slice(0, 10);
  return { start: /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : '2000-01-01', end: lastSundayIso(), known: !!start };
}
function weeksMode() { return document.getElementById('cfg-weeks-pick').checked ? 'pick' : 'auto'; }
function applyWeeksMode() {
  const pick = weeksMode() === 'pick';
  document.getElementById('weeks-dates').style.display = pick ? 'grid' : 'none';
  document.getElementById('weeks-auto-hint').style.display = pick ? 'none' : 'block';
  try { localStorage.setItem(WEEKS_MODE_KEY, weeksMode()); } catch (e) { /* ignore */ }
}
// Plan options "Card period" (v1.5.0): weekly or monthly by choice only where the RTO accepts any dates (eProfiling's ANY); otherwise
// the setting (or the account's own cards) decides and the field says so instead of offering a choice that eProfiling would refuse.
function initPeriodOption() {
  const base = detectCardPeriod({ cardDuration: state.cardDuration, recentCards: state.recentCards });
  const can = periodOverridable(base);
  const sel = document.getElementById('cfg-period');
  sel.style.display = can ? '' : 'none';
  if (can) { sel.value = state.periodChoice || 'auto'; sel.options[0].textContent = `Automatic (${{ month: 'calendar-month', fortnight: 'fortnightly' }[base.period] || 'weekly'} cards)`; }
  sel.onchange = () => { state.periodChoice = sel.value || 'auto'; refreshPeriod(); renderPeriodDetected(); };   // v1.5.1: the badge follows the choice
  document.getElementById('cfg-period-hint').textContent = can
    ? 'Your RTO accepts any card dates, so you can choose. The first card is always sent alone to check.'
    : base.blocked ? base.message : `${base.reason} ${base.setting.known ? `eProfiling's setting (${base.setting.value}) decides, so it can't be changed here.` : "Only an RTO that accepts any card dates lets you choose, and eProfiling didn't say yours does."}`;
}
// v1.5.1: say plainly which card period Smart Batch detected, above "All missing weeks / Pick dates". High confidence (RTO setting) is a
// tick; a guess from the account's own cards or a fallback is amber, with the reason, so the user can check it (Plan options can switch under ANY).
function renderPeriodDetected() {
  const det = state.cardPeriod || refreshPeriod();
  const box = document.getElementById('period-detected');
  if (!det || det.blocked || !det.period) { box.style.display = 'none'; return; }
  const word = { week: 'Weekly', fortnight: 'Fortnightly', month: 'Monthly' }[det.period] || 'Weekly';
  const chosen = det.decision === 'override';
  document.getElementById('period-detected-title').textContent = chosen ? `${word} cards chosen` : `${word} submission detected`;
  document.getElementById('period-detected-why').textContent = det.reason;
  box.className = 'detected' + (det.confidence === 'high' || chosen ? '' : ' check');
  box.style.display = 'flex';
}
function initConfigure() {
  initPlanOptions();
  initPeriodOption();
  const range = autoRange();
  const noun = periodNoun(1);
  document.getElementById('weeks-h').textContent = noun === 'week' ? 'Weeks' : noun === 'month' ? 'Months' : 'Fortnights';
  renderPeriodDetected();
  document.getElementById('weeks-auto-label').textContent = `All missing ${periodNoun(2)}`;
  document.querySelector('#btn-scan .btn-text').textContent = `Scan my ${periodNoun(2)}`;
  document.getElementById('weeks-auto-hint').textContent = range.known
    ? `Every ${noun} eProfiling has no card for, from your apprenticeship start (${monthYear(range.start)}) to ${noun === 'week' ? 'last Sunday' : `the last ${noun} that has ended`}.`
    : `Every ${noun} eProfiling has no card for, up to ${noun === 'week' ? 'last Sunday' : `the last ${noun} that has ended`}.`;
  ['cfg-start-date', 'cfg-end-date'].forEach((id, i) => { const el = document.getElementById(id); if (!el.value) el.value = i ? range.end : (range.known ? range.start : ''); });
  let mode = 'auto';
  try { mode = localStorage.getItem(WEEKS_MODE_KEY) || 'auto'; } catch (e) { /* ignore */ }
  document.getElementById(mode === 'pick' ? 'cfg-weeks-pick' : 'cfg-weeks-auto').checked = true;
  applyWeeksMode();

  // Organisation card rules: a required note gets a field; a required location (not settable from here) gets a plain warning.
  const rules = state.orgRules || {};
  document.getElementById('cfg-note-wrap').style.display = rules.noteRequired ? 'block' : 'none';
  if (rules.noteRequired && !document.getElementById('cfg-note').value) { try { document.getElementById('cfg-note').value = localStorage.getItem(NOTE_KEY) || ''; } catch (e) { /* ignore */ } }
  const rw = document.getElementById('cfg-rules-warn');
  rw.textContent = rules.locationRequired ? 'Your organisation asks for a location on every card. Smart Batch cannot set one, so eProfiling may refuse these cards. If it does, add them in eProfiling instead.' : '';
  rw.style.display = rules.locationRequired ? 'block' : 'none';

  // Populate who signs off: two groups, the way eProfiling's card form lists them. The default is the first supervisor; an admin
  // account (it passes cards on to a supervisor) is only the default when it is the only choice. A choice made earlier is kept.
  const select = document.getElementById('cfg-supervisor');
  const prev = select.value;
  select.innerHTML = '';
  [['Supervisors', state.supervisors], ['Admin accounts (they pass cards on to a supervisor)', state.adminAccounts]].forEach(([label, group]) => {
    const ids = Object.keys(group || {});
    if (!ids.length) return;
    const og = document.createElement('optgroup');
    og.label = label;
    ids.forEach(id => {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = group[id] || id.substring(0, 8) + '...';
      og.appendChild(opt);
    });
    select.appendChild(og);
  });

  if (!select.options.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No supervisors found';
    select.appendChild(opt);
  }
  select.value = [...select.options].some(o => o.value === prev && prev) ? prev : defaultSignOff();
  select.onchange = updateSignOffHint;
  updateSignOffHint();

  restoreSettings(); // state (employer's, or remembered) + days-off toggles
}

// Sign-off choices (content.js resolveSupervisors): supervisors first, an admin account only when there is no supervisor.
const defaultSignOff = () => Object.keys(state.supervisors || {})[0] || Object.keys(state.adminAccounts || {})[0] || '';
const isAdminAccount = (id) => !!id && Object.prototype.hasOwnProperty.call(state.adminAccounts || {}, id);
const signOffName = (id) => (state.supervisors || {})[id] || (state.adminAccounts || {})[id] || 'your supervisor';
function updateSignOffHint() {
  const hint = document.getElementById('cfg-supervisor-hint');
  hint.hidden = !isAdminAccount(document.getElementById('cfg-supervisor').value);
}

async function scanAndCalculate() {
  state.periodChoice = document.getElementById('cfg-period').style.display === 'none' ? 'auto' : (document.getElementById('cfg-period').value || 'auto');
  refreshPeriod();
  if (!periodOk()) { showScreen('connect'); applyCardDurationGate(); return; } // never plan cards whose period could not be worked out
  const range =weeksMode() === 'auto' ? autoRange() : { start: document.getElementById('cfg-start-date').value, end: document.getElementById('cfg-end-date').value };
  const startDate = range.start, endDate = range.end;
  const noteRequired = !!(state.orgRules && state.orgRules.noteRequired);
  const note = noteRequired ? document.getElementById('cfg-note').value.trim() : '';
  const supervisorId = document.getElementById('cfg-supervisor').value;
  const rawHours = parseFloat(document.getElementById('cfg-hours').value);
  const supportLevel = document.getElementById('cfg-support').value;
  const jurisdiction = document.getElementById('cfg-state').value;
  const skipPublicHolidays = document.getElementById('cfg-skip-ph').checked;
  const skipRdos = document.getElementById('cfg-skip-rdo').checked;
  const skipShutdowns = document.getElementById('cfg-skip-shut').checked;
  const hoursMode = document.getElementById('cfg-hours-mode').value || 'auto';
  const satHours = parseFloat(document.getElementById('cfg-sat').value) || 0;
  const sunHours = parseFloat(document.getElementById('cfg-sun').value) || 0;

  // Validation
  const errorEl = document.getElementById('cfg-error');
  if (!startDate || !endDate) {
    errorEl.textContent = 'Pick a week range first.';
    errorEl.style.display = 'block';
    return;
  }
  if (startDate > endDate) {
    errorEl.textContent = 'The start date is after the end date.';
    errorEl.style.display = 'block';
    return;
  }
  if (noteRequired && !note) {
    errorEl.textContent = 'Your organisation needs a note on every work line. Add one above.';
    errorEl.style.display = 'block';
    return;
  }
  if (noteRequired) { try { localStorage.setItem(NOTE_KEY, note); } catch (e) { /* ignore */ } }
  if (!jurisdiction && (skipPublicHolidays || skipRdos || skipShutdowns)) {
    errorEl.textContent = 'Pick your state so the right holiday calendar is used.';
    errorEl.style.display = 'block';
    return;
  }
  if (!supervisorId) {
    errorEl.textContent = "Pick who's signing off.";
    errorEl.style.display = 'block';
    return;
  }
  if (!rawHours || rawHours < 1 || rawHours > 60) {
    errorEl.textContent = 'Hours a week has to be between 1 and 60.';
    errorEl.style.display = 'block';
    return;
  }
  if (!Number.isInteger(rawHours)) {
    errorEl.textContent = 'Hours has to be a whole number.';
    errorEl.style.display = 'block';
    return;
  }
  if (satHours < 0 || satHours > 24 || sunHours < 0 || sunHours > 24) {
    errorEl.textContent = 'Sat / Sun hours have to be between 0 and 24.';
    errorEl.style.display = 'block';
    return;
  }
  errorEl.style.display = 'none';

  // Button loading state
  const scanBtn = document.getElementById('btn-scan');
  scanBtn.classList.add('btn-loading');
  scanBtn.disabled = true;

  document.getElementById('weeks-loading').style.display = 'block';

  // Find missing weeks and, in parallel, the days off for the picked range (padded six days: a week
  // that starts inside the range can end after it). Skipped when no Days-off toggle is on.
  // The normal week by day: weekdays from "Hours a week", weekends from the Sat/Sun boxes unless the
  // apprentice types weekend hours week by week (then the template weekend is 0 and typed hours are extra work).
  const d = rawHours / 5;
  const dayHours = [d, d, d, d, d, hoursMode === 'weekend' ? 0 : satHours, hoursMode === 'weekend' ? 0 : sunHours];
  const config = {
    supervisorId, supportFloor: supportLevel, jurisdiction, skipPublicHolidays, skipRdos, skipShutdowns,
    maxEntries: Number(document.getElementById('cfg-lines').value) || 3, focusUnits: checkedValues('cfg-focus'), excludeAreas: checkedValues('cfg-exclude'), electives: checkedValues('cfg-electives'),
    note, catalogue: state.catalogue,
    hoursMode, dayHours, hoursPerWeek: Math.round(dayHours.reduce((s, x) => s + x, 0) * 100) / 100
  };
  state.calendarAttempted = skipPublicHolidays || skipRdos || skipShutdowns;
  const [resp, cal] = await Promise.all([
    sendToBackground({ type: 'FIND_MISSING_WEEKS', userId: state.userId, startDate, endDate }),
    state.calendarAttempted ? loadCalendar(jurisdiction) : null
  ]);
  state.calendarFailed = state.calendarAttempted && cal === null;
  state.calendarCovers = cal && cal.editions && cal.editions.length
    ? { from: cal.editions.map(e => e.covers.from).sort()[0], to: cal.editions.map(e => e.covers.to).sort().slice(-1)[0] }
    : null;

  // Reset button state
  scanBtn.classList.remove('btn-loading');
  scanBtn.disabled = false;

  if (!resp || !resp.ok) {
    logDiag('scan_failed', resp?.error);
    errorEl.textContent = resp?.error || "Couldn't check your weeks. Give it another crack.";
    errorEl.style.display = 'block';
    document.getElementById('weeks-loading').style.display = 'none';
    return;
  }

  state.config = config;
  state.cal = cal;
  // v1.5.0: the periods for this account (weekly: eProfiling's missing weeks exactly as before; monthly: its missing months; fortnightly:
  // the missing weeks paired), kept with their sources so the pre-flight can rebuild them (healPlan)
  const t = String((state.user && state.user.training_start_date) || '').slice(0, 10);
  state.periodSources = { weeks: resp.data, months: resp.months || [], notAfter: yesterdayIso(), trainingStart: t };
  state.missingWeeks = applyCalendar(buildPeriods(state.cardPeriod, state.periodSources), cal, config);
  logDiag('scan', `${periodKind()}: ${(resp.data || []).length} missing weeks, ${(resp.months || []).length} missing months -> ${state.missingWeeks.length} cards to fill${state.missingWeeks.some(p => p.derived) ? ' (months taken from the missing weeks)' : ''}`);
  // Plan one card per period against eProfiling's real gaps (fully-off periods become leave cards).
  logDiag('electives', diagElectivesLine(state.gapData, config.electives));   // v1.6.0: the full record's electives offered and chosen
  state.batchResult = generateBatch({ gapData: planGd(), missingWeeks: state.missingWeeks, config });

  document.getElementById('weeks-loading').style.display = 'none';

  if (state.missingWeeks.length === 0) {
    const none = `No missing ${periodNoun(2)}`;
    errorEl.textContent = weeksMode() === 'auto' ? `${none} - you're all caught up.` : `${none} in that range - you're all caught up.`;
    errorEl.style.display = 'block';
    return;
  }

  initHours();
  showScreen('hours');
}

// --- Screen 3: Hours by day (v1.1.0) ---
// One row per missing week, pre-filled from the normal week with calendar days off zeroed. The
// weekend mode decides which boxes can be typed into; every mode feeds the same per-day model.
// v1.5.0: one layout for every period, sized to fit the popup (fixed columns, no sideways scroll; the Leave column was cut off before).
// A week is one row of seven days (as before). A fortnight is two rows of seven days, its Work and Leave spanning both. A month is one
// row of seven WEEKDAY boxes ("every Monday of this month"), spread over the month's real dates (fillPeriodDays), with its calendar
// days off listed under it: no 31-box row.
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
let hoursInputs = []; // [periodIndex] -> { inputs: [input elements], weekdays: true for a month, tot, leave }
const hoursText1 = (h) => `${Math.round(h * 10) / 10}h`;   // one decimal on screen (a month can total 167.25 h); the card keeps the exact figure
function initHours() {
  const mode = state.config.hoursMode || 'auto';
  const editable = (day) => mode === 'manual' || (mode === 'weekend' && day >= 5);
  const kind = periodKind(), each = kind === 'week' ? 'each week' : `each ${kind}`;
  document.getElementById('hours-note').textContent = (mode === 'auto'
    ? 'Your normal week, with calendar days off taken out. Change the weekend setting on the last screen to type hours yourself.'
    : mode === 'weekend' ? `Type the Saturday and Sunday hours you worked ${each}. Weekdays follow your normal week.`
      : 'Type the hours you worked each day. Anything under your normal week goes on the card as Leave/Training.')
    + (kind === 'month' ? ' Each box is the hours on every one of that weekday in the month; days off are listed under the month.' : '');
  const grid = document.getElementById('hours-grid');
  grid.innerHTML = '';
  const cols = elWith('colgroup');
  ['c-wk', ...DAY_NAMES.map(() => 'c-day'), 'c-tot', 'c-lv'].forEach(c => cols.appendChild(elWith('col', c)));
  grid.appendChild(cols);
  const head = elWith('tr');
  [kind === 'month' ? 'Month' : kind === 'fortnight' ? 'From' : 'Week', ...DAY_NAMES, 'Work', 'Leave'].forEach(t => head.appendChild(elWith('th', '', t)));
  grid.appendChild(head);
  const box = (h, day, pi) => {
    const inp = elWith('input');
    inp.type = 'number'; inp.min = '0'; inp.max = '24'; inp.step = '0.5'; inp.value = String(h);
    inp.disabled = !editable(day);
    inp.addEventListener('input', () => refreshHoursRow(pi));
    return inp;
  };
  const tpl = dayTemplate(state.config);
  hoursInputs = state.missingWeeks.map((w, pi) => {
    const month = w.kind === 'month';
    const rows = month ? 1 : Math.max(1, Math.round(w.worked.length / 7));
    const values = month ? tpl : w.worked;
    const inputs = [];
    let tot = null, leave = null;
    for (let r = 0; r < rows; r++) {
      const tr = elWith('tr', r ? 'cont' : '');
      // compact labels so the column stays narrow: "7 SEP" for a week (and each fortnight row), "JUL 26" for a month
      tr.appendChild(elWith('td', 'wk', r ? formatWeek(addDays(w.start, 7 * r)).replace(/^WK /, '') : (month ? formatPeriod(w).replace(/ \d\d(\d\d)$/, ' $1') : formatWeek(w.start).replace(/^WK /, ''))));
      for (let d = 0; d < 7; d++) { const inp = box(values[r * 7 + d], d, pi); inputs.push(inp); tr.appendChild(elWith('td')).appendChild(inp); }
      if (!r) {
        tot = tr.appendChild(elWith('td', 'tot', hoursText1(w.hours)));
        leave = tr.appendChild(elWith('td', 'leave', w.offHours ? hoursText1(w.offHours) : '-'));
        if (rows > 1) { tot.rowSpan = rows; leave.rowSpan = rows; }
      }
      grid.appendChild(tr);
    }
    if (month && (w.offDays || []).length) {
      const tr = elWith('tr', 'cont');
      const td = tr.appendChild(elWith('td', 'offs', `Off: ${w.offDays.map(o => `${shortDate(o.date)} ${o.label}`).join(', ')}`));
      td.colSpan = 10;
      grid.appendChild(tr);
    }
    return { inputs, weekdays: month, tot, leave };
  });
}
function readHoursGrid() {
  return state.missingWeeks.map((w, pi) => {
    const vals = hoursInputs[pi].inputs.map(inp => Math.min(24, Math.max(0, parseFloat(inp.value) || 0)));
    return { ...w, worked: hoursInputs[pi].weekdays ? fillPeriodDays(w, vals) : vals };
  });
}
function refreshHoursRow(pi) {
  const [row] = applyHours([readHoursGrid()[pi]], state.config);
  const h = hoursInputs[pi];
  if (!h || !h.tot) return;
  h.tot.textContent = hoursText1(row.hours);
  h.leave.textContent = row.offHours ? hoursText1(row.offHours) : '-';
}
// Pre-flight before Review: eProfiling's own date check on every week (a taken week, often a hidden draft, is left out
// and listed), then every card line against eProfiling's catalogue and the organisation's rules (checkCards).
// v1.5.0 SELF-HEALING pre-flight (the reviewer's question: why did pre-flight not catch the monthly refusals? It only asked eProfiling
// about overlaps, and nothing read the card period). Now: (a) the period is detected (refreshPeriod, on load and scan); (b) the cards are
// built and their dates checked against the period's rule BEFORE anything is asked of eProfiling, and rebuilt with the right period if
// they break it (healPlan) instead of blocking; (c) eProfiling's date check gets each period's real start and end; (d) Review says which
// period and why; (e) the send's first card is a canary (content.js). A card that still breaks the rule blocks Send (checkCards period).
async function continueFromHours() {
  let weeks = applyHours(readHoursGrid(), state.config);
  const err = document.getElementById('hours-error');
  const btn = document.getElementById('btn-hours-continue');
  err.style.display = 'none';
  refreshPeriod();
  const heal = healPlan({ gapData: planGd(), periods: weeks, config: state.config, det: state.cardPeriod, sources: state.periodSources || { weeks },
    prepare: (p) => applyCalendar(p, state.cal, state.config) });
  state.healed = heal.healed ? { was: heal.was.bad.length, first: heal.was.bad[0], now: heal.periods.length, ok: heal.check.ok } : null;
  if (heal.healed) {
    weeks = heal.periods;
    logDiag('preflight_heal', `${state.healed.was} cards broke the ${periodKind()} rule (first ${state.healed.first.start} to ${state.healed.first.end}); rebuilt as ${weeks.length} ${periodNoun(weeks.length)}, ${heal.check.ok ? 'now fine' : 'still broken'}`);
  }
  btn.classList.add('btn-loading'); btn.disabled = true;
  const check = await sendToBackground({ type: 'CHECK_WEEKS', userId: state.userId, weeks: weeks.map(w => ({ start: w.start, end: w.end })) });
  btn.classList.remove('btn-loading'); btn.disabled = false;
  const checked = !!(check && check.ok);
  if (!checked) logDiag('check_weeks_failed', check && check.error);
  const results = checked ? check.data : [];
  const taken = new Set(results.filter(r => r.overlapping === true).map(r => r.start));
  state.missingWeeks = weeks.filter(w => !taken.has(w.start));
  if (!state.missingWeeks.length) {
    err.textContent = `Every one of these ${periodNoun(2)} already has a card in eProfiling (often a draft). Nothing to send.`;
    err.style.display = 'block';
    return;
  }
  state.batchResult = generateBatch({ gapData: planGd(), missingWeeks: state.missingWeeks, config: state.config });
  // a weekly account keeps its v1.4.1 checks exactly (no period problems can arise for Monday-Sunday cards on a weekly decision)
  const long = periodKind() !== 'week';
  state.preflight = {
    checked, weeks: weeks.length,
    taken: [...taken],
    unknown: checked ? results.filter(r => r.overlapping === null).length : weeks.length,
    problems: checkCards(state.batchResult.cards, { catalogue: state.catalogue, rules: state.orgRules, period: state.cardPeriod, ...(long ? { hourCap: state.hourCap } : {}) })
  };
  logDiag('preflight', `${weeks.length} ${periodNoun(weeks.length)}, ${taken.size} taken, ${state.preflight.unknown} unchecked, ${state.preflight.problems.length} problems`);
  logDiag('period', diagPeriodLine(state.cardPeriod, state.hourCap));
  diagProblemLines(state.preflight.problems).forEach(line => logDiag('preflight_problem', line)); // the texts, not just the count (v1.4.1)
  initReview();
  showScreen('review');
}

// --- Screen 3: Review ---
// Build a text node safely (API-derived strings are interpolated as textContent, never HTML).
function elWith(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

// "2025-12-22" -> "WK 22 DEC" (string parse, no Date/timezone)
function formatWeek(iso) {
  const parts = String(iso).split('-');
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  return `WK ${parseInt(parts[2], 10)} ${months[parseInt(parts[1], 10) - 1] || ''}`;
}

// Per-unit summary of what a unit still needs AFTER the batch.
function remainingSummary(remaining, unit) {
  const exp = remaining.experienceCriteria.filter(c => c.unit === unit).length;
  const demo = remaining.demonstrationElements.filter(e => e.unit === unit).length;
  const parts = [];
  if (exp) parts.push(`${exp} point ${exp === 1 ? 'criterion' : 'criteria'}`);
  if (demo) parts.push(`${demo} demo${demo === 1 ? '' : 's'}`);
  return parts.join(' + ');
}

// --- Status view (shared by Connect and Review) ---
function todayIso() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function shortDate(iso) {
  return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}
function monthYear(iso) {
  return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-AU', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}
// ---- Unit squares, tooltips and the unit detail (one renderer, shared by Connect, Review and the Units-left drop-downs) ----
const STATE_LABEL = {
  done: 'Done: complete in eProfiling',
  pend: 'Finished once your waiting cards are approved (estimate)',
  closes: 'Finished by this plan once its cards are approved',
  moves: 'Moved forward by this plan, not finished yet',
  todo: 'Still to go: nothing counted yet'
};
const STATE_SHORT = { done: 'Done', pend: 'Waiting cards', closes: 'This plan', moves: 'Moving', todo: 'Not yet' };
const trainingGovUrl = (unit) => `https://training.gov.au/training/details/${encodeURIComponent(unit)}`;
const num = (n, d = 0) => Number(n).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const hoursText = (h) => (h < 0.05 ? '0 h' : `${num(Math.ceil(h * 2) / 2, 1)} h`);
const ctxOf = () => ({ gd: state.gapData, result: null, config: state.config || {} });

function table(headers, rows, cls) {
  const t = elWith('table', 'dtable' + (cls ? ' ' + cls : ''));
  const head = elWith('tr', ''); headers.forEach(h => head.appendChild(elWith('th', '', h))); t.appendChild(elWith('thead', '')).appendChild(head);
  const body = elWith('tbody', ''); rows.forEach(r => { const tr = elWith('tr', ''); r.forEach(c => tr.appendChild(elWith('td', '', c))); body.appendChild(tr); }); t.appendChild(body);
  return t;
}
function pctBar(label, pct) {
  const w = elWith('div', 'pbar');
  w.appendChild(elWith('span', 'pbar-l', label));
  const track = elWith('div', 'pbar-t'), fill = elWith('div', 'pbar-f'); fill.style.width = Math.max(0, Math.min(100, pct || 0)) + '%'; track.appendChild(fill); w.appendChild(track);
  w.appendChild(elWith('span', 'pbar-n mono', pct === null || pct === undefined ? '-' : `${Math.floor(pct)}%`));
  return w;
}
// Everything about one unit: where it stands, what is required, what this plan does, and the cheapest way to close it.
function renderUnitDetail(host, brief) {
  host.innerHTML = '';
  if (!brief) { host.appendChild(elWith('p', 'note', 'No detail available for this unit.')); return; }
  const head = elWith('div', 'ud-head');
  head.appendChild(elWith('span', 'left-dot ' + brief.state));
  head.appendChild(elWith('strong', 'ud-code', brief.unit));
  head.appendChild(elWith('span', 'ud-badge', brief.isCore ? 'Core unit' : 'Elective'));
  host.appendChild(head);
  host.appendChild(elWith('p', 'ud-state', STATE_LABEL[brief.state]));
  if (brief.records) {
    // v1.6.0: the unit in each record that lists it (now = approved in eProfiling)
    const rs = elWith('div', 'ud-recs');
    brief.records.forEach(r => {
      const short = r.demosNow + r.criteriaNow;
      const parts = [r.demosNow && `${r.demosNow} ${r.demosNow === 1 ? 'demonstration' : 'demonstrations'}`, r.criteriaNow && `${r.criteriaNow} points ${r.criteriaNow === 1 ? 'requirement' : 'requirements'}`].filter(Boolean);
      const line = elWith('div', 'rec');
      line.append(elWith('span', 'left-dot ' + (short ? 'todo' : 'done')), elWith('span', 'rec-name', r.label), elWith('span', 'rec-st' + (short ? '' : ' ok'), short ? `${parts.join(' and ')} short` : 'Complete'));
      line.title = r.code;
      rs.appendChild(line);
    });
    host.appendChild(rs);
  }
  // eProfiling's own count of the cards counting toward the unit, asked of each record with its own id and unit code (v1.6.0)
  loadUnitCards(brief.unit).forEach(({ label, ask }) => {
    const counting = elWith('div', 'ud-counting', 'Checking which of your cards already count...');
    host.appendChild(counting);
    ask.then(d => {
      if (!d) { counting.remove(); return; }
      counting.textContent = '';
      const demosMet = d.demonstrations.filter(x => x.needed && x.met >= x.needed).length;
      counting.append(document.createTextNode(`Already counting in eProfiling${brief.records && label ? ` (${label.toLowerCase()})` : ''}: `), elWith('b', '', `${d.experienceCards} ${d.experienceCards === 1 ? 'card' : 'cards'}`),
        document.createTextNode(` toward its points${d.demonstrations.length ? `, ${demosMet} of ${d.demonstrations.length} demonstration requirements met` : ''}.`));
    });
  });
  const stand = elWith('div', 'ud-sec');
  stand.appendChild(elWith('div', 'ud-h', 'Where you stand'));
  stand.appendChild(pctBar('Points', brief.percent.experience));
  stand.appendChild(pctBar('Demonstrations', brief.percent.demonstration));
  host.appendChild(stand);

  if (brief.experience.length) {
    const sec = elWith('div', 'ud-sec');
    sec.appendChild(elWith('div', 'ud-h', 'Points still required'));
    // Per work area (lib/algorithm.js areaPointsGap): points held in eProfiling, the waiting cards' estimate apart, what is needed,
    // what is left once both count, and the extra hours a line at the chosen support level needs ("~" unless the points are verified).
    const gaps = brief.experience.flatMap(c => c.options.map(o => o.gap));
    const showWaiting = gaps.some(x => x.waiting > 0);
    const est = gaps.some(x => x.estimated);
    brief.experience.forEach(c => {
      sec.appendChild(elWith('p', 'ud-note', `${c.recordLabel ? `${c.recordLabel}: n` : 'N'}eeds the target in ${c.minimumWorkAreas === 1 ? 'at least 1' : c.minimumWorkAreas} of these work areas${c.metAfter ? ' (this plan covers it)' : ''}:`));
      const t = table(['Work area', 'Have', ...(showWaiting ? ['Waiting'] : []), 'Need', 'Left', 'Extra'], c.options.map(o => {
        const x = o.gap;
        const extra = x.left <= 0 ? 'done' : x.hours === null ? '-' : `${x.estimated ? '~' : ''}${num(x.hours, 1)} h`;
        return [o.workArea, num(x.held), ...(showWaiting ? [x.waiting > 0 ? `+${num(x.waiting)}` : '-'] : []), num(x.required), x.left > 0 ? num(Math.ceil(x.left)) : '0', extra];
      }), 'ud-pts');
      // hover a row for what this plan does to that area
      [...t.tBodies[0].rows].forEach((tr, i) => { const o = c.options[i]; tr.title = `${o.workArea}\nAfter this plan: ${num(o.afterPlan)} of ${num(o.required)} points${o.shortfallAfter > 0 ? ` (${num(Math.ceil(o.shortfallAfter))} short)` : ', target reached'}`; });
      sec.appendChild(t);
    });
    const lvl = (gaps[0] || {}).level || '';
    sec.appendChild(elWith('p', 'ud-note', `Have: approved in eProfiling.${showWaiting ? ' Waiting: your cards waiting for approval (an estimate, not counted by eProfiling yet).' : ''} Left and Extra count ${showWaiting ? 'both' : 'what you have'}. Extra: hours in that area at ${lvl} support to close the gap${est ? ', about (~)' : ''}.`));
    host.appendChild(sec);
  }
  if (brief.demonstration.length) {
    const sec = elWith('div', 'ud-sec');
    sec.appendChild(elWith('div', 'ud-h', 'Demonstrations still required'));
    brief.demonstration.forEach((d, di) => {
      const blk = elWith('div', 'dreq');
      if (d.recordLabel) blk.appendChild(elWith('span', 'rec-tag', d.recordLabel));
      blk.appendChild(elWith('div', 'dreq-t', /[a-z0-9]/i.test(d.element || '') ? d.element : `Requirement ${di + 1} (no name in eProfiling)`));   // the full record has some blank ones
      blk.appendChild(elWith('div', 'dreq-m mono', `Have ${d.approvedMet}${d.withWaiting > d.approvedMet ? ` (+${d.withWaiting - d.approvedMet} waiting)` : ''}${d.afterPlan > d.withWaiting ? ` (+${d.afterPlan - d.withWaiting} this plan)` : ''} of ${d.needed}${d.stillNeeded ? `, ${d.stillNeeded} still to log` : ', covered'}`));
      const how = [d.supportText, d.equipment && `tasks: ${d.equipment}`, d.roleSpecifics.length && `activity: ${d.roleSpecifics.join(', ')}`, d.workArea && `log it in "${d.workArea}"${d.otherWorkAreas.length ? ` (also allowed: ${d.otherWorkAreas.join(', ')})` : ''}`,
        d.anyArea && 'any work area counts', d.notOffered && "eProfiling's card form doesn't offer any work area this requirement allows, so Smart Batch can't plan it"].filter(Boolean).map(x => x.charAt(0).toUpperCase() + x.slice(1)).join('. ') + '.';
      blk.appendChild(elWith('div', 'dreq-h', how));
      sec.appendChild(blk);
    });
    host.appendChild(sec);
  }
  if (brief.plan.length) {
    const sec = elWith('div', 'ud-sec');
    sec.appendChild(elWith('div', 'ud-h', 'What this plan does for it'));
    brief.plan.forEach(pl => sec.appendChild(elWith('p', 'ud-line', `Week of ${shortDate(pl.weekStart)}: ${num(pl.hours, 1)} h of "${pl.workArea}" (about ${num(pl.est)} points)${pl.finishesUnit ? ', finishes the unit' : pl.crossesMark ? ', crosses a points mark' : pl.closesElement ? ', completes a demonstration' : ''}.`)));
    host.appendChild(sec);
  }
  const best = elWith('div', 'ud-sec');
  best.appendChild(elWith('div', 'ud-h', 'Best way to close it'));
  brief.steps.forEach(st => best.appendChild(elWith('p', 'ud-line', st.text + (st.alsoHelps && st.alsoHelps.length ? `. Also moves ${st.alsoHelps.join(', ')}.` : ''))));
  if (brief.state !== 'done' && brief.state !== 'pend' && (brief.hoursLeft > 0 || brief.cardsLeft > 0)) {
    best.appendChild(elWith('p', 'ud-sum', `Roughly ${brief.hoursLeft > 0 ? `${hoursText(brief.hoursLeft)} more work` : 'no more hours'}${brief.cardsLeft ? ` over at least ${brief.cardsLeft} more weekly ${brief.cardsLeft === 1 ? 'card' : 'cards'}` : ''} after this plan.${brief.bestShared ? ` Best first move: "${brief.bestShared.workArea}", it helps ${brief.bestShared.alsoHelps.length} other unit${brief.bestShared.alsoHelps.length === 1 ? '' : 's'}.` : ''}`));
  }
  host.appendChild(best);
  const link = elWith('a', 'link ud-link', 'Open this unit on training.gov.au');
  link.href = trainingGovUrl(brief.unit); link.target = '_blank'; link.rel = 'noopener';
  host.appendChild(link);
}
// eProfiling's own list of the cards counting toward a unit (one request per unit, cached for the popup's life).
// v1.6.0: one request per record that lists the unit, each with that record's own id and unit code (unitProgressionRequests).
const unitCardsCache = {};
function loadUnitCards(unit) {
  if (!state.userId) return [];
  const qid = state.qualifications.details && state.qualifications.details.id;
  return unitProgressionRequests(state.gapData, unit, qid).map(q => {
    const key = `${q.qualificationId}|${q.unitCode}`;
    const ask = unitCardsCache[key] || (unitCardsCache[key] = sendToBackground({ type: 'UNIT_CARDS', userId: state.userId, qualificationId: q.qualificationId, unitCode: q.unitCode })
      .then(r => (r && r.ok ? r.data : null), () => null));
    return { label: q.label, ask };
  });
}
// The Units-left tab: every open core unit as a drop-down with the full detail.
function renderUnitsLeft(list, gd, result, config) {
  list.innerHTML = '';
  (gd.progress.units || []).filter(u => !u.complete && u.isCore).forEach(u => {
    const st = unitState(gd, result, u.unit);
    const item = elWith('div', 'left-item');
    const btn = elWith('button', 'left-row'); btn.type = 'button'; btn.setAttribute('aria-expanded', 'false');
    btn.title = `${u.unit}: ${STATE_LABEL[st]}. Click for the detail.`;
    btn.append(elWith('span', 'left-dot ' + st), elWith('span', 'left-code', u.unit), elWith('span', 'left-gap', unitGapSummary(gd, u.unit)), elWith('span', 'left-state', STATE_SHORT[st]), elWith('span', 'chev'));
    const body = elWith('div', 'left-detail'); body.hidden = true;
    btn.addEventListener('click', () => {
      const open = body.hidden; body.hidden = !open; btn.setAttribute('aria-expanded', open ? 'true' : 'false'); item.classList.toggle('open', open);
      if (open && !body.childElementCount) renderUnitDetail(body, unitBrief({ gapData: gd, result, unit: u.unit, config }));
    });
    item.append(btn, body); list.appendChild(item);
  });
}
// One box per core unit, in up to three rows: now (approved in eProfiling), after the cards already waiting for
// approval (estimate, only when there are some), and after the plan being shown (the batch, or the preview).
// Hover a box for what it means; click it for the full detail underneath.
function renderStatus(container, gd, result, afterLabel, config) {
  container.innerHTML = '';
  const rows = (gd.progress.units || []).filter(u => u.isCore);
  if (!rows.length) return;
  const total = rows.length;
  const stateNow = (u) => (u.complete ? 'done' : 'todo');
  const statePend = (u) => { const st = unitState(gd, result, u.unit); return u.complete ? 'done' : st === 'pend' ? 'pend' : 'todo'; };
  const stateAfter = (u) => unitState(gd, result, u.unit);
  const doneNow = rows.filter(u => stateNow(u) === 'done').length;
  const doneWithPend = rows.filter(u => ['done', 'pend'].includes(statePend(u))).length;
  const doneAfter = rows.filter(u => ['done', 'pend', 'closes'].includes(stateAfter(u))).length;
  const host = elWith('div', 'unit-detail-host');
  let selected = null;
  const row = (label, summary, stateOf) => {
    const r = elWith('div', 'jrow');
    const head = elWith('div', 'jhead');
    head.append(elWith('span', 'jlabel', label), elWith('span', 'jsum mono', summary));
    const pips = elWith('div', 'pips');
    rows.forEach(u => {
      const st = stateOf(u);
      const pip = elWith('button', 'pip ' + st); pip.type = 'button';
      const si = u.complete ? '' : shortIn(gd, u.unit);
      pip.title = `${u.unit} (${u.optIn ? 'chosen elective' : 'core unit'})\n${STATE_LABEL[st]}${u.complete ? '' : `\nStill needed in eProfiling now: ${unitGapSummary(gd, u.unit)}`}${si ? `\nShort in: ${si}` : ''}\nClick for the detail`;
      pip.setAttribute('aria-label', `${u.unit}: ${STATE_LABEL[st]}`);
      pip.addEventListener('click', () => {
        if (selected) selected.classList.remove('selected');
        if (selected === pip) { selected = null; host.innerHTML = ''; return; }
        selected = pip; pip.classList.add('selected');
        const card = elWith('div', 'unit-detail'); host.innerHTML = ''; host.appendChild(card);
        renderUnitDetail(card, unitBrief({ gapData: gd, result, unit: u.unit, config: config || {} }));
        host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
      pips.appendChild(pip);
    });
    r.append(head, pips);
    return r;
  };
  container.appendChild(row('Now (approved in eProfiling)', `${doneNow} of ${total} core units done`, stateNow));
  if (doneWithPend > doneNow) container.appendChild(row('After your waiting cards are approved', `${doneWithPend} of ${total} done (estimate)`, statePend));
  container.appendChild(row(afterLabel, `${doneAfter} of ${total} done, ${total - doneAfter} to go`, stateAfter));
  // v1.6.0 round 2: the electives the user chose, after this plan, on their own row (never in the core counts)
  const chosen = (gd.progress.units || []).filter(u => u.optIn);
  if (chosen.length) {
    const keepRows = rows.splice(0, rows.length, ...chosen);
    const n = chosen.filter(u => ['done', 'pend', 'closes'].includes(stateAfter(u))).length;
    container.appendChild(row('Chosen electives, after this batch', `${n} of ${chosen.length} done`, stateAfter));
    rows.splice(0, rows.length, ...keepRows);
  }
  const legend = elWith('div', 'jlegend');
  [['done', 'Done'], ...(doneWithPend > doneNow ? [['pend', 'Finished by cards waiting for approval']] : []),
    ['closes', 'Finished by this plan'], ['moves', 'Moved forward'], ['todo', 'Still to go']].forEach(([k, t]) => {
    const item = elWith('span', 'jkey');
    item.append(elWith('span', 'pip ' + k), document.createTextNode(' ' + t));
    legend.appendChild(item);
  });
  container.appendChild(legend);
  container.appendChild(elWith('div', 'jnote', 'Hover a square to see what it means. Click it for what is required, where you stand and the quickest way to finish that unit.'));
  container.appendChild(host);
}

// Plain-English lines shared by the Connect preview and the Review panel.
function forecastLine(f) {
  if (!f) return '';
  if (f.coreLeftAfterBatch === 0) return 'Every core unit is covered once this plan is approved.';
  const k = f.kind || 'week', adj = { week: 'weekly', fortnight: 'fortnightly', month: 'monthly' }[k];
  if (!f.finishes) return `Normal ${k}s of work alone would not finish ${f.coreLeftAfterForecast} core ${f.coreLeftAfterForecast === 1 ? 'unit' : 'units'}${f.weeksAfterBatch ? ` (even after ${f.weeksAfterBatch} more ${k}s)` : ''}. The calculation page explains why this can happen.`;
  return `After this, about ${f.weeksAfterBatch} more ${adj} ${f.weeksAfterBatch === 1 ? 'card' : 'cards'} of normal work would finish every core unit${f.finishDate ? ` (around ${monthYear(f.finishDate)})` : ''}. An estimate: it assumes normal weeks and no days off.`;
}
function draftNotes(missingWeeks) {
  const n = Math.max((state.draftWeeks || []).length, ((state.cardStatusCounts || []).find(x => x.status === 'DRAFT') || {}).count || 0);
  const notes = [];
  if (n > 0) notes.push(`You have ${n} draft ${n === 1 ? 'card' : 'cards'} in eProfiling. Drafts count toward nothing, and a draft on a week may stop a new card for that week. Submit or delete them in eProfiling first.`);
  (missingWeeks || []).filter(w => (state.draftWeeks || []).some(d => d.start <= w.end && d.end >= w.start)).slice(0, 3)
    .forEach(w => notes.push(`The week starting ${shortDate(w.start)} already has a draft card.`));
  return notes;
}
// The loaded qualification's points model (lib/algorithm.js): 'published' = eProfiling's own formula (UEE30820, UEE33020),
// 'calibrated' = that formula scaled down to this account's own approved points, 'measured' = rates measured on one account,
// CONSTANT assumed unless measured on this one. pointsCheck is the guard's verdict (checkPointsModel, run by content.js).
const ptsModel = () => (state.gapData && state.gapData.pointsModel) || 'measured';
const ptsCheck = () => ((state.gapData && state.gapData.pointsCheck) || {}).status || '';
// Points an hour of a line listing the standard activities (the account's own factor: 1.238 for Previous Work Recognition).
const stdRate = (lv) => pointsPerHour(lv, ptsModel(), state.gapData && state.gapData.pointsFactor) * activityFactorOf(deriveActivities(['Any'], state.catalogue), ptsModel());
// Short, neutral lines for hours estimated at an assumed rate (measured model: CONSTANT was never observed on a qualification area).
function assumedRateNotes(pending, floor) {
  if (isFormula(ptsModel())) return [];
  if (isMeasuredLevel('CONSTANT')) {
    const used = ((pending && pending.unmeasuredHours) || {}).CONSTANT || String(floor || '').toUpperCase() === 'CONSTANT';
    return state.constantRate ? [`Your CONSTANT rate, ${pointsPerHour('CONSTANT').toFixed(2)} points an hour, was measured from your own approved cards${used ? ' and is used here' : ''}.`] : [];
  }
  const u = (pending && pending.unmeasuredHours) || {};
  const out = [], c = pointsPerHour('CONSTANT').toFixed(2);
  if (u.CONSTANT) out.push(`${Math.round(u.CONSTANT)} h of your waiting cards are at CONSTANT support. That rate isn't known for your qualification, so they are estimated at about ${c} points an hour.`);
  if (String(floor || '').toUpperCase() === 'CONSTANT') out.push(`Your supervision is set to CONSTANT, so this batch's points are estimated at about ${c} an hour.`);
  return out;
}
const formulaName = () => ({ pwr: "eProfiling's published formula at the Previous Work Recognition rate", calibrated: "eProfiling's formula scaled to your own approved cards" })[ptsCheck()] || "eProfiling's published formula";
const ratesText = () => (isFormula(ptsModel())
  ? `${formulaName()}; a line with the standard activities earns ${stdRate('INTERMITTENT').toFixed(2)} an hour at INTERMITTENT, ${stdRate('MINIMAL').toFixed(2)} at MINIMAL, ${stdRate('CONSTANT').toFixed(2)} at CONSTANT`
  : `${stdRate('INTERMITTENT').toFixed(2)} an hour at INTERMITTENT, ${stdRate('MINIMAL').toFixed(2)} at MINIMAL${isMeasuredLevel('CONSTANT') ? `, ${stdRate('CONSTANT').toFixed(2)} at CONSTANT` : ''}`);
// "about" where an unmeasured (guessed) rate is involved, or the formula is not verified on this account (pointsVerified). The
// measured rates were measured on one UEE30820 account and are shown as they are.
const approx = (guessed) => (guessed || (isFormula(ptsModel()) && !pointsVerified(state.gapData)) ? 'about ' : '');
// The "how this was worked out" line about the points model, keyed to the guard's verdict (never "exact" unless verified).
function pointsModelLine() {
  if (!isFormula(ptsModel())) return '';
  const c = state.gapData.pointsCheck || {};
  if (c.status === 'verified') return 'Points use eProfiling\'s own published formula for your qualification. Smart Batch checked it against your approved cards and it matches eProfiling\'s totals, so these are the points each line earns once approved, as written.';
  if (c.status === 'pwr') return 'Your approved points match eProfiling\'s published formula at the Previous Work Recognition rate (1.238 instead of 1.564), so Smart Batch uses that rate. These are the points each line earns once approved, as written.';
  if (c.status === 'calibrated' && c.ratio > 1) return 'Your approved points come to more than eProfiling\'s published formula gives your cards (some cards may not have loaded), so Smart Batch keeps the formula, never scales it up, and adds a safety margin. These are estimates.';
  if (c.status === 'calibrated') return `Your approved points don't match eProfiling's published formula (they come to ${Math.round((c.ratio || 0) * 100)} % of it), so Smart Batch scales the formula down to your own cards and adds a safety margin. These are estimates.`;
  return 'Points use eProfiling\'s published formula for your qualification. You have too little approved work for Smart Batch to check it against your account yet, so these are estimates.';
}

// Connect screen: where you are, and where Smart Batch would take you, before any set-up.
// Which week finishes which unit, from the plan itself.
function renderMilestones(box, result) {
  const byWeek = [];
  result.plan.forEach(pl => { if (pl.leave) return; const u = [...new Set(pl.entries.flatMap(e => e.closesUnits || []))]; if (u.length) byWeek.push([pl.week, u]); });
  if (!byWeek.length) return;
  const card = elWith('section', 'card'); card.appendChild(elWith('div', 'card-h', 'Milestones in this plan'));
  const label = (w) => (w.kind === 'month' ? `Month of ${monthYear(w.start)}` : w.kind === 'fortnight' ? `Fortnight of ${shortDate(w.start)}` : `Week of ${shortDate(w.start)}`);
  byWeek.forEach(([w, u]) => card.appendChild(elWith('p', 'ud-line', `${label(w)}: finishes ${u.join(', ')} (once approved).`)));
  box.appendChild(card);
}
// Where your real hours do the most: for the open units, the work areas still short after the plan, cheapest routes only.
function renderFocusAreas(box, gd, result, config) {
  const need = {};
  gd.progress.units.filter(u => !u.complete && u.isCore).forEach(u => {
    const b = unitBrief({ gapData: gd, result, unit: u.unit, config });
    if (!b || b.state === 'pend') return;
    b.experience.forEach(c => c.cheapest.forEach(o => { const e = need[o.workArea] || (need[o.workArea] = { hours: 0, units: new Set() }); e.hours = Math.max(e.hours, o.hoursAtYourLevel); e.units.add(u.unit); }));
  });
  const list = Object.entries(need).sort((a, b) => b[1].units.size - a[1].units.size || b[1].hours - a[1].hours).slice(0, 5);
  if (!list.length) return;
  const card = elWith('section', 'card'); card.appendChild(elWith('div', 'card-h', 'Where your hours do the most'));
  list.forEach(([area, e]) => card.appendChild(elWith('p', 'ud-line', `${area}: about ${hoursText(e.hours)} more, helps ${[...e.units].join(', ')}.`)));
  card.appendChild(elWith('p', 'jnote', 'After this plan, at your support level. Demonstrations are listed on each unit.'));
  box.appendChild(card);
}
function renderConnectStatus() {
  const box = document.getElementById('connect-status');
  box.innerHTML = '';
  if (!state.gapData || !state.hasRichData) return;
  try {
    const gd = state.gapData;
    const config = {
      supervisorId: defaultSignOff() || 'preview',
      supportFloor: document.getElementById('cfg-support').value || 'Intermittent',
      hoursPerWeek: Number(document.getElementById('cfg-hours').value) || 40
    };
    const weeks = previewPeriods(config);   // v1.5.0: eProfiling's missing weeks, or months / fortnights for those accounts
    const result = generateBatch({ gapData: gd, missingWeeks: weeks, config });
    const forecast = forecastFinish({ gapData: gd, missingWeeks: weeks, config, from: todayIso(), period: state.cardPeriod });
    const rowsCard = elWith('section', 'card');
    rowsCard.appendChild(elWith('div', 'card-h', 'Where this gets you'));
    renderStatus(rowsCard.appendChild(elWith('div', '')), gd, result,
      weeks.length ? `After Smart Batch fills your ${weeks.length} missing ${periodNoun(weeks.length)}` : 'After everything waiting is approved', config);
    renderUnitsLeft(document.getElementById('incomplete-list'), gd, result, config);
    box.appendChild(rowsCard);
    renderMilestones(box, result);
    renderFocusAreas(box, gd, result, config);
    const fl = forecastLine(forecast);
    if (fl) {
      const fc = elWith('section', 'card');
      fc.appendChild(elWith('div', 'card-h', 'Forecast'));
      fc.appendChild(elWith('p', 'term', fl));
      box.appendChild(fc);
    }
    const warns = draftNotes(weeks);
    document.getElementById('plan-dot').style.display = warns.length ? 'inline-block' : 'none';
    if (warns.length) { const w = elWith('div', 'callout warn'); warns.forEach(t => w.appendChild(elWith('div', '', t))); box.appendChild(w); }
    box.appendChild(elWith('p', 'note', `A preview: it assumes a normal ${config.hoursPerWeek} h week at ${config.supportFloor} support and no days off${periodKind() === 'week' ? '' : `, on ${periodKind() === 'month' ? 'calendar-month' : 'fortnightly'} cards`}. The Review step uses your real settings.`));
  } catch (e) {
    logDiag('connect_status_failed', e && e.message);
  }
}

// Home-screen tabs (Overview / Where this gets you / Units left): click or Left/Right arrows.
function selectTab(id) {
  document.querySelectorAll('#connect-tabs .tab').forEach(t => {
    const on = t.dataset.tab === id;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', on ? 'true' : 'false');
    t.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll('#progress-overview .tabpanel').forEach(p => { const on = p.id === 'tab-' + id; p.classList.toggle('active', on); p.hidden = !on; });
}
function initTabs() {
  const bar = document.getElementById('connect-tabs');
  const tabs = [...bar.querySelectorAll('.tab')];
  tabs.forEach(t => t.addEventListener('click', () => selectTab(t.dataset.tab)));
  bar.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = tabs.findIndex(t => t.classList.contains('active'));
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    selectTab(next.dataset.tab); next.focus(); e.preventDefault();
  });
}

function initReview() {
  const result = state.batchResult;
  if (!result) return;

  const gd = planGd();   // with the chosen electives (non-core: the core figures below are unchanged)
  const remaining = result.progress.remaining;
  const coreUnitSet = new Set(gd.progress.coreUnits || []);
  const coreLeftAfter = remaining.units.filter(u => coreUnitSet.has(u)).length;
  const coreMax = (gd.progress.coreThresholds || []).slice(-1)[0] || 0;
  const before = result.progress.approvedNow.corePoints || 0;
  const after = result.progress.onceApproved.corePoints || 0;
  const gain = Math.round(after - before);

  // Core progress lift block (before -> after, of the top benchmark)
  const liftEl = document.getElementById('rev-core-lift');
  liftEl.innerHTML = '';
  const lift = elWith('div', 'lift');
  const row1 = elWith('div', 'row1');
  row1.appendChild(elWith('span', 'from mono', Math.round(before).toLocaleString()));
  row1.appendChild(elWith('span', 'arrow', '\u2192'));
  row1.appendChild(elWith('span', 'to mono', Math.round(after).toLocaleString()));
  row1.appendChild(elWith('span', 'plus mono', '+' + gain.toLocaleString()));
  lift.appendChild(row1);
  lift.appendChild(elWith('div', 'of2', before >= coreMax
    ? `core points once approved, already past the final mark (${coreMax.toLocaleString()}). Units close area by area, so some still need work.`
    : `core points of ${coreMax.toLocaleString()}, once approved. Units close area by area.`));
  const track = elWith('div', 'track');
  const gainBar = elWith('div', 'gain');
  gainBar.style.width = (coreMax ? Math.min(100, (after / coreMax) * 100) : 0) + '%';
  const baseBar = elWith('div', 'base');
  baseBar.style.width = (coreMax ? Math.min(100, (before / coreMax) * 100) : 0) + '%';
  track.append(gainBar, baseBar);
  lift.appendChild(track);
  liftEl.appendChild(lift);

  // Plain-spoken summary
  const advanced = new Set();
  result.plan.forEach(p => {
    if (p.leave) return;
    if (coreUnitSet.has(p.unit)) advanced.add(p.unit);
    (p.criteriaCrossedUnits || []).forEach(u => { if (coreUnitSet.has(u)) advanced.add(u); });
  });
  const closed = (result.progress.onceApproved.unitsClosed || []).filter(u => coreUnitSet.has(u)).length;
  const moved = Math.max(0, advanced.size - closed);
  let s = closed > 0 ? `Finishes ${closed} ${closed === 1 ? 'unit' : 'units'}` : 'Chips away at your core';
  if (moved > 0) s += `, moves ${moved} more`;
  s += `. ${coreLeftAfter} core ${coreLeftAfter === 1 ? 'unit' : 'units'} to go after this.`;
  document.getElementById('rev-note').textContent = s;

  // Journey: one box per core unit, now vs after waiting cards vs after this batch.
  renderStatus(document.getElementById('rev-journey'), gd, result, 'After this batch is approved', state.config);

  // "How this was worked out": this run's real numbers, so the screen explains itself.
  const how = document.getElementById('rev-how');
  how.innerHTML = '';
  const nCards = result.cards.length;
  const pend = result.progress.pending || { cards: 0, skipped: 0, corePoints: 0 };
  const pendAdd = Math.round(pend.corePoints || 0);
  const coreFinished = (pend.unitsClosed || []).filter(u => coreUnitSet.has(u)).length;
  const batchAdd = Math.max(0, Math.round(after - before - (pend.corePoints || 0)));
  const nWeeks = state.missingWeeks.length;
  const lines = [
    `Approved in eProfiling right now: ${Math.round(before).toLocaleString()} core points.`
  ];
  if (pend.cards > 0) {
    lines.push(`${pend.cards} ${pend.cards === 1 ? 'card' : 'cards'} waiting for your supervisor ${pend.cards === 1 ? 'adds' : 'add'} ${approx((pend.unmeasuredHours || {}).CONSTANT && !isMeasuredLevel('CONSTANT', ptsModel()))}${pendAdd.toLocaleString()} once approved (their hours at each line's own support level: ${ratesText()})${coreFinished ? `, finishing ${coreFinished} ${coreFinished === 1 ? 'core unit' : 'core units'}` : ''}. Planned around, so no week is spent on what they already cover.`);
  } else {
    lines.push('No cards are waiting for approval.');
  }
  if (pend.skipped > 0) {
    lines.push(`${pend.skipped} waiting ${pend.skipped === 1 ? 'card joins' : 'cards join'} work areas with ";", which eProfiling gives no credit for, so ${pend.skipped === 1 ? 'it is' : 'they are'} not counted.`);
  }
  lines.push(`This batch of ${nCards} ${nCards === 1 ? 'card' : 'cards'} adds ${approx(!isMeasuredLevel(state.config.supportFloor, ptsModel()))}${batchAdd.toLocaleString()} once approved, at the same rates.`);
  lines.push(`It can only fill the ${nWeeks} missing ${periodNoun(nWeeks)} it found, so units that need more ${periodNoun(2)} than that stay on the "to go" list.`);
  if (state.cardPeriod) lines.push(`Card period: ${state.cardPeriod.reason}`);
  if (pointsModelLine()) lines.push(pointsModelLine());
  assumedRateNotes(pend, state.config.supportFloor).forEach(t => lines.push(t));
  const forecast = forecastFinish({ gapData: gd, missingWeeks: state.missingWeeks, config: state.config, from: todayIso(), period: state.cardPeriod });
  if (forecast) lines.push(forecastLine(forecast));
  lines.forEach(t => how.appendChild(elWith('li', '', t)));

  // Calendar notes (amber): no calendar for the state, weeks no calendar covers, off weeks booked as leave.
  const warn = document.getElementById('rev-warn');
  warn.innerHTML = '';
  const msgs = [];
  const uncovered = state.missingWeeks.filter(w => w.uncovered).length;
  const stateCode = (state.config.jurisdiction || '').toUpperCase();
  if (state.calendarAttempted && state.calendarFailed) {
    msgs.push(`Smart Batch has no holiday calendar for ${stateCode || 'this state'} - hours not adjusted.`);
  } else if (state.calendarAttempted && uncovered) {
    const dmy = (iso) => { const [y, m, d] = String(iso).split('-'); return `${+d}/${+m}/${y}`; };
    const span = state.calendarCovers ? ` (the ${stateCode} calendar runs ${dmy(state.calendarCovers.from)} to ${dmy(state.calendarCovers.to)})` : '';
    msgs.push(`No holiday calendar covers ${uncovered} of these ${periodNoun(2)} yet${span} - not adjusted for those.`);
  }
  result.plan.filter(p => p.leave).forEach(p => msgs.push(
    `${formatPeriod(p.week)}: the ${stateCode} calendar has every day off - booked as ${LEAVE_AREA} ${p.week.offHours}h. Untick a 'Days off' box if you worked it.`));
  // v1.6.1: requirements the card form offers no work area for (canonicalNames): never planned, said plainly instead of a blocked send
  if ((result.notOffered || []).length) msgs.push(`${result.notOffered.length} requirement${result.notOffered.length === 1 ? '' : 's'} (${[...new Set(result.notOffered.map(b => b.unit))].join(', ')}) can't be planned: eProfiling's card form doesn't offer any work area ${result.notOffered.length === 1 ? 'it allows' : 'they allow'}, so Smart Batch can't plan ${result.notOffered.length === 1 ? 'it' : 'them'}. ${new Set(result.notOffered.map(b => b.unit)).size === 1 ? 'That unit stays' : 'Those units stay'} open. Ask your RTO about it.`);
  if ((result.blocked || []).length) msgs.push(`${result.blocked.length} requirement${result.blocked.length === 1 ? '' : 's'} (${[...new Set(result.blocked.map(b => b.unit))].join(', ')}) can't be planned because every work area they allow is on your "don't use" list. Allow one of them, or log those yourself.`);
  draftNotes(state.missingWeeks).forEach(m => msgs.push(m));
  // the safety top-up did not fit in a week: that line crosses its points mark with under an hour to spare
  const thin = result.plan.filter(p => p.thin);
  if (thin.length) msgs.push(`${thin.length === 1 ? 'One card' : `${thin.length} cards`} (${thin.slice(0, 3).map(p => formatPeriod(p.week)).join(', ')}${thin.length > 3 ? ' and more' : ''}) ${thin.length === 1 ? 'passes a points mark' : 'pass a points mark'} with under an hour to spare, because the ${periodKind()} had no more room. If a line is shortened before approval, that unit stays open until a later card makes it up.`);

  // Pre-flight results: weeks eProfiling says are taken (left out), weeks it could not check, and line problems.
  const pf = state.preflight || { checked: false, taken: [], unknown: 0, problems: [] };
  const one = periodNoun(1), many = periodNoun(2);
  const takenLabel = (start) => (periodKind() === 'month' ? formatPeriod({ start, kind: 'month' }) : formatWeek(start));
  if (pf.taken.length) msgs.push(`${pf.taken.length} ${pf.taken.length === 1 ? `${one} already has` : `${many} already have`} a card in eProfiling (often a hidden draft), so ${pf.taken.length === 1 ? 'it was' : 'they were'} left out: ${pf.taken.slice(0, 4).map(takenLabel).join(', ')}${pf.taken.length > 4 ? ' and more' : ''}.`);
  if (!pf.checked) msgs.push(`Couldn't run eProfiling's date check, so ${many} weren't checked. A ${one} that already has a card will be refused when sent.`);
  else if (pf.unknown) msgs.push(`eProfiling's date check didn't answer for ${pf.unknown} ${periodNoun(pf.unknown)}. ${pf.unknown === 1 ? 'It is' : 'They are'} included.`);
  if (state.orgRules && state.orgRules.locationRequired) msgs.push('Your organisation asks for a location on every card, which Smart Batch cannot set. eProfiling may refuse these cards.');
  const uniq = (list) => [...new Set(list.map(p => p.text))];
  uniq(pf.problems.filter(p => !p.block)).forEach(t => msgs.push(t));
  msgs.forEach(m => warn.appendChild(elWith('div', '', m)));
  warn.style.display = msgs.length ? 'block' : 'none';

  const blocking = uniq(pf.problems.filter(p => p.block));
  const ok = document.getElementById('rev-check');
  ok.innerHTML = '';
  if (blocking.length) {
    ok.className = 'callout error';
    ok.appendChild(elWith('div', '', 'eProfiling would refuse these cards, so sending is off:'));
    blocking.forEach(t => ok.appendChild(elWith('div', '', t)));
  } else if (pf.checked && !pf.unknown) {
    ok.className = 'callout ok';
    ok.textContent = `Checked with eProfiling: all ${state.missingWeeks.length} ${state.missingWeeks.length === 1 ? `${one} is` : `${many} are`} free${state.catalogue ? ", and every line uses eProfiling's current work areas and activities" : ''}.`;
  }
  ok.style.display = ok.childNodes.length ? 'block' : 'none';
  document.getElementById('btn-submit').disabled = blocking.length > 0;

  // v1.5.0: which card period, and why (both sources, honestly), when it is not a plain weekly account; the self-heal and the hour cap
  const det = state.cardPeriod;
  const per = document.getElementById('rev-period');
  per.innerHTML = '';
  if (det && !det.blocked && (det.period !== 'week' || det.confidence !== 'high' || state.healed)) {
    per.appendChild(elWith('div', '', det.reason));
    det.notes.forEach(t => per.appendChild(elWith('div', '', t)));
    if (state.healed) per.appendChild(elWith('div', '', `The first cards were built with the wrong dates (${state.healed.first.start} to ${state.healed.first.end}), so Smart Batch rebuilt them as ${periodNoun(2)} before checking with eProfiling. Your hours were reset to your normal week: go Back to change them.`));
    if (state.missingWeeks.some(p => p.derived)) per.appendChild(elWith('div', '', "eProfiling didn't list your missing months, so they were worked out from its missing weeks; eProfiling's date check then left out any month that already has a card."));
    if (state.missingWeeks.some(p => p.lone)) per.appendChild(elWith('div', '', 'A week whose other half already has a card stays a weekly card.'));
    const cap = state.hourCap;
    if (cap && cap.kind !== 'week') per.appendChild(elWith('div', '', cap.source === 'history'
      ? `Hours limit: your largest accepted ${cap.kind} card had ${cap.hours} h; a card over that is flagged below.`
      : `Hours limit: eProfiling flags weekly cards over 70 h, but its limit for a ${cap.kind} card is not known (unverified), so Smart Batch flags any ${cap.kind} card over ${cap.perDay} h a day of its length.`));
  }
  per.style.display = per.childNodes.length ? 'block' : 'none';

  // "What each card does"
  document.getElementById('rev-plan-label').textContent =
    `${result.cards.length} ${result.cards.length === 1 ? 'card' : 'cards'}, what each does`;
  const list = document.getElementById('rev-unit-list');
  list.innerHTML = '';
  result.plan.forEach(p => {
    const card = elWith('div', 'plan-card');
    const h = elWith('div', 'h');
    h.appendChild(elWith('span', 'wk mono', formatPeriod(p.week)));
    if (p.week.hours !== undefined) {
      h.appendChild(elWith('span', 'wk mono', `${p.leave ? p.week.offHours : p.week.hours}h`));
    }
    if (p.leave) {
      h.appendChild(elWith('span', 'tag leave', 'leave'));
    } else if (p.criteriaCrossedUnits && p.criteriaCrossedUnits.length) {
      h.appendChild(elWith('span', 'tag cross', 'crosses mark'));
    } else if (p.closesElement) {
      h.appendChild(elWith('span', 'tag done', 'finishes step'));
    } else if (p.ordinary) {
      h.appendChild(elWith('span', 'tag', 'ordinary'));
    }
    card.appendChild(h);
    const whyFor = (e) => {
      // nothing left to target this week (or these hours): the apprentice's usual core work, so the week is never left missing
      if (e.ordinary) return 'Ordinary work in one of your usual core areas (nothing left to aim at)';
      if (e.criteriaCrossedUnits && e.criteriaCrossedUnits.length) {
        const n = e.criteriaCrossedUnits.length;
        return `Tips ${n} ${n === 1 ? 'unit' : 'units'} past the points mark`;
      }
      if (e.closesElement) return `Final sign-off for ${e.unit}`;
      return `Progress toward ${e.unit}`;
    };
    // a line sized to cross a points mark: how much it has to spare (the safety hour on a verified account, docs/algorithm.md)
    const crossWhy = (e) => {
      const u = e.unit || (e.criteriaCrossedUnits || [])[0] || 'a unit';
      if (e.thin) return `Tips ${u} past the points mark, with under an hour to spare`;
      return pointsVerified(gd) ? `Tips ${u} past the points mark, with at least an hour to spare` : `Tips ${u} past the points mark, with a safety margin`;
    };
    // the equipment ranges ticked on a line, so they can be checked against the work done
    const rangesLine = (e) => { if ((e.ranges || []).length) card.appendChild(elWith('div', 'why', `Equipment ticked: ${e.ranges.join(', ')}`)); };
    if (p.leave) {
      card.appendChild(elWith('div', 'area', p.workArea));
      card.appendChild(elWith('div', 'why', `Clears the missing ${p.week.kind || 'week'} - no core points`));
    } else if (p.entries && p.entries.length > 1) {
      // Split card (v1.0.9): each line of the card gets its own hours and reason
      p.entries.forEach(e => {
        card.appendChild(elWith('div', 'area', `${e.hours}h · ${e.workArea}`));
        card.appendChild(elWith('div', 'why', e.crosses && !e.ordinary ? crossWhy(e) : whyFor(e)));
        rangesLine(e);
      });
    } else {
      const e = (p.entries || [])[0];
      card.appendChild(elWith('div', 'area', p.workArea));
      card.appendChild(elWith('div', 'why', e && e.crosses && !e.ordinary ? crossWhy(e) : whyFor(p)));
      if (e) rangesLine(e);
    }
    if (!p.leave && p.week.offHours) {
      const labels = [...new Set((p.week.offDays || []).map(d => d.label))].join(', ') || `under your normal ${p.week.kind === 'month' ? 'month' : p.week.kind === 'fortnight' ? 'fortnight' : 'week'}`;
      card.appendChild(elWith('div', 'why', `Leave ${p.week.offHours}h on the same card: ${labels}`));
    }
    list.appendChild(card);
  });

  // "Still to go after this" (core units only)
  const remList = document.getElementById('rev-cards-list');
  remList.innerHTML = '';
  const coreRemaining = remaining.units.filter(u => coreUnitSet.has(u));
  if (coreRemaining.length === 0) {
    remList.appendChild(elWith('div', 'row-line', 'Nothing - your core is done once these are approved.'));
  } else {
    coreRemaining.forEach(u => {
      const sum = remainingSummary(remaining, u);
      const r = elWith('div', 'row-line'); r.append(elWith('b', '', u), document.createTextNode(sum ? `  ${sum}` : '')); remList.appendChild(r);
    });
  }
}
// --- Confirmation Modal ---
function showConfirmDialog() {
  const cardCount = state.batchResult.cards.length;
  const supervisorId = document.getElementById('cfg-supervisor').value;
  const supervisorName = signOffName(supervisorId);

  document.getElementById('confirm-text').textContent =
    `Sending ${cardCount} card${cardCount !== 1 ? 's' : ''} to ${supervisorName}${isAdminAccount(supervisorId) ? ', which passes them on to a supervisor' : ''} for sign-off. `
    + `You can't undo this once it's sent.`;

  const confirmBtn = document.getElementById('btn-confirm-submit');
  confirmBtn.textContent = `Send ${cardCount} card${cardCount !== 1 ? 's' : ''}`;

  document.getElementById('confirm-overlay').style.display = 'flex';

  // Focus the cancel button (safer default)
  requestAnimationFrame(() => {
    document.getElementById('btn-confirm-cancel').focus();
  });
}

function hideConfirmDialog() {
  document.getElementById('confirm-overlay').style.display = 'none';
}

// --- Screen 4: Submit ---
async function submitBatch() {
  hideConfirmDialog();
  if (!periodOk()) { showScreen('connect'); applyCardDurationGate(); return; } // belt and braces, Send is already off
  showScreen('result');
  document.getElementById('result-submitting').style.display = 'block';
  document.getElementById('result-done').style.display = 'none';
  document.getElementById('result-error').style.display = 'none';

  const cards = state.batchResult.cards;
  const progressBar = document.getElementById('submit-progress-bar');
  const progressText = document.getElementById('submit-progress-text');
  const statusText = document.getElementById('submit-status-text');

  progressText.textContent = `0 / ${cards.length}`;
  // v1.5.0 canary: the first card goes alone (content.js); the rest follow only once eProfiling has taken it
  statusText.textContent = cards.length > 1 ? 'Sending one card first to check eProfiling accepts it...' : 'Sending...';

  // Listen for progress updates
  const progressListener = (msg) => {
    if (msg.type === 'SUBMIT_PROGRESS') {
      const pct = Math.round((msg.current / msg.total) * 100);
      progressBar.style.width = `${pct}%`;
      progressText.textContent = `${msg.current} / ${msg.total}`;
      statusText.textContent = msg.canary && msg.lastResult?.ok && msg.total > 1
        ? 'eProfiling accepted the first card. Sending the rest...'
        : msg.lastResult?.ok
          ? `Sent card ${msg.current}...`
          : `Card ${msg.current} didn't go, moving on...`;
    }
  };
  chrome.runtime.onMessage.addListener(progressListener);

  // Submit all cards
  const resp = await sendToBackground({
    type: 'SUBMIT_CARDS',
    userId: state.userId,
    cards
  });

  chrome.runtime.onMessage.removeListener(progressListener);

  if (!resp || !resp.ok) {
    document.getElementById('result-submitting').style.display = 'none';
    document.getElementById('result-error').style.display = 'block';
    logDiag('submit_failed', resp?.error);
    document.getElementById('result-error-msg').textContent = resp?.error || "That didn't send. Give it another crack.";
    return;
  }
  renderSubmitResult(resp);
}

// The Result screen for a finished (or stopped) send. Separate from submitBatch so tools/render-popup.js can show it.
function renderSubmitResult(resp) {
  const succeeded = resp.results.filter(r => r.ok).length;
  const failed = resp.results.filter(r => !r.ok).length;
  const stopped = resp.stopped || null; // v1.4.1: content.js stopped on a refusal every remaining card would get
  const notSent = stopped ? stopped.notSent || 0 : 0;
  logDiag('submit', `${succeeded} sent, ${failed} failed${stopped ? `, ${notSent} not sent (stopped: ${stopped.reason})` : ''}`);
  // one line per distinct reason, with the card numbers: a batch refused card by card no longer fills the log (v1.4.1)
  const byError = new Map();
  resp.results.filter(r => !r.ok).forEach(r => { const k = String(r.error); byError.set(k, (byError.get(k) || []).concat(r.index + 1)); });
  byError.forEach((nums, err) => logDiag('card_failed', `#${nums.length > 6 ? `${nums.slice(0, 5).join(', #')} and ${nums.length - 5} more` : nums.join(', #')} ${err}`));
  if (stopped) logDiag('submit_stopped', `${stopped.reason}: ${stopped.message}`);
  document.getElementById('result-log-link').style.display = failed && !stopped ? 'block' : 'none'; // a stopped batch has its own link

  document.getElementById('result-submitting').style.display = 'none';
  document.getElementById('result-done').style.display = 'block';
  document.getElementById('result-title').textContent = succeeded ? 'Sent.' : 'Nothing sent.';
  document.querySelector('#result-done .empty-icon').style.display = succeeded ? '' : 'none'; // no green tick when nothing went in

  let summaryText;
  if (resp.aborted) {
    summaryText = `Sent ${succeeded} of ${resp.results.length} before your login timed out. Log back in and run it again for the rest.`;
  } else if (stopped) {
    summaryText = /^canary/.test(stopped.reason)
      ? `${succeeded} sent, ${failed} refused, ${notSent} not sent. Smart Batch stopped after its first check card.`
      : `${succeeded} sent, ${failed} refused, ${notSent} not sent. Smart Batch stopped after card ${resp.results.length} so the rest weren't refused too.`;
  } else if (failed === 0) {
    summaryText = `${succeeded} card${succeeded !== 1 ? 's' : ''} sent for sign-off. They count once your supervisor approves them.`;
  } else {
    summaryText = `${succeeded} sent, ${failed} didn't go. Check your eProfiling dashboard.`;
  }
  document.getElementById('result-summary').textContent = summaryText;
  // Why the batch stopped, in plain English, with eProfiling's own words.
  const stopBox = document.getElementById('result-stop'), stopText = document.getElementById('result-stop-text');
  stopText.innerHTML = '';
  if (stopped) {
    const sentKind = (state.batchResult && state.batchResult.plan && state.batchResult.plan[0] && state.batchResult.plan[0].week && state.batchResult.plan[0].week.kind) || 'week';
    const why = {
      card_duration: `eProfiling refused the card because your organisation uses monthly cards (1st to the last day of the month)${sentKind === 'month' ? ', even though this was a calendar-month card' : ` and this was a ${sentKind === 'fortnight' ? 'fortnight' : 'weekly'} card`}, so every card would be refused the same way.`,
      canary: 'Smart Batch sends one card first to check eProfiling accepts it. eProfiling refused it because of its dates, card period or hours, so nothing else was sent and nothing was tried again.',
      canary_dates: 'Smart Batch sends one card first to check eProfiling accepts it. eProfiling took it, but stored it with different dates than were sent, so the rest were not sent. Please check that card in eProfiling.'
    }[stopped.reason] || `eProfiling refused the first ${resp.results.length} cards with exactly the same message, so it would most likely refuse the rest too.`;
    stopText.appendChild(elWith('div', '', why));
    stopText.appendChild(elWith('div', '', `eProfiling said: "${String(stopped.message || '').slice(0, 200)}"`));
    stopText.appendChild(elWith('div', '', `Please download the log below and email it to ${SUPPORT_EMAIL}.`));
  }
  stopBox.style.display = stopped ? 'block' : 'none';
  // Why each failed card failed (the real eProfiling message), so the user and support can see it.
  const fails = document.getElementById('result-fails');
  fails.innerHTML = '';
  resp.results.filter(r => !r.ok).slice(0, 3).forEach(r => fails.appendChild(elWith('li', '', `Card ${r.index + 1}: ${String(r.error || 'unknown error').slice(0, 180)}`)));

  // the "once approved" projection is for cards that went in: none went, nothing to project
  document.getElementById('result-proj-card').style.display = succeeded ? 'block' : 'none';
  if (succeeded) renderProjections();
  // Confetti only for a clean send: at least one card in, none failed, login held. A partial send asks the user
  // to check eProfiling, so it gets no party.
  if (succeeded > 0 && failed === 0 && !resp.aborted && !stopped) celebrate(state.batchResult);
}

// --- Confetti (Result screen) ---
// A short burst over the whole popup when a batch goes in cleanly: purely for the moment, never in the way.
// Hand-written canvas, no library and nothing remote. The canvas ignores the pointer (the support card and Done
// stay usable underneath), removes itself and cancels its frame when done, and any failure means no confetti.
const CONFETTI_COLOURS = ['#1e5488', '#16875f', '#b06f12', '#2f73d6', '#ee8a1b', '#f2c14e', '#e0607e']; // brand, go, pending + festive tints
const CONFETTI_MS = 2600, CONFETTI_FADE_MS = 700;
let celebrated = null; // the batchResult already celebrated: one burst per batch, however often Result is reached
function celebrate(batch) {
  if (!batch || celebrated === batch) return;
  celebrated = batch;
  let canvas = null, frame = 0, timer = 0;
  const stop = () => {
    cancelAnimationFrame(frame); clearTimeout(timer);
    if (canvas) canvas.remove();
    canvas = null;
  };
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const w = window.innerWidth, h = window.innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const c = document.createElement('canvas');
    c.className = 'confetti';
    c.setAttribute('aria-hidden', 'true');
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    canvas = document.body.appendChild(c);

    // Two kinds of piece: a burst from the tick ("Sent.") and a rain from above the top edge.
    const icon = document.querySelector('#result-done .empty-icon');
    const box = icon && icon.getBoundingClientRect();
    const ox = box && box.width ? box.left + box.width / 2 : w / 2;
    const oy = box && box.height ? box.top + box.height / 2 : h * 0.3;
    const rnd = (a, b) => a + Math.random() * (b - a);
    const piece = (x, y, vx, vy) => ({
      x, y, vx, vy, w: rnd(5, 9), h: rnd(8, 14), rot: rnd(0, Math.PI * 2), spin: rnd(-0.2, 0.2),
      flip: rnd(0, Math.PI * 2), flipRate: rnd(0.08, 0.2), round: Math.random() < 0.25,
      colour: CONFETTI_COLOURS[Math.floor(Math.random() * CONFETTI_COLOURS.length)]
    });
    const bits = [];
    for (let i = 0; i < 70; i++) {
      const a = rnd(-Math.PI * 0.95, -Math.PI * 0.05), v = rnd(4, 10); // upward fan
      bits.push(piece(ox, oy, Math.cos(a) * v, Math.sin(a) * v));
    }
    for (let i = 0; i < 70; i++) bits.push(piece(rnd(0, w), rnd(-h * 0.6, -10), rnd(-1, 1), rnd(1, 3)));

    let start = 0, last = 0;
    const tick = (now) => {
      try {
        if (!canvas) return;
        if (!start) start = last = now;
        const t = now - start, k = Math.min((now - last) / 16.67, 3); // frame-rate independent, capped after a stall
        last = now;
        if (t >= CONFETTI_MS) { stop(); return; }
        ctx.clearRect(0, 0, w, h);
        ctx.globalAlpha = t > CONFETTI_MS - CONFETTI_FADE_MS ? (CONFETTI_MS - t) / CONFETTI_FADE_MS : 1;
        bits.forEach(p => {
          p.vx *= Math.pow(0.985, k);
          p.vy = p.vy * Math.pow(0.985, k) + 0.16 * k; // drag, then gravity
          p.flip += p.flipRate * k;
          p.x += (p.vx + Math.sin(p.flip) * 0.6) * k;
          p.y += p.vy * k;
          p.rot += p.spin * k;
          if (p.y > h + 20 || p.x < -20 || p.x > w + 20) return; // gone off the popup
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.scale(1, Math.cos(p.flip)); // the paper turning over
          ctx.fillStyle = p.colour;
          if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill(); }
          else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        });
        frame = requestAnimationFrame(tick);
      } catch (e) { stop(); }
    };
    frame = requestAnimationFrame(tick);
    timer = setTimeout(stop, CONFETTI_MS + 1500); // safety net: frames stop arriving when the page is hidden
  } catch (e) { stop(); }
}

// Projected progress once approved - real thresholds, core first (labelled estimates).
function renderProjections() {
  const projEl = document.getElementById('result-projections');
  projEl.innerHTML = '';
  const p = state.batchResult.progress;
  const approved = p.approvedNow;
  const after = p.onceApproved;

  const coreMax = (approved.coreThresholds || []).slice(-1)[0];
  const elecMax = (approved.electiveThresholds || []).slice(-1)[0];
  if (coreMax) {
    const gain = Math.round((after.corePoints || 0) - (approved.corePoints || 0));
    progressBar(projEl, 'Core points (projected)', after.corePoints, coreMax, `  (+${gain})`);
  }
  if (elecMax && (after.electivePoints || 0) !== (approved.electivePoints || 0)) {
    progressBar(projEl, 'Elective points (projected)', after.electivePoints, elecMax);
  }

  // Per-work-area areas that this batch touched: before → after
  const touched = [...new Set(state.batchResult.plan.filter(x => !x.leave).map(x => x.workArea))];
  touched.forEach(area => {
    const before = Math.round(approved.workAreaPoints[area] || 0);
    const now = Math.round(after.workAreaPoints[area] || 0);
    const r = elWith('div', 'row-line'); r.append(elWith('b', '', area), document.createTextNode(`  ${before.toLocaleString()} → ${now.toLocaleString()} points`)); projEl.appendChild(r);
  });
}

// --- Event Listeners ---
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('app-version').textContent = 'v' + chrome.runtime.getManifest().version;
  // Screen 1
  initConnect();

  document.getElementById('btn-open-exemplar').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'OPEN_EXEMPLAR' });
    window.close();
  });

  document.getElementById('btn-configure').addEventListener('click', () => {
    if (!periodOk()) { applyCardDurationGate(); return; } // an account whose card period can't be worked out never reaches Configure
    initConfigure();
    showScreen('configure');
  });

  // Screen 2
  document.getElementById('btn-back-connect').addEventListener('click', () => {
    showScreen('connect');
  });

  document.getElementById('btn-scan').addEventListener('click', scanAndCalculate);
  document.querySelectorAll('input[name="weeks-mode"]').forEach(r => r.addEventListener('change', applyWeeksMode));
  Object.keys(SETTINGS).forEach(id => document.getElementById(id).addEventListener('change', rememberSetting));

  // Screen 3: hours by day
  document.getElementById('btn-back-hours').addEventListener('click', () => showScreen('configure'));
  document.getElementById('btn-hours-continue').addEventListener('click', continueFromHours);

  // Screen 4: review (Back returns to the hours grid)
  document.getElementById('btn-back-configure').addEventListener('click', () => {
    showScreen('hours');
  });

  // Submit button now shows confirmation dialog instead of submitting directly
  document.getElementById('btn-submit').addEventListener('click', showConfirmDialog);

  // Confirmation modal
  document.getElementById('btn-confirm-cancel').addEventListener('click', hideConfirmDialog);
  document.getElementById('btn-confirm-submit').addEventListener('click', submitBatch);

  // Close confirmation on overlay click (outside dialog)
  document.getElementById('confirm-overlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) hideConfirmDialog();
  });

  // Close confirmation on Escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.getElementById('confirm-overlay').style.display !== 'none') {
      hideConfirmDialog();
    }
  });

  // Screen 4
  document.querySelectorAll('.log-link').forEach(a => a.addEventListener('click', e => { e.preventDefault(); sendLog(a); }));
  document.getElementById('btn-done').addEventListener('click', () => {
    showScreen('connect');
    initConnect();
  });

  document.getElementById('btn-retry').addEventListener('click', () => {
    showScreen('review');
  });

  // Info button (header ?)
  document.getElementById('btn-info').addEventListener('click', () => {
    showScreen('info');
  });

  initTabs();
  document.querySelectorAll('.points-link').forEach(a => a.addEventListener('click', e => { e.preventDefault(); downloadPointsSample(a); }));

  // "How it's calculated" opens from Info or Review and goes back to wherever it came from.
  document.querySelectorAll('.calc-link').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    calcReturn = document.querySelector('.screen.active').id.replace('screen-', '');
    showScreen('calc');
  }));
  document.getElementById('btn-calc-back').addEventListener('click', () => showScreen(calcReturn));

  document.getElementById('btn-info-back').addEventListener('click', () => {
    showScreen(previousScreen);
  });

  // Donate buttons - opens Buy Me a Coffee in new tab
  document.querySelectorAll('#btn-donate, #btn-donate-result').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      chrome.tabs.create({ url: 'https://buymeacoffee.com/jackdempsey9' });
    });
  });

  // Brand link - opens SEY Solutions website
  document.getElementById('btn-brand-link').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: 'https://seysolutions.com.au' });
  });

  // DataQuoll attribution link
  document.getElementById('btn-dataquoll-link').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: 'https://dataquoll.io' });
  });
});
