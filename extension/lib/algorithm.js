// ============================================
// Smart Batch - eProfiling-truth card resolver (pure, deterministic)
// Loaded in three contexts: the content script (extractGapData/projectPendingOccurrences
// over the live API payload), the popup (generateBatch), and the Node test harness (require).
// No chrome/window/DOM access - keep this file pure.
// ============================================

// Independence ladder: a card at level Y satisfies an element requiring X iff rank(Y) >= rank(X).
// CONSTANT is the most-supervised (lowest bar); NIL is fully independent (highest).
const SUPPORT_RANK = { CONSTANT: 0, INTERMITTENT: 1, MINIMAL: 2, NIL: 3 };

// The activity vocabulary observed on real approved cards. role_specific "Any" needs none of these
// in particular; a non-"Any" role_specific is unioned in so the card carries it.
const STANDARD_ACTIVITIES = [
  'Hazard / risk assessment', 'Interpret drawings / documentation', 'Obtain tools / materials',
  'Select wiring / equipment', 'Work clearance / permit procedures', 'Environmental / sustainable practices',
  'Deal with unplanned events', 'Follow safe work procedures', 'Measure and mark out',
  'Clean up / store materials', 'Notify supervisor', 'Report / respond to workplace incident'
];

// Two points models; gapData.pointsModel (set by extractGapData from the qualification code) picks one.
// 'published': eProfiling's own formula, from its UEE30820 specification (section 4.1) and "Hours to Points" sheet, reproduced
// exactly on a real account (27/10/2026: 49 of 49 work-area totals, RMS 0.0000, the 2020 card included; docs/eprofiling-points-system.md
// section 0): points of an entry = hours x 1.564 x support scaling x the MEAN scaling of its distinct listed activities.
// Only for qualifications whose specification carries this table (UEE30820 verified, UEE33020 read): the API exposes no factors,
// so 1.564 is NOT universal. 'measured' (every other qualification): the rates below, measured on one account, and the share of
// real activities. Both are estimates of cards not yet approved - never used to restate approved-now.
const PUBLISHED_POINTS_QUALIFICATION = /^(UEE30820|UEE33020)(?![0-9A-Z])/i;  // "UEE30820 - Non Simulated" too
const PUBLISHED_FACTOR = 1.564;                                                // 7,900 gross hours / 5,050 hours of work exposure
const PUBLISHED_SUPPORT = { CONSTANT: 0.6, INTERMITTENT: 0.8, MINIMAL: 1.0 };
// Activity scaling: listed here 1.2 or 1.1, any other real activity 1.0, Leave-type (NON_WORK_ACTIVITIES) 0. The spec says "Dogging",
// the card form "Dogging / rigging".
const ACTIVITY_SCALING = {
  'Hazard / risk assessment': 1.2, 'Select wiring / equipment': 1.2, 'Deal with unplanned events': 1.2, 'Report / respond to workplace incident': 1.2,
  'Dogging': 1.1, 'Dogging / rigging': 1.1, 'Update drawings / documentation': 1.1
};
const pointsModelFor = (code) => (PUBLISHED_POINTS_QUALIFICATION.test(String(code || '').trim()) ? 'published' : 'measured');
// Points per hour by support level, MEASURED on a real account (27/10/2026, docs/eprofiling-points-system.md): an
// INTERMITTENT entry earned 62.56 points per 2,800 minutes, a MINIMAL entry 125.12 per 75 hours. Used only by the 'measured'
// model, as the rate of a standard entry. CONSTANT and NIL were never observed on a qualification area, so they are not in this table.
const MEASURED_POINTS_PER_HOUR = { INTERMITTENT: 62.56 / (2800 / 60), MINIMAL: 125.12 / 75 };
// 'measured' model only: levels never observed on a qualification area get an ASSUMED rate, never shown as measured (isMeasuredLevel is false).
// CONSTANT is a GUESS there: its rate is anywhere from 0 up to INTERMITTENT's, so it is taken as 0.6 x MINIMAL (about 1.00 an hour),
// roughly the middle of that range, and always shown as an estimate. NIL (the web app does not offer it) is taken at the MINIMAL
// rate. Replace with the measured value as soon as a CONSTANT card on a qualification area is approved
// (docs/eprofiling-points-system.md, U1).
const ASSUMED_POINTS_PER_HOUR = {
  CONSTANT: 0.6 * MEASURED_POINTS_PER_HOUR.MINIMAL,
  NIL: MEASURED_POINTS_PER_HOUR.MINIMAL
};
// The CONSTANT rate is measured per account when it can be (measureConstantRate, from the user's own approved cards);
// until then it stays the assumed figure above. Both the content script and the popup call this after loading.
function setMeasuredRate(level, rate) {
  const L = String(level || '').toUpperCase();
  if (L && Number.isFinite(rate) && rate > 0) MEASURED_POINTS_PER_HOUR[L] = rate;
}
// Points an hour of a level, before the activity factor. 'published': 1.564 x support scaling (NIL, which the web app does not offer,
// taken as the "Minimal / None" 1.0 and flagged by isMeasuredLevel).
// 'calibrated' (set only by checkPointsModel below): the published structure, but the account's own approved points disagree with
// 1.564, so the factor is the one those points imply (never above 1.564). `factor` overrides 1.564 (checkPointsModel's
// gapData.pointsFactor: 1.238 for Previous Work Recognition, or the calibrated value); every caller passes gapData.pointsFactor.
const isFormula = (model) => model === 'published' || model === 'calibrated';
function pointsPerHour(level, model, factor) {
  const L = String(level || '').toUpperCase();
  if (isFormula(model)) return (Number.isFinite(factor) ? factor : PUBLISHED_FACTOR) * (PUBLISHED_SUPPORT[L] !== undefined ? PUBLISHED_SUPPORT[L] : (L === 'NIL' ? 1 : 0));
  if (MEASURED_POINTS_PER_HOUR[L] !== undefined) return MEASURED_POINTS_PER_HOUR[L];
  return ASSUMED_POINTS_PER_HOUR[L] !== undefined ? ASSUMED_POINTS_PER_HOUR[L] : 0;
}
// True when the level's rate is known (published, or measured), false when it is assumed.
const isMeasuredLevel = (level, model) => {
  const L = String(level || '').toUpperCase();
  return isFormula(model) ? PUBLISHED_SUPPORT[L] !== undefined : MEASURED_POINTS_PER_HOUR[L] !== undefined;
};
// 'published': the mean activity scaling over the distinct listed activities (the 12 standard = 16/15, four at 1.2), so a points
// rate is pointsPerHour(level, model) x activityFactorOf(names, model) under both models.
// 'measured': an entry's points = hours x its level's rate x the share of its listed activities that are real work (docs/eprofiling-points-system.md,
// section 5). Leave-type activities count in the average but are worth 0, so an entry with none, or only Leave/Training, earns 0 and one
// that lists Leave/Training beside real work is diluted (12 real + 1 Leave = 12/13). This has NO fitted parameters. On the July
// state of the account (cards approved by 5 July, before the odd 2020 backfill card) it predicts every work area to within 0.7 %
// (1.5 % for the Leave/Training area), RMS 1.8 points against 4.8 for ignoring dilution. Not modelled: a small shortfall (under 1 %) on entries
// that list fewer than 12 activities, and one 274-day card from 2020 that earned about 3 % less than the rule; the published model
// explains both exactly (their activity lists have a lower mean scaling). Equipment ranges, card length, entries per card and dates
// do not change points under either model.
const NON_WORK_ACTIVITIES = new Set(['Leave', 'Leave/Training', 'Training', 'Unemployed']);
function activityFactorOf(names, model) {
  const u = [...new Set((names || []).filter(Boolean))];
  if (!u.length) return 0;
  if (isFormula(model)) return u.reduce((s, a) => s + (NON_WORK_ACTIVITIES.has(a) ? 0 : (ACTIVITY_SCALING[a] || 1)), 0) / u.length;
  return u.filter(a => !NON_WORK_ACTIVITIES.has(a)).length / u.length;
}
const activityFactor = (entry, model) => activityFactorOf(((entry && entry.activities) || []).map(a => a && a.activity), model);
const entryEarnsPoints = (entry) => activityFactor(entry) > 0;   // the same under both models
// Margin over the rate when sizing "just enough hours" to cross a points mark. 1 % only when checkPointsModel has VERIFIED the
// formula against this account's own approved points ('verified', or 'pwr' at 1.238): eProfiling's points are unrounded floats, so
// that 1 % is pure cushion, left for a supervisor editing a line before approving it. 10 % everywhere else (measured rates from one
// account, a 'calibrated' factor, or a formula account with too little approved work to check): a miss costs one more line in a
// later week, the margin about 2 h on a 20 h crossing (review 28/10/2026, MINOR 3).
const CROSS_MARGIN = 1.10;
const PUBLISHED_CROSS_MARGIN = 1.01;
const crossMargin = (model, checkStatus) => (isFormula(model) && (checkStatus === 'verified' || checkStatus === 'pwr') ? PUBLISHED_CROSS_MARGIN : CROSS_MARGIN);
// True when this account's points are known exactly (the popup's "exact" wording): the formula, verified on its own approved cards.
const pointsVerified = (gapData) => !!gapData && crossMargin(gapData.pointsModel, (gapData.pointsCheck || {}).status) === PUBLISHED_CROSS_MARGIN;
// SAFETY TOP-UP (29/10/2026, findings/2026-10-29-v140/): on a verified account the 1 % margin is float cushion only, so a planned
// crossing finished a unit with under a point to spare (UEEEL0039: 600.7 / 600, 1000.7 / 1000, 1000.8 / 1000). One edit by the
// supervisor before approving would then leave the unit open. So every line sized to cross a points mark also gets SAFETY_HOURS more
// at its own rate (MINIMAL: 1.67 points). From the formula, that one hour survives any ONE of: up to 60 minutes trimmed off the
// line, its hours rounded down to the whole hour, or one 1.2-value activity removed from a standard line of up to 88 h (-1.14 % of the
// line). It does not cover a lower support level (MINIMAL to INTERMITTENT is -20 % of the line) or a rejected card: the next scan
// starts from eProfiling's own numbers and plans the shortfall. The hour comes out of the SAME week (later lines or ordinary work get
// less; no card ever grows); a week that can afford the 1 % crossing but not the hour gets the 1 % crossing, flagged `thin`.
// Verified accounts only: the 10 % margin elsewhere already leaves more than an hour on any crossing over about 17 points.
const SAFETY_HOURS = 1;
const safetyHours = (model, checkStatus) => (crossMargin(model, checkStatus) === PUBLISHED_CROSS_MARGIN ? SAFETY_HOURS : 0);

// GUARD (review 28/10/2026, MAJOR 1): the published formula is only trusted when it reproduces the account's OWN approved points.
// eProfiling gives every area's points on the qualification record and Smart Batch already holds the approved cards, so the check
// is free. The record carries no sign of Previous Work Recognition (spec section 4.1: factor 1.238), which earns
// 1.238 / 1.564 = 0.7916 of the formula; anything else that disagrees (another table, imported points, an incomplete card pull) is
// 'calibrated': the factor is scaled DOWN to what the points imply, never up, with the 10 % margin. The content script merges
// the result into gapData once, before waiting cards are projected. Returns {} for a 'measured' qualification.
const PWR_FACTOR = 1.238;
const MODEL_CHECK_TOLERANCE = 0.005;   // 0.5 % on the total; the real account fits to 1e-13
const MODEL_CHECK_MIN_POINTS = 50;     // below this much approved formula work there is nothing to judge
function checkPointsModel(approvedCards, gapData) {
  if (!gapData || gapData.pointsModel !== 'published') return {};
  const wap = (gapData.progress && gapData.progress.workAreaPoints) || {};
  let f = 0;
  (approvedCards || []).forEach(c => ((c && c.work_areas) || []).forEach(e => {   // eProfiling's own skip rules: area not in the record, or ';'
    if (!e || !Object.prototype.hasOwnProperty.call(wap, e.work_area) || String(e.work_area).includes(';')) return;
    f += (Number(e.minutes_worked) || 0) / 60 * pointsPerHour(e.supervision_level, 'published') * activityFactor(e, 'published');
  }));
  const p = Object.keys(wap).reduce((s, a) => s + (wap[a] || 0), 0);
  if (f < MODEL_CHECK_MIN_POINTS) return { pointsCheck: { status: 'unchecked', ratio: null, formulaPoints: f } };
  const ratio = p / f;
  if (Math.abs(ratio - 1) <= MODEL_CHECK_TOLERANCE) return { pointsCheck: { status: 'verified', ratio, formulaPoints: f } };
  if (Math.abs(ratio - PWR_FACTOR / PUBLISHED_FACTOR) <= MODEL_CHECK_TOLERANCE) return { pointsFactor: PWR_FACTOR, pointsCheck: { status: 'pwr', ratio, formulaPoints: f } };
  return { pointsModel: 'calibrated', pointsFactor: PUBLISHED_FACTOR * Math.min(1, ratio), pointsCheck: { status: 'calibrated', ratio, formulaPoints: f } };
}

// --- Industry calendar (DataQuoll) ---
// Toggle that switches each category on. Rows in any other category (annual_leave is "optional"
// on NSW/VIC posters, restricted/regional show days, poster_holiday, industry_event, part-day
// public holidays) never reduce hours.
const CAL_TOGGLE = { public_holiday: 'skipPublicHolidays', rdo: 'skipRdos', industry_shutdown: 'skipShutdowns' };
const CAL_LABEL = { rdo: 'RDO', industry_shutdown: 'Shutdown' }; // public holidays keep their own name
const LEAVE_AREA = 'Leave/Training';

// The normal week, hours per day Mon..Sun (v1.1.0). `config.dayHours` when given; otherwise the
// old shape: hoursPerWeek spread over Mon-Fri, weekends 0.
const DAY_INDEX = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
const r2 = (x) => Math.round(x * 100) / 100;
function dayTemplate(config) {
  if (Array.isArray(config.dayHours) && config.dayHours.length === 7) return config.dayHours.map(x => Number(x) || 0);
  const d = (config.hoursPerWeek || 0) / 5;
  return [d, d, d, d, d, 0, 0];
}
// Annotate missing weeks from a DataQuoll calendar response ({ days, editions }): a calendar day off
// zeroes that day's template hours (only days the apprentice normally works count - a Saturday
// holiday means nothing to a Mon-Fri week). cal === null (fetch failed/skipped) or a week outside
// every edition's `covers` -> the plain template, uncovered: true. Then applyHours totals it.
// ponytail: an RDO-accrual model (38h paid, 40h on site) is the upgrade if anyone asks.
// A week is covered when every one of its days falls inside SOME edition (v1.4.1): two editions that meet inside a week (one year's
// poster ending mid-week, the next starting) still cover it together. Before, one edition had to hold the whole week. Dates are
// strings and the day loop runs in UTC, so no time zone or daylight saving can shift a day.
function calendarCovers(cal, start, end) {
  const eds = ((cal && cal.editions) || []).filter(e => e && e.covers && e.covers.from && e.covers.to);
  const first = Date.parse(start + 'T00:00:00Z'), last = Date.parse(end + 'T00:00:00Z');
  if (!eds.length || !Number.isFinite(first) || !Number.isFinite(last) || first > last || last - first > 400 * 864e5) return false;
  for (let t = first; t <= last; t += 864e5) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (!eds.some(e => e.covers.from <= d && e.covers.to >= d)) return false;
  }
  return true;
}
function applyCalendar(weeks, cal, config) {
  const tpl = dayTemplate(config);
  return applyHours((weeks || []).map(w => {
    if (isLongPeriod(w)) return calendarPeriod(w, cal, config, tpl);   // v1.5.0: a month or fortnight, per date (the week path below is unchanged)
    const covered = calendarCovers(cal, w.start, w.end);
    if (!covered) return { ...w, worked: tpl.slice(), offDays: [], uncovered: true };
    const off = {}; // date -> { label, day }; a public-holiday name wins over a stacked RDO/shutdown row
    (cal.days || []).forEach(r => {
      if (r.date < w.start || r.date > w.end) return;
      const day = DAY_INDEX[r.weekday];
      if (day === undefined || !(tpl[day] > 0)) return;
      if (!config[CAL_TOGGLE[r.category]]) return;
      if (r.category === 'public_holiday' || !off[r.date]) off[r.date] = { day, label: CAL_LABEL[r.category] || String(r.name).replace(/\s*\(.*\)\s*$/, '') };
    });
    const worked = tpl.slice();
    Object.values(off).forEach(o => { worked[o.day] = 0; });
    const offDays = Object.keys(off).sort().map(date => ({ date, label: off[date].label }));
    return { ...w, worked, offDays, uncovered: false };
  }), config);
}
// Per-day worked hours -> the week's work hours; any shortfall against the normal week is booked
// as Leave/Training (`offHours`); nothing worked at all -> a leave-only week (`offWeek`).
// v1.5.0: a month or fortnight carries `normal` (its own per-date normal hours, periodNormal) and `worked` per date; a week keeps the
// seven-day template, so its output is unchanged.
function applyHours(weeks, config) {
  const tpl = dayTemplate(config);
  const weekTotal = r2(tpl.reduce((s, x) => s + x, 0));
  return (weeks || []).map(w => {
    const long = isLongPeriod(w);
    const norm = !long ? tpl : (Array.isArray(w.normal) ? w.normal : periodNormal(w, tpl));
    const total = long ? r2(norm.reduce((s, x) => s + x, 0)) : weekTotal;
    const worked = (Array.isArray(w.worked) && w.worked.length === norm.length ? w.worked : norm).map(x => Math.max(0, Number(x) || 0));
    const hours = r2(worked.reduce((s, x) => s + x, 0));
    const offHours = Math.max(0, r2(total - hours));
    return { ...w, ...(long ? { normal: norm } : {}), worked, hours, offHours, offDays: w.offDays || [], offWeek: hours === 0 && offHours > 0, uncovered: !!w.uncovered };
  });
}
// Hours the work entry of a week carries: the calendar-annotated figure, else the flat week.
function weekHours(week, config) {
  return week.hours === undefined ? (config.hoursPerWeek || 0) : week.hours;
}
// The Leave/Training entry, shaped like the ones on real approved and pending leave cards.
// `note` is only needed when the organisation demands one on every line (checkCards).
function leaveEntry(minutes, note) {
  return {
    work_area: LEAVE_AREA, minutes_worked: Math.round(minutes),
    equipment_ranges: [{ equipment_range: 'Leave' }], activities: [{ activity: 'Leave/Training' }],
    supervision_level: 'MINIMAL', evidences: [], note: note || ''
  };
}

function supportRank(level) {
  const r = SUPPORT_RANK[String(level || 'CONSTANT').toUpperCase()];
  return r === undefined ? 0 : r;
}
function supportSatisfies(cardLevel, minSupport) {
  if (!minSupport) return true;
  return supportRank(cardLevel) >= supportRank(minSupport);
}
// Card level for a targeted element = the MORE-independent of (user floor, element requirement).
function resolveSupervision(floor, elemMin) {
  const f = String(floor || 'CONSTANT').toUpperCase();
  const e = String(elemMin || 'CONSTANT').toUpperCase();
  return supportRank(f) >= supportRank(e) ? f : e;
}

function cleanUnitCode(code) {
  return String(code || '').replace(/\s*-\s*non simulated.*$/i, '').trim();
}

// --- Activity matching (shared by the waiting-card projection and the planner's lineCredits) ---
// An element's role_specifics name activities a line must list ("Interpret drawings / documentation"); "Any" (or none) needs nothing.
// v1.6.0 round 2: the waiting-card projection did not check this, so a waiting card without the activity was counted toward the element
// (62 card-element pairs eProfiling does not credit on the full record, 2 on Non Simulated: findings/2026-11-20-v160-verification).
function activitiesSatisfy(roleSpecifics, activitySet) {
  return (roleSpecifics || []).every(r => !r || r === 'Any' || activitySet.has(r));
}

// --- Equipment matching (shared by pending projection, generation, and the harness oracle) ---
function equipmentSatisfies(crit, rangeSet) {
  if (!crit) return true;
  if (crit.mode === 'ranges') {
    const need = crit.minOccurrences || 1;
    return (crit.ranges || []).filter(r => rangeSet.has(r)).length >= need;
  }
  // combinations: every combination must hold (per its AND/OR operator)
  return (crit.combinations || []).every(cb => {
    const left = (cb.left || []).some(r => rangeSet.has(r));
    const right = (cb.right || []).some(r => rangeSet.has(r));
    return cb.operator === 'OR' ? (left || right) : (left && right);
  });
}

// =====================================================================
// 1. extractGapData(qual) - rich API qualification object -> slim gapData
// =====================================================================
function extractGapData(qual) {
  const bp = (qual && qual.benchmark_progress) || {};

  const workAreaPoints = {};
  const coreAreas = [];
  const coreAreaBenchmarks = []; // per-area benchmark tiers (eProfiling's WorkArea Progression chart)
  (bp.work_areas || []).forEach(w => {
    workAreaPoints[w.work_area] = w.points || 0;
    if (w.core_work_area) {
      coreAreas.push(w.work_area);
      coreAreaBenchmarks.push({
        workArea: w.work_area, points: w.points || 0,
        tiers: (w.benchmark_progress || []).map(t => ({
          benchmark: t.benchmark, pointsRequired: t.points_required || 0, percent: t.apprentice_benchmark_progress_percent || 0
        }))
      });
    }
  });

  let coreThresholds = [], electiveThresholds = [], corePoints = 0, electivePoints = 0;
  (bp.benchmark_points_requirements || []).forEach(g => {
    const thresholds = (g.benchmarks || []).map(b => b.points_required);
    const first = (g.benchmarks || [])[0] || {};
    if (g.grouping === 'coreWorkAreas') {
      coreThresholds = thresholds;
      corePoints = first.total_core_work_area_points || 0;
    } else if (g.grouping === 'electiveWorkAreas') {
      electiveThresholds = thresholds;
      electivePoints = first.total_elective_work_area_points || 0;
    }
  });

  // Map every unit -> is it a core unit? (core units are what complete the qualification)
  const coreUnitSet = new Set();
  ((qual.experience && qual.experience.units) || []).forEach(u => {
    if (u.is_core_unit) coreUnitSet.add(cleanUnitCode(u.unit_code));
  });
  ((qual.demonstration) || []).forEach(d => {
    if (d.is_core_unit) coreUnitSet.add(cleanUnitCode(d.unit_code));
  });

  // Two shapes of experience requirement: "N criteria" units list unmet criteria in
  // criterias_not_met_details; "N work areas required" units (e.g. UEEEL0005/0014/0039) carry
  // criterias_not_met_details: null and put the gap in work_areas_not_met_details + minimum_work_areas.
  const experienceGaps = [];
  const asOption = (w) => ({
    workArea: w.work_area, points: w.points || 0, pointsRequired: w.points_required || 0,
    shortfall: Math.max(0, (w.points_required || 0) - (w.points || 0))
  });
  ((qual.experience && qual.experience.units) || []).forEach(u => {
    if (u.requirements_met) return;
    const unit = cleanUnitCode(u.unit_code), isCore = !!u.is_core_unit;
    const crits = u.criterias_not_met_details || [];
    const notMet = u.work_areas_not_met_details || [];
    if (crits.length) {
      crits.forEach(cr => experienceGaps.push({ unit, isCore, minimumWorkAreas: cr.minimum_work_areas || 1, options: (cr.work_areas || []).map(asOption) }));
    } else if (notMet.length) {
      const met = u.work_areas_met || 0;
      const required = u.minimum_work_areas || (met + (u.work_areas_not_met || notMet.length));
      experienceGaps.push({ unit, isCore, minimumWorkAreas: Math.max(1, required - met), options: notMet.map(asOption) });
    }
  });

  // NOTE: the same `element` text can appear as several rows with different equipment ranges -
  // each is a distinct requirement. Key gaps by their flattened position, never by (unit, element).
  const demonstrationGaps = [];
  ((qual.demonstration) || []).forEach(d => {
    (d.elements_not_satisfied || []).forEach(el => {
      const c = el.equipment_range_criteria || {};
      const hasCombos = Array.isArray(c.equipment_range_combinations) && c.equipment_range_combinations.length > 0;
      // v1.6.0: the full UEE30820 record has range lists with NO minimum_equipment_range_occurrences but a
      // minimum_grouped_equipment_range_occurrences of 2 to 4 ("AT LEAST THREE OF THE FOLLOWING"). eProfiling's own element_met_cards
      // agree with that grouped figure as the minimum (7 of 9 over-counted elements fixed, none on Non Simulated changed: findings/
      // 2026-11-20-v160-full-record/full-record-matcher-check-output.txt). Before, such an element took 1 range.
      const minOcc = (c.minimum_equipment_range_occurrences === undefined || c.minimum_equipment_range_occurrences === null)
        ? (c.minimum_grouped_equipment_range_occurrences > 0 ? c.minimum_grouped_equipment_range_occurrences : 1) : c.minimum_equipment_range_occurrences;
      demonstrationGaps.push({
        gapIndex: demonstrationGaps.length,
        unit: cleanUnitCode(d.unit_code),
        isCore: !!d.is_core_unit,
        element: el.element,
        workArea: ((el.element_work_areas || [])[0] || {}).work_area,
        workAreas: (el.element_work_areas || []).map(w => w.work_area).filter(Boolean),
        minimumSupport: el.minimum_support || null,
        minimumOccurrences: el.minimum_occurrences || 0,
        occurrencesMet: el.occurrences_met || 0,
        roleSpecifics: (el.role_specifics || []).map(r => r.role_specific),
        equipmentCriteria: hasCombos
          ? {
            mode: 'combinations', minOccurrences: minOcc,
            combinations: c.equipment_range_combinations.map(cb => ({
              left: (cb.combination1 || []).map(x => x.equipment_range),
              right: (cb.combination2 || []).map(x => x.equipment_range),
              operator: cb.operator || 'AND'
            }))
          }
          : {
            mode: 'ranges', minOccurrences: minOcc,
            ranges: (c.equipment_ranges || []).map(x => x.equipment_range)
          }
      });
    });
  });

  const incomplete = new Set();
  experienceGaps.forEach(g => incomplete.add(g.unit));
  demonstrationGaps.forEach(g => incomplete.add(g.unit));
  const allUnits = new Set();
  ((qual.experience && qual.experience.units) || []).forEach(u => allUnits.add(cleanUnitCode(u.unit_code)));
  ((qual.demonstration) || []).forEach(d => allUnits.add(cleanUnitCode(d.unit_code)));
  // The percentage the RTO quotes: per unit floor(mean(experience %, demonstration %)) - matches
  // eProfiling's evidence-report bars exactly - averaged over the core units (TAFE SA: "89%", 11/09/2026).
  // v1.6.0: capped at 100 as eProfiling's dashboard caps them. The full UEE30820 record reports experience up to 350 % on some units
  // (20/11/2026), which made its average read 124 %.
  const capPct = (v) => (typeof v === 'number' ? Math.min(100, v) : v);
  const expPct = {}, demoPct = {};
  ((qual.experience && qual.experience.units) || []).forEach(u => { expPct[cleanUnitCode(u.unit_code)] = capPct(u.percentage_progress); });
  ((qual.demonstration) || []).forEach(d => { demoPct[cleanUnitCode(d.unit_code)] = capPct(d.percentage); });
  const unitPercent = (u) => {
    const parts = [expPct[u], demoPct[u]].filter(v => typeof v === 'number');
    return parts.length ? Math.floor(parts.reduce((s, v) => s + v, 0) / parts.length) : 0;
  };
  const units = [...allUnits].sort().map(u => ({ unit: u, complete: !incomplete.has(u), isCore: coreUnitSet.has(u), percent: unitPercent(u), experiencePercent: typeof expPct[u] === 'number' ? expPct[u] : null, demonstrationPercent: typeof demoPct[u] === 'number' ? demoPct[u] : null }));
  const coreUnitsTotal = units.filter(u => u.isCore).length;
  const coreUnitsComplete = units.filter(u => u.isCore && u.complete).length;
  const corePercent = coreUnitsTotal ? Math.floor(units.filter(u => u.isCore).reduce((s, u) => s + u.percent, 0) / coreUnitsTotal) : 0;
  // Core areas at 100 % of each benchmark tier, index = benchmark - 1 (the popup's B1-B4 ticks and "N of M areas" line).
  const tierNumbers = [...new Set(coreAreaBenchmarks.flatMap(a => a.tiers.map(t => t.benchmark)))].sort((a, b) => a - b);
  const coreAreasAtBenchmark = tierNumbers.map(b => coreAreaBenchmarks.filter(a => a.tiers.some(t => t.benchmark === b && t.percent >= 100)).length);

  // The record's own unit codes ("UEEEL0003 - Non simulated only"): the unit progression endpoint needs them verbatim, with THIS
  // record's id (v1.6.0: each record's codes ride in gapData.records[].unitCodes; unitProgressionRequests pairs them).
  const unitCodes = {};
  [...((qual.experience && qual.experience.units) || []), ...((qual.demonstration) || [])].forEach(u => { if (u.unit_code) unitCodes[cleanUnitCode(u.unit_code)] = u.unit_code; });

  return {
    unitCodes,
    pointsModel: pointsModelFor((qual.qualification_details || {}).code), // 'published' or 'measured' (top of file)
    progress: {
      coreThresholds, electiveThresholds, corePoints, electivePoints,
      currentBenchmark: bp.current_benchmark, workAreaPoints, coreAreas, coreAreaBenchmarks,
      coreUnits: [...coreUnitSet], units, coreUnitsTotal, coreUnitsComplete, corePercent, coreAreasAtBenchmark
    },
    experienceGaps,
    demonstrationGaps
  };
}

// =====================================================================
// 1b. Every record of the qualification (v1.6.0, findings/2026-11-20-v160-full-record/)
//     One account can hold several records of the same qualification in the one GET /users/{id}/qualifications payload. They are
//     NOT copies: "UEE30820 - Non Simulated" holds only the workplace subset of each unit's demonstration elements (UEEEL0008: 4),
//     plain "UEE30820" the full unit (UEEEL0008: 28), and eProfiling credits each record on its own. On 20/11/2026 one account was
//     11 of 11 core complete on the Non Simulated record and 9 core units short on the full one (docs/eprofiling-model.md Rule 3b).
//     So Smart Batch reads the primary record (Non Simulated, as before) and every COMPANION record with the same base code, and plans
//     the CORE gaps of all of them: one gap per record, tagged with its record, so a line that satisfies the same element in both is
//     booked against both. A unit is complete only when it is complete in every record. A companion's elective units are never
//     planned: the full record lists the whole elective catalogue (lifts, rail signalling, refrigeration), not what the apprentice
//     chose (later work: let the user pick electives). Work-area points are the account's, not the record's (both records carried
//     the same points in every shared area, 20/11/2026), so they come from the primary record as before.
// =====================================================================
const qualCodeOf = (q) => String(((q && q.qualification_details) || {}).code || '').trim();
const recordLabel = (code) => (/non simulated/i.test(code) ? 'Workplace record' : 'Full record');
// The other records of the primary's qualification: same base code ("UEE30820 - Non Simulated" -> "UEE30820"), any order kept.
// Only ACTIVE records (round 2): a withdrawn or superseded duplicate is never planned. Both records on 20/11/2026 read "ACTIVE".
function companionIndices(qualsList, index) {
  const list = qualsList || [], base = cleanUnitCode(qualCodeOf(list[index]));
  if (!base) return [];
  return list.map((q, i) => i).filter(i => i !== index && String((list[i] || {}).status || '').toUpperCase() === 'ACTIVE' && cleanUnitCode(qualCodeOf(list[i])) === base);
}
// One record's own standing, for the Connect screen, the unit detail and the Download log. unitCodes: the record's own unit codes
// for the unit progression endpoint (each record has its own: "UEEEL0008 - Non simulated only" vs "UEEEL0008").
function recordSummary(gap, qual, role) {
  const p = gap.progress, code = qualCodeOf(qual);
  return {
    code, id: ((qual && qual.qualification_details) || {}).id || '', role, label: recordLabel(code),
    coreTotal: p.coreUnitsTotal, coreComplete: p.coreUnitsComplete, corePercent: p.corePercent,
    openCore: p.units.filter(u => u.isCore && !u.complete).map(u => u.unit), unitCodes: gap.unitCodes
  };
}
const minOf = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.min(a, b) : typeof a === 'number' ? a : b);
// gapData from the primary record and its companions. With no companion it is extractGapData's own result (plus `records`), so a
// one-record account plans exactly as v1.5.1 (harness check 41). With companions: the primary's gaps keep their gapIndex, each
// companion's CORE gaps follow (gapIndex continues), every gap carries `record` (its code); progress.units is the union, each unit
// at its lowest record (complete only when complete in all), and the core counts and percentage cover every record's core units.
function gapDataFromRecords(primaryQual, companionQuals) {
  const primary = extractGapData(primaryQual);
  const comps = (companionQuals || []).filter(q => q && q.qualification_details).map(q => ({ qual: q, gap: extractGapData(q) }));
  const records = [recordSummary(primary, primaryQual, 'primary'), ...comps.map(c => recordSummary(c.gap, c.qual, 'companion'))];
  if (!comps.length) return { ...primary, records };
  const pCode = qualCodeOf(primaryQual);
  const primaryCore = new Set(primary.progress.coreUnits);
  const keep = (unit, isCore) => isCore || primaryCore.has(unit);   // never a companion's elective
  const experienceGaps = primary.experienceGaps.map(g => ({ ...g, record: pCode }));
  const demonstrationGaps = primary.demonstrationGaps.map(g => ({ ...g, record: pCode }));
  const units = new Map(primary.progress.units.map(u => [u.unit, { ...u, records: [pCode] }]));
  const coreUnits = primary.progress.coreUnits.slice();
  // round 2, opt-in electives: a companion's open ELECTIVE units and their gaps are kept apart (optIn), never in the arrays the planner,
  // the counts and the unit lists read. withElectives adds the ones the user ticks.
  const optIn = { units: [], experienceGaps: [], demonstrationGaps: [] };
  comps.forEach(({ qual, gap }) => {
    const code = qualCodeOf(qual);
    const names = {};
    ((qual.demonstration) || []).forEach(d => { if (d.unit_name) names[cleanUnitCode(d.unit_code)] = d.unit_name; });
    gap.progress.units.filter(u => !keep(u.unit, u.isCore) && !u.complete && !optIn.units.some(o => o.unit === u.unit)).forEach(u => optIn.units.push({
      unit: u.unit, record: code, name: names[u.unit] || '', percent: u.percent, experiencePercent: u.experiencePercent, demonstrationPercent: u.demonstrationPercent,
      started: (u.experiencePercent || 0) > 0 || (u.demonstrationPercent || 0) > 0
    }));
    gap.experienceGaps.filter(g => !keep(g.unit, g.isCore)).forEach(g => optIn.experienceGaps.push({ ...g, record: code, optIn: true }));
    gap.demonstrationGaps.filter(g => !keep(g.unit, g.isCore)).forEach(g => optIn.demonstrationGaps.push({ ...g, record: code, optIn: true }));
    gap.experienceGaps.filter(g => keep(g.unit, g.isCore)).forEach(g => experienceGaps.push({ ...g, record: code }));
    gap.demonstrationGaps.filter(g => keep(g.unit, g.isCore)).forEach(g => demonstrationGaps.push({ ...g, gapIndex: demonstrationGaps.length, record: code }));
    gap.progress.units.filter(u => keep(u.unit, u.isCore)).forEach(u => {
      if (!coreUnits.includes(u.unit)) coreUnits.push(u.unit);
      const m = units.get(u.unit);
      units.set(u.unit, !m ? { ...u, isCore: true, records: [code] } : {
        ...m, complete: m.complete && u.complete, isCore: true, percent: minOf(m.percent, u.percent),
        experiencePercent: minOf(m.experiencePercent, u.experiencePercent), demonstrationPercent: minOf(m.demonstrationPercent, u.demonstrationPercent),
        records: m.records.concat(code)
      });
    });
  });
  const list = [...units.values()].sort((a, b) => (a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0));
  const core = list.filter(u => u.isCore);
  return {
    ...primary,
    records,
    progress: {
      ...primary.progress, coreUnits, units: list, coreUnitsTotal: core.length, coreUnitsComplete: core.filter(u => u.complete).length,
      corePercent: core.length ? Math.floor(core.reduce((s, u) => s + u.percent, 0) / core.length) : 0
    },
    experienceGaps,
    demonstrationGaps,
    optIn
  };
}
// The user's chosen electives (round 2, Plan options): gapData with those companion elective units' gaps added to the planner's arrays
// (demonstration gapIndex continuing, tagged optIn) and the units to progress.units as non-core (isCore false, optIn true). The core
// counts, coreUnits and the percentage do not change, so Connect stays core-only. No choice, or no optIn store: the same object back.
// Call it on gapData AFTER the waiting cards are folded in (content.js folds optIn.demonstrationGaps too).
function withElectives(gapData, chosen) {
  const want = new Set(chosen || []);
  const store = gapData && gapData.optIn;
  if (!want.size || !store) return gapData;
  const units = store.units.filter(u => want.has(u.unit));
  if (!units.length) return gapData;
  const pick = new Set(units.map(u => u.unit));
  const base = gapData.demonstrationGaps.length;
  const demo = store.demonstrationGaps.filter(g => pick.has(g.unit)).map((g, i) => ({ ...g, gapIndex: base + i }));
  const list = gapData.progress.units.concat(units.map(u => ({ unit: u.unit, complete: false, isCore: false, optIn: true, percent: u.percent,
    experiencePercent: u.experiencePercent, demonstrationPercent: u.demonstrationPercent, records: [u.record] })))
    .sort((a, b) => (a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0));
  return {
    ...gapData,
    electives: units.map(u => u.unit),
    progress: { ...gapData.progress, units: list },
    experienceGaps: gapData.experienceGaps.concat(store.experienceGaps.filter(g => pick.has(g.unit))),
    demonstrationGaps: gapData.demonstrationGaps.concat(demo)
  };
}
// The Download log line for the electives the user chose (codes only).
function diagElectivesLine(gapData, chosen) {
  const store = (gapData && gapData.optIn && gapData.optIn.units) || [];
  const c = (chosen || []).filter(u => store.some(o => o.unit === u));
  return `electives offered ${store.length} (${store.filter(o => o.started).length} started), chosen ${c.length ? c.join(' ') : 'none'}`;
}
// The requests the unit detail makes to eProfiling's unit progression endpoint: one per record that lists the unit, each with that
// record's own id and its own unit code. Without `records` (an older load), the primary record as before.
function unitProgressionRequests(gapData, unit, fallbackQualificationId) {
  const recs = (gapData && gapData.records) || [];
  if (!recs.length) {
    const code = gapData && gapData.unitCodes && gapData.unitCodes[unit];
    return code && fallbackQualificationId ? [{ record: '', label: '', qualificationId: fallbackQualificationId, unitCode: code }] : [];
  }
  return recs.filter(r => r.id && r.unitCodes && r.unitCodes[unit]).map(r => ({ record: r.code, label: r.label, qualificationId: r.id, unitCode: r.unitCodes[unit] }));
}
// The Download log line for the records read (v1.6.0): code, core complete / total, open core units. Codes only, nothing personal.
function diagRecordsLine(records) {
  const rs = records || [];
  if (!rs.length) return 'records ?';
  return `${rs.length} ${rs.length === 1 ? 'record' : 'records'}: ` + rs.map(r => `${String(r.code).slice(0, 40)} (${r.role}) core ${r.coreComplete}/${r.coreTotal}` +
    `, open ${r.openCore.length ? r.openCore.slice(0, 15).join(' ') + (r.openCore.length > 15 ? ` +${r.openCore.length - 15}` : '') : 'none'}`).join('; ');
}

// =====================================================================
// 1c. Card-form names (v1.6.1, findings/2026-11-24-catalogue-names/report.md, docs/eprofiling-model.md "Record names vs the card form")
//     A qualification record names work areas and activities in its own spelling, and that spelling is not always the card form's
//     (GET /users/{id}/cards/work-areas, the `catalogue`). Seen 20-24/11/2026: "Test and Connect LV machines" where the form says
//     "...LV Machines" (eProfiling credits those elements with cards logged under the form's spelling, so it compares names without
//     case); "Any" as an element's only area (eProfiling credits it with a card in ANY area, Leave/Training and ';' cards included);
//     two area names run together ("Test and Connect LV Machines Overhaul / Repair Switchgear and Controlgear"); areas the
//     apprentice's form does not offer at all ("Fault Find / Repair Amplifiers"); activity names with lost spaces ("Select wiring
//     /equipment") or split in two ("Report / respond to" + "workplace incident"). v1.6.0 wrote record names verbatim, so the
//     pre-flight blocked two users' sends on 24/11/2026.
//     canonicalNames maps every name the planner can write onto the catalogue's own spelling, ONCE, where gapData is built
//     (content.js LOAD_ALL_DATA, before the waiting cards are folded in), so the planner, projectPendingOccurrences, unitBrief, Review
//     and the payloads all see catalogue names. The record's own names stay on the gap (rawWorkAreas, rawRoleSpecifics) for the log.
//     Without a catalogue it returns gapData untouched: v1.6.0 behaviour.
// =====================================================================
const nameKey = (s) => String(s === null || s === undefined ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
const isAnyName = (s) => nameKey(s) === 'any';
const NON_WORK_KEYS = new Set([...NON_WORK_ACTIVITIES].map(nameKey));   // never one half of a joined work-area name
function catalogueIndex(catalogue) {
  const areas = catalogue && catalogue.workAreas, acts = catalogueActivities(catalogue);
  if (!areas || !acts) return null;
  const area = new Map(), act = new Map();
  Object.keys(areas).forEach(a => { const k = nameKey(a); if (k && !area.has(k)) area.set(k, a); });
  acts.forEach(a => { const k = nameKey(a); if (k && !act.has(k)) act.set(k, a); });
  const parts = [...area.keys()].filter(k => !NON_WORK_KEYS.has(k)).sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  return { area, act, parts, exactArea: new Set(Object.keys(areas)), exactAct: acts };
}
// A key made of two or more catalogue area keys run together: those areas in order (longest part first, backtracking), else null.
function splitJoined(key, idx) {
  const memo = new Map();
  const go = (from) => {
    if (from === key.length) return [];
    if (memo.has(from)) return memo.get(from);
    let out = null;
    for (const k of idx.parts) { if (key.startsWith(k, from)) { const rest = go(from + k.length); if (rest) { out = [k, ...rest]; break; } } }
    memo.set(from, out);
    return out;
  };
  const s = key ? go(0) : null;
  return s && s.length >= 2 ? s.map(k => idx.area.get(k)) : null;
}
// One record area name: { how, names }. how: 'exact' | 'recased' (the same letters and digits) | 'joined' (names: its areas) |
// 'any' (no names: any area counts) | 'missing' (the card form does not offer it).
function canonicalArea(name, idx) {
  if (isAnyName(name)) return { how: 'any', names: [] };
  if (idx.exactArea.has(name)) return { how: 'exact', names: [name] };
  const k = nameKey(name);
  if (idx.area.has(k)) return { how: 'recased', names: [idx.area.get(k)] };
  const j = splitJoined(k, idx);
  return j ? { how: 'joined', names: j } : { how: 'missing', names: [] };
}
// An element's role_specifics: catalogue names by key; two neighbouring fragments that join to one catalogue activity become it;
// anything else is dropped (eProfiling credited 707 cards to elements naming "Access permit with LV isolations", which no card
// carried: a name its activity list lacks is not required, findings/2026-11-24-catalogue-names/any-and-names-evidence-output.txt).
function canonicalActivities(list, idx) {
  const src = list || [], names = [], mapped = [], dropped = [];
  for (let i = 0; i < src.length; i++) {
    const r = src[i];
    if (!r) continue;
    if (isAnyName(r)) { names.push('Any'); continue; }
    if (idx.exactAct.has(r)) { names.push(r); continue; }
    const k = nameKey(r), next = src[i + 1];
    if (idx.act.has(k)) { names.push(idx.act.get(k)); mapped.push(r); continue; }
    if (next && !idx.exactAct.has(next) && idx.act.has(k + nameKey(next))) { names.push(idx.act.get(k + nameKey(next))); mapped.push(`${r} + ${next}`); i++; continue; }
    dropped.push(r);
  }
  return { names: [...new Set(names)], mapped, dropped };
}
function canonicalDemoGap(g, idx, t) {
  const raw = (g.workAreas && g.workAreas.length ? g.workAreas : [g.workArea]).filter(Boolean);
  const res = raw.map(a => ({ a, c: canonicalArea(a, idx) }));
  const acts = canonicalActivities(g.roleSpecifics, idx);
  const anyArea = res.some(x => x.c.how === 'any');
  const names = [...new Set(res.flatMap(x => x.c.names))];
  const notOffered = res.filter(x => x.c.how === 'missing').map(x => x.a);
  res.forEach(x => { if (x.c.how === 'recased') t.areasRecased++; if (x.c.how === 'joined') t.areasJoined++; });
  notOffered.forEach(a => t.notOffered.add(a));
  if (anyArea) t.anyElements++;
  t.activitiesMapped += acts.mapped.length;
  acts.dropped.forEach(a => t.dropped.add(a));
  const areasChanged = res.some(x => x.c.how !== 'exact'), actsChanged = acts.mapped.length > 0 || acts.dropped.length > 0;
  if (!areasChanged && !actsChanged) return g;
  const out = { ...g };
  if (areasChanged) {
    Object.assign(out, { workAreas: names, workArea: names[0], rawWorkAreas: raw });
    if (anyArea) out.anyArea = true;
    if (notOffered.length) out.notOffered = notOffered;
    if (!anyArea && !names.length) { out.offeredNone = true; t.elementsNotOffered++; }
  }
  if (actsChanged) Object.assign(out, { roleSpecifics: acts.names, rawRoleSpecifics: g.roleSpecifics }, acts.dropped.length ? { droppedActivities: acts.dropped } : {});
  return out;
}
// An experience option is logged against one area's points: a re-cased name takes the catalogue's; any other odd name is not plannable.
function canonicalExpGap(c, idx, t) {
  let changed = false;
  const options = c.options.map(o => {
    const r = canonicalArea(o.workArea, idx);
    if (r.how === 'exact') return o;
    changed = true;
    if (r.how === 'recased') { t.areasRecased++; return { ...o, workArea: r.names[0], rawWorkArea: o.workArea }; }
    t.notOffered.add(o.workArea); t.optionsNotOffered++;
    return { ...o, notOffered: true };
  });
  return changed ? { ...c, options } : c;
}
const newTally = () => ({ areasRecased: 0, areasJoined: 0, anyElements: 0, notOffered: new Set(), elementsNotOffered: 0, optionsNotOffered: 0, activitiesMapped: 0, dropped: new Set() });
const tallyOut = (t) => ({ areasRecased: t.areasRecased, areasJoined: t.areasJoined, anyElements: t.anyElements, areasNotOffered: [...t.notOffered].sort(),
  elementsNotOffered: t.elementsNotOffered, optionsNotOffered: t.optionsNotOffered, activitiesMapped: t.activitiesMapped, activitiesDropped: [...t.dropped].sort() });
function canonicalNames(gapData, catalogue) {
  const idx = catalogueIndex(catalogue);
  if (!gapData || !idx || gapData.names) return gapData;
  const t = newTally(), te = newTally();
  const recase = (a) => { const r = canonicalArea(a, idx); return r.how === 'recased' ? r.names[0] : a; };
  const p = gapData.progress || {};
  const wap = {};
  Object.keys(p.workAreaPoints || {}).forEach(a => { const c = recase(a); wap[c] = (wap[c] || 0) + p.workAreaPoints[a]; });
  const progressChanged = Object.keys(p.workAreaPoints || {}).some(a => recase(a) !== a) || (p.coreAreas || []).some(a => recase(a) !== a);
  const out = {
    ...gapData,
    ...(progressChanged ? { progress: { ...p, workAreaPoints: wap, coreAreas: (p.coreAreas || []).map(recase),
      coreAreaBenchmarks: (p.coreAreaBenchmarks || []).map(b => ({ ...b, workArea: recase(b.workArea) })) } } : {}),
    experienceGaps: (gapData.experienceGaps || []).map(c => canonicalExpGap(c, idx, t)),
    demonstrationGaps: (gapData.demonstrationGaps || []).map(g => canonicalDemoGap(g, idx, t))
  };
  if (gapData.optIn) out.optIn = { ...gapData.optIn, experienceGaps: gapData.optIn.experienceGaps.map(c => canonicalExpGap(c, idx, te)), demonstrationGaps: gapData.optIn.demonstrationGaps.map(g => canonicalDemoGap(g, idx, te)) };
  out.names = { ...tallyOut(t), electives: tallyOut(te) };
  return out;
}
// The Download log line for the names mapped (counts and eProfiling's own area and activity names only, nothing personal).
function diagNamesLine(names) {
  if (!names) return 'names: no catalogue, record names used as they are';
  const n = names, list = (a, k = 4) => (a.length ? ` (${a.slice(0, k).map(x => `"${String(x).trim().slice(0, 60)}"`).join(', ')}${a.length > k ? `, +${a.length - k}` : ''})` : '');
  return `names: ${n.areasRecased} areas re-cased, ${n.areasJoined} joined names split, ${n.anyElements} Any elements, ${n.areasNotOffered.length} areas not offered` +
    `${list(n.areasNotOffered, 3)}, ${n.elementsNotOffered} requirements with no offered area, ${n.optionsNotOffered} point options not offered, ` +
    `${n.activitiesMapped} activities mapped, ${n.activitiesDropped.length} dropped${list(n.activitiesDropped)}` +
    (n.electives ? `; electives: ${n.electives.elementsNotOffered} requirements with no offered area, ${n.electives.areasNotOffered.length} areas not offered` : '');
}

// =====================================================================
// 2. projectPendingOccurrences - fold SUBMITTED cards into demo gaps, per entry
//    (approved-only counting: pending cards don't count until approved, but
//     we must not spend a scarce slot on a gap a pending card will already fill)
//    eProfiling credits every work_areas[] entry on its own (proven live 11/09/2026:
//    per-area minutes = solo cards + every entry of multi-entry cards, and
//    element_met_cards lists multi-entry cards). An entry whose work_area joins
//    names with ';' is credited nowhere.
// =====================================================================
function pendingEntrySatisfies(workAreaEntry, gap) {
  const area = String(workAreaEntry.work_area || '');
  if (!area) return false;
  // v1.6.1: an "Any" element (canonicalNames) takes an entry in any area. eProfiling credited all 156 of the owner's cards that carry
  // an equipment range to such elements, Leave/Training-only and ';' cards included (findings/2026-11-24-catalogue-names).
  if (!gap.anyArea) {
    if (area.includes(';')) return false;
    // any of the element's allowed work areas (element_work_areas), as eProfiling credits it; before 29/10/2026 only the first was
    // accepted, so a waiting line in the element's second area was not counted and the planner could repeat it
    if (!(gap.workAreas && gap.workAreas.length ? gap.workAreas : [gap.workArea]).includes(area)) return false;
  }
  if (!supportSatisfies(workAreaEntry.supervision_level, gap.minimumSupport)) return false;
  if (!activitiesSatisfy(gap.roleSpecifics, new Set((workAreaEntry.activities || []).map(a => a && a.activity)))) return false;
  const rangeSet = new Set((workAreaEntry.equipment_ranges || []).map(e => e.equipment_range));
  return equipmentSatisfies(gap.equipmentCriteria, rangeSet);
}
function projectPendingOccurrences(submittedCards, demonstrationGaps) {
  return demonstrationGaps.map(gap => {
    let hits = 0;
    (submittedCards || []).forEach(card => {
      const entries = card.work_areas || [];
      // a ';' entry anywhere: never seen credited, assume nothing (except for an "Any" element, which eProfiling credits with them)
      if (!gap.anyArea && entries.some(wa => String(wa.work_area || '').includes(';'))) return;
      if (entries.some(wa => pendingEntrySatisfies(wa, gap))) hits++; // one occurrence per card
    });
    return { ...gap, occurrencesApproved: gap.occurrencesApproved !== undefined ? gap.occurrencesApproved : gap.occurrencesMet, occurrencesMet: Math.min(gap.minimumOccurrences, gap.occurrencesMet + hits) };
  });
}

// =====================================================================
// 2b. projectPendingPoints - estimate the points SUBMITTED cards will add once approved
//     eProfiling credits nothing until approval and exposes no per-card points, so this is an
//     ESTIMATE (hours x the entry's own support-level rate x its own activities, gapData.pointsModel) kept apart from the approved
//     figure. Same safety rule as projectPendingOccurrences: a card with a ';' entry anywhere is assumed to earn nothing.
//     Only the qualification's own work areas earn area points, and only entries with a real activity. Hours at
//     a level with no known rate (measured model: CONSTANT, NIL; published: NIL) are counted at the ASSUMED rate and reported in unmeasuredHours.
//     Pure: never mutates gapData.
// =====================================================================
function projectPendingPoints(submittedCards, gapData) {
  const model = gapData.pointsModel, factor = gapData.pointsFactor;
  const known = (gapData.progress && gapData.progress.workAreaPoints) || {};
  const coreAreas = new Set((gapData.progress && gapData.progress.coreAreas) || []);
  const byArea = {}, unmeasuredHours = {};
  let corePoints = 0, electivePoints = 0, cards = 0, skipped = 0;
  (submittedCards || []).filter(Boolean).forEach(card => {
    const entries = (card.work_areas || []).filter(Boolean);
    if (entries.some(wa => String(wa.work_area || '').includes(';'))) { skipped++; return; }
    let counted = false;
    entries.forEach(wa => {
      const area = wa.work_area;
      if (!Object.prototype.hasOwnProperty.call(known, area) || !entryEarnsPoints(wa)) return;
      const hours = (Number(wa.minutes_worked) || 0) / 60;
      if (!(hours > 0)) return;
      const level = String(wa.supervision_level || '').toUpperCase();
      if (!isMeasuredLevel(level, model)) unmeasuredHours[level || 'UNKNOWN'] = (unmeasuredHours[level || 'UNKNOWN'] || 0) + hours;
      const pts = hours * pointsPerHour(level, model, factor) * activityFactor(wa, model);
      if (!(pts > 0)) return;
      counted = true;
      byArea[area] = (byArea[area] || 0) + pts;
      if (coreAreas.has(area)) corePoints += pts; else electivePoints += pts;
    });
    if (counted) cards++;
  });
  return { byArea, corePoints, electivePoints, cards, skipped, unmeasuredHours };
}

// =====================================================================
// 3. generateBatch - the rolling, multi-line planner (29/10/2026, findings/2026-10-29-planner-fix/report.md)
//    STANDING RULE (CLAUDE.md "Plan from the whole profile"): never plan from approved cards alone. The caller must pass
//    the user's waiting (SUBMITTED) cards as gapData.pendingPoints and as demonstrationGaps folded with
//    projectPendingOccurrences, or the planner double-ups work they already cover and the user cannot progress
//    until a supervisor approves. Harness check 24 replays every plan and fails on a double up.
//
//    Each week: rank the open units (focus units, then core, then the fewest cards and hours left to close), walk the queue and
//    give each unit's next step a line (demonstration elements merge into one line per work area; points needs size a line to
//    cross), share the week's hours out (demonstration days first, then lines that FINISH something get exactly what they need,
//    then multi-week climbs share the rest evenly), and book every line against EVERY element it satisfies (eProfiling credits
//    one line to many elements: 82 of 82 single-line cases, findings/2026-10-29-planner-walkthrough) and every unit sharing its
//    area. Hours never go missing: leftovers become ordinary core work or join the biggest line. The next week starts from the
//    updated state, so finished units drop out and the queue rolls on. A week with nothing left to target still gets an
//    ordinary card in the apprentice's usual core areas (flagged `ordinary`).
// =====================================================================
// Plausibility limits (29/10/2026, findings/2026-10-29-planner-fix/range-stats.js): the maintainer's 127 approved work lines carry a
// median of 10 equipment ranges (75th percentile 14) and a median of 4.2 h per range (10th percentile 0.93 h). A demonstration
// line is at least one working day and 2 h per range (between those two), and stacks at most 12 ranges (one element alone may
// need more). Tunable judgement calls, not eProfiling rules: eProfiling credits an element whatever the hours.
const MAX_RANGES_PER_LINE = 12;
const HOURS_PER_RANGE = 2;
const ORDINARY_LINES = 2;   // a week with nothing left to target: the apprentice's two main core areas
const half = (x) => Math.floor(x * 2 + 1e-9) / 2;
// The fewest ranges to add to `have` so the element's equipment rule holds; ranges already on the line are reused.
function rangesToAdd(crit, have) {
  if (!crit || equipmentSatisfies(crit, have)) return [];
  const add = [];
  const has = (r) => have.has(r) || add.includes(r);
  if (crit.mode === 'ranges') {
    let n = (crit.ranges || []).filter(has).length;
    (crit.ranges || []).forEach(r => { if (n < (crit.minOccurrences || 1) && !has(r)) { add.push(r); n++; } });
    return add;
  }
  (crit.combinations || []).forEach(cb => {
    const L = cb.left || [], R = cb.right || [];
    const l = L.some(has), rt = R.some(has);
    if (cb.operator === 'OR') { if (!l && !rt) { if (L.length) add.push(L[0]); else if (R.length) add.push(R[0]); } }
    else { if (!l && L.length) add.push(L[0]); if (!rt && R.length && !has(R[0])) add.push(R[0]); }
  });
  return add;
}

function generateBatch({ gapData, missingWeeks, config }) {
  config = config || {};
  let coreEst = 0, elecEst = 0;
  const points = { ...gapData.progress.workAreaPoints };
  // Waiting (SUBMITTED) cards: their estimated points count as already earned for planning, so no
  // week is spent on a gap they will fill. gapData.progress itself stays approved-only (eProfiling's number).
  const pendIn = gapData.pendingPoints || null;
  const pend = pendIn ? {
    byArea: pendIn.byArea || {}, corePoints: pendIn.corePoints || 0, electivePoints: pendIn.electivePoints || 0,
    cards: pendIn.cards || 0, skipped: pendIn.skipped || 0
  } : null;
  if (pend) Object.keys(pend.byArea || {}).forEach(a => { points[a] = (points[a] || 0) + pend.byArea[a]; });
  const coreAreas = new Set(gapData.progress.coreAreas || []);
  const coreUnits = new Set(gapData.progress.coreUnits || []);
  const isCoreUnit = (u) => coreUnits.has(u);

  // Optional adjustments: never use some work areas (work the apprentice has not done), put some units first, and work lines
  // per card (1 to 3, default 3). They only narrow what the planner may choose; the standing rule still holds (waiting cards are in).
  const excluded = new Set(config.excludeAreas || []);
  const focus = new Set(config.focusUnits || []);
  const baseEntries = Math.min(3, Math.max(1, Math.floor(Number.isFinite(config.maxEntries) ? config.maxEntries : 3)));
  // v1.5.0: a longer card carries more lines (a demonstration counts once per card, so a monthly account gets about 12 cards a
  // year, not 52): a fortnight one more line than the setting, a month two more. A week is unchanged.
  const entriesFor = (period) => baseEntries + (period && period.kind === 'month' ? 2 : period && period.kind === 'fortnight' ? 1 : 0);
  // v1.6.1: with eProfiling's catalogue, only the work areas its card form offers are ever written (canonicalNames has already mapped
  // the record's names onto them; this is the second line of defence). No catalogue: every area, as before.
  const formAreas = config.catalogue && config.catalogue.workAreas;
  const offered = (a) => !formAreas || Object.prototype.hasOwnProperty.call(formAreas, a);
  // an element may be logged in any of its allowed work areas (element_work_areas) that is not excluded; none left = blocked.
  // v1.6.1: an "Any" element (anyArea) is satisfied by a line in any area; an element whose areas the card form does not offer
  // (offeredNone) is never planned and is reported apart (result.notOffered), not as the user's "don't use" choice.
  const demoGaps = (gapData.demonstrationGaps || []).map(g => {
    const areas = (g.workAreas && g.workAreas.length ? g.workAreas : [g.workArea]).filter(Boolean);
    const allowed = areas.filter(a => !excluded.has(a) && offered(a));
    const anyArea = !!g.anyArea, offeredNone = !anyArea && (!!g.offeredNone || (areas.length > 0 && !areas.some(offered)));
    return { ...g, key: 'd' + g.gapIndex, areas, allowed, workArea: allowed[0], blocked: !anyArea && !allowed.length, ...(offeredNone ? { offeredNone } : {}) };
  });
  const occ = {};
  demoGaps.forEach(g => { occ[g.key] = g.occurrencesMet; });
  const expCrit = (gapData.experienceGaps || []).map((c, i) => ({ ...c, id: `${c.unit}#${i}` }));

  const criterionMet = (c, pts) => c.options.filter(o => (pts[o.workArea] || 0) >= o.pointsRequired).length >= c.minimumWorkAreas;
  const unitCompleteNow = (unit, pts, occState) => {
    const ecs = expCrit.filter(c => c.unit === unit);
    const dgs = demoGaps.filter(g => g.unit === unit);
    return ecs.every(c => criterionMet(c, pts)) && dgs.every(g => (occState[g.key] || 0) >= g.minimumOccurrences);
  };
  // Units that waiting cards already finish (points and/or demonstrations), before this batch adds anything.
  // Only units we actually model gaps for: a unit with none would be vacuously "finished" by nothing.
  const hasGaps = (unit) => expCrit.some(c => c.unit === unit) || demoGaps.some(g => g.unit === unit);
  const pendingClosed = new Set(gapData.progress.units
    .filter(u => !u.complete && hasGaps(u.unit) && unitCompleteNow(u.unit, points, occ)).map(u => u.unit));
  const unitsWithGaps = [...new Set([...expCrit.map(c => c.unit), ...demoGaps.map(g => g.unit)])].sort();

  // Points per hour of a line: its support level's rate x the mean value of the activities buildEntry writes on it.
  const model = gapData.pointsModel;
  const margin = crossMargin(model, (gapData.pointsCheck || {}).status);
  const safety = safetyHours(model, (gapData.pointsCheck || {}).status);   // the safety top-up: 1 h on a verified account, else 0
  const factorCache = {};
  const factorOf = (roles) => { const k = roles.join('|'); return k in factorCache ? factorCache[k] : (factorCache[k] = activityFactorOf(deriveActivities(roles, config.catalogue), model)); };
  const rateOf = (level, roles) => pointsPerHour(level, model, gapData.pointsFactor) * factorOf(roles && roles.length ? roles : ['Any']);
  const floorLevel = resolveSupervision(config.supportFloor, null);
  const stdRate = rateOf(floorLevel, ['Any']);
  // Ordinary work goes to the apprentice's own core areas, most worked first (what a normal week of theirs looks like).
  const ordinaryAreas = [...coreAreas].filter(a => a && a !== LEAVE_AREA && !excluded.has(a) && offered(a))
    .sort((a, b) => ((points[b] || 0) - (points[a] || 0)) || (a < b ? -1 : a > b ? 1 : 0));
  const tmplDays = dayTemplate(config).filter(h => h > 0).length || 5;
  const dayLength = (week, H) => { const n = Array.isArray(week.worked) ? week.worked.filter(h => h > 0).length : tmplDays; return n > 0 ? r2(H / n) : H; };

  // Points a unit still needs, as { area, target, shortfall }: for each unmet criterion, its cheapest options still short. Held
  // points in an excluded area still count as met; a criterion that cannot be met without an excluded area is left alone.
  function pointsNeeds(unit, pts) {
    if (!(stdRate > 0)) return [];   // a level that earns nothing cannot close a points requirement
    const out = [];
    expCrit.forEach(c => {
      if (c.unit !== unit || criterionMet(c, pts)) return;
      const metN = c.options.filter(o => (pts[o.workArea] || 0) >= o.pointsRequired).length;
      const short = c.options.filter(o => !excluded.has(o.workArea) && !o.notOffered && offered(o.workArea) && (pts[o.workArea] || 0) < o.pointsRequired)
        .map(o => ({ area: o.workArea, target: o.pointsRequired }))
        .sort((a, b) => (a.target - (pts[a.area] || 0)) - (b.target - (pts[b.area] || 0)) || (a.area < b.area ? -1 : 1));
      const k = c.minimumWorkAreas - metN;
      if (short.length < k) return;
      short.slice(0, k).forEach(n => { const same = out.find(x => x.area === n.area); if (same) same.target = Math.max(same.target, n.target); else out.push(n); });
    });
    out.forEach(n => { n.shortfall = n.target - (pts[n.area] || 0); });
    return out;
  }
  const openGapsOf = (unit) => demoGaps.filter(g => g.unit === unit && !g.blocked && occ[g.key] < g.minimumOccurrences);
  // The queue: focus units, then core, then the fewest cards to close (a demonstration counts once per card), then the fewest
  // points hours, then the fewest occurrences, then the unit code. Units the planner cannot move (blocked) are left out.
  function rankUnits(H) {
    return unitsWithGaps.filter(u => !unitCompleteNow(u, points, occ)).map(u => {
      const gaps = openGapsOf(u), needs = pointsNeeds(u, points);
      if (!gaps.length && !needs.length) return null;
      const hours = needs.reduce((s, n) => s + hoursToCross(n.shortfall, stdRate, margin, safety), 0);
      const occLeft = gaps.reduce((s, g) => s + g.minimumOccurrences - occ[g.key], 0);
      const cards = Math.max(gaps.reduce((s, g) => Math.max(s, g.minimumOccurrences - occ[g.key]), 0), H > 0 ? Math.ceil(hours / H) : 0);
      return { unit: u, focus: focus.has(u) ? 1 : 0, core: isCoreUnit(u) ? 1 : 0, cards, hours, occLeft };
    }).filter(Boolean)
      .sort((a, b) => (b.focus - a.focus) || (b.core - a.core) || (a.cards - b.cards) || (a.hours - b.hours) || (a.occLeft - b.occLeft) || (a.unit < b.unit ? -1 : 1))
      .map(x => x.unit);
  }
  // eProfiling's rule for one line and one element (Rule 1, docs/eprofiling-model.md): an allowed area, enough independence, the
  // named activities, and the equipment ranges. One line may satisfy many elements; a card counts once per element (F4: per card,
  // the conservative reading; eProfiling may count each qualifying line, unconfirmed, never relied on).
  const activitiesOf = (l) => l.acts || (l.acts = new Set(deriveActivities(l.roles.size ? [...l.roles] : ['Any'], config.catalogue)));
  const lineCredits = (l, g) => (g.anyArea || g.areas.includes(l.area)) && supportSatisfies(l.level, g.minimumSupport)
    && activitiesSatisfy(g.roleSpecifics, activitiesOf(l))
    && equipmentSatisfies(g.equipmentCriteria, l.ranges);
  const rangeCount = (g) => deriveEquipmentRanges(g.equipmentCriteria).length;

  const weeks = (missingWeeks || []).slice().sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  const cards = [];
  const plan = [];

  for (const week of weeks) {
    if (week.offWeek) { // every weekday off (shutdown / holidays): a Leave/Training card clears the week
      cards.push(buildLeaveCard(week, config));
      plan.push({ week, est: 0, entries: [], workArea: LEAVE_AREA, unit: null, element: null, gapIndex: null, leave: true,
        supervision: 'MINIMAL', closesElement: false, criteriaCrossedUnits: [], closesUnits: [] });
      continue;
    }
    const H = weekHours(week, config);
    if (!(H > 0)) continue;
    const day = dayLength(week, H);
    const maxEntries = entriesFor(week);

    // 1-2. Lines and hours, one unit at a time in queue order, so line 1 finishes the closest unit and later units get what is left.
    //      A unit's open elements join a line in an allowed area (one line per area; a demonstration line gets at least a working
    //      day and HOURS_PER_RANGE per range, from the hours still free). Its points needs then get exactly the hours to cross if
    //      ALL of them fit (crossing one area of a "4 of 4 areas" unit closes nothing on its own); otherwise they climb: after the
    //      queue, climbing lines share the hours left evenly (half hours), never past what they can use. A full card defers the rest.
    const lines = [], needs = [];
    let left = H;
    const give = (l, h) => { h = Math.max(0, Math.min(h, left)); l.hours = r2(l.hours + h); left = r2(left - h); };
    const newLine = (area, unit, ordinary) => { const l = { area, unit, ranges: new Set(), roles: new Set(), primary: null, level: floorLevel, demo: false, ordinary: !!ordinary, hours: 0 }; lines.push(l); return l; };
    const onCard = (g) => lines.some(l => lineCredits(l, g));
    const demoMin = (nRanges) => Math.max(day, nRanges * HOURS_PER_RANGE);
    const rateNow = (l) => rateOf(l.level, [...l.roles]);
    // hours a line needs to cross `target` with the safety top-up (s = safety) or without it (s = 0, the `thin` fallback)
    const wantOf = (l, target, s = safety) => { const rt = rateNow(l); return rt > 0 ? hoursToCross(target - (points[l.area] || 0), rt, margin, s) : Infinity; };
    rankUnits(H).forEach(unit => {
      openGapsOf(unit).filter(g => !onCard(g)).sort((a, b) => rangeCount(a) - rangeCount(b) || a.gapIndex - b.gapIndex).forEach(g => {
        if (onCard(g)) return;   // ranges added for an earlier element already cover it
        const add = (l) => rangesToAdd(g.equipmentCriteria, l.ranges);
        const cost = (l) => Math.max(0, r2(demoMin(l.ranges.size + add(l).length) - l.hours));
        const fits = (l) => (g.anyArea || g.allowed.includes(l.area)) && (!l.primary || supportSatisfies(l.level, g.minimumSupport))
          && (!l.ranges.size || l.ranges.size + add(l).length <= MAX_RANGES_PER_LINE) && cost(l) <= left;
        let line = lines.find(fits);
        if (!line) {
          // an "Any" element with no line to join opens one in the apprentice's usual core work (most worked first), never "Any"
          const area = (g.anyArea ? ordinaryAreas : g.allowed).find(a => !lines.some(l => l.area === a));
          if (!area || lines.length >= maxEntries || demoMin(add({ ranges: new Set() }).length) > left) return;
          line = newLine(area, unit);
        }
        const c = cost(line);
        add(line).forEach(r => line.ranges.add(r));
        (g.roleSpecifics || []).forEach(r => { if (r && r !== 'Any') line.roles.add(r); });
        line.acts = null;
        if (!line.primary) { line.primary = g; line.level = resolveSupervision(config.supportFloor, g.minimumSupport); }
        line.demo = true;
        give(line, c);
      });
      const mine = [];
      let complete = true;
      pointsNeeds(unit, points).forEach(n => {
        let line = lines.find(l => l.area === n.area);
        if (!line) { if (lines.length >= maxEntries) { complete = false; return; } line = newLine(n.area, unit); }
        const need = { line, unit, target: n.target }; needs.push(need); mine.push(need);
      });
      // the extra hours each line needs so ALL of this unit's needs cross: with the safety top-up if the week can afford it, else
      // the plain crossing (flagged `thin`), else they climb
      const extraFor = (s) => { const m = new Map(); mine.forEach(n => m.set(n.line, Math.max(m.get(n.line) || 0, r2(wantOf(n.line, n.target, s) - n.line.hours)))); return m; };
      const totalOf = (m) => [...m.values()].reduce((s, x) => s + Math.max(0, x), 0);
      let extra = extraFor(safety);
      if (complete && totalOf(extra) > left && safety > 0 && totalOf(extraFor(0)) <= left) { extra = extraFor(0); mine.forEach(n => { n.thin = true; }); }
      if (complete && totalOf(extra) <= left) extra.forEach((x, l) => { if (x > 0) give(l, x); });
      else mine.forEach(n => { n.climbing = true; });
    });
    // a later element may have changed a line's level or activities, so its rate: top up any finished need that would now fall short
    // (with the safety hour when it still fits, else at least the plain crossing, flagged `thin`)
    needs.forEach(n => {
      if (n.climbing) return;
      const x = r2(wantOf(n.line, n.target, n.thin ? 0 : safety) - n.line.hours);
      if (!(x > 0)) return;
      if (x <= left) { give(n.line, x); return; }
      const x0 = r2(wantOf(n.line, n.target, 0) - n.line.hours);
      if (safety > 0 && x0 <= left) { if (x0 > 0) give(n.line, x0); n.thin = true; } else n.climbing = true;
    });
    lines.forEach(l => { l.rate = rateNow(l); });
    const climbers = lines.filter(l => needs.some(n => n.line === l && n.climbing));
    climbers.forEach(l => { l.cap = Math.max(...needs.filter(n => n.line === l).map(n => wantOf(l, n.target))); });
    let climbing = climbers.filter(l => l.hours < l.cap);
    while (left >= 0.5 && climbing.length) {
      const share = Math.max(0.5, half(left / climbing.length));
      climbing.forEach(l => give(l, Math.min(share, l.cap - l.hours)));
      climbing = climbing.filter(l => l.hours < l.cap - 1e-9);
    }
    // safety top-up mid-climb: a climbing line that passes a mark this week but lands inside the safety hour takes the rest of
    // that hour, in half hours, from climbing lines that cross nothing this week (they climb on next week; the card's total is unchanged).
    // A donor keeps at least 1 h, and a demonstration line its working day and 2 h a range.
    if (safety > 0) climbers.forEach(l => {
      const landing = needs.filter(n => n.line === l && n.climbing).map(n => ({ plain: wantOf(l, n.target, 0), safe: wantOf(l, n.target) }))
        .find(x => l.hours >= x.plain - 1e-9 && l.hours < x.safe - 1e-9);
      if (!landing) return;
      let want = r2(landing.safe - l.hours);
      climbers.filter(d => d !== l && needs.filter(n => n.line === d && n.climbing).every(n => d.hours < wantOf(d, n.target, 0) - 1e-9)).forEach(d => {
        const take = Math.min(want, half(d.hours - (d.demo ? demoMin(d.ranges.size) : 1)));
        if (take > 0) { d.hours = r2(d.hours - take); l.hours = r2(l.hours + take); want = r2(want - take); }
      });
    });

    // 3. Leftover hours are never lost: ordinary core work on free lines when there is at least a day of it, else the biggest line.
    const work = lines.filter(l => l.hours >= 1);
    work.forEach(l => { l.sized = l.hours; });
    left = r2(H - work.reduce((s, l) => s + l.hours, 0));
    if (left > 0) {
      const freeAreas = ordinaryAreas.filter(a => !work.some(l => l.area === a));
      const slots = maxEntries - work.length;
      const n = !work.length ? Math.min(slots, ORDINARY_LINES, freeAreas.length)
        : (left >= day && slots > 0 ? Math.min(slots, ORDINARY_LINES, freeAreas.length, Math.max(1, Math.floor(left / day))) : 0);
      if (n > 0) {
        const each = half(left / n);
        freeAreas.slice(0, n).forEach((a, i) => {
          const l = newLine(a, null, true); l.rate = rateOf(floorLevel, []); l.sized = 0;
          l.hours = i === n - 1 ? r2(left - each * (n - 1)) : each; work.push(l);
        });
      } else if (work.length) {
        const big = work.reduce((b, l) => (l.hours > b.hours ? l : b), work[0]);
        big.hours = r2(big.hours + left);
      }
    }
    if (!work.length) continue;   // no work area the planner may write (nothing to target and every core area excluded)

    // 4. Book each line in order: points to its area (every unit sharing the area moves), and one occurrence for every element it
    //    satisfies that the card has not already credited.
    const credited = new Set();
    const entries = work.map(l => {
      const est = l.hours * l.rate;
      const ptsBefore = { ...points }, occBefore = { ...occ };
      points[l.area] = (points[l.area] || 0) + est;
      if (coreAreas.has(l.area)) coreEst += est; else elecEst += est;
      const credits = demoGaps.filter(g => !credited.has(g.key) && occ[g.key] < g.minimumOccurrences && lineCredits(l, g));
      credits.forEach(g => { credited.add(g.key); occ[g.key] += 1; });
      // marks this line takes its area past (of criteria still open before it), and how far past the nearest one it ends (the cushion)
      const marks = expCrit.filter(c => !criterionMet(c, ptsBefore)).flatMap(c => c.options)
        .filter(o => o.workArea === l.area && (ptsBefore[l.area] || 0) < o.pointsRequired && points[l.area] >= o.pointsRequired);
      const cushion = marks.length ? Math.min(...marks.map(o => points[l.area] - o.pointsRequired)) : null;
      return {
        l, est, credits, cushion,
        thin: cushion !== null && safety > 0 && cushion < safety * l.rate - 1e-9,   // crossed with less than the safety hour to spare
        crosses: marks.length > 0,
        criteriaCrossedUnits: [...new Set(expCrit.filter(c => !criterionMet(c, ptsBefore) && criterionMet(c, points)).map(c => c.unit))],
        closesUnits: unitsWithGaps.filter(u => !unitCompleteNow(u, ptsBefore, occBefore) && unitCompleteNow(u, points, occ))
      };
    });
    const payload = work.map(l => buildEntry({
      workArea: l.area, roleSpecifics: l.roles.size ? [...l.roles] : ['Any'], minimumSupport: l.primary ? l.primary.minimumSupport : null,
      equipmentCriteria: l.ranges.size ? { mode: 'ranges', minOccurrences: 1, ranges: [...l.ranges] } : null
    }, l.hours, config));
    if (week.offHours) payload.push(leaveEntry(week.offHours * 60, config.note));
    const card = cardEnvelope(week, config, payload);
    cards.push(card);
    const gi = (g) => (g && g.gapIndex !== undefined ? g.gapIndex : null);
    const rows = entries.map(e => ({
      workArea: e.l.area, hours: e.l.hours, est: e.est, pointsPerHour: e.l.rate, supervision: e.l.level, unit: e.l.unit,
      element: e.l.primary ? e.l.primary.element : null, gapIndex: gi(e.l.primary), ranges: [...e.l.ranges],
      credits: e.credits.map(g => g.gapIndex), creditedUnits: [...new Set(e.credits.map(g => g.unit))], targetHours: e.l.sized,
      crosses: e.crosses, cushion: e.cushion, thin: e.thin, closesElement: e.credits.some(g => occ[g.key] >= g.minimumOccurrences),
      criteriaCrossedUnits: e.criteriaCrossedUnits, closesUnits: e.closesUnits, ordinary: e.l.ordinary
    }));
    const first = rows[0];
    plan.push({
      week, est: rows.reduce((s, e) => s + e.est, 0), entries: rows,
      workArea: first.workArea, unit: first.unit, element: first.element, gapIndex: first.gapIndex,
      supervision: card.work_areas[0].supervision_level, ordinary: rows.every(e => e.ordinary),
      closesElement: rows.some(e => e.closesElement), thin: rows.some(e => e.thin),
      criteriaCrossedUnits: [...new Set(rows.flatMap(e => e.criteriaCrossedUnits))],
      closesUnits: [...new Set(rows.flatMap(e => e.closesUnits))]
    });
  }

  // --- honest projection ---
  const approvedNow = gapData.progress;
  // coreEst / elecEst accumulated each line's own estimate above (leave cards add nothing).
  const wasIncomplete = new Set(gapData.progress.units.filter(u => !u.complete).map(u => u.unit));
  const allUnitNames = gapData.progress.units.map(u => u.unit);
  const unitsClosedNow = allUnitNames.filter(u => wasIncomplete.has(u) && hasGaps(u) && !pendingClosed.has(u) && unitCompleteNow(u, points, occ));
  // A unit eProfiling still lists as incomplete but with no gap we model stays on the list: nothing here can finish it.
  const remainingUnits = allUnitNames.filter(u => !unitCompleteNow(u, points, occ) || (wasIncomplete.has(u) && !hasGaps(u)));
  const remainingElements = demoGaps.filter(g => occ[g.key] < g.minimumOccurrences)
    .map(g => ({ gapIndex: g.gapIndex, unit: g.unit, element: g.element, need: g.minimumOccurrences - occ[g.key] }));
  const remainingCriteria = expCrit.filter(c => !criterionMet(c, points))
    .map(c => ({ unit: c.unit, options: c.options.map(o => o.workArea) }));
  const workPlan = plan.filter(p => !p.leave);
  const pointsPerCardEstimate = workPlan.length ? Math.round(workPlan.reduce((s, p) => s + p.est, 0) / workPlan.length * 100) / 100 : 0;
  const notOffered = demoGaps.filter(g => g.offeredNone && occ[g.key] < g.minimumOccurrences)
    .map(g => ({ gapIndex: g.gapIndex, unit: g.unit, element: g.element, recordAreas: g.rawWorkAreas || g.workAreas || [], ...(g.record ? { record: g.record } : {}) }));

  const onceApproved = {
    workAreaPoints: { ...points },
    corePoints: (approvedNow.corePoints || 0) + (pend ? pend.corePoints : 0) + coreEst,   // ESTIMATE (approved + waiting cards + this batch)
    electivePoints: (approvedNow.electivePoints || 0) + (pend ? pend.electivePoints : 0) + elecEst, // ESTIMATE
    coreThresholds: approvedNow.coreThresholds,
    electiveThresholds: approvedNow.electiveThresholds,
    unitsClosed: unitsClosedNow // closed by THIS batch only; units waiting cards finish are in progress.pending
  };
  const pending = {
    cards: pend ? pend.cards : 0, skipped: pend ? pend.skipped : 0,
    corePoints: pend ? pend.corePoints : 0, electivePoints: pend ? pend.electivePoints : 0, // ESTIMATES
    unitsClosed: [...pendingClosed],
    unmeasuredHours: pend ? (pendIn.unmeasuredHours || {}) : {}
  };

  return {
    cards,
    plan,
    progress: {
      approvedNow,
      pending,
      onceApproved,
      remaining: { units: remainingUnits, demonstrationElements: remainingElements, experienceCriteria: remainingCriteria }
    },
    pointsPerCardEstimate, // mean of the work cards' own per-week estimates (0 for a leave-only batch)
    blocked: demoGaps.filter(g => g.blocked && !g.offeredNone && g.occurrencesMet < g.minimumOccurrences).map(g => ({ gapIndex: g.gapIndex, unit: g.unit, element: g.element, allowedAreas: g.workAreas || [] })),
    // v1.6.1: open elements the card form offers no area for (never planned; their units stay open). Only when there are any.
    ...(notOffered.length ? { notOffered } : {})
  };
}

// =====================================================================
// 3b. forecastFinish - how many MORE weekly cards (after the real missing weeks) until every core unit is done
//     Plans the real missing weeks, then keeps appending ordinary future weeks (the user's normal week, no days off)
//     until nothing core is left. An estimate: it assumes normal weeks and the account's points model. Pure.
//     `from` (YYYY-MM-DD) is normally today: future weeks start on the first Monday AFTER it; weeks run Monday to Sunday.
// =====================================================================
// v1.5.0: `period` (detectCardPeriod) 'month' or 'fortnight' appends future months (the 1st to the last day) or fortnights (lined up
// with period.anchor) at the normal week's hours instead; weekly (or no period) is unchanged. The counts are then cards of that period.
function forecastFinish({ gapData, missingWeeks, config, from, maxWeeks = 156, period }) {
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const ms = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  const real = (missingWeeks || []).slice().sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  const lastEnd = real.length ? real[real.length - 1].end : null;
  const earliest = [lastEnd && iso(ms(lastEnd) + 864e5), from && iso(ms(from) + 864e5)].filter(Boolean).sort().pop(); // strictly after `from`: this week is not planned
  if (!earliest) return null;
  const kind = period && (period.period === 'month' || (period.period === 'fortnight' && isIsoDate(period.anchor))) ? period.period : 'week';
  let future = [];
  if (kind === 'week') {
    let start = ms(earliest);
    start += ((7 - ((new Date(start).getUTCDay() + 6) % 7)) % 7) * 864e5; // next Monday on or after
    for (let i = 0; i < maxWeeks; i++) future.push({ start: iso(start + i * 7 * 864e5), end: iso(start + (i * 7 + 6) * 864e5) });
  } else if (kind === 'month') {
    let s = earliest.slice(0, 8) + '01';
    if (s < earliest) s = addDays(lastOfMonth(s), 1);   // the next whole month
    for (let i = 0; i < Math.ceil(maxWeeks * 7 / 30.44); i++) { future.push({ start: s, end: lastOfMonth(s), kind: 'month' }); s = addDays(lastOfMonth(s), 1); }
  } else {
    const off = mod14(earliest, period.anchor);
    let s = off ? addDays(earliest, 14 - off) : earliest;   // the next fortnight start on or after
    for (let i = 0; i < Math.ceil(maxWeeks / 2); i++) { future.push({ start: s, end: addDays(s, 13), kind: 'fortnight' }); s = addDays(s, 14); }
  }
  if (kind !== 'week') future = applyCalendar(future, null, config);   // the normal week over each real day, no days off
  const futureStarts = new Set(future.map(w => w.start));
  const coreLeft = (r) => r.progress.remaining.units.filter(u => (gapData.progress.coreUnits || []).includes(u));
  const batchOnly = generateBatch({ gapData, missingWeeks: real, config });
  const all = generateBatch({ gapData, missingWeeks: real.concat(future), config });
  const used = all.plan.filter(p => !p.leave && !p.ordinary && futureStarts.has(p.week.start));   // ordinary weeks target nothing
  return {
    weeksAfterBatch: used.length,   // cards of the period (weeks, fortnights or months: see `kind` on a non-weekly forecast)
    finishDate: used.length ? used[used.length - 1].week.end : (real.length ? lastEnd : null),
    finishes: coreLeft(all).length === 0,
    coreLeftAfterBatch: coreLeft(batchOnly).length,
    coreLeftAfterForecast: coreLeft(all).length,
    ...(kind !== 'week' ? { kind } : {})
  };
}

// =====================================================================
// 3c. unitState / unitBrief - one core unit explained: where it stands, what is still required, what the plan does to it,
//     and the cheapest way to close it. Pure; the popup's hover text, the unit-square detail and the Units-left drop-downs
//     all render this, so they cannot disagree.
// =====================================================================
// 'done' (complete in eProfiling) | 'pend' (finished once waiting cards are approved) | 'closes' (finished by this plan) |
// 'moves' (the plan advances it) | 'todo' (nothing in the plan touches it)
function unitState(gapData, result, unit) {
  const u = (gapData.progress.units || []).find(x => x.unit === unit);
  if (!u) return null;
  if (u.complete) return 'done';
  if (!result) return 'todo';
  if (((result.progress.pending || {}).unitsClosed || []).includes(unit)) return 'pend';
  if ((result.progress.onceApproved.unitsClosed || []).includes(unit)) return 'closes';
  const touched = result.plan.some(p => !p.leave && p.entries.some(e => entryTouches(e, unit)));
  return touched ? 'moves' : 'todo';
}
// A planned line touches a unit when it is aimed at it, crosses one of its points criteria, or credits one of its elements.
const entryTouches = (e, unit) => e.unit === unit || (e.criteriaCrossedUnits || []).includes(unit) || (e.creditedUnits || []).includes(unit);
function describeEquipment(c) {
  if (!c) return '';
  if (c.mode === 'ranges') {
    const r = c.ranges || [];
    return r.length ? `${c.minOccurrences > 1 ? `at least ${c.minOccurrences} of` : 'any of'}: ${r.join(', ')}` : '';
  }
  return (c.combinations || []).map(cb => `(${(cb.left || []).join(' or ')}) ${cb.operator || 'AND'} (${(cb.right || []).join(' or ')})`).join(' and ');
}
// Points held versus needed in one work area of an experience requirement (an option of either shape: "N criteria" or "N work areas
// required"), for the unit detail. Pure. held = eProfiling's approved points; waiting = the waiting cards' ESTIMATE
// (gapData.pendingPoints), shown apart, never as eProfiling's number; left = still short once both count (CLAUDE.md "Plan from the
// whole profile"); hours = what a points line at the configured support level needs to close `left`, sized exactly as the planner
// sizes one (its rate for an 'Any' target, crossMargin, the safety hour when verified, half-hour round-up), so it is a number the apprentice could log. null when
// that level earns nothing. estimated: false only when checkPointsModel verified this account's formula and the level's rate is known.
function areaPointsGap(gapData, option, config) {
  const gd = gapData, model = gd.pointsModel, wap = (gd.progress && gd.progress.workAreaPoints) || {};
  const held = wap[option.workArea] !== undefined ? wap[option.workArea] : (option.points || 0);
  const waiting = ((gd.pendingPoints && gd.pendingPoints.byArea) || {})[option.workArea] || 0;
  const required = option.pointsRequired || 0, left = Math.max(0, required - held - waiting);
  const level = resolveSupervision((config && config.supportFloor) || 'Intermittent', null);
  const rate = pointsPerHour(level, model, gd.pointsFactor) * activityFactorOf(deriveActivities(['Any'], config && config.catalogue), model);
  const st = (gd.pointsCheck || {}).status;
  const hours = left <= 0 ? 0 : rate > 0 ? hoursToCross(left, rate, crossMargin(model, st), safetyHours(model, st)) : null;
  return { workArea: option.workArea, held, waiting, required, left, level, rate, hours, estimated: !pointsVerified(gd) || !isMeasuredLevel(level, model) };
}
// "CONSTANT" is the lowest bar (any supervision level qualifies), so say that instead of "constant or more".
function supportPhrase(min) {
  const m = String(min || 'CONSTANT').toUpperCase();
  return m === 'CONSTANT' ? 'at any support level' : m === 'INTERMITTENT' ? 'at INTERMITTENT support or more independent' : `at ${m} support or more independent`;
}
function unitBrief({ gapData, result, unit, config }) {
  const gd = gapData, prog = gd.progress;
  const u = (prog.units || []).find(x => x.unit === unit);
  if (!u) return null;
  const level = String((config && config.supportFloor) || 'Intermittent').toUpperCase();
  const stdFactor = activityFactorOf(deriveActivities(['Any'], config && config.catalogue), gd.pointsModel);   // the activities a points line is written with
  const stdRate = (lv) => pointsPerHour(lv, gd.pointsModel, gd.pointsFactor) * stdFactor;   // points an hour of a standard entry
  const waiting = (gd.pendingPoints && gd.pendingPoints.byArea) || {};
  const afterPts = (result && result.progress.onceApproved.workAreaPoints) || prog.workAreaPoints;
  const state = unitState(gd, result, unit);
  const multi = (gd.records || []).length > 1;
  const plan = [];
  (result ? result.plan : []).forEach(pl => { if (!pl.leave) pl.entries.forEach(e => {
    if (entryTouches(e, unit)) plan.push({ weekStart: pl.week.start, weekEnd: pl.week.end, workArea: e.workArea, hours: e.hours, est: e.est, supervision: e.supervision,
      crossesMark: !!e.crosses, closesElement: !!e.closesElement, finishesUnit: (e.closesUnits || []).includes(unit) });
  }); });

  // experience (points) requirements still open in eProfiling
  const experience = gd.experienceGaps.filter(c => c.unit === unit).map(c => {
    const options = c.options.map(o => {
      const approved = prog.workAreaPoints[o.workArea] !== undefined ? prog.workAreaPoints[o.workArea] : o.points;
      const withWaiting = approved + (waiting[o.workArea] || 0);
      const afterPlan = afterPts[o.workArea] !== undefined ? afterPts[o.workArea] : withWaiting;
      const shortfallAfter = Math.max(0, o.pointsRequired - afterPlan);
      const alsoHelps = [...new Set(gd.experienceGaps.filter(x => x.unit !== unit && x.options.some(y => y.workArea === o.workArea && Math.max(0, y.pointsRequired - afterPlan) > 0)).map(x => x.unit))].sort();
      return { workArea: o.workArea, required: o.pointsRequired, approved, withWaiting, afterPlan, shortfallNow: Math.max(0, o.pointsRequired - approved), shortfallAfter,
        hoursAtYourLevel: shortfallAfter / stdRate(level), hoursAtMinimal: shortfallAfter / stdRate('MINIMAL'), alsoHelps, gap: areaPointsGap(gd, o, config) };
    });
    const metAfter = options.filter(o => o.shortfallAfter <= 0).length >= c.minimumWorkAreas;
    // v1.6.1: an option in an area the card form does not offer (canonicalNames) can't be planned or logged, so it is never the cheapest
    c.options.forEach((o, i) => { if (o.notOffered) options[i].notOffered = true; });
    const toGo = Math.max(0, c.minimumWorkAreas - options.filter(o => o.shortfallAfter <= 0).length);
    const open = options.filter(o => o.shortfallAfter > 0 && !o.notOffered).sort((a, b) => a.shortfallAfter - b.shortfallAfter);
    const cheapest = open.slice(0, toGo);
    return { minimumWorkAreas: c.minimumWorkAreas, options, metAfter, cheapest, hoursToClose: metAfter ? 0 : cheapest.reduce((s, o) => s + o.hoursAtYourLevel, 0),
      ...(!metAfter && open.length < toGo ? { notOffered: true } : {}), ...(multi ? { record: c.record, recordLabel: recordLabel(c.record || '') } : {}) };
  });

  // demonstration requirements still open in eProfiling
  const excluded = new Set((config && config.excludeAreas) || []);
  const demonstration = gd.demonstrationGaps.filter(g => g.unit === unit).map(g => {
    const formAreas = config && config.catalogue && config.catalogue.workAreas;
    const allowed = (g.workAreas && g.workAreas.length ? g.workAreas : [g.workArea]).filter(a => a && (!formAreas || Object.prototype.hasOwnProperty.call(formAreas, a)));
    const chosen = allowed.find(a => !excluded.has(a));
    // v1.6.1: "Any" counts any work area; an element the card form offers no area for can't be planned (canonicalNames)
    const extra = g.anyArea ? { anyArea: true } : (g.offeredNone || (!allowed.length && formAreas && (g.workAreas || []).length)) ? { notOffered: true } : {};
    const approvedMet = g.occurrencesApproved !== undefined ? g.occurrencesApproved : g.occurrencesMet;
    // one occurrence per card that credits it (a line credits every element it satisfies, not only the one it was aimed at)
    const planned = result ? result.plan.filter(pl => !pl.leave && pl.entries.some(e => (e.credits || [e.gapIndex]).includes(g.gapIndex))).length : 0;
    const afterPlan = Math.min(g.minimumOccurrences, g.occurrencesMet + planned);
    return { gapIndex: g.gapIndex, element: g.element, needed: g.minimumOccurrences, approvedMet, withWaiting: g.occurrencesMet, afterPlan, stillNeeded: Math.max(0, g.minimumOccurrences - afterPlan),
      minimumSupport: g.minimumSupport, supportText: supportPhrase(g.minimumSupport), workArea: chosen, blocked: !chosen && !g.anyArea, otherWorkAreas: allowed.filter(a => a !== chosen && !excluded.has(a)),
      equipment: describeEquipment(g.equipmentCriteria), roleSpecifics: (g.roleSpecifics || []).filter(r => r && r !== 'Any'),
      ...extra, ...(multi ? { record: g.record, recordLabel: recordLabel(g.record || '') } : {}) };
  });
  // v1.6.0, several records: where the unit stands in each record that lists it (now = approved in eProfiling; after = with waiting
  // cards and this plan). Only when the account has more than one record, so a one-record brief is unchanged.
  const records = multi ? gd.records.filter(r => !u.records || u.records.includes(r.code)).map(r => {
    const d = demonstration.filter(x => x.record === r.code), e = experience.filter(x => x.record === r.code);
    return { code: r.code, label: r.label, demosNow: d.filter(x => x.approvedMet < x.needed).length, demosAfter: d.filter(x => x.stillNeeded > 0).length,
      criteriaNow: e.length, criteriaAfter: e.filter(x => !x.metAfter).length };
  }) : null;

  // the cheapest way to close it: what is still short after the plan
  const steps = [];
  if (state === 'done') steps.push({ kind: 'none', text: 'Nothing left: this unit is complete in eProfiling.' });
  else if (state === 'pend') steps.push({ kind: 'wait', text: 'Nothing new to log: your cards waiting for approval are expected to finish it. It becomes complete when your supervisor approves them.' });
  else {
    experience.forEach(c => c.cheapest.forEach(o => steps.push({ kind: 'points', workArea: o.workArea, hours: o.hoursAtYourLevel, hoursAtMinimal: o.hoursAtMinimal, shortfall: o.shortfallAfter, alsoHelps: o.alsoHelps,
      text: `About ${Math.ceil(o.hoursAtYourLevel * 2) / 2} h more of "${o.workArea}" work (${Math.ceil(o.shortfallAfter)} points short of ${o.required})` })));
    const openEl = demonstration.filter(d => d.stillNeeded > 0 && !d.blocked);
    // v1.6.1: an element (or a points requirement) the card form offers no work area for: said plainly, never a blocked send
    const named = (d) => (/[a-z0-9]/i.test(d.element || '') ? `"${d.element}"` : 'A requirement with no name in eProfiling');
    demonstration.filter(d => d.stillNeeded > 0 && d.blocked && d.notOffered).forEach(d => steps.push({ kind: 'notOffered', element: d.element,
      text: `${named(d)}: eProfiling's card form doesn't offer any work area this requirement allows, so Smart Batch can't plan it. The unit stays open until the form offers one. Ask your RTO about it.` }));
    experience.filter(c => c.notOffered).forEach(c => steps.push({ kind: 'notOffered', text: `A points requirement${c.recordLabel ? ` (${c.recordLabel})` : ''} needs work areas eProfiling's card form doesn't offer, so Smart Batch can't plan it. The unit stays open until the form offers one. Ask your RTO about it.` }));
    demonstration.filter(d => d.stillNeeded > 0 && d.blocked && !d.notOffered).forEach(d => steps.push({ kind: 'blocked', element: d.element, text: `"${d.element}" cannot be planned: every work area it can be logged in is on your "don't use" list. Allow one of them, or log it yourself.` }));
    if (openEl.length) {
      const occ = openEl.reduce((n, d) => n + d.stillNeeded, 0), minCards = Math.max(...openEl.map(d => d.stillNeeded));
      steps.push({ kind: 'elements', count: openEl.length, occurrences: occ, minCards,
        text: `Log ${openEl.length} demonstration requirement${openEl.length === 1 ? '' : 's'} (${occ} more occurrence${occ === 1 ? '' : 's'} in all). A requirement counts once per card, so at least ${minCards} more card${minCards === 1 ? '' : 's'}; see the list for the tasks and where to log them.` });
    }
    if (!steps.length) steps.push({ kind: 'plan', text: 'This plan covers everything still open. It finishes when your supervisor approves the cards.' });
  }
  const hoursLeft = steps.filter(x => x.kind === 'points').reduce((n, x) => n + x.hours, 0);
  const cardsLeft = Math.max(0, ...steps.filter(x => x.kind === 'elements').map(x => x.minCards), steps.some(x => x.kind === 'points') ? Math.ceil(hoursLeft / Math.max(1, (config && config.hoursPerWeek) || 40)) : 0);
  const best = steps.filter(x => x.kind === 'points' && x.alsoHelps.length).sort((a, b) => b.alsoHelps.length - a.alsoHelps.length)[0] || null;
  return { unit, isCore: u.isCore, state, percent: { combined: u.percent, experience: u.experiencePercent, demonstration: u.demonstrationPercent },
    experience, demonstration, plan, steps, hoursLeft, cardsLeft, bestShared: best, ...(records ? { records } : {}) };
}

// =====================================================================
// 4. Card payload construction
// =====================================================================
function deriveEquipmentRanges(crit) {
  if (!crit) return [];
  if (crit.mode === 'ranges') return [...new Set(crit.ranges || [])];
  const out = new Set();
  (crit.combinations || []).forEach(cb => {
    (cb.left || []).forEach(r => out.add(r));
    (cb.right || []).forEach(r => out.add(r));
  });
  return [...out];
}
// With eProfiling's catalogue (GET /users/{id}/cards/work-areas), standard activities it no longer lists are dropped, so a
// rename can never leave a line listing an activity eProfiling does not know. Role specifics come from eProfiling's own
// requirement data and are always kept: the demonstration needs them.
function deriveActivities(roleSpecifics, catalogue) {
  const known = catalogueActivities(catalogue);
  const acts = new Set(STANDARD_ACTIVITIES.filter(a => !known || known.has(a)));
  (roleSpecifics || []).forEach(rs => { if (rs && rs !== 'Any') acts.add(rs); });
  return [...acts];
}
function cardEnvelope(week, config, entries) {
  return {
    status: 'SUBMITTED',
    start_time: `${week.start}T00:00:00`,
    end_time: `${week.end}T23:59:59.999999999`,
    nominated_supervisor: config.supervisorId,
    work_areas: entries
  };
}
// Hours a points entry needs to cross a criterion `shortfall` points away at a level earning `rate` points an hour:
// `margin` over the exact rate (crossMargin(model); CROSS_MARGIN by default), plus `safety` hours (safetyHours(model, status):
// 1 on a verified account, else 0), rounded up to the half hour.
function hoursToCross(shortfall, rate = MEASURED_POINTS_PER_HOUR.INTERMITTENT, margin = CROSS_MARGIN, safety = 0) {
  return Math.max(1, Math.ceil((shortfall * margin / rate + safety) * 2) / 2);
}
function buildEntry(candidate, hours, config) {
  return {
    work_area: candidate.workArea,
    minutes_worked: Math.round(hours * 60),
    equipment_ranges: deriveEquipmentRanges(candidate.equipmentCriteria).map(e => ({ equipment_range: e })),
    activities: deriveActivities(candidate.roleSpecifics, config.catalogue).map(a => ({ activity: a })),
    supervision_level: resolveSupervision(config.supportFloor, candidate.minimumSupport),
    evidences: [],
    ...(config.note ? { note: config.note } : {})
  };
}
function buildCardPayload(week, candidate, config) {
  const entries = [buildEntry(candidate, weekHours(week, config), config)];
  if (week.offHours) entries.push(leaveEntry(week.offHours * 60, config.note));
  return cardEnvelope(week, config, entries);
}
// A week with every weekday off: a single Leave/Training entry for the full week.
function buildLeaveCard(week, config) {
  const offHours = week.offHours === undefined ? (config.hoursPerWeek || 0) : week.offHours;
  return cardEnvelope(week, config, [leaveEntry(offHours * 60, config.note)]);
}

// =====================================================================
// Pre-flight and calibration (v1.3.0)
// =====================================================================
// Every activity eProfiling's card form offers, or null without a catalogue.
function catalogueActivities(catalogue) {
  const acts = catalogue && catalogue.activities;
  return acts ? new Set(Object.values(acts).flat()) : null;
}
// Problems eProfiling's card form would refuse, found before anything is sent. `block` problems stop the send; the rest warn.
// Equipment ranges are deliberately NOT checked: eProfiling accepts and credits requirement group names ("Socket outlet")
// that its catalogue does not list (seen on 30+ approved cards, docs/eprofiling-endpoints.md section 3.3).
const MAX_CARD_HOURS = 70; // eProfiling lists longer cards under cards_gt70_h
// `cardDuration` (readCardDuration, v1.4.1): an account whose cards are not weekly gets one blocking problem, so Review can never
// call such a batch ready to send.
// v1.5.0: `period` (detectCardPeriod) adds a blocking 'period' problem for a card whose dates break the period rule (or one for the
// batch when the period is blocked); `hourCap` (periodHourCap) replaces the weekly 70 h warning for a fortnight or month card. Neither
// is passed for a weekly account's old path, so its problems are unchanged.
function checkCards(cards, { catalogue, rules, cardDuration, period, hourCap } = {}) {
  const areas = catalogue && catalogue.workAreas, acts = catalogueActivities(catalogue);
  const out = [];
  if (cardDuration && cardDuration.supported === false && (cards || []).length) {
    out.push({ index: 0, week: String(cards[0].start_time || '').slice(0, 10), kind: 'duration', block: true, text: cardDurationMessage(cardDuration) });
  }
  if (period && (cards || []).length) {
    if (period.blocked) out.push({ index: 0, week: String(cards[0].start_time || '').slice(0, 10), kind: 'period', block: true, text: period.message });
    else cardsMatchPeriod(cards, period).bad.forEach(b => out.push({ index: b.index, week: b.start, kind: 'period', block: true, text: `Some cards have dates your card period does not allow, so eProfiling would refuse them: ${b.why}.` }));
  }
  (cards || []).forEach((card, index) => {
    const week = String(card.start_time || '').slice(0, 10);
    const days = Math.max(1, Math.round((Date.parse(String(card.end_time).slice(0, 10)) - Date.parse(week)) / 864e5) + 1);
    const add = (kind, block, text) => out.push({ index, week, kind, block, text });
    const total = (card.work_areas || []).reduce((s, e) => s + (e.minutes_worked || 0), 0) / 60;
    const capped = hourCap && hourCap.kind && hourCap.kind !== 'week';
    if (!capped && total > MAX_CARD_HOURS) add('long', false, `${r2(total)} h on one card. eProfiling flags cards over ${MAX_CARD_HOURS} h for a closer look.`);
    if (capped && total > capHours(hourCap, days)) add('long', false, hourCapText(hourCap, total, days));
    (card.work_areas || []).forEach(e => {
      if (areas && e.work_area !== LEAVE_AREA && !areas[e.work_area]) add('area', true, `"${e.work_area}" is not a work area eProfiling offers any more.`);
      if (acts) (e.activities || []).forEach(a => { if (a && !acts.has(a.activity) && !NON_WORK_ACTIVITIES.has(a.activity)) add('activity', false, `"${a.activity}" is not in eProfiling's activity list.`); });
      if ((e.minutes_worked || 0) > days * 24 * 60) add('day', true, `${r2(e.minutes_worked / 60)} h on one line is more than the ${days} days of the card allow.`);
      if (rules && rules.noteRequired && !String(e.note || '').trim()) add('note', true, 'Your organisation needs a note on every work line.');
    });
  });
  return out;
}
// Per qualification work area: eProfiling's points, and the approved hours at each support level weighted by the share of real
// activities (the measured rule, docs/eprofiling-points-system.md). Blank, ";" and out-of-qualification areas earn nothing and are left out.
function levelHoursByArea(approvedCards, workAreaPoints) {
  const areas = {};
  (approvedCards || []).forEach(c => (c.work_areas || []).forEach(e => {
    if (!e || !Object.prototype.hasOwnProperty.call(workAreaPoints || {}, e.work_area) || String(e.work_area).includes(';')) return;
    const a = areas[e.work_area] || (areas[e.work_area] = { area: e.work_area, points: workAreaPoints[e.work_area] || 0, hours: { INTERMITTENT: 0, MINIMAL: 0, CONSTANT: 0, OTHER: 0 } });
    const L = String(e.supervision_level || '').toUpperCase();
    a.hours[a.hours[L] === undefined ? 'OTHER' : L] += (e.minutes_worked || 0) / 60 * activityFactor(e);
  }));
  return Object.values(areas);
}
// 'measured' model only (the published model knows CONSTANT; content.js skips this for it).
// The CONSTANT rate from the account's own approved cards: in an area, points minus what its INTERMITTENT and MINIMAL hours
// earn at the measured rates is what its CONSTANT hours earned. Only areas where CONSTANT is a real share are used; with
// several, they must agree within 5 % (the median is taken). Null when there is nothing to measure yet.
function measureConstantRate(areas) {
  const RI = MEASURED_POINTS_PER_HOUR.INTERMITTENT, RM = MEASURED_POINTS_PER_HOUR.MINIMAL;
  const est = (areas || []).filter(a => {
    const h = a.hours || {}, all = (h.INTERMITTENT || 0) + (h.MINIMAL || 0) + (h.CONSTANT || 0);
    return !h.OTHER && h.CONSTANT >= 8 && h.CONSTANT >= 0.3 * all;
  }).map(a => (a.points - a.hours.INTERMITTENT * RI - a.hours.MINIMAL * RM) / a.hours.CONSTANT)
    .filter(r => r > 0.2 && r < 3).sort((x, y) => x - y);
  if (!est.length) return null;
  const median = est[Math.floor(est.length / 2)];
  if (est.length > 1 && (est[est.length - 1] - est[0]) / median > 0.05) return null;
  return { rate: median, areas: est.length };
}

// =====================================================================
// Card period, batch-wide refusals and the Download log (v1.4.1, findings/2026-11-05-monthly-cards-report/)
// =====================================================================
// The RTO setting "Allowed Card Duration" (eProfiling's RTO manual: Account > Organisation > Basic info) reaches the apprentice as
// GET /users/me/cards/summary card_submission.card_duration: ANY (any start and end dates), WEEKLY (one week starting on a Monday)
// or MONTHLY (one calendar month, the 1st to the last day). The web app's card form enforces it (main bundle, updateDateFilter and
// changeStartDate, read offline 05/11/2026) and so does the server: a weekly card on a MONTHLY account is refused with 400 "Monthly
// card should start 1st of Month and end on the last day of the month." (user log, 05/11/2026). Smart Batch builds Monday to Sunday
// cards only, which WEEKLY and ANY accept; any other value is "not supported yet" and stops the batch before Review. A missing or
// unreadable value counts as WEEKLY: never block on absence (the send-time stop below still catches a refusal).
// v1.5.0: `supported` keeps its v1.4.1 meaning (Monday-Sunday cards are accepted); which cards to build is now detectCardPeriod's
// decision (below), which builds monthly cards for MONTHLY and blocks only a period it cannot work out. `known` tells a real value
// from the WEEKLY default.
const WEEK_CARD_DURATIONS = new Set(['WEEKLY', 'ANY']);
function readCardDuration(summary) {
  const cs = (summary && summary.card_submission) || {};
  const raw = typeof cs.card_duration === 'string' ? cs.card_duration.trim().slice(0, 40) : '';
  const value = raw.toUpperCase();
  return {
    value: value || 'WEEKLY', known: !!value,
    supported: !value || WEEK_CARD_DURATIONS.has(value),
    missingMonths: Number.isFinite(cs.missing_months) ? cs.missing_months : null,
    missingMonthValues: (Array.isArray(cs.missing_month_values) ? cs.missing_month_values : []).filter(v => typeof v === 'string').slice(0, 120).map(v => v.slice(0, 40))
  };
}
// The plain-English reason, with eProfiling's own value in it. '' when the account is fine.
function cardDurationMessage(cd) {
  if (!cd || cd.supported !== false) return '';
  const what = cd.value === 'MONTHLY' ? 'Your organisation uses monthly cards' : 'Your organisation uses a card period Smart Batch does not support yet';
  return `${what} (eProfiling's card setting: ${cd.value}). Smart Batch builds weekly cards only, so eProfiling would refuse every one.`;
}
// eProfiling's own words from a failed call: 'API error 400: {"message":"..."}' -> '...'. Anything else comes back as it was.
function apiErrorMessage(error) {
  const s = String(error || ''), m = /^API error \d+: ([\s\S]*)$/.exec(s);
  if (!m) return s;
  try { const j = JSON.parse(m[1]); if (j && typeof j.message === 'string' && j.message) return j.message; } catch (e) { /* not JSON */ }
  return m[1];
}
// Stop a batch (content.js SUBMIT_CARDS) when a refusal will hit every remaining card the same way, so one bad setting costs one
// request, not 44. `results` are the cards tried so far, in order ({ ok, status, error }). 'card_duration': the card period refusal
// above (the first time it is seen). 'same_refusal': the first SAME_REFUSAL_STOP cards were all refused with an identical 400 and
// nothing was sent: pre-flight already left out weeks eProfiling says are taken, so two different weeks refused word for word at
// the start is a rule that applies to the whole batch. Anything else (a 5xx, differing messages, a card already sent) never stops it.
const CARD_PERIOD_REFUSAL = /monthly card|should start 1st/i;
const SAME_REFUSAL_STOP = 2;
function batchStopReason(results) {
  const r = results || [], last = r[r.length - 1];
  if (!last || last.ok) return null;
  if (last.status === 400 && CARD_PERIOD_REFUSAL.test(String(last.error))) return { reason: 'card_duration', message: apiErrorMessage(last.error) };
  if (r.length >= SAME_REFUSAL_STOP && r.every(x => x && !x.ok && x.status === 400 && x.error === last.error)) return { reason: 'same_refusal', message: apiErrorMessage(last.error) };
  return null;
}
// Download-log lines (popup logDiag): settings, counts and Smart Batch's own texts only. Never a name, id, email or token.
function diagAccountLine({ qualification, cardDuration, orgFlags, summaryFields, missingWeeks, pointsModel, pointsCheck } = {}) {
  const cd = cardDuration || readCardDuration(null);
  const months = cd.missingMonthValues || [];
  return [
    `qualification ${String(qualification || 'unknown').slice(0, 60)}`,
    `card period ${cd.value}${cd.known ? '' : ' (not given, taken as weekly)'}${cd.supported ? '' : ' NOT SUPPORTED'}`,
    `missing weeks ${missingWeeks === undefined || missingWeeks === null ? '?' : missingWeeks}, missing months ${cd.missingMonths === null || cd.missingMonths === undefined ? '?' : cd.missingMonths}${months.length ? ` (${months.length}: ${months.slice(0, 3).join(', ')}${months.length > 3 ? ', ...' : ''})` : ''}`,
    `points ${pointsModel || '?'}${pointsCheck ? '/' + pointsCheck : ''}`,
    `org settings on: ${(orgFlags || []).join(' ') || 'none read'}`,
    `summary fields: ${(summaryFields || []).join(' ') || 'none read'}`
  ].join('; ');
}
// One line per distinct pre-flight problem: how many lines it is on, whether it blocks the send, and its text.
function diagProblemLines(problems, max = 12) {
  const byText = new Map();
  (problems || []).forEach(p => { const k = `${p.block ? 'blocks' : 'warns'} ${p.kind}: ${p.text}`; byText.set(k, (byText.get(k) || 0) + 1); });
  const lines = [...byText].map(([k, n]) => `${n}x ${k}`);
  return lines.length > max ? lines.slice(0, max).concat(`and ${lines.length - max} more`) : lines;
}

// =====================================================================
// Card periods (v1.5.0, findings/2026-11-06-period-aware-cards/report.md)
// Each account submits weekly, fortnightly or monthly cards. detectCardPeriod decides which from TWO sources: the RTO setting
// card_duration (WEEKLY / MONTHLY decide; ANY or not given leave it to the cards) and the account's own recent APPROVED and SUBMITTED
// cards (their start and end dates). eProfiling has no fortnightly setting, so a fortnight is only ever read from the cards, under ANY,
// and only when they line up. A value Smart Batch does not know blocks unless every recent card agrees on a week or a month.
// UNVERIFIED (no real monthly or fortnightly account seen): the format of missing_month_values (taken as "YYYY-MM", as eProfiling's
// own dashboard parses it), the hours eProfiling accepts on a long card, and any fortnight rule. The send's canary (canaryStopReason)
// makes the worst case one refused request. Dates are strings and day maths runs in UTC: no time zone or daylight saving can shift a day.
// =====================================================================
const DAY_MS = 864e5;
const isoMs = (d) => Date.UTC(+String(d).slice(0, 4), +String(d).slice(5, 7) - 1, +String(d).slice(8, 10));
const msIso = (t) => new Date(t).toISOString().slice(0, 10);
const isIsoDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(isoMs(d)) && msIso(isoMs(d)) === d;
const weekdayOf = (d) => (new Date(isoMs(d)).getUTCDay() + 6) % 7;   // Monday 0 .. Sunday 6
const daysIn = (start, end) => Math.round((isoMs(end) - isoMs(start)) / DAY_MS) + 1;
const addDays = (d, n) => msIso(isoMs(d) + n * DAY_MS);
const lastOfMonth = (d) => msIso(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0));
const mod14 = (d, anchor) => ((Math.round((isoMs(d) - isoMs(anchor)) / DAY_MS) % 14) + 14) % 14;
const isLongPeriod = (p) => !!p && (p.kind === 'month' || p.kind === 'fortnight');
const HISTORY_CARDS = 8;                 // the most recent cards the history vote reads
const MONTH_NOTE = 'Monthly cards are new in Smart Batch and have not been tried on a real monthly account yet, so the first card is sent on its own and the rest follow only if eProfiling accepts it.';
const FORTNIGHT_NOTE = 'Fortnightly cards are read from your own cards (eProfiling has no fortnightly setting) and have not been tried on a real account yet, so the first card is sent on its own and the rest follow only if eProfiling accepts it.';
const PERIOD_NOUN = { week: 'week', fortnight: 'fortnight', month: 'month' };

// What a card's dates are: 'month' (the 1st to the month's last day), 'week' (Monday to Sunday), 'fortnight' (Monday to the second
// Sunday) or 'other'.
function spanKind(start, end) {
  if (!isIsoDate(start) || !isIsoDate(end) || end < start) return 'other';
  if (start.slice(8) === '01' && end === lastOfMonth(start)) return 'month';
  const n = daysIn(start, end);
  if (weekdayOf(start) === 0 && n === 7) return 'week';
  if (weekdayOf(start) === 0 && n === 14) return 'fortnight';
  return 'other';
}
// The account's recent approved and waiting cards as dates and hours only (content.js sends this to the popup: no ids, names or text).
function cardSpans(cards, max = 24) {
  return (cards || []).filter(c => c && /^(APPROVED|SUBMITTED)$/.test(String(c.status || '').toUpperCase()))
    .map(c => ({ start: String(c.start_time || '').slice(0, 10), end: String(c.end_time || '').slice(0, 10), status: String(c.status).toUpperCase(),
      hours: r2((c.work_areas || []).reduce((s, e) => s + ((e && Number(e.minutes_worked)) || 0), 0) / 60) }))
    .filter(s => isIsoDate(s.start) && isIsoDate(s.end))
    .sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0)).slice(0, max);
}
// The start every fortnight card shares (all fortnight starts 14 days apart, Mondays), or null when they do not line up.
function fortnightAnchor(spans) {
  const starts = (spans || []).filter(c => spanKind(c.start, c.end) === 'fortnight').map(c => c.start).sort();
  if (!starts.length || starts.some(s => mod14(s, starts[0]) !== 0)) return null;
  return starts[starts.length - 1];
}
function detectCardPeriod({ cardDuration, recentCards, n = HISTORY_CARDS } = {}) {
  const cd = cardDuration || readCardDuration(null);
  const setting = { value: cd.value, known: !!cd.known };
  const used = (recentCards || []).filter(c => c && isIsoDate(c.start) && isIsoDate(c.end))
    .slice().sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0)).slice(0, n);
  const kinds = used.map(c => spanKind(c.start, c.end));
  const counts = { week: 0, fortnight: 0, month: 0, other: 0 };
  kinds.forEach(k => { counts[k]++; });
  const top = Math.max(...Object.values(counts));
  const leaders = Object.keys(counts).filter(k => counts[k] === top);
  const majority = used.length && leaders.length === 1 ? leaders[0] : null;   // a tie has no majority
  const unanimous = used.length >= 3 && kinds.every(k => k === kinds[0]) ? kinds[0] : null;
  const anchor = fortnightAnchor(used);
  const history = { used: used.length, counts, majority, unanimous };
  const make = (period, confidence, decision, reason, extra = {}) => ({ period, blocked: false, confidence, decision, setting, history, anchor: null, reason,
    notes: period === 'month' ? [MONTH_NOTE] : period === 'fortnight' ? [FORTNIGHT_NOTE] : [], message: '', ...extra });
  const seen = (k) => (used.length === 1 ? 'your last card is' : `${counts[k]} of your last ${used.length} cards are`);
  const WEEKS = 'these are weekly cards (Monday to Sunday)';
  if (setting.known && setting.value === 'MONTHLY') {
    const extra = majority && majority !== 'month' ? { notes: [MONTH_NOTE, `Your recent cards are not monthly, but eProfiling's setting is MONTHLY, and the setting decides.`] } : {};
    return make('month', 'high', 'setting', 'Your RTO accepts monthly cards only, so these are calendar-month cards (the 1st to the last day of each month).', extra);
  }
  if (setting.known && setting.value === 'WEEKLY') return make('week', 'high', 'setting', 'Your RTO uses weekly cards (Monday to Sunday).');
  const any = setting.value === 'ANY' && setting.known;
  if (any || !setting.known) {
    const lead = any ? 'Your RTO accepts any card dates' : "eProfiling didn't say which card period your RTO uses";
    if (!used.length) return make('week', 'low', 'default', `${lead} and you have no cards yet, so ${WEEKS}.`);
    if (majority === 'week') return make('week', 'medium', 'history', `${lead}; ${seen('week')} weekly, so ${WEEKS}.`);
    if (majority === 'month') return make('month', 'medium', 'history', `${lead}; ${seen('month')} calendar months, so these are calendar-month cards.`);
    if (majority === 'fortnight' && any && anchor) {
      return make('fortnight', 'low', 'history', `Based on your last cards you submit fortnightly: ${seen('fortnight')} fortnights (Monday to the second Sunday), so these are fortnight cards lined up with yours (one started ${anchor}).`, { anchor });
    }
    const why = majority === 'fortnight'
      ? (any ? 'your recent cards look fortnightly but do not line up on the same fortnights' : 'your recent cards look fortnightly, but only an RTO that accepts any dates can take them')
      : "your recent cards don't follow one weekly, fortnightly or monthly pattern";
    return make('week', 'low', 'fallback', `${lead}; ${why}, so ${WEEKS}${any ? ', which your RTO also accepts' : ''}.`);
  }
  // a value Smart Batch does not know: only every recent card agreeing on a week or a month is good enough; otherwise stop
  if (unanimous === 'week' || unanimous === 'month') {
    return make(unanimous, 'low', 'history', `eProfiling's card setting is ${setting.value}, which Smart Batch doesn't know; all your last ${used.length} cards are ${unanimous === 'month' ? 'calendar months' : 'weeks (Monday to Sunday)'}, so these are the same.`,
      { notes: [`Your card setting (${setting.value}) is new to Smart Batch, so the first card is sent on its own and the rest follow only if eProfiling accepts it.`] });
  }
  return { period: null, blocked: true, confidence: 'none', decision: 'blocked', setting, history, anchor: null, reason: '', notes: [],
    message: `Your organisation uses a card period Smart Batch does not support yet (eProfiling's card setting: ${setting.value}). Smart Batch can't tell which dates eProfiling would accept, so it builds no cards.` };
}
// Plan options: weekly or monthly cards by choice, only where eProfiling accepts both (the RTO setting is ANY). Anything else unchanged.
const periodOverridable = (det) => !!det && !det.blocked && det.setting.known && det.setting.value === 'ANY';
function overridePeriod(det, choice) {
  if (!periodOverridable(det) || (choice !== 'week' && choice !== 'month') || choice === det.period) return det;
  return { ...det, period: choice, anchor: null, decision: 'override', confidence: 'medium',
    reason: `You chose ${choice === 'month' ? 'calendar-month' : 'weekly'} cards in Plan options; your RTO accepts any card dates.`, notes: choice === 'month' ? [MONTH_NOTE] : [] };
}
// Does one card's date span keep the detected period's rule?
function periodFits(start, end, det) {
  const kind = spanKind(start, end), p = det && det.period;
  if (p === 'month') return kind === 'month' ? { ok: true } : { ok: false, why: 'a monthly card runs from the 1st to the last day of a month' };
  if (p === 'week') return kind === 'week' ? { ok: true } : { ok: false, why: 'a weekly card runs Monday to Sunday' };
  if (p === 'fortnight') {
    if (kind === 'fortnight' && isIsoDate(det.anchor) && mod14(start, det.anchor) === 0) return { ok: true };
    if (kind === 'week') return { ok: true };   // a week whose other half already has a card (the RTO accepts any dates)
    return { ok: false, why: 'a fortnightly card runs from a Monday to the second Sunday, lined up with your earlier fortnights' };
  }
  return { ok: false, why: 'no card period was found' };
}
function cardsMatchPeriod(cards, det) {
  const bad = [];
  (cards || []).forEach((c, index) => {
    const start = String((c && c.start_time) || '').slice(0, 10), end = String((c && c.end_time) || '').slice(0, 10);
    const f = periodFits(start, end, det);
    if (!f.ok) bad.push({ index, start, end, why: f.why });
  });
  return { ok: !bad.length, bad };
}
// A missing_month_values entry -> { start, end } of that month. eProfiling's own dashboard reads it as "<year>-<month>" (split on "-",
// month 1-based; findings/2026-10-27-night/B main bundle, getLabelFromMonth). Anything else -> null.
function parseMonthValue(v) {
  const m = /^\s*(\d{4})-(\d{1,2})(?!\d)/.exec(String(v == null ? '' : v));
  if (!m || +m[2] < 1 || +m[2] > 12) return null;
  const start = `${m[1]}-${String(+m[2]).padStart(2, '0')}-01`;
  return { start, end: lastOfMonth(start) };
}
// The missing months that overlap [from, to], without a card already starting on their 1st, oldest first, each once.
function missingMonthsFrom(values, { from, to, cards } = {}) {
  const covered = new Set((cards || []).map(c => String((c && c.start_time) || '').slice(0, 10)));
  const seen = new Set();
  return (values || []).map(parseMonthValue).filter(m => m && !seen.has(m.start) && seen.add(m.start))
    .filter(m => (!from || m.end >= from) && (!to || m.start <= to) && !covered.has(m.start))
    .sort((a, b) => (a.start < b.start ? -1 : 1));
}
// The periods to fill. Weekly: eProfiling's missing weeks exactly as given (the v1.4.1 path, untouched). Monthly: eProfiling's missing
// months; when it gives none but lists missing weeks, the months those weeks touch (marked `derived`: the date check then drops any
// month that already has a card). Fortnightly: the missing weeks paired on the anchor; a week whose other half already has a card stays
// a week (`lone`) once its fortnight has ended. A month or fortnight that has not ended by `notAfter` is left for later; one the apprenticeship starts inside gets
// `activeFrom` (no hours, no leave before it).
function buildPeriods(det, { weeks, months, notAfter, trainingStart } = {}) {
  if (!det || det.blocked || !det.period) return [];
  if (det.period === 'week') return weeks || [];
  const wk = (weeks || []).filter(w => w && spanKind(w.start, w.end) === 'week');
  const done = (p) => !notAfter || p.end <= notAfter;
  const active = (start, end) => (isIsoDate(trainingStart) && trainingStart > start && trainingStart <= end ? { activeFrom: trainingStart } : {});
  const byStart = (a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
  if (det.period === 'month') {
    let list = (months || []).filter(m => m && spanKind(m.start, m.end) === 'month'), derived = false;
    if (!list.length && wk.length) { derived = true; list = wk.flatMap(w => [w.start, w.end]).map(d => ({ start: d.slice(0, 8) + '01', end: lastOfMonth(d) })); }
    const seen = new Set();
    return list.filter(m => !seen.has(m.start) && seen.add(m.start)).filter(done).sort(byStart)
      .map(m => ({ start: m.start, end: m.end, kind: 'month', days: daysIn(m.start, m.end), ...active(m.start, m.end), ...(derived ? { derived: true } : {}) }));
  }
  if (!isIsoDate(det.anchor)) return [];
  const pairs = new Map();
  wk.forEach(w => { const ps = addDays(w.start, -mod14(w.start, det.anchor)); if (!pairs.has(ps)) pairs.set(ps, []); pairs.get(ps).push(w); });
  const out = [];
  pairs.forEach((list, ps) => {
    if (list.length === 2) out.push({ start: ps, end: addDays(ps, 13), kind: 'fortnight', days: 14, ...active(ps, addDays(ps, 13)) });
    // a lone half waits while its fortnight is still running (its other half may still come); once ended, it goes as a week
    else if (!notAfter || addDays(ps, 13) <= notAfter) out.push({ ...list[0], lone: true });
  });
  return out.filter(done).sort(byStart);
}
// The normal hours of every date in a long period: the day template by weekday, nothing before `activeFrom`.
function periodNormal(p, tpl) {
  const out = [];
  for (let i = 0, n = daysIn(p.start, p.end); i < n; i++) { const d = addDays(p.start, i); out.push(p.activeFrom && d < p.activeFrom ? 0 : tpl[weekdayOf(d)]); }
  return out;
}
// applyCalendar for a month or fortnight: the same rules as a week, by date.
function calendarPeriod(p, cal, config, tpl) {
  const normal = periodNormal(p, tpl);
  if (!calendarCovers(cal, p.start, p.end)) return { ...p, normal, worked: normal.slice(), offDays: [], uncovered: true };
  const off = {};
  (cal.days || []).forEach(r => {
    if (!r || r.date < p.start || r.date > p.end) return;
    const i = daysIn(p.start, r.date) - 1;
    if (!(normal[i] > 0) || !config[CAL_TOGGLE[r.category]]) return;
    if (r.category === 'public_holiday' || !off[r.date]) off[r.date] = { i, label: CAL_LABEL[r.category] || String(r.name).replace(/\s*\(.*\)\s*$/, '') };
  });
  const worked = normal.slice();
  Object.values(off).forEach(o => { worked[o.i] = 0; });
  return { ...p, normal, worked, offDays: Object.keys(off).sort().map(date => ({ date, label: off[date].label })), uncovered: false };
}
// The Hours step for a month: one box per weekday ("every Monday of this month"), spread over the month's real dates; calendar days
// off and days before activeFrom stay 0.
function fillPeriodDays(p, weekdayHours) {
  const off = new Set((p.offDays || []).map(d => d.date)), out = [];
  for (let i = 0, n = daysIn(p.start, p.end); i < n; i++) {
    const d = addDays(p.start, i);
    out.push((p.activeFrom && d < p.activeFrom) || off.has(d) ? 0 : Math.max(0, Math.min(24, Number((weekdayHours || [])[weekdayOf(d)]) || 0)));
  }
  return out;
}
// The most hours a card of this period should carry before Smart Batch warns. Week: eProfiling's own 70 h flag (cards_gt70_h). Other
// periods: the largest of the account's own accepted cards of that period when it has some, else 10 h a day (70 h a week spread over
// seven days) for the card's real length, marked unverified. A warning, never a silent change: eProfiling's real limit is unknown.
const DEFAULT_CAP_PER_DAY = 10;
function periodHourCap(kind, recentCards) {
  if (!kind || kind === 'week') return { kind: 'week', hours: MAX_CARD_HOURS, perDay: null, source: 'eprofiling', verified: true, cards: 0 };
  const same = (recentCards || []).filter(c => c && spanKind(c.start, c.end) === kind && c.hours > 0);
  if (same.length) return { kind, hours: Math.max(...same.map(c => c.hours)), perDay: null, source: 'history', verified: true, cards: same.length };
  return { kind, hours: null, perDay: DEFAULT_CAP_PER_DAY, source: 'default', verified: false, cards: 0 };
}
const capHours = (cap, days) => (cap.hours !== null && cap.hours !== undefined ? cap.hours : r2(cap.perDay * days));
function hourCapText(cap, total, days) {
  const noun = PERIOD_NOUN[cap.kind] || 'card';
  return cap.source === 'history'
    ? `${r2(total)} h on one card is more than your largest accepted ${noun} card (${cap.hours} h). eProfiling may flag it for a closer look.`
    : `${r2(total)} h on one card is more than ${capHours(cap, days)} h, Smart Batch's limit for a ${noun} card (not checked with eProfiling, which flags weekly cards over ${MAX_CARD_HOURS} h).`;
}
// The send's canary (content.js SUBMIT_CARDS): the first card goes alone. Refused for its dates, period or hours -> stop, nothing else
// is sent and nothing is retried. Accepted but stored with other dates than were sent (the create returns the card as stored) -> stop
// too. Other refusals carry on under the v1.4.1 rules (batchStopReason). `first` is the first result, `sent` the first card's dates.
const CANARY_REFUSAL = /\b(month(ly)?|week(ly)?|fortnight(ly)?|dates?|days?|hours?|duration|period|start|end)\b/i;
function canaryStopReason(first, sent) {
  if (!first) return null;
  if (!first.ok) {
    const m = apiErrorMessage(first.error);
    return first.status === 400 && CANARY_REFUSAL.test(m) ? { reason: 'canary', message: m } : null;
  }
  const s = first.stored;
  if (s && sent && (s.start || s.end) && (s.start !== sent.start || s.end !== sent.end)) {
    return { reason: 'canary_dates', message: `eProfiling stored the first card as ${s.start || '?'} to ${s.end || '?'}; Smart Batch sent ${sent.start} to ${sent.end}.` };
  }
  return null;
}
// The Download log's period line: the decision, both sources, the confidence and the hour cap. Dates and counts only.
function diagPeriodLine(det, cap) {
  if (!det) return 'period not detected';
  const h = det.history || { used: 0, counts: {} };
  const c = h.counts || {};
  return [
    det.blocked ? 'period BLOCKED' : `period ${det.period} by ${det.decision} (confidence ${det.confidence})`,
    `setting ${det.setting.value}${det.setting.known ? '' : ' (not given)'}`,
    `history ${h.used} cards: ${c.week || 0} week, ${c.fortnight || 0} fortnight, ${c.month || 0} month, ${c.other || 0} other${det.anchor ? `, fortnights from ${det.anchor}` : ''}`,
    cap ? `cap ${cap.hours !== null && cap.hours !== undefined ? cap.hours + ' h' : cap.perDay + ' h a day'} (${cap.source}${cap.verified ? '' : ', unverified'})` : 'cap ?'
  ].join('; ');
}
// Self-healing pre-flight: plan, and when the first cards do not keep the period rule (a stale or weekly-shaped period list), rebuild
// the periods from the sources with the detected period and plan again, instead of blocking. `prepare` turns the rebuilt periods into
// hour-annotated ones (the popup: applyCalendar with its calendar). The user's hours from the Hours step are then the normal week again.
function healPlan({ gapData, periods, config, det, sources, prepare }) {
  const plan = (p) => generateBatch({ gapData, missingWeeks: p, config });
  let result = plan(periods);
  const first = cardsMatchPeriod(result.cards, det);
  if (first.ok || !det || det.blocked) return { periods, result, healed: false, check: first };
  const rebuilt = (prepare || ((p) => applyCalendar(p, null, config)))(buildPeriods(det, sources || {}));
  result = plan(rebuilt);
  return { periods: rebuilt, result, healed: true, was: first, check: cardsMatchPeriod(result.cards, det) };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SUPPORT_RANK, STANDARD_ACTIVITIES, MEASURED_POINTS_PER_HOUR, ASSUMED_POINTS_PER_HOUR, CROSS_MARGIN, PUBLISHED_CROSS_MARGIN, crossMargin, SAFETY_HOURS, safetyHours,
    PUBLISHED_FACTOR, PUBLISHED_SUPPORT, ACTIVITY_SCALING, pointsModelFor, PWR_FACTOR, checkPointsModel, pointsVerified, areaPointsGap, pointsPerHour, isMeasuredLevel, activityFactor, activityFactorOf, entryEarnsPoints, LEAVE_AREA,
    supportRank, supportSatisfies, activitiesSatisfy, pendingEntrySatisfies, resolveSupervision, cleanUnitCode, equipmentSatisfies,
    extractGapData, companionIndices, recordSummary, recordLabel, gapDataFromRecords, withElectives, diagElectivesLine, unitProgressionRequests, diagRecordsLine,
    nameKey, catalogueIndex, splitJoined, canonicalArea, canonicalActivities, canonicalNames, diagNamesLine, projectPendingOccurrences, projectPendingPoints, generateBatch, forecastFinish, unitState, unitBrief, describeEquipment, supportPhrase, applyCalendar, applyHours, dayTemplate, weekHours, leaveEntry,
    deriveEquipmentRanges, deriveActivities, buildEntry, buildCardPayload, buildLeaveCard, hoursToCross, rangesToAdd, MAX_RANGES_PER_LINE, HOURS_PER_RANGE, ORDINARY_LINES,
    setMeasuredRate, catalogueActivities, checkCards, MAX_CARD_HOURS, levelHoursByArea, measureConstantRate,
    readCardDuration, cardDurationMessage, apiErrorMessage, batchStopReason, SAME_REFUSAL_STOP, diagAccountLine, diagProblemLines, calendarCovers,
    spanKind, cardSpans, fortnightAnchor, detectCardPeriod, periodOverridable, overridePeriod, periodFits, cardsMatchPeriod, parseMonthValue, missingMonthsFrom,
    buildPeriods, periodNormal, calendarPeriod, fillPeriodDays, periodHourCap, capHours, hourCapText, canaryStopReason, CANARY_REFUSAL, diagPeriodLine, healPlan,
    HISTORY_CARDS, DEFAULT_CAP_PER_DAY, lastOfMonth, addDays, weekdayOf
  };
}
