// ============================================
// Smart Batch - Content Script (eProfiling API bridge)
// Injected into profiling.exemplarservices.com.au. Reads the auth token from the
// page's localStorage and makes API calls from the page origin. Pure data logic
// (gap extraction, generation) lives in lib/algorithm.js, loaded before this script.
// ============================================

// The API lives on api.<page host>, so it follows the site if the domain moves again.
const API_BASE = `https://api.${location.hostname}/api/v1`;

// --- Auth ---
// The eProfiling access token is a Cognito JWT stored under a key containing '_auth'
// (and not 'refresh'). Prefer a value shaped like a JWT (three dot-separated segments)
// in case multiple '_auth' keys exist.
function getAuthToken() {
  const keys = Object.keys(localStorage).filter(k => k.includes('_auth') && !k.includes('refresh'));
  let fallback = null;
  for (const k of keys) {
    const v = localStorage.getItem(k);
    if (v && fallback === null) fallback = v;
    if (v && v.split('.').length === 3) return v; // looks like a JWT
  }
  return fallback;
}

// --- API Helpers ---
const NOT_AUTHED = 'Not authenticated - please log into eProfiling first';

async function apiGet(path, params = {}) {
  const token = getAuthToken();
  if (!token) throw new Error(NOT_AUTHED);

  const url = new URL(`${API_BASE}${path}`);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));

  const resp = await fetch(url.toString(), {
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
  });
  if (!resp.ok) {
    const err = new Error(`API error ${resp.status}: ${await resp.text()}`);
    err.status = resp.status;
    throw err;
  }
  return resp.json();
}

async function apiPost(path, body) {
  const token = getAuthToken();
  if (!token) throw new Error(NOT_AUTHED);

  const resp = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!resp.ok) {
    const err = new Error(`API error ${resp.status}: ${await resp.text()}`);
    err.status = resp.status;
    throw err;
  }
  return resp.json();
}

// --- API Functions ---
async function getUser() {
  return apiGet('/users/me');
}

// The rich per-unit progress payload (~5 MB): benchmark_progress, experience, demonstration.
// Id-based path (the /users/me variant returned a slim shape before v1.0.7; it now returns the same, docs/eprofiling-endpoints.md).
async function getRichQualifications(userId) {
  return apiGet(`/users/${userId}/qualifications`);
}

// eProfiling's own authoritative missing-week and pending-week lists.
async function getCardsSummary() {
  return apiGet('/users/me/cards/summary');
}

// Follow pagination so apprentices with >200 cards of a status aren't truncated.
async function getCardsAllPages(userId, status) {
  const size = 200;
  let page = 0;
  const all = [];
  for (;;) {
    const resp = await apiGet(`/users/${userId}/cards`, { page, size, status });
    const content = Array.isArray(resp) ? resp : (resp.content || []);
    all.push(...content);
    const last = Array.isArray(resp) ? true : (resp.last === true || content.length < size);
    if (last) break;
    page += 1;
  }
  return all;
}

async function getAllCards(userId) {
  const [approved, submitted] = await Promise.all([
    getCardsAllPages(userId, 'APPROVED'),
    getCardsAllPages(userId, 'SUBMITTED')
  ]);
  return { approved, submitted };
}

// Optional research export (the user downloads and emails it): per work area, the hours at each support level and
// activity set, next to eProfiling's own minutes and points for that area. Nothing identifying: no names, dates or ids.
// With several accounts this is enough to work out how eProfiling turns hours into points (docs/eprofiling-points-system.md).
function buildPointsSample(approved, qual) {
  if (!qual || !qual.benchmark_progress) return null;
  const areas = {};
  (qual.benchmark_progress.work_areas || []).forEach(w => {
    areas[w.work_area] = { work_area: w.work_area, core: !!w.core_work_area, api_minutes: w.minutes_worked || 0, api_points: w.points || 0, groups: {} };
  });
  approved.forEach(c => (c.work_areas || []).filter(Boolean).forEach(e => {
    const a = areas[e.work_area];
    if (!a || String(e.work_area).includes(';')) return;
    const acts = [...new Set((e.activities || []).map(x => x && x.activity).filter(Boolean))].sort();
    const key = `${e.supervision_level}|${acts.join('|')}`;
    const g = a.groups[key] || (a.groups[key] = { support_level: e.supervision_level, activities: acts, minutes: 0, entries: 0 });
    g.minutes += e.minutes_worked || 0; g.entries++;
  }));
  return {
    kind: 'smart-batch-points-sample', version: 1,
    qualification: (qual.qualification_details || {}).code || '',
    approved_cards: approved.length,
    work_areas: Object.values(areas).map(a => ({ ...a, groups: Object.values(a.groups) }))
  };
}

// Draft cards are not counted toward anything, but a draft sitting on a week may stop a new card for that week
// (unverified: a user's send failed with one present). Never fatal: eProfiling may not list them.
async function getDraftWeeks(userId) {
  try {
    const drafts = await getCardsAllPages(userId, 'DRAFT');
    return drafts.filter(c => c && c.start_time && c.end_time)
      .map(c => ({ start: String(c.start_time).substring(0, 10), end: String(c.end_time).substring(0, 10) }));
  } catch (e) {
    return [];
  }
}

async function submitCard(userId, payload) {
  return apiPost(`/users/${userId}/cards`, payload);
}

// The card form's own catalogue (work areas and activities by category), slimmed. Never fatal: without it Smart Batch
// falls back to its built-in activity list (docs/eprofiling-endpoints.md 3.3).
async function getCatalogue(userId) {
  try {
    const d = await apiGet(`/users/${userId}/cards/work-areas`);
    const workAreas = {};
    (d.work_areas || []).forEach(w => { if (w && w.work_area) workAreas[w.work_area] = { core: !!w.core_work_area }; });
    return Object.keys(workAreas).length && d.activities ? { workAreas, activities: d.activities } : null;
  } catch (e) { return null; }
}

// The user's organisation memberships (employer and RTO) with their settings, or null when the call fails.
async function getOrganisations(userId) {
  try { return (await apiGet(`/users/${userId}/organisations`)).user_organisations || []; } catch (e) { return null; }
}
// Card rules each of the user's organisations sets; any one of them requiring something applies.
function orgRulesOf(orgs) {
  if (!orgs) return null;
  const any = (k) => orgs.some(o => o && o[k] === true);
  return { noteRequired: any('mandatory_work_area_note'), locationRequired: any('card_submission_location_mandatory'), nominationRequired: any('card_submission_nomination_mandatory') };
}
// For the Download log only (v1.4.1): the NAMES of the settings switched on in any organisation, plus short upper-case setting
// values (e.g. allowed_card_duration=MONTHLY should it ever appear here). Never ids, names or other free text.
function orgFlagsOf(orgs) {
  if (!orgs) return null;
  const out = new Set();
  orgs.forEach(o => Object.entries(o || {}).forEach(([k, v]) => {
    if (!/^[a-z][a-z0-9_]{0,60}$/.test(k) || /(^|_)(id|name|email|phone)s?$/.test(k)) return;
    if (v === true) out.add(k);
    else if (typeof v === 'string' && k !== 'status' && /^[A-Z][A-Z_]{1,29}$/.test(v)) out.add(`${k}=${v}`);
  }));
  return [...out].sort();
}

// eProfiling's own date check, the one its card form runs when dates change: { overlapping } per week. Read-only
// (verified live 27/10/2026: card counts unchanged). A week that cannot be checked is reported as unknown, never as clear.
// Two at a time; a 429 (slow down) stops further checks and leaves the rest unknown.
async function checkWeeks(userId, weeks) {
  const list = weeks || [], out = list.map(w => ({ start: w.start, overlapping: null }));
  let next = 0, stop = false;
  const worker = async () => {
    while (!stop && next < list.length) {
      const i = next++, w = list[i];
      try {
        const r = await apiPost(`/users/${userId}/cards/validate`, { start_time: w.start, end_time: w.end });
        out[i].overlapping = !!(r && r.overlapping);
      } catch (e) {
        if (e.status === 401 || e.status === 403) throw e;
        if (e.status === 429) stop = true;
      }
    }
  };
  await Promise.all([worker(), worker()]);
  return out;
}

// Which of the user's cards count towards one unit (docs/eprofiling-endpoints.md 3.4). unitCode is the record's own code.
async function getUnitCards(userId, qualificationId, unitCode) {
  const d = await apiGet(`/users/${userId}/qualifications/${qualificationId}/units/${encodeURIComponent(unitCode)}/progression/work-areas/cards`);
  const expCards = new Set(), byArea = {};
  (d.experience_cards || []).forEach(a => (a.work_area_cards || []).forEach(c => {
    expCards.add(c.card_id);
    byArea[a.work_area] = (byArea[a.work_area] || 0) + (c.work_area_minutes || 0) / 60;
  }));
  return {
    experienceCards: expCards.size,
    hoursByArea: byArea,
    demonstrations: (d.demonstration_cards || []).map(x => ({ element: x.element, met: (x.element_met_cards || []).length, needed: x.minimum_occurrences || 0 }))
  };
}

// Pick the apprentice's active qualification. Non-Simulated is the working track;
// fall back to the first entry. Returns the selection plus a slim list for override. Only `details`, `index` and `all`
// go to the popup: `selected` is the raw ~5 MB record and stays in the page.
// v1.6.0: `companions` are the other records of the same qualification in the same payload (plain "UEE30820" beside
// "UEE30820 - Non Simulated": the full unit, credited on its own; lib/algorithm.js gapDataFromRecords). Raw, so they stay in the page too.
function selectQualification(qualsList) {
  const idx = qualsList.findIndex(q =>
    q.qualification_details && /non simulated/i.test(q.qualification_details.code || ''));
  const index = idx >= 0 ? idx : 0;
  return {
    selected: qualsList[index] || null,
    companions: companionIndices(qualsList, index).map(i => qualsList[i]),
    details: ((qualsList[index] || {}).qualification_details) || null,
    index,
    all: qualsList.map(q => ({
      code: (q.qualification_details || {}).code || '',
      id: (q.qualification_details || {}).id || '',
      description: (q.qualification_details || {}).description || ''
    }))
  };
}

// "2025-12-22 - 2025-12-28" -> { start, end } (raw local-date strings, no Date parsing)
function parseWeekRange(str) {
  const [start, end] = String(str).split(' - ');
  return { start: (start || '').trim(), end: (end || '').trim() };
}

// --- Supervisor Detection ---

// Extract supervisor IDs and any known names from card history
function extractSupervisorsFromCards(cards) {
  const supervisorMap = {};

  // First pass: collect names from approved cards via approver_name
  cards.forEach(card => {
    if (card.approver_id && card.approver_name) {
      supervisorMap[card.approver_id] = card.approver_name;
    }
  });

  // Second pass: add any nominated_supervisors not yet named
  cards.forEach(card => {
    const id = card.nominated_supervisor;
    if (id && !supervisorMap[id]) {
      supervisorMap[id] = null;
    }
  });

  return supervisorMap;
}

// Try to get all supervisors from the user's organisation via API
async function getOrgSupervisors(orgIds) {
  for (const orgId of orgIds) {
    for (const path of [
      `/organisations/${orgId}/supervisors`,
      `/organisations/${orgId}/users`
    ]) {
      try {
        const data = await apiGet(path);
        const list = Array.isArray(data) ? data : (data.content || data.users || data.supervisors || []);
        if (Array.isArray(list) && list.length > 0) {
          const result = {};
          list.forEach(u => {
            const id = u.id || u.user_id;
            const fn = u.first_name || u.firstName || '';
            const ln = u.last_name || u.lastName || '';
            const name = `${fn} ${ln}`.trim();
            if (id && name) result[id] = name;
          });
          if (Object.keys(result).length > 0) return result;
        }
      } catch (e) { continue; }
    }
  }
  return null;
}

// Look up a single user's name by ID
async function lookupUserName(userId) {
  try {
    const user = await apiGet(`/users/${userId}`);
    const fn = user.first_name || user.firstName || '';
    const ln = user.last_name || user.lastName || '';
    return `${fn} ${ln}`.trim() || null;
  } catch (e) {
    return null;
  }
}

// What the eProfiling card form itself calls: the user's organisation members with one role (one role per request - a comma
// list, and roles=EMPLOYER, are a 400). The form lists two roles: SUPERVISOR, and EMPLOYER_ADMIN, accounts cards can be submitted
// to that do not approve but pass the card on to a supervisor (verified live 29/10/2026, docs/eprofiling-changes.md). Active users
// only. Returns { id: name }, {} when nobody has the role, null when the call failed. The org-level endpoints below are refused to apprentices.
async function getActiveSupervisors(userId, role = 'SUPERVISOR') {
  if (!userId) return null;
  try {
    const data = await apiGet(`/users/${userId}/organisations/users`, { roles: role });
    const result = {};
    (data.organisation_users || []).forEach(u => {
      const name = `${u.user_first_name || ''} ${u.user_last_name || ''}`.trim();
      if (u.user_id && name && (u.status || 'ACTIVE') === 'ACTIVE') result[u.user_id] = name;
    });
    return result;
  } catch (e) { return null; }
}

// Build the sign-off choices: { supervisors: { id: name }, admins: { id: name } }. Admins are the EMPLOYER_ADMIN accounts; someone
// with both roles is a supervisor. Either role failing never loses the other.
async function resolveSupervisors(cards, orgIds, userId) {
  // 0. The live lists are the whole answer when we can get them: people who have left (still named in card history) and unnamed
  //    ids must not be offered. An organisation with admin accounts but no supervisors is answered too.
  const [active, adminList] = await Promise.all([getActiveSupervisors(userId, 'SUPERVISOR'), getActiveSupervisors(userId, 'EMPLOYER_ADMIN')]);
  const admins = {};
  Object.entries(adminList || {}).forEach(([id, name]) => { if (!(active && active[id])) admins[id] = name; });
  if (active && (Object.keys(active).length || Object.keys(admins).length)) return { supervisors: active, admins };

  // 1. Extract what we can from card history
  const cardSupervisors = extractSupervisorsFromCards(cards);

  // 2. Try to get full list from organisation API
  let supervisors = {};
  const orgSupervisors = await getOrgSupervisors(orgIds);

  if (orgSupervisors && Object.keys(orgSupervisors).length > 0) {
    supervisors = { ...orgSupervisors };
    // Add any card-only supervisors not in the org list
    Object.entries(cardSupervisors).forEach(([id, name]) => {
      if (!supervisors[id]) supervisors[id] = name; // may be null
    });
  } else {
    supervisors = { ...cardSupervisors };
  }
  Object.keys(admins).forEach(id => { delete supervisors[id]; }); // an admin account named in card history stays in its own group

  // 3. Resolve any still-unnamed supervisors via individual user lookup
  const unnamedIds = Object.keys(supervisors).filter(id => !supervisors[id]);
  for (const id of unnamedIds) {
    const name = await lookupUserName(id);
    if (name) supervisors[id] = name;
  }

  // 4. Final fallback: show truncated ID
  Object.keys(supervisors).forEach(id => {
    if (!supervisors[id]) {
      supervisors[id] = `Supervisor (${id.substring(0, 8)}...)`;
    }
  });

  return { supervisors, admins };
}

// Authoritative missing weeks from eProfiling, filtered to the user's chosen range
// (string comparison is safe for YYYY-MM-DD). Belt-and-braces: also drop any week
// whose start already has an approved/submitted card. A week is in the range when it OVERLAPS it (v1.4.1): before, a week had to
// START on or after the start date, so with an apprenticeship that began mid-week ("All missing weeks" starts at training_start_date)
// the first week was never offered.
function computeMissingWeeks(summary, cards, startDate, endDate) {
  const covered = new Set((cards || [])
    .map(c => (c.start_time || '').substring(0, 10))
    .filter(Boolean));
  const cs = (summary && summary.card_submission) || {};
  return (cs.missing_week_dates || [])
    .map(parseWeekRange)
    .filter(w => w.start && w.end)
    .filter(w => (!startDate || w.end >= startDate) && (!endDate || w.start <= endDate))
    .filter(w => !covered.has(w.start));
}

// --- Message Handler ---
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Combined loader: user + rich qualification progress + cards + missing weeks, in one go.
  if (msg.type === 'LOAD_ALL_DATA') {
    (async () => {
      try {
        const user = await getUser();
        const userId = user.id;

        // Rich per-unit progress. Extract the slim gapData, then discard the ~5 MB raw
        // payload - never forward it across messaging.
        let gapData = null;
        let hasRichData = false;
        let qualifications = { selected: null, companions: [], index: 0, all: [] };
        try {
          const qualResp = await getRichQualifications(userId);
          const qualsList = (qualResp && qualResp.qualifications) || [];
          qualifications = selectQualification(qualsList);
          if (qualifications.selected) {
            // every record of the qualification: the primary's gaps plus each companion's CORE gaps, tagged by record (v1.6.0)
            gapData = gapDataFromRecords(qualifications.selected, qualifications.companions);
            hasRichData = !!(gapData && gapData.progress);
          }
        } catch (e) {
          console.log('Could not fetch qualifications:', e.message);
        }

        // Employer name + state (first org with type EMPLOYER); the state pre-selects the holiday calendar.
        let employerName = '', employerState = '';
        for (const orgId of (user.organisation_ids || [])) {
          try {
            const org = await apiGet(`/organisations/${orgId}`);
            if (org.type === 'EMPLOYER') { employerName = org.name || ''; employerState = String(org.state || '').toLowerCase(); break; }
          } catch (e) {
            console.log('Could not fetch org:', orgId, e.message);
          }
        }

        const { approved, submitted } = await getAllCards(userId);
        const [signOff, catalogue, orgs] = await Promise.all([
          resolveSupervisors([...approved, ...submitted], user.organisation_ids || [], user.id),
          getCatalogue(userId), getOrganisations(userId)
        ]);
        const orgRules = orgRulesOf(orgs);

        // v1.6.1: the record's work-area and activity names onto the card form's own (lib/algorithm.js canonicalNames): re-cased
        // names, "Any" areas, joined names, areas the form does not offer, malformed activities. Once, here, before anything below
        // (the waiting cards, the planner, the unit detail) reads a name. No catalogue: gapData exactly as v1.6.0.
        if (gapData) gapData = canonicalNames(gapData, catalogue);

        // GUARD: trust the published formula only when it reproduces this account's own approved points (lib/algorithm.js
        // checkPointsModel: 'verified', Previous Work Recognition -> factor 1.238, any other disagreement -> 'calibrated' down with the
        // 10 % margin, too little approved work -> 'unchecked'). Before anything below uses a rate.
        if (gapData) gapData = { ...gapData, ...checkPointsModel(approved, gapData) };

        // The CONSTANT rate from this account's own approved cards, when they hold any CONSTANT on a real area. Set before
        // waiting cards are projected so their CONSTANT hours use it (docs/eprofiling-points-system.md F14). Not for a qualification
        // on eProfiling's published formula, which gives CONSTANT exactly (section 0).
        const constantRate = gapData && gapData.pointsModel === 'measured' ? measureConstantRate(levelHoursByArea(approved, gapData.progress.workAreaPoints)) : null;
        if (constantRate) setMeasuredRate('CONSTANT', constantRate.rate);

        // STANDING RULE (CLAUDE.md "Plan from the whole profile"): the planner must always see approved AND waiting cards.
        // Never remove or bypass this block; content check 3 and harness check 24 enforce it.
        // Fold pending (SUBMITTED) cards into the plan so it doesn't spend a scarce week on a gap a
        // pending card will already close once approved: demonstration occurrences, and (estimated)
        // area points. gapData.progress stays approved-only; the estimate rides along as pendingPoints.
        if (gapData) {
          gapData = {
            ...gapData,
            demonstrationGaps: projectPendingOccurrences(submitted, gapData.demonstrationGaps),
            pendingPoints: projectPendingPoints(submitted, gapData),
            // v1.6.0: the full record's electives the user may opt into get the same folding, so a chosen one never repeats waiting work
            ...(gapData.optIn ? { optIn: { ...gapData.optIn, demonstrationGaps: projectPendingOccurrences(submitted, gapData.optIn.demonstrationGaps) } } : {})
          };
        }

        // Authoritative missing/pending weeks from eProfiling's own summary.
        // v1.4.1: also the account's card period (WEEKLY / ANY / MONTHLY, lib/algorithm.js readCardDuration). If the summary cannot
        // be read the period stays "not given" and counts as weekly: never block on absence.
        // v1.5.0: also eProfiling's missing months (a monthly account) and the account's recent card dates (lib/algorithm.js
        // detectCardPeriod decides weekly / fortnightly / monthly from them and the setting). Dates and hours only: no ids, names or text.
        let missingWeeks = [], pendingWeeks = [], missingWeeksCount = 0, cardStatusCounts = [], missingMonths = [];
        let cardDuration = readCardDuration(null), summaryFields = null;
        const recentCards = cardSpans([...approved.map(c => ({ ...c, status: c.status || 'APPROVED' })), ...submitted.map(c => ({ ...c, status: c.status || 'SUBMITTED' }))]);
        const draftWeeks = await getDraftWeeks(userId);
        try {
          const summary = await getCardsSummary();
          const cs = (summary && summary.card_submission) || {};
          cardDuration = readCardDuration(summary);
          summaryFields = Object.keys(cs).filter(k => /^[a-z][a-z0-9_]{0,60}$/.test(k)).sort();
          cardStatusCounts = (summary && summary.card_status_counts) || [];
          missingWeeks = computeMissingWeeks(summary, [...approved, ...submitted]);
          missingMonths = missingMonthsFrom(cardDuration.missingMonthValues, { cards: [...approved, ...submitted] });
          pendingWeeks = (cs.pending_approval_dates || []).map(parseWeekRange);
          missingWeeksCount = cs.missing_weeks || missingWeeks.length;
        } catch (e) {
          console.log('Could not fetch cards summary:', e.message);
        }

        sendResponse({
          ok: true,
          data: {
            user: { ...user, _resolvedEmployer: employerName, _resolvedState: employerState },
            qualifications: { index: qualifications.index, all: qualifications.all, details: qualifications.details },
            catalogue,
            orgRules,
            orgFlags: orgFlagsOf(orgs),   // setting names only, for the Download log
            cardDuration,                 // { value, known, supported, missingMonths, missingMonthValues }
            summaryFields,                // the summary's card_submission field names, for the Download log
            constantRate,
            gapData,
            pointsSample: buildPointsSample(approved, qualifications.selected),
            hasRichData,
            supervisors: signOff.supervisors,   // { id: name }: approve cards
            adminAccounts: signOff.admins,      // { id: name }: EMPLOYER_ADMIN, pass cards on to a supervisor
            missingWeeks,
            missingMonths,                // [{ start, end }] from missing_month_values (v1.5.0)
            recentCards,                  // [{ start, end, status, hours }], newest first, at most 24 (v1.5.0)
            pendingWeeks,
            draftWeeks,
            cardStatusCounts,
            missingWeeksCount,
            totalApproved: approved.length,
            totalSubmitted: submitted.length
          }
        });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true;
  }

  // Re-query missing weeks filtered to a chosen date range (used by the Scan button).
  if (msg.type === 'FIND_MISSING_WEEKS') {
    (async () => {
      try {
        const [summary, { approved, submitted }] = await Promise.all([
          getCardsSummary(),
          getAllCards(msg.userId)
        ]);
        const missing = computeMissingWeeks(summary, [...approved, ...submitted], msg.startDate, msg.endDate);
        // v1.5.0: the missing months in the same range, for a monthly account (the popup builds the periods, lib/algorithm.js buildPeriods)
        const months = missingMonthsFrom(readCardDuration(summary).missingMonthValues, { from: msg.startDate, to: msg.endDate, cards: [...approved, ...submitted] });
        sendResponse({ ok: true, data: missing, months });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.type === 'CHECK_WEEKS') {
    checkWeeks(msg.userId, msg.weeks).then(data => sendResponse({ ok: true, data }), err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'UNIT_CARDS') {
    getUnitCards(msg.userId, msg.qualificationId, msg.unitCode).then(data => sendResponse({ ok: true, data }), err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'SUBMIT_CARDS') {
    (async () => {
      const results = [];
      const day = (t) => (typeof t === 'string' ? t.slice(0, 10) : '');
      for (let i = 0; i < msg.cards.length; i++) {
        try {
          const data = await submitCard(msg.userId, msg.cards[i]);
          // the create returns the card as stored: keep the first card's stored dates for the canary below (dates only)
          const stored = i === 0 && data && (data.start_time || data.end_time) ? { start: day(data.start_time), end: day(data.end_time) } : null;
          results.push({ index: i, ok: true, id: data && data.card_id, ...(stored ? { stored } : {}) });
        } catch (err) {
          results.push({ index: i, ok: false, status: err.status, error: err.message });
          // Auth expired mid-batch: stop rather than fail every remaining card.
          if (err.status === 401 || err.status === 403) {
            sendResponse({ ok: true, results, aborted: true, error: 'Auth expired - log in and re-run the remaining cards.' });
            return;
          }
          // v1.4.1: a refusal that will hit every remaining card the same way (a monthly-card account, or the first cards refused
          // word for word) stops the batch here; the rest are reported as not sent (lib/algorithm.js batchStopReason).
          const stop = batchStopReason(results);
          if (stop) {
            sendResponse({ ok: true, results, stopped: { ...stop, notSent: msg.cards.length - results.length } });
            return;
          }
        }
        // v1.5.0 CANARY: the first card goes alone. Refused for its dates, period or hours, or stored with other dates than were sent:
        // stop here, send nothing else, retry nothing (lib/algorithm.js canaryStopReason). Other refusals follow the rules above.
        if (i === 0) {
          const first = msg.cards[0] || {};
          const canary = canaryStopReason(results[0], { start: day(first.start_time), end: day(first.end_time) });
          if (canary) {
            sendResponse({ ok: true, results, stopped: { ...canary, notSent: msg.cards.length - results.length } });
            return;
          }
        }
        if (i < msg.cards.length - 1) {
          await new Promise(r => setTimeout(r, 300));
        }
        chrome.runtime.sendMessage({
          type: 'SUBMIT_PROGRESS',
          current: i + 1,
          total: msg.cards.length,
          lastResult: results[results.length - 1],
          canary: i === 0   // the first card was the check: the popup says so
        });
      }
      sendResponse({ ok: true, results });
    })();
    return true;
  }
});
