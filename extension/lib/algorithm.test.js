// Standalone validation harness for the card generator. No framework.
//   node lib/algorithm.test.js   (exits non-zero on any failure)
// Fixtures under __fixtures__/ are anonymized real data (personal IDs/names stripped):
//   quals.json / cards.json                 - July 2026 snapshot (benchmark 2, 5 missing weeks)
//   quals-2026-09.json / cards-2026-09.json - September 2026 snapshot (163 approved + 17 pending cards)
//   calendar-sa-2026.json                   - DataQuoll SA 2026 industry calendar, verbatim API response
const assert = require('assert');
const A = require('./algorithm.js');
const RAW_QUAL = require('./__fixtures__/quals.json');
const RAW_CARDS = require('./__fixtures__/cards.json');
const LIVE_QUAL = require('./__fixtures__/quals-2026-09.json');
const LIVE_CARDS = require('./__fixtures__/cards-2026-09.json');
const CAL = require('./__fixtures__/calendar-sa-2026.json');

let passed = 0;
const ok = (label) => { console.log('  ok  ' + label); passed++; };

// --- Independent oracle: re-implements the matcher against RAW API shapes, PER ENTRY.
// Deliberately NOT imported from algorithm.js - it must be able to disagree.
// eProfiling credits every work_areas[] entry on its own; an entry whose work_area joins
// names with ';' is credited nowhere (proven live 11/09/2026, see docs/eprofiling-model.md).
const RANK = { CONSTANT: 0, INTERMITTENT: 1, MINIMAL: 2, NIL: 3 };
function entrySatisfies(wa, el) {
  const area = String(wa.work_area || '');
  if (!area || area.includes(';')) return false;
  if (!(el.element_work_areas || []).some(x => x.work_area === area)) return false;
  if (RANK[String(wa.supervision_level).toUpperCase()] < RANK[String(el.minimum_support || 'CONSTANT').toUpperCase()]) return false;
  const acts = new Set((wa.activities || []).map(a => a.activity));
  if (!(el.role_specifics || []).every(r => r.role_specific === 'Any' || acts.has(r.role_specific))) return false;
  const R = new Set((wa.equipment_ranges || []).map(e => e.equipment_range));
  const c = el.equipment_range_criteria || {};
  if (Array.isArray(c.equipment_ranges) && c.equipment_ranges.length) {
    // a range list with no minimum but a grouped minimum (the full UEE30820 record, 20/11/2026): the grouped figure, as eProfiling credits it
    const min = c.minimum_equipment_range_occurrences != null ? c.minimum_equipment_range_occurrences : (c.minimum_grouped_equipment_range_occurrences || 1);
    if (c.equipment_ranges.filter(r => R.has(r.equipment_range)).length < min) return false;
  }
  if (Array.isArray(c.equipment_range_combinations) && c.equipment_range_combinations.length) {
    const good = c.equipment_range_combinations.every(cb => {
      const l = (cb.combination1 || []).some(r => R.has(r.equipment_range));
      const rt = (cb.combination2 || []).some(r => R.has(r.equipment_range));
      return cb.operator === 'OR' ? (l || rt) : (l && rt);
    });
    if (!good) return false;
  }
  return true;
}
const rawOracle = (card, el) => (card.work_areas || []).some(wa => entrySatisfies(wa, el));
// v1.6.1 (findings/2026-11-24-catalogue-names): eProfiling's NAME rules, written out independently of algorithm.js from the evidence:
// work areas compare without case or punctuation (elements naming "Test and Connect LV machines" were credited with 11 cards logged as
// "...LV Machines"); an "Any" area takes a card in any area, ';' and Leave/Training cards included (156 of 156 cards with a range); a
// name made of two card-form areas run together stands for either (ASSUMED: never seen decided); an activity name the card form does
// not list is not required (707 credited cards carried none) and two neighbouring fragments that make one card-form activity are it.
// Joined names are split shortest-prefix first (algorithm.js takes the longest first), so the two can disagree on an ambiguous name.
const okey = (s) => String(s === null || s === undefined ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
function oracleCat(cat) {
  const areaKeys = new Set(Object.keys(cat.workAreas).map(okey)), actKeys = new Set(Object.values(cat.activities).flat().map(okey));
  const split = (k) => { if (!k) return []; for (let i = 1; i <= k.length; i++) { const h = k.slice(0, i); if (areaKeys.has(h)) { const r = split(k.slice(i)); if (r) return [h, ...r]; } } return null; };
  const memo = new WeakMap();
  const rule = (el) => {   // per raw element: its area keys (null = any area) and the activity keys it really needs
    if (memo.has(el)) return memo.get(el);
    const names = (el.element_work_areas || []).map(x => x.work_area);
    const areas = names.some(n => okey(n) === 'any') ? null : new Set(names.flatMap(n => { const k = okey(n); const sp = areaKeys.has(k) ? null : split(k); return sp && sp.length > 1 ? sp : [k]; }));
    const rs = (el.role_specifics || []).map(r => r.role_specific), acts = [];
    for (let i = 0; i < rs.length; i++) {
      const k = okey(rs[i]);
      if (!k || k === 'any') continue;
      if (actKeys.has(k)) { acts.push(k); continue; }
      if (i + 1 < rs.length && actKeys.has(k + okey(rs[i + 1]))) { acts.push(k + okey(rs[i + 1])); i++; }
    }
    const r = { areas, acts };
    memo.set(el, r);
    return r;
  };
  return { areaKeys, actKeys, split, rule };
}
const isAnyEl = (el) => (el.element_work_areas || []).some(x => okey(x.work_area) === 'any');
function entrySatisfiesCat(wa, el, oc) {
  const area = String(wa.work_area || ''), r = oc.rule(el);
  if (!area) return false;
  if (r.areas && (area.includes(';') || !r.areas.has(okey(area)))) return false;
  if (RANK[String(wa.supervision_level).toUpperCase()] < RANK[String(el.minimum_support || 'CONSTANT').toUpperCase()]) return false;
  const have = new Set((wa.activities || []).map(a => okey(a.activity)));
  if (!r.acts.every(k => have.has(k))) return false;
  // equipment: the same rule as entrySatisfies, on a copy of the element with one plain area and no activities to check
  return entrySatisfies({ ...wa, work_area: 'x', activities: [] }, { ...el, element_work_areas: [{ work_area: 'x' }], role_specifics: [] });
}
const LEAVE = A.LEAVE_AREA;
assert.strictEqual(LEAVE, 'Leave/Training', 'leave work-area literal pinned to what eProfiling uses');
const workEntry = (card) => card.work_areas.find(w => w.work_area !== LEAVE);
const workEntries = (card) => card.work_areas.filter(w => w.work_area !== LEAVE);
// Cards that target something (29/10/2026: a week with nothing left to target still gets an ordinary card, flagged `ordinary`)
const r2rnd = (x) => Math.round(x * 100) / 100;
const targeted = (r) => r.plan.filter(p => !p.leave && !p.ordinary).length;
// The points model, written out INDEPENDENTLY of algorithm.js from docs/eprofiling-points-system.md section 5, so these tests can
// disagree with the code: points = hours x level rate x the SHARE of the listed activities that are real work (Leave-type count in the
// average but are worth 0). No fitted parameters.
const LEAVE_ACTS = ['Leave', 'Leave/Training', 'Training', 'Unemployed'];
const oracleFactor = (names) => { const u = [...new Set(names)]; return u.length ? u.filter(a => !LEAVE_ACTS.includes(a)).length / u.length : 0; };
const HZ = 1;   // the wa() helper below lists one real activity: share of real activities = 1
const STD12 = ['Hazard / risk assessment', 'Interpret drawings / documentation', 'Obtain tools / materials', 'Select wiring / equipment', 'Work clearance / permit procedures', 'Environmental / sustainable practices', 'Deal with unplanned events', 'Follow safe work procedures', 'Measure and mark out', 'Clean up / store materials', 'Notify supervisor', 'Report / respond to workplace incident'];
const ORI = 62.56 / (2800 / 60), ORM = 125.12 / 75, ORC = 0.6 * ORM;   // CONSTANT is ASSUMED: evenly spaced levels 0.6 / 0.8 / 1.0
const oracleRate = (level) => ({ INTERMITTENT: ORI, MINIMAL: ORM, CONSTANT: ORC, NIL: ORM })[String(level).toUpperCase()] || 0;
const oraclePts = (e) => e.minutes_worked / 60 * oracleRate(e.supervision_level) * oracleFactor((e.activities || []).map(a => a.activity));
// That was the MEASURED model (any qualification without a published table; synthGap below has no qualification code). The fixtures
// are UEE30820, which uses eProfiling's PUBLISHED formula (UEE30820 spec section 4.1 and the "Hours to Points" sheet), also written
// out independently: hours x 1.564 x support scaling x the MEAN scaling of the distinct listed activities.
const PSUP = { CONSTANT: 0.6, INTERMITTENT: 0.8, MINIMAL: 1.0 };
const P12 = ['Hazard / risk assessment', 'Select wiring / equipment', 'Deal with unplanned events', 'Report / respond to workplace incident'];
const P11 = ['Dogging', 'Dogging / rigging', 'Update drawings / documentation'];
const pubScale = (a) => (P12.includes(a) ? 1.2 : P11.includes(a) ? 1.1 : LEAVE_ACTS.includes(a) ? 0 : 1.0);
const pubFactor = (names) => { const u = [...new Set(names)]; return u.length ? u.reduce((s, a) => s + pubScale(a), 0) / u.length : 0; };
const pubRate = (level) => 1.564 * (PSUP[String(level).toUpperCase()] || 0);
const pubPts = (e) => e.minutes_worked / 60 * pubRate(e.supervision_level) * pubFactor((e.activities || []).map(a => a.activity));

// Flatten raw unmet elements in the SAME order extractGapData does, so gapIndex lines up.
const rawGaps = [];
let pe2El = null;
(RAW_QUAL.demonstration || []).forEach(d => {
  (d.elements_not_satisfied || []).forEach(el => {
    rawGaps.push(el);
    if (el.element.startsWith('PE2 - arranging the control')) pe2El = el;
  });
});
const cardById = {};
RAW_CARDS.forEach(c => { cardById[c.card_id] = c; });

const gapData = A.extractGapData(RAW_QUAL);
const config = { supervisorId: 'sup-0001', hoursPerWeek: 38, supportFloor: 'Intermittent' };
const missingWeeks = [
  { start: '2025-12-22', end: '2025-12-28' }, { start: '2026-01-05', end: '2026-01-11' },
  { start: '2026-02-02', end: '2026-02-08' }, { start: '2026-03-02', end: '2026-03-08' },
  { start: '2026-04-06', end: '2026-04-12' }
];
const result = A.generateBatch({ gapData, missingWeeks, config });

// ---- 1. Oracle self-check (guards the guard) ----
assert.ok(pe2El, 'PE2 element present in fixture');
const provenCard = cardById['00000000-0000-4000-8000-000000000073'];
assert.ok(provenCard, 'proven card ca69797f present in fixture');
assert.strictEqual(rawOracle(provenCard, pe2El), true, 'oracle agrees with eProfilings own element_met_cards');
const semiCard = RAW_CARDS.find(c => (c.work_areas || []).some(w => String(w.work_area).includes(';')));
assert.ok(semiCard, 'a semicolon multi-area card exists in fixture');
assert.strictEqual(rawOracle(semiCard, pe2El), false, 'oracle rejects a semicolon card');
ok('1. oracle self-check');

// ---- 2. Zero false positives: every generated card satisfies its named target ----
result.plan.forEach((p, i) => {
  p.entries.forEach((e, k) => {
    if (e.element === null) return; // generic points-only entry, no element asserted
    const el = rawGaps[e.gapIndex];
    assert.ok(el && el.element === e.element, `target element found for card ${i} entry ${k}: ${e.element}`);
    assert.strictEqual(entrySatisfies(result.cards[i].work_areas[k], el), true, `card ${i} entry ${k} satisfies its target ${e.element}`);
  });
  // every element a line is booked against (29/10/2026: a line is booked against EVERY element it satisfies) really is satisfied by it
  p.entries.forEach((e, k) => (e.credits || []).forEach(gi => assert.strictEqual(entrySatisfies(result.cards[i].work_areas[k], rawGaps[gi]), true, `card ${i} entry ${k} really satisfies booked element ${gi}`)));
});
ok('2. zero false positives (every targeted entry satisfies its element)');

// ---- 3. Work entries per card (plus at most one leave entry), distinct areas, never a ';' ----
result.cards.forEach((c, i) => {
  const work = workEntries(c);
  const leave = c.work_areas.filter(w => w.work_area === LEAVE);
  const p = result.plan[i], wk = p.week;
  assert.ok(work.length >= (p.leave ? 0 : 1) && work.length <= 3 && leave.length <= 1, `card ${i} has 1-3 work entries and at most one leave entry`);
  assert.strictEqual(work.length, p.entries.length, `card ${i} work entries match the plan`);
  assert.strictEqual(new Set(work.map(w => w.work_area)).size, work.length, `card ${i} never repeats a work area`);
  assert.strictEqual(leave.length, (wk.offHours || wk.offWeek) ? 1 : 0, `card ${i} carries a leave entry only when the calendar took hours off`);
  c.work_areas.forEach(w => assert.ok(w.work_area && !w.work_area.includes(';'), `card ${i} entries are non-empty and have no ';'`));
});
ok('3. 1-3 distinct work entries (+ optional leave entry), non-empty, no semicolon');

// ---- 4. Supervision placement + correctness, per entry ----
result.cards.forEach((c, i) => {
  const p = result.plan[i];
  if (p.leave) return;
  assert.strictEqual(c.support_level, undefined, `card ${i} has no top-level support_level`);
  p.entries.forEach((e, k) => {
    const wa = c.work_areas[k];
    assert.ok(['CONSTANT', 'INTERMITTENT', 'MINIMAL', 'NIL'].includes(wa.supervision_level), `card ${i} entry ${k} supervision is a valid enum`);
    const elMin = e.element ? (rawGaps[e.gapIndex].minimum_support || null) : null;
    assert.strictEqual(wa.supervision_level, A.resolveSupervision(config.supportFloor, elMin), `card ${i} entry ${k} supervision == resolveSupervision`);
    assert.ok(RANK[wa.supervision_level] >= RANK[String(elMin || 'CONSTANT').toUpperCase()], `card ${i} entry ${k} supervision >= element minimum`);
  });
});
ok('4. supervision inside every work entry, correct, no top-level field');

// ---- 5. Dates align to missing weeks, one card per week, in order ----
assert.ok(result.cards.length <= missingWeeks.length, 'no more cards than missing weeks');
const seenStarts = new Set();
result.cards.forEach((c, i) => {
  assert.strictEqual(c.start_time, missingWeeks[i].start + 'T00:00:00', `card ${i} start_time matches week ${i}`);
  assert.strictEqual(c.end_time, missingWeeks[i].end + 'T23:59:59.999999999', `card ${i} end_time matches week ${i}`);
  assert.ok(!seenStarts.has(c.start_time), `card ${i} start_time unique`);
  seenStarts.add(c.start_time);
});
ok('5. dates align to missing weeks, unique, in order');

// ---- 6. minimum_occurrences honored: element closed iff enough cards satisfy it. Counted by the independent oracle over the
//         WRITTEN cards (one occurrence per card, any line), so incidental credit from a line aimed elsewhere counts too (29/10/2026) ----
gapData.demonstrationGaps.forEach(g => {
  const el = rawGaps[g.gapIndex];
  const satisfying = result.cards.filter((c, i) => !result.plan[i].leave && rawOracle(c, el)).length; // one occurrence per card
  const closed = !result.progress.remaining.demonstrationElements.some(r => r.gapIndex === g.gapIndex);
  const shouldClose = (g.occurrencesMet + satisfying) >= g.minimumOccurrences;
  assert.strictEqual(closed, shouldClose, `gap ${g.gapIndex} (${g.element}) closed-state matches occurrences`);
  const booked = result.plan.filter(p => p.entries.some(e => (e.credits || []).includes(g.gapIndex))).length;
  assert.strictEqual(Math.min(g.minimumOccurrences, g.occurrencesMet + booked), Math.min(g.minimumOccurrences, g.occurrencesMet + satisfying), `gap ${g.gapIndex}: the planner books every card that satisfies it, once per card, until it closes`);
});
ok('6. minimum_occurrences honored across cards');

// ---- 7. Equipment derivation satisfies criteria; AND-combo is not vacuous ----
const comboGap = gapData.demonstrationGaps.find(g => g.equipmentCriteria.mode === 'combinations' && g.equipmentCriteria.combinations[0].left.length && g.equipmentCriteria.combinations[0].right.length);
assert.ok(comboGap, 'an AND-combination gap exists');
const synth = A.buildCardPayload(missingWeeks[0], comboGap, config);
const comboRawEl = rawGaps[comboGap.gapIndex];
assert.strictEqual(rawOracle(synth, comboRawEl), true, 'derived combo card satisfies the element');
// remove one side -> must fail (proves AND matcher is real)
const stripped = JSON.parse(JSON.stringify(synth));
const dropRange = comboGap.equipmentCriteria.combinations[0].left[0];
stripped.work_areas[0].equipment_ranges = stripped.work_areas[0].equipment_ranges.filter(e => e.equipment_range !== dropRange);
assert.strictEqual(rawOracle(stripped, comboRawEl), false, 'removing one AND side fails the element');
const rangesGap = gapData.demonstrationGaps.find(g => g.equipmentCriteria.mode === 'ranges');
if (rangesGap) {
  const synthR = A.buildCardPayload(missingWeeks[0], rangesGap, config);
  assert.strictEqual(rawOracle(synthR, rawGaps[rangesGap.gapIndex]), true, 'derived ranges card satisfies element');
}
ok('7. equipment derivation satisfies criteria (AND non-vacuous)');

// ---- 8. Determinism ----
const r2 = A.generateBatch({ gapData: A.extractGapData(RAW_QUAL), missingWeeks, config });
assert.deepStrictEqual(result.cards, r2.cards, 'identical cards across runs');
assert.deepStrictEqual(result.plan, r2.plan, 'identical plan across runs');
ok('8. deterministic output');

// ---- 9. No-gap case: no filler cards ----
const EMPTY_GAPS = { progress: { workAreaPoints: {}, coreAreas: [], units: [], coreThresholds: [], electiveThresholds: [] }, experienceGaps: [], demonstrationGaps: [] };
const empty = A.generateBatch({ gapData: EMPTY_GAPS, missingWeeks, config });
assert.deepStrictEqual(empty.cards, [], 'no gaps and no work area to write -> no cards (with core areas, ordinary cards: check 31)');
ok('9. no-gap case emits no filler');

// ---- 10. Honest projection ----
const allEntries = result.plan.flatMap(p => p.entries);
[...new Set(allEntries.map(e => e.workArea))].forEach(W => {
  const approved = gapData.progress.workAreaPoints[W] || 0;
  const expected = approved + allEntries.filter(e => e.workArea === W).reduce((s, e) => s + e.est, 0);
  assert.ok(Math.abs(result.progress.onceApproved.workAreaPoints[W] - expected) < 0.01, `projection for ${W} is approved + the sum of each entry's own estimate`);
});
result.plan.forEach(p => assert.ok(Math.abs(p.est - p.entries.reduce((s, e) => s + e.est, 0)) < 1e-9, 'a card estimate is the sum of its entries'));
const workPlan0 = result.plan.filter(p => !p.leave);
result.plan.forEach((p, i) => { if (p.leave) return; const written = workEntries(result.cards[i]); p.entries.forEach((e, j) => assert.ok(Math.abs(e.est - pubPts({ ...written[j] })) < 1e-9, `${e.workArea}: each entry is estimated at hours x its support level's rate x the mean value of the activities written on it (${e.supervision})`)); });
assert.strictEqual(result.pointsPerCardEstimate, Math.round(workPlan0.reduce((s, p) => s + p.est, 0) / workPlan0.length * 100) / 100, 'the per-card estimate is the mean of the work cards');
// the near-miss win: UEEEL0003's experience criterion (Maintain/Repair 398.4 -> >400) is satisfied after the batch
const u3StillOpen = result.progress.remaining.experienceCriteria.some(c => c.unit === 'UEEEL0003');
assert.strictEqual(u3StillOpen, false, 'UEEEL0003 experience criterion closed by the batch (398.4 -> >400)');
assert.ok(result.progress.onceApproved.workAreaPoints['Maintain / Repair LV Circuits and Equipment'] >= 400
  || result.progress.onceApproved.workAreaPoints['Install LV Appliances and Accessories'] >= 400,
  'a 400-threshold area crossed in projection');
ok('10. honest projection (arithmetic + near-miss closure)');

// ---- 11. Calendar: per-week hours, leave entries, coverage, toggles, precedence (real SA 2026 rows) ----
const cfg40 = { ...config, hoursPerWeek: 40, skipPublicHolidays: true, skipRdos: true, skipShutdowns: true };
const calWeeks = [
  { start: '2025-12-22', end: '2025-12-28' }, // before coverage -> flat, uncovered
  { start: '2026-01-05', end: '2026-01-11' }, // shutdown Mon-Fri -> off week
  { start: '2026-03-02', end: '2026-03-08' }, // weekend-only shutdown rows -> untouched
  { start: '2026-04-06', end: '2026-04-12' }, // Easter Monday + RDO Tue
  { start: '2026-04-20', end: '2026-04-26' }, // RDO Thu + Fri; Anzac Day is Saturday
  { start: '2026-10-05', end: '2026-10-11' }, // Labour Day + RDO Tue + RDO Wed
  { start: '2026-12-21', end: '2026-12-27' }, // shutdown Mon-Fri, Christmas Day Fri -> off week
  { start: '2026-12-28', end: '2027-01-03' }  // PH Mon, shutdown Tue-Thu, PH Fri -> off week
];
const cw = A.applyCalendar(calWeeks, CAL, cfg40);
const H = (i) => [cw[i].hours, cw[i].offHours, cw[i].offWeek, cw[i].uncovered];
assert.deepStrictEqual(H(0), [40, 0, false, true], 'week before coverage is flat and flagged');
assert.deepStrictEqual(H(1), [0, 40, true, false], 'January shutdown week is fully off');
assert.deepStrictEqual(H(2), [40, 0, false, false], 'weekend shutdown rows never reduce hours');
assert.deepStrictEqual(cw[2].offDays, []);
assert.deepStrictEqual(H(3), [24, 16, false, false]);
assert.deepStrictEqual(cw[3].offDays.map(d => d.label), ['Easter Monday', 'RDO']);
assert.deepStrictEqual(H(4), [24, 16, false, false]);
assert.ok(!cw[4].offDays.some(d => /anzac/i.test(d.label)), 'Saturday public holiday ignored');
assert.deepStrictEqual(H(5), [16, 24, false, false]);
assert.deepStrictEqual(cw[5].offDays.map(d => d.label), ['Labour Day', 'RDO', 'RDO']);
assert.deepStrictEqual(H(6), [0, 40, true, false]);
assert.strictEqual(cw[6].offDays.find(d => d.date === '2026-12-25').label, 'Christmas Day', 'PH name beats the stacked shutdown row');
assert.deepStrictEqual(H(7), [0, 40, true, false]);
const noShut = A.applyCalendar(calWeeks, CAL, { ...cfg40, skipShutdowns: false });
assert.deepStrictEqual([noShut[6].hours, noShut[6].offHours], [32, 8], 'Christmas Day only; part-day Xmas Eve ignored');
assert.deepStrictEqual([noShut[7].hours, noShut[7].offHours], [24, 16], 'two public holidays remain when shutdowns are ignored');
assert.ok(A.applyCalendar(calWeeks, CAL, { ...cfg40, skipPublicHolidays: false, skipRdos: false, skipShutdowns: false })
  .every(w => w.hours === 40 && w.offHours === 0 && !w.offWeek), 'all toggles off -> flat 40');
assert.ok(A.applyCalendar(calWeeks, null, cfg40).every(w => w.hours === 40 && w.uncovered), 'no calendar -> flat + uncovered');
// generation on annotated weeks: entries always sum to the full week; off weeks are leave-only cards
const rc = A.generateBatch({ gapData: A.extractGapData(RAW_QUAL), missingWeeks: cw, config: cfg40 });
rc.cards.forEach((c, i) => {
  const sum = c.work_areas.reduce((s, w) => s + w.minutes_worked, 0);
  assert.strictEqual(sum, 2400, `card ${i} entries sum to the full week`);
  const wk = rc.plan[i].week;
  const leave = c.work_areas.filter(w => w.work_area === LEAVE);
  if (wk.offWeek) {
    assert.deepStrictEqual(c.work_areas, [A.leaveEntry(2400)], `off week ${wk.start} is a leave-only card`);
    assert.strictEqual(rc.plan[i].leave, true);
  } else if (wk.offHours) {
    assert.deepStrictEqual(leave, [A.leaveEntry(wk.offHours * 60)], `week ${wk.start} carries a leave entry for its off hours`);
    assert.strictEqual(workEntries(c).reduce((t, e) => t + e.minutes_worked, 0), Math.round(wk.hours * 60), 'the work lines carry exactly the hours worked');
  } else {
    assert.strictEqual(leave.length, 0, `week ${wk.start} has no leave entry`);
  }
});
['2026-01-05', '2026-12-21', '2026-12-28'].forEach(s => assert.ok(rc.cards.some(c => c.start_time.startsWith(s) && c.work_areas.length === 1 && c.work_areas[0].work_area === LEAVE), `leave card emitted for ${s}`));
const leaveOnly = A.generateBatch({ gapData: EMPTY_GAPS, missingWeeks: cw, config: cfg40 });
assert.strictEqual(leaveOnly.cards.length, 3, 'with no gaps, only the off weeks get (leave) cards');
assert.ok(leaveOnly.cards.every(c => c.work_areas[0].work_area === LEAVE));
assert.strictEqual(leaveOnly.pointsPerCardEstimate, 0, 'a leave-only batch estimates zero points per card');
// the projection uses each card's OWN hours (24h -> 33.6 pts), never the flat week
const coreAreaSet = new Set(A.extractGapData(RAW_QUAL).progress.coreAreas);
rc.plan.filter(p => !p.leave).forEach(p => {
  assert.ok(Math.abs(p.entries.reduce((s, e) => s + e.hours, 0) - p.week.hours) < 1e-9, `week ${p.week.start}: the entries use exactly that week's own hours`);
  assert.ok(Math.abs(p.est - workEntries(rc.cards[rc.plan.indexOf(p)]).reduce((t, e) => t + pubPts(e), 0)) < 1e-9, `week ${p.week.start}: estimate follows its own hours at each entry's level and activities`);
});
const coreGain = rc.progress.onceApproved.corePoints - rc.progress.approvedNow.corePoints;
const coreGainExpected = rc.plan.filter(p => !p.leave).flatMap(p => p.entries).filter(e => coreAreaSet.has(e.workArea)).reduce((s, e) => s + e.est, 0);
assert.ok(Math.abs(coreGain - coreGainExpected) < 1e-6, 'projected core gain is the sum of the estimates of the lines on core areas');
assert.ok(rc.plan.filter(p => p.leave).every(p => p.est === 0), 'leave cards estimate nothing');
// hours never carry float noise into the UI
assert.ok(A.applyCalendar([{ start: '2026-10-05', end: '2026-10-11' }], CAL, { ...cfg40, hoursPerWeek: 31 }).every(w => String(w.hours).length <= 5 && String(w.offHours).length <= 5), 'hours are rounded to 2 dp');
assert.deepStrictEqual(rc.cards, A.generateBatch({ gapData: A.extractGapData(RAW_QUAL), missingWeeks: cw, config: cfg40 }).cards, 'deterministic with calendar');
ok('11. calendar: per-week hours, leave entries, coverage, toggles, precedence');

// ---- 12. Honest hero: core units done + per-area benchmark tiers ----
// What the content script does on load (lib/algorithm.js checkPointsModel): the published formula is checked against the account's
// own approved cards, and only a verified account gets the 1 % crossing margin. The July record is checked with the cards approved by 5 July.
const APPROVED_SEPT = LIVE_CARDS.filter(c => c.status === 'APPROVED');
const APPROVED_JULY = APPROVED_SEPT.filter(c => (c.approval_time || '') < '2026-07-05T24');
const verified = (q) => { const g = A.extractGapData(q); return { ...g, ...A.checkPointsModel(q === RAW_QUAL ? APPROVED_JULY : APPROVED_SEPT, g) }; };
const gJ = verified(RAW_QUAL), gL = verified(LIVE_QUAL);
assert.strictEqual(gJ.progress.coreUnitsTotal, 11);
assert.strictEqual(gJ.progress.coreUnitsComplete, 2);
assert.strictEqual(gJ.progress.coreAreaBenchmarks.length, 8, 'eight core areas carry tiers');
assert.deepStrictEqual(gJ.progress.coreAreasAtBenchmark, [8, 3, 1, 1], 'July: areas at 100% of each benchmark (what the popup ticks read)');
assert.deepStrictEqual(gL.progress.coreAreasAtBenchmark, [8, 8, 7, 3], 'Sept: areas at 100% of each benchmark (matches the evidence report)');
assert.strictEqual(gL.progress.currentBenchmark, 3);
assert.strictEqual(Math.round(gL.progress.corePoints * 10) / 10, 6146.6, 'total core points as in the Benchmark Total Points table');
// RTO percentage: per unit floor(mean(experience %, demonstration %)), averaged over the core units.
// Sept values match the evidence report's unit bars (UEEEL0003 84, 0005 98, 0012 50) and TAFE SA's "89%".
const unitPct = (g, u) => g.progress.units.find(x => x.unit === u).percent;
assert.deepStrictEqual(['UEEEL0003', 'UEEEL0005', 'UEEEL0012', 'UEEEL0023'].map(u => unitPct(gL, u)), [84, 98, 50, 100]);
assert.strictEqual(gL.progress.corePercent, 89, 'Sept core percentage as the RTO reports it');
assert.strictEqual(gJ.progress.corePercent, 73, 'July core percentage by the same rule');
ok('12. honest hero: units done, per-area benchmark tiers, RTO percentage');

// ---- 13. "N work areas required" experience gaps are extracted ----
const wg = (g, unit) => g.experienceGaps.filter(x => x.unit === unit);
[['UEEEL0005', 2, 2], ['UEEEL0014', 2, 2], ['UEEEL0039', 7, 7]].forEach(([u, min, n]) => {
  const gs = wg(gJ, u);
  assert.strictEqual(gs.length, 1, `July ${u} has one work-areas gap`);
  assert.strictEqual(gs[0].minimumWorkAreas, min, `July ${u} needs ${min} more areas`);
  assert.strictEqual(gs[0].options.length, n, `July ${u} offers ${n} areas`);
});
const l5 = wg(gL, 'UEEEL0005');
assert.strictEqual(l5.length, 1);
assert.strictEqual(l5[0].minimumWorkAreas, 1);
assert.strictEqual(l5[0].options[0].workArea, 'Develop and Connect Control Circuits');
assert.strictEqual(l5[0].options[0].pointsRequired, 400);
assert.ok(Math.abs(l5[0].options[0].shortfall - 26.4) < 0.1, 'UEEEL0005 is 26.4 points short (the near miss)');
const l39 = wg(gL, 'UEEEL0039');
assert.strictEqual(l39.length, 1);
assert.deepStrictEqual([l39[0].minimumWorkAreas, l39[0].options.length], [5, 5]);
assert.strictEqual(wg(gL, 'UEEEL0003').length, 0, 'a met unit with leftover not-met areas gets no gap');
assert.strictEqual(wg(gL, 'UEEEL0023').length, 0);
assert.strictEqual(gL.progress.coreUnitsComplete, 2, 'Sept: 2 of 11 core units complete, as eProfiling reports');
assert.strictEqual(gL.progress.units.find(u => u.unit === 'UEEEL0005').complete, false);
ok('13. "N work areas required" gaps extracted (UEEEL0005/0014/0039)');

// ---- 14. Multi-entry truth: pending projection per entry; oracle accepts eProfiling's multi-entry met cards ----
const gap = gL.demonstrationGaps.find(g => g.occurrencesMet < g.minimumOccurrences);
assert.ok(gap, 'an open demonstration gap exists in the live fixture');
const entry = A.buildCardPayload({ start: '2026-07-06', end: '2026-07-12' }, gap, { ...config, supportFloor: 'Nil' }).work_areas[0];
const pendingMulti = { status: 'SUBMITTED', work_areas: [A.leaveEntry(960), entry] };
assert.strictEqual(A.projectPendingOccurrences([pendingMulti], gL.demonstrationGaps)[gap.gapIndex].occurrencesMet, gap.occurrencesMet + 1, 'a matching entry on a multi-entry pending card counts');
const semi = { status: 'SUBMITTED', work_areas: [{ ...entry, work_area: entry.work_area + '; ' + LEAVE }] };
assert.strictEqual(A.projectPendingOccurrences([semi], gL.demonstrationGaps)[gap.gapIndex].occurrencesMet, gap.occurrencesMet, 'a semicolon entry never counts');
const mixed = { status: 'SUBMITTED', work_areas: [entry, { ...entry, work_area: entry.work_area + '; ' + LEAVE }] };
assert.strictEqual(A.projectPendingOccurrences([mixed], gL.demonstrationGaps)[gap.gapIndex].occurrencesMet, gap.occurrencesMet, 'a card with any semicolon entry is never assumed credited (no such card was ever seen credited)');
const liveById = {};
LIVE_CARDS.forEach(c => { liveById[c.card_id] = c; });
const shapeOf = c => c.work_areas.some(w => String(w.work_area).includes(';')) ? 'semi' : (c.work_areas.length > 1 ? 'multi' : 'solo');
const hits = { solo: [0, 0], multi: [0, 0], semi: [0, 0] };
LIVE_QUAL.demonstration.forEach(d => [...(d.elements_satisfied || []), ...(d.elements_not_satisfied || [])].forEach(el =>
  (el.element_met_cards || []).forEach(m => {
    const c = liveById[m.card_id];
    if (!c) return;
    const s = shapeOf(c);
    hits[s][1]++;
    if (rawOracle(c, el)) hits[s][0]++;
  })));
assert.ok(hits.multi[1] >= 800, `eProfiling lists many multi-entry cards as meeting elements: ${hits.multi[1]}`);
assert.ok(hits.multi[0] >= 500, `per-entry oracle accepts multi-entry met cards (July rule accepted none): ${hits.multi}`);
assert.ok(hits.solo[0] >= 450, `per-entry oracle still accepts solo met cards: ${hits.solo}`);
assert.strictEqual(hits.semi[1], 0, 'eProfiling never lists a semicolon card as meeting an element');
ok('14. multi-entry truth: pending projection + oracle vs element_met_cards');

// ---- 15. Designed to finish: the RTO percentage is per-unit (experience + demonstration), so reaching 100%
//          means every element occurrence and every experience criterion of every core unit is closed.
//          Given enough weeks the planner must close them all, and must stop TARGETING once nothing is left: every later week
//          still gets an ordinary card (never a missing week, 29/10/2026). ----
const manyWeeks = (n) => Array.from({ length: n }, (_, i) => {
  const d = new Date(Date.UTC(2026, 8, 14 + 7 * i)), e = new Date(d.getTime() + 6 * 864e5);
  const f = (x) => x.toISOString().slice(0, 10);
  return { start: f(d), end: f(e) };
});
[['Sept', LIVE_QUAL], ['July', RAW_QUAL]].forEach(([label, q]) => {
  const g = A.extractGapData(q);
  const r = A.generateBatch({ gapData: g, missingWeeks: manyWeeks(120), config: cfg40 });
  const core = new Set(g.progress.coreUnits);
  assert.deepStrictEqual(r.progress.remaining.units.filter(u => core.has(u)), [], `${label}: every core unit closes`);
  assert.strictEqual(r.progress.remaining.demonstrationElements.filter(e => core.has(e.unit)).length, 0, `${label}: no core element left`);
  assert.strictEqual(r.progress.remaining.experienceCriteria.filter(c => core.has(c.unit)).length, 0, `${label}: no core criterion left`);
  assert.ok(targeted(r) < 120, `${label}: planner stops targeting once nothing is left (${targeted(r)} targeted cards)`);
  assert.strictEqual(r.cards.length, 120, `${label}: every week still gets a card`);
  const firstOrdinary = r.plan.findIndex(p => p.ordinary);
  assert.ok(firstOrdinary > 0 && r.plan.slice(firstOrdinary).every(p => p.ordinary), `${label}: once the queue is empty every later card is ordinary work`);
  assert.ok(r.progress.onceApproved.unitsClosed.length >= g.progress.coreUnitsTotal - g.progress.coreUnitsComplete, `${label}: projection reports the closures`);
  console.log(`      ${label}: ${targeted(r)} weekly cards close every core unit`);
});
ok('15. designed to finish: every core unit closes with enough weeks, then the planner stops targeting (later weeks get ordinary cards)');

// ---- 16. Split hours (v1.0.9, rolling multi-line 29/10/2026): one card carries several lines; a points line that finishes its unit
//          gets exactly the hours to cross; the rest of the week goes to the next units on the same card. ----
const oneWeek = [{ start: '2026-09-14', end: '2026-09-20' }];
const split = A.generateBatch({ gapData: gL, missingWeeks: oneWeek, config: cfg40 });
const sc = split.cards[0], sp = split.plan[0];
assert.strictEqual(sp.entries.length, 3, 'the week is shared by three lines');
assert.strictEqual(new Set(sp.entries.map(e => e.workArea)).size, 3, 'in three different work areas');
assert.strictEqual(workEntries(sc).reduce((t, e) => t + e.minutes_worked, 0), 2400, 'the lines add up to the 40 h week');
const dc = sp.entries.find(e => e.workArea === 'Develop and Connect Control Circuits'), dcK = sp.entries.indexOf(dc);
assert.ok(dc, 'the UEEEL0005 near miss gets a line');
assert.strictEqual(dc.hours, 20, '26.4 pts short at INTERMITTENT, published formula -> 26.4 x 1.01 / (1.564 x 0.8 x 16/15 = 1.3346) = 19.98 -> 20 h (half-hour ceiling)');
assert.strictEqual(dc.supervision, 'INTERMITTENT');
assert.strictEqual(dc.crosses, true);
assert.strictEqual(sc.work_areas[dcK].minutes_worked, 1200);
assert.strictEqual(r2rnd(sp.entries.filter(e => e !== dc).reduce((t, e) => t + e.hours, 0)), 20, 'the remaining 20 h go to the other units on the same card');
assert.ok(split.progress.onceApproved.workAreaPoints['Develop and Connect Control Circuits'] >= 400, 'the split entry crosses 400 in projection');
assert.ok(!split.progress.remaining.experienceCriteria.some(c => c.unit === 'UEEEL0005'), 'UEEEL0005 experience gap closes on that card');
assert.deepStrictEqual(split.progress.onceApproved.unitsClosed.slice().sort(), ['UEEEL0005', 'UEEEL0009', 'UEEEL0010', 'UEEEL0014'], 'one card closes four units: UEEEL0005 (points) and three whose last demonstrations it carries');
const septEls = LIVE_QUAL.demonstration.flatMap(d => d.elements_not_satisfied || []);
sp.entries.forEach((e, k) => { if (e.element !== null) assert.strictEqual(entrySatisfies(sc.work_areas[k], septEls[e.gapIndex]), true, `split entry ${k} satisfies its element`); });
const focused05 = A.generateBatch({ gapData: gL, missingWeeks: oneWeek, config: { ...cfg40, focusUnits: ['UEEEL0005'] } });
assert.strictEqual(focused05.plan[0].entries[0].workArea, 'Develop and Connect Control Circuits', 'with UEEEL0005 in focus its line comes first');
const tight = A.generateBatch({ gapData: gL, missingWeeks: oneWeek, config: { ...cfg40, hoursPerWeek: 20.5 } });
assert.strictEqual(workEntries(tight.cards[0]).reduce((t, e) => t + e.minutes_worked, 0), 1230, 'a short week still adds up (no hours lost)');
assert.ok(tight.plan[0].entries.every(e => e.hours >= 1), 'and no line under one hour');
const pendingSplit = { status: 'SUBMITTED', work_areas: sc.work_areas };
const projected = A.projectPendingOccurrences([pendingSplit], gL.demonstrationGaps);
sp.entries.forEach(e => (e.credits || []).forEach(gi => assert.strictEqual(projected[gi].occurrencesMet, gL.demonstrationGaps[gi].occurrencesMet + 1, 'a pending split card projects every element its lines carry')));
assert.deepStrictEqual(split.cards, A.generateBatch({ gapData: verified(LIVE_QUAL), missingWeeks: oneWeek, config: cfg40 }).cards, 'deterministic');
ok('16. split hours: just enough to cross for the unit it finishes, the rest to the next units, on one card');

// ---- 17. Hours by day (v1.1.0): a seven-day template, calendar days off zero the day, per-week
//          edits override, and any shortfall against the template is booked as Leave/Training. ----
const satCfg = { ...cfg40, dayHours: [8, 8, 8, 8, 8, 10, 0] }; // normal week + a 10 h Saturday
const dw = A.applyCalendar([{ start: '2026-09-07', end: '2026-09-13' }, { start: '2026-04-20', end: '2026-04-26' }, { start: '2026-12-21', end: '2026-12-27' }], CAL, satCfg);
assert.deepStrictEqual(dw[0].worked, [0, 8, 8, 8, 8, 10, 0], 'RDO Monday zeroed, Saturday kept from the template');
assert.deepStrictEqual([dw[0].hours, dw[0].offHours], [42, 8]);
assert.deepStrictEqual(dw[0].offDays.map(d => d.label), ['RDO']);
assert.deepStrictEqual(dw[1].worked, [8, 8, 8, 0, 0, 0, 0], 'RDO Thu+Fri and Anzac Day Saturday are off when Saturday carries hours');
assert.deepStrictEqual([dw[1].hours, dw[1].offHours], [24, 26]);
assert.deepStrictEqual(dw[1].offDays.map(d => d.label), ['RDO', 'RDO', 'Anzac Day']);
assert.ok(!A.applyCalendar([{ start: '2026-04-20', end: '2026-04-26' }], CAL, cfg40)[0].offDays.some(d => /anzac/i.test(d.label)), 'a weekend holiday is ignored when the template has no weekend hours');
assert.strictEqual(dw[2].offWeek, true, 'shutdown week with Saturday 26 Dec also shut: nothing worked');
assert.deepStrictEqual([dw[2].hours, dw[2].offHours], [0, 50]);
// per-week edits (the Hours step): the 8+8 weekend, a sick Monday, a 10 h Saturday on a flat week
const edited = A.applyHours([
  { ...dw[0], worked: [8, 8, 8, 8, 8, 8, 8] },
  { ...dw[0], worked: [0, 8, 8, 8, 8, 0, 0] },
  { start: '2026-08-31', end: '2026-09-06', worked: [8, 8, 8, 8, 8, 10, 0] }
], satCfg);
assert.deepStrictEqual([edited[0].hours, edited[0].offHours, edited[0].offWeek], [56, 0, false], 'worked more than the template: no leave');
assert.deepStrictEqual([edited[1].hours, edited[1].offHours], [32, 18], 'RDO Monday plus the unworked Saturday both become leave');
assert.deepStrictEqual([edited[2].hours, edited[2].offHours], [50, 0]);
assert.strictEqual(A.applyHours([{ start: '2026-08-31', end: '2026-09-06', worked: [0, 0, 0, 0, 0, 0, 0] }], satCfg)[0].offWeek, true, 'nothing worked -> leave-only week');
assert.strictEqual(A.applyHours([{ start: '2026-08-31', end: '2026-09-06', worked: [8, 8, 8, 8, 8, 0, 0] }], cfg40)[0].offHours, 0, 'a normal week has no leave');
// cards follow the per-day totals: 42 h work + 8 h leave = the template's 50 h
const hb = A.generateBatch({ gapData: A.extractGapData(RAW_QUAL), missingWeeks: [dw[0], edited[0]], config: satCfg });
assert.strictEqual(hb.cards[0].work_areas.reduce((s, w) => s + w.minutes_worked, 0), 50 * 60);
assert.deepStrictEqual(hb.cards[0].work_areas.filter(w => w.work_area === LEAVE), [A.leaveEntry(8 * 60)]);
assert.strictEqual(hb.cards[1].work_areas.reduce((s, w) => s + w.minutes_worked, 0), 56 * 60);
assert.strictEqual(hb.cards[1].work_areas.filter(w => w.work_area === LEAVE).length, 0);
// no template given: behaves exactly as before (hoursPerWeek / 5 on weekdays, weekends ignored)
assert.deepStrictEqual(A.applyCalendar([{ start: '2026-10-05', end: '2026-10-11' }], CAL, cfg40)[0].worked, [0, 0, 0, 8, 8, 0, 0]);
ok('17. hours by day: template, calendar zeroes the day, per-week edits, shortfall -> leave');

// ---- 18. Pending points: the estimate of what waiting (SUBMITTED) cards add. Independent of the code under test. ----
// The measured rates, written out here from docs/eprofiling-points-system.md (62.56 pts per 2,800 min INTERMITTENT, 125.12 per 75 h MINIMAL).
const RI = 62.56 / (2800 / 60), RM = 125.12 / 75;
const RC = 0.6 * RM;                          // CONSTANT is ASSUMED (never observed): levels look evenly spaced, 0.6 / 0.8 / 1.0 of a base
const synthGap = (pts) => ({
  progress: {
    workAreaPoints: { A: pts, B: 0 }, coreAreas: ['A'], coreUnits: ['U1'],
    units: [{ unit: 'U1', complete: false, isCore: true, percent: 50 }],
    coreThresholds: [880, 2460, 4500, 6000], electiveThresholds: [60, 160, 300, 400],
    corePoints: 500, electivePoints: 20, coreUnitsTotal: 1, coreUnitsComplete: 0
  },
  experienceGaps: [{ unit: 'U1', isCore: true, minimumWorkAreas: 1, options: [{ workArea: 'A', points: pts, pointsRequired: 100, shortfall: 100 - pts }] }],
  demonstrationGaps: []
});
const wa = (area, minutes, level = 'INTERMITTENT', acts = [{ activity: 'Hazard / risk assessment' }]) => ({ work_area: area, minutes_worked: minutes, supervision_level: level, equipment_ranges: [], activities: acts });
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);
const edgeCards = [
  { status: 'SUBMITTED', work_areas: [wa('A', 480)] },                                   // 8 h INTERMITTENT core
  { status: 'SUBMITTED', work_areas: [wa('A', 60), wa('B', 120)] },                      // each entry credited on its own: A 1 h, B 2 h
  { status: 'SUBMITTED', work_areas: [wa('A; B', 600)] },                                // ';' entry earns nothing
  { status: 'SUBMITTED', work_areas: [wa('A', 100), wa('A; B', 100)] },                  // ';' anywhere: whole card assumed to earn nothing
  { status: 'SUBMITTED', work_areas: [wa(LEAVE, 300)] },                                 // leave earns no area points
  { status: 'SUBMITTED', work_areas: [wa('Zed', 300)] }                                  // not one of the qualification's areas
];
const gapBefore = JSON.stringify(synthGap(90)), cardsBefore = JSON.stringify(edgeCards);
const pp = A.projectPendingPoints(edgeCards, synthGap(90));
near(pp.byArea.A, 9 * RI * HZ, 'area A: 8 h + 1 h at the INTERMITTENT rate x the activity value'); near(pp.byArea.B, 2 * RI * HZ, 'area B');
near(pp.corePoints, 9 * RI * HZ, 'core pool'); near(pp.electivePoints, 2 * RI * HZ, 'elective pool');
assert.deepStrictEqual([pp.cards, pp.skipped, Object.keys(pp.byArea).sort()], [2, 2, ['A', 'B']], 'counted / skipped / areas');
assert.strictEqual(JSON.stringify(synthGap(90)), gapBefore); assert.strictEqual(JSON.stringify(edgeCards), cardsBefore, 'inputs never mutated');
assert.deepStrictEqual(A.projectPendingPoints([], synthGap(90)), { byArea: {}, corePoints: 0, electivePoints: 0, cards: 0, skipped: 0, unmeasuredHours: {} });
assert.deepStrictEqual(A.projectPendingPoints(undefined, synthGap(90)).byArea, {});
// malformed input never throws or poisons the totals
const odd = A.projectPendingPoints([null, { work_areas: [null, wa('A', '60'), wa('A', -60), wa('A', NaN), wa('A', undefined), wa('A', 30), wa('A', 30)] }, { status: 'SUBMITTED' }], synthGap(90));
near(odd.byArea.A, 2 * RI * HZ, 'string "60" counts, negative/NaN/missing minutes do not, duplicate same-area entries add up (60 + 30 + 30 min)');
assert.deepStrictEqual([odd.cards, odd.skipped], [1, 0]);
// the real September account: sum the 17 waiting cards straight from the raw payload
const rawAreas = new Set(LIVE_QUAL.benchmark_progress.work_areas.map(w => w.work_area));
const rawCore = new Set(LIVE_QUAL.benchmark_progress.work_areas.filter(w => w.core_work_area).map(w => w.work_area));
let rawCoreSum = 0, rawElecSum = 0;
LIVE_CARDS.filter(c => c.status === 'SUBMITTED' && !(c.work_areas || []).some(w => String(w.work_area).includes(';'))).forEach(c =>
  c.work_areas.forEach(w => { if (rawAreas.has(w.work_area)) { const p = pubPts(w); if (rawCore.has(w.work_area)) rawCoreSum += p; else rawElecSum += p; } }));
const livePend = A.projectPendingPoints(LIVE_CARDS.filter(c => c.status === 'SUBMITTED'), A.extractGapData(LIVE_QUAL));
assert.ok(rawCoreSum > 0, 'fixture has waiting core work (non-vacuous)');
near(livePend.corePoints, rawCoreSum, 'September core pool vs raw'); near(livePend.electivePoints, rawElecSum, 'September elective pool vs raw');
// per level, the activity rule, and the unmeasured levels
const lv = A.projectPendingPoints([{ work_areas: [wa('A', 60, 'MINIMAL'), wa('A', 60, 'INTERMITTENT'), wa('A', 120, 'CONSTANT'), wa('B', 60, 'NIL'), wa('A', 600, 'MINIMAL', []), wa('A', 600, 'MINIMAL', [{ activity: 'Leave/Training' }])] }], synthGap(90));
near(lv.byArea.A, (RM + RI + 2 * RC) * HZ, 'A: MINIMAL 1 h + INTERMITTENT 1 h + CONSTANT 2 h at the assumed rate; an entry with no activity, or only Leave/Training, earns 0');
near(lv.byArea.B, RM * HZ, 'NIL is counted at the MINIMAL rate as a lower bound');
assert.deepStrictEqual(lv.unmeasuredHours, { CONSTANT: 2, NIL: 1 }, 'hours at levels never measured are reported, not hidden');
assert.ok(!('MINIMAL' in lv.unmeasuredHours) && !('INTERMITTENT' in lv.unmeasuredHours), 'measured levels are not flagged');
assert.deepStrictEqual([A.isMeasuredLevel('MINIMAL'), A.isMeasuredLevel('Intermittent'), A.isMeasuredLevel('CONSTANT'), A.isMeasuredLevel('NIL')], [true, true, false, false], 'only MINIMAL and INTERMITTENT are measured');
near(A.pointsPerHour('INTERMITTENT'), RI, 'rate table INTERMITTENT'); near(A.pointsPerHour('MINIMAL'), RM, 'rate table MINIMAL');
near(A.pointsPerHour('CONSTANT'), RC, 'CONSTANT assumed rate (0.6 x MINIMAL, about 1.0010)'); near(A.pointsPerHour('NIL'), RM, 'NIL assumed at the MINIMAL rate'); assert.ok(RC > 0 && RC < RI && RI < RM, 'rates rise with independence');
ok('18. pending points: per entry at its own support level, no-activity and Leave/Training entries earn 0, ; cards skipped, CONSTANT/NIL at an assumed rate and flagged, inputs untouched, September matches independent raw sums');

// ---- 19. Planner with pending points: a gap a waiting card will fill gets no week; approved stays approved ----
const oneWk = [{ start: '2026-11-02', end: '2026-11-08' }];
const base = A.generateBatch({ gapData: synthGap(90), missingWeeks: oneWk, config: cfg40 });
assert.strictEqual(base.cards.length, 1, 'no pending: the week goes to area A');
assert.deepStrictEqual(base.progress.onceApproved.unitsClosed, ['U1']);
assert.deepStrictEqual(base.progress.pending, { cards: 0, skipped: 0, corePoints: 0, electivePoints: 0, unitsClosed: [], unmeasuredHours: {} }, 'no pendingPoints -> empty pending block');
const withPend = (cards) => A.generateBatch({ gapData: { ...synthGap(90), pendingPoints: A.projectPendingPoints(cards, synthGap(90)) }, missingWeeks: oneWk, config: cfg40 });
const filled = withPend([{ status: 'SUBMITTED', work_areas: [wa('A', 480)] }]);   // 90 + 8 h x 1.3406 = 100.7 >= 100
assert.strictEqual(targeted(filled), 0, 'waiting card already crosses the mark: no week spent on it');
assert.ok(filled.cards.length === 1 && filled.plan[0].ordinary, 'the week still gets a card: ordinary work, nothing targeted (29/10/2026)');
assert.deepStrictEqual(filled.progress.pending.unitsClosed, ['U1'], 'unit credited to the waiting card');
assert.deepStrictEqual(filled.progress.onceApproved.unitsClosed, [], 'not double-credited to this batch');
assert.deepStrictEqual(filled.progress.remaining.units, []);
assert.strictEqual(filled.progress.approvedNow.corePoints, 500, 'approved-now stays eProfiling\'s figure');
near(filled.progress.onceApproved.corePoints, 500 + 8 * RI * HZ + workEntries(filled.cards[0]).reduce((t, e) => t + oraclePts(e), 0), 'approved + waiting card + the ordinary card, at the oracle\'s rates');
const short = withPend([{ status: 'SUBMITTED', work_areas: [wa('A', 60)] }]);       // 91.3: still short
assert.strictEqual(short.cards.length, 1, 'waiting card is not enough: still needs a card');
assert.deepStrictEqual([short.progress.pending.unitsClosed, short.progress.onceApproved.unitsClosed], [[], ['U1']]);
const semiPend = withPend([{ status: 'SUBMITTED', work_areas: [wa('A; B', 900)] }]);    // earns nothing in eProfiling
assert.deepStrictEqual(semiPend.cards, base.cards, 'a ; card changes nothing');
assert.strictEqual(semiPend.progress.pending.skipped, 1);
const vac = synthGap(90); vac.progress.units.push({ unit: 'U2', complete: false, isCore: true, percent: 0 });
assert.deepStrictEqual(A.generateBatch({ gapData: { ...vac, pendingPoints: A.projectPendingPoints([], vac) }, missingWeeks: oneWk, config: cfg40 }).progress.pending.unitsClosed, [], 'a unit with no modelled gap is never credited to waiting cards');
const partial = A.generateBatch({ gapData: { ...synthGap(90), pendingPoints: { byArea: { A: 20 }, cards: 1 } }, missingWeeks: oneWk, config: cfg40 });
assert.ok(Number.isFinite(partial.progress.onceApproved.corePoints) && partial.progress.pending.skipped === 0, 'a partial pendingPoints shape never produces NaN/undefined');
const elecPend = withPend([{ status: 'SUBMITTED', work_areas: [wa('B', 120)] }]);          // B is an elective area: 2 h INTERMITTENT
near(elecPend.progress.onceApproved.electivePoints, 20 + 2 * RI * HZ + 0, 'elective pool: approved + waiting card');
near(elecPend.progress.pending.electivePoints, 2 * RI * HZ, 'pending elective estimate');
const vacBatch = A.generateBatch({ gapData: vac, missingWeeks: oneWk, config: cfg40 });
assert.ok(!vacBatch.progress.onceApproved.unitsClosed.includes('U2'), 'a unit with no modelled gap is never "finished by this batch"');
assert.ok(vacBatch.progress.remaining.units.includes('U2'), 'and it stays on the units-to-go list');
ok('19. planner counts waiting cards: skips what they fill, no double credit, approved figure untouched');

// ---- 20. September account end to end: waiting cards help, never hurt, and the planner still finishes ----
const gdS = A.extractGapData(LIVE_QUAL);
const gdP = { ...gdS, pendingPoints: livePend };
const coreS = new Set(gdS.progress.coreUnits);
const rNo = A.generateBatch({ gapData: gdS, missingWeeks: manyWeeks(120), config: cfg40 });
const rYes = A.generateBatch({ gapData: gdP, missingWeeks: manyWeeks(120), config: cfg40 });
assert.deepStrictEqual(rYes.progress.remaining.units.filter(u => coreS.has(u)), [], 'with waiting cards every core unit still closes');
assert.ok(targeted(rYes) <= targeted(rNo), `waiting cards never cost weeks (${targeted(rYes)} <= ${targeted(rNo)} targeted cards)`);
assert.deepStrictEqual(rYes.progress.approvedNow, rNo.progress.approvedNow, 'approved-now identical with and without');
const incompleteNow = new Set(gdS.progress.units.filter(u => !u.complete).map(u => u.unit));
rYes.progress.pending.unitsClosed.forEach(u => assert.ok(incompleteNow.has(u), 'pending closes only units not already done'));
assert.deepStrictEqual(rYes.progress.pending.unitsClosed.filter(u => rYes.progress.onceApproved.unitsClosed.includes(u)), [], 'no unit credited twice');
assert.ok(rYes.progress.onceApproved.corePoints >= rYes.progress.approvedNow.corePoints + livePend.corePoints - 1e-6, 'projection includes the waiting points');
const few = (g) => A.generateBatch({ gapData: g, missingWeeks: manyWeeks(6), config: cfg40 }).progress.remaining.units.filter(u => coreS.has(u)).length;
assert.ok(few(gdP) <= few(gdS), `with only 6 weeks, units left with waiting cards (${few(gdP)}) <= without (${few(gdS)})`);
console.log(`      September: ${targeted(rNo)} cards without waiting cards, ${targeted(rYes)} with (${livePend.cards} waiting cards ~ +${Math.round(livePend.corePoints)} core pts, finish ${rYes.progress.pending.unitsClosed.length} units)`);
ok('20. September end to end: waiting cards never cost weeks, nothing double-counted, still reaches 100% (this fixture\'s waiting cards are mostly leave, so the effect is small)');

// ---- 21. The submit-then-rescan case (a user sends a batch, it waits for the supervisor, they scan again) ----
//          The first 30 cards the planner wrote become the waiting cards; the same account is planned again.
const allWeeks = manyWeeks(120);
const sent = rNo.cards.slice(0, 30).map(c => ({ ...c, status: 'SUBMITTED' }));
const restWeeks = allWeeks.slice(30);
const gdWait = { ...gdS, demonstrationGaps: A.projectPendingOccurrences(sent, gdS.demonstrationGaps) };   // what v1.1.1 did
const oldWay = A.generateBatch({ gapData: gdWait, missingWeeks: restWeeks, config: cfg40 });
const newWay = A.generateBatch({ gapData: { ...gdWait, pendingPoints: A.projectPendingPoints(sent, gdS) }, missingWeeks: restWeeks, config: cfg40 });
assert.deepStrictEqual(newWay.progress.remaining.units.filter(u => coreS.has(u)), [], 'every core unit closes');
assert.ok(targeted(newWay) <= targeted(oldWay), `counting waiting points never plans more cards (${targeted(newWay)} <= ${targeted(oldWay)}); the strict saving is proven on a hand-built case in check 19`);
assert.ok(newWay.progress.pending.cards > 0 && newWay.progress.pending.corePoints > 0, 'waiting cards were counted');
assert.deepStrictEqual(newWay.progress.approvedNow, oldWay.progress.approvedNow, 'approved-now identical');
console.log(`      ${sent.length} waiting cards (+${Math.round(newWay.progress.pending.corePoints)} est. core pts, finish ${newWay.progress.pending.unitsClosed.length} units): ${targeted(oldWay)} more cards the old way, ${targeted(newWay)} now`);
ok('21. submit-then-rescan: waiting cards\' points are planned around instead of re-targeted');

// ---- 22. Sizing at each support level: the hours a points card needs depend on the rate of ITS level ----
const need20 = () => ({ ...synthGap(80) });                                                          // area A needs 20 more points
const sizeAt = (floor) => A.generateBatch({ gapData: need20(), missingWeeks: oneWk, config: { ...cfg40, supportFloor: floor } });
const atI = sizeAt('Intermittent'), atM = sizeAt('Minimal'), atN = sizeAt('Nil'), atC = sizeAt('Constant');
assert.strictEqual(atI.plan[0].entries[0].targetHours, 16.5, '20 pts x 1.10 / 1.3406 = 16.4 -> 16.5 h at INTERMITTENT');
assert.strictEqual(atI.plan[0].entries[0].hours, 40, 'the other 23.5 h are not lost: with no other core area they join the line (29/10/2026)');
assert.strictEqual(atM.plan[0].entries[0].targetHours, 13.5, '20 pts x 1.10 / 1.6683 = 13.2 -> 13.5 h at MINIMAL (a higher rate needs fewer hours)');
assert.strictEqual(atN.plan[0].entries[0].targetHours, 13.5, 'NIL uses the MINIMAL rate as a lower bound');
[atI, atM, atN].forEach(r => assert.ok(r.plan[0].entries[0].est >= 20 && r.plan[0].entries[0].crosses, 'the sized entry really crosses the mark at its own rate'));
assert.strictEqual(atC.plan[0].entries[0].targetHours, 22, '20 pts x 1.10 / 1.0010 (assumed CONSTANT) = 21.9 -> 22 h');
assert.ok(atC.plan[0].entries[0].est >= 20, 'and it crosses at the assumed rate');
assert.strictEqual(A.hoursToCross(26.4, RI), 22); assert.strictEqual(A.hoursToCross(26.4, RM), 17.5); assert.strictEqual(A.hoursToCross(0.1, RI), 1, 'never under one hour');
assert.strictEqual(A.hoursToCross(26.4), A.hoursToCross(26.4, RI), 'default rate is INTERMITTENT');
// the planner's level is the level the card is WRITTEN at, entry by entry, and an element's minimum support raises it above the floor
{
  const g = A.extractGapData(LIVE_QUAL), r = A.generateBatch({ gapData: g, missingWeeks: manyWeeks(60), config: { ...cfg40, supportFloor: 'Intermittent' } });
  let raised = 0;
  r.plan.forEach((pl, i) => {
    if (pl.leave) return;
    const written = r.cards[i].work_areas.filter(w => w.work_area !== LEAVE);
    assert.strictEqual(pl.entries.length, written.length, 'one plan entry per written work entry');
    pl.entries.forEach((e, j) => { assert.strictEqual(e.supervision, written[j].supervision_level, `${e.workArea}: planned level equals the written level`); if (e.supervision === 'MINIMAL') raised++; });
  });
  assert.strictEqual(raised, 0, 'every September element needs only CONSTANT, so an INTERMITTENT floor decides the level');
}
// an element that demands more independence than the floor raises the card, and the estimate follows the raised level
{
  const gd = synthGap(0); gd.experienceGaps = [];
  gd.demonstrationGaps = [{ gapIndex: 0, unit: 'U1', element: 'E1', workArea: 'A', minimumSupport: 'MINIMAL', minimumOccurrences: 1, occurrencesMet: 0, roleSpecifics: ['Any'], equipmentCriteria: null }];
  const r = A.generateBatch({ gapData: gd, missingWeeks: oneWk, config: { ...cfg40, supportFloor: 'Intermittent' } });
  const e = r.plan[0].entries[0];
  assert.deepStrictEqual([e.supervision, r.cards[0].work_areas[0].supervision_level], ['MINIMAL', 'MINIMAL'], 'a MINIMAL element raises an INTERMITTENT floor, in the plan and on the card');
  near(e.est, e.hours * RM * oracleFactor(STD12), 'and the points estimate uses the raised level and the activities written');
  const r2 = A.generateBatch({ gapData: gd, missingWeeks: oneWk, config: { ...cfg40, supportFloor: 'Minimal' } });
  assert.strictEqual(r2.cards[0].work_areas[0].supervision_level, 'MINIMAL');
}
// after the first entry the free hours shrink, so the second entry is re-scored on what is left (23.5 h cannot cross a 40-point need)
{
  const g2 = synthGap(80); g2.progress.workAreaPoints = { A: 80, B: 0, C: 0 }; g2.progress.coreAreas = ['A', 'B']; g2.progress.coreUnits = ['U1', 'U2'];
  g2.progress.units = [{ unit: 'U1', complete: false, isCore: true, percent: 0 }, { unit: 'U2', complete: false, isCore: true, percent: 0 }];
  g2.experienceGaps = [{ unit: 'U1', isCore: true, minimumWorkAreas: 1, options: [{ workArea: 'A', points: 80, pointsRequired: 100, shortfall: 20 }] },
                       { unit: 'U2', isCore: true, minimumWorkAreas: 1, options: [{ workArea: 'B', points: 0, pointsRequired: 40, shortfall: 40 }] }];
  const r = A.generateBatch({ gapData: g2, missingWeeks: oneWk, config: cfg40 });
  const [e1, e2] = r.plan[0].entries;
  assert.deepStrictEqual([e1.workArea, e1.hours, e1.crosses], ['A', 16.5, true]);
  assert.deepStrictEqual([e2.workArea, e2.hours, e2.crosses], ['B', 23.5, false], 'B gets the remaining 23.5 h and does not cross 40 points (31.5 est)');
  assert.deepStrictEqual(r.plan[0].criteriaCrossedUnits, ['U1'], 'only U1 is claimed as crossed: the second entry was scored on 23.5 h, not the whole week');
  // the one-hour reserve: 17 h, 16.5 h would cross but leave 0.5 h, so the entry takes the whole week
  const r17 = A.generateBatch({ gapData: need20(), missingWeeks: oneWk, config: { ...cfg40, hoursPerWeek: 17 } });
  assert.strictEqual(r17.plan[0].entries[0].hours, 17, 'a split that would leave under one hour does not happen');
  const r18 = A.generateBatch({ gapData: need20(), missingWeeks: oneWk, config: { ...cfg40, hoursPerWeek: 17.5 } });
  assert.strictEqual(r18.plan[0].entries[0].targetHours, 16.5, 'with exactly one hour to spare the entry is sized to cross');
  assert.strictEqual(r18.plan[0].entries[0].hours, 17.5, 'and the spare hour is kept on the card, not lost (29/10/2026: it was dropped before)');
}
ok('22. sizing by level: INTERMITTENT 16.5 h, MINIMAL 13.5 h, NIL and CONSTANT at assumed rates, level = written level, re-scored after each entry, one-hour reserve');

// ---- 23. forecastFinish: more weekly cards after the batch, the date they end, and the Monday alignment ----
const fcfg = { ...cfg40 };                                                                           // 40 h INTERMITTENT = 53.6 points a week
const f1 = A.forecastFinish({ gapData: synthGap(0), missingWeeks: [{ start: '2026-11-02', end: '2026-11-08' }], config: fcfg, from: '2026-11-03' });
assert.deepStrictEqual([f1.weeksAfterBatch, f1.finishDate, f1.finishes, f1.coreLeftAfterBatch, f1.coreLeftAfterForecast], [1, '2026-11-15', true, 1, 0],
  '100 pts needed: the missing week gives 53.6, one more week (9-15 Nov, the Monday after the last missing week) finishes it');
const f1b = A.forecastFinish({ gapData: synthGap(0), missingWeeks: [{ start: '2026-11-02', end: '2026-11-08' }], config: fcfg, from: '2026-10-20' });
assert.deepStrictEqual([f1b.weeksAfterBatch, f1b.finishDate], [1, '2026-11-15'], 'a `from` earlier than the last missing week never overlaps the real weeks');
const f1c = A.forecastFinish({ gapData: synthGap(0), missingWeeks: [], config: fcfg, from: '2026-11-09' });       // a Monday: this week is not planned
assert.strictEqual(f1c.finishDate, '2026-11-29', 'from a Monday, future weeks start the Monday AFTER it (16 Nov); two are needed');
const f2 = A.forecastFinish({ gapData: synthGap(0), missingWeeks: [], config: fcfg, from: '2026-11-04' });             // a Wednesday
assert.deepStrictEqual([f2.weeksAfterBatch, f2.finishDate], [2, '2026-11-22'], 'no missing weeks: future weeks start on the Monday after "from" (9 Nov), two are needed');
assert.strictEqual(A.forecastFinish({ gapData: synthGap(0), missingWeeks: [], config: fcfg }), null, 'nothing to anchor the dates: null');
const fcap = A.forecastFinish({ gapData: synthGap(0), missingWeeks: [], config: fcfg, from: '2026-11-04', maxWeeks: 1 });
assert.deepStrictEqual([fcap.finishes, fcap.coreLeftAfterForecast], [false, 1], 'too few future weeks: it says it does not finish rather than inventing a date');
const done = synthGap(500); const fdone = A.forecastFinish({ gapData: done, missingWeeks: [{ start: '2026-11-02', end: '2026-11-08' }], config: fcfg, from: '2026-11-03' });
assert.deepStrictEqual([fdone.weeksAfterBatch, fdone.finishes, fdone.coreLeftAfterBatch], [0, true, 0], 'already past the mark: no weeks needed');
const gBefore = JSON.stringify(synthGap(0)); const gIn = synthGap(0); A.forecastFinish({ gapData: gIn, missingWeeks: oneWk, config: fcfg, from: '2026-11-03' });
assert.strictEqual(JSON.stringify(gIn), gBefore, 'forecastFinish never mutates its input');
const fS = A.forecastFinish({ gapData: gdS, missingWeeks: manyWeeks(2), config: cfg40, from: '2026-10-27' });
assert.ok(fS.finishes && fS.coreLeftAfterForecast === 0 && fS.weeksAfterBatch > 0 && fS.coreLeftAfterBatch > 0, `September account: ${fS.weeksAfterBatch} more weekly cards after a 2-week batch, finishing ${fS.finishDate}`);
console.log(`      September: ${fS.coreLeftAfterBatch} core units left after a 2-week batch; ${fS.weeksAfterBatch} more weekly cards, finishing ${fS.finishDate}`);
ok('23. forecast: extra weeks after the batch, Monday-aligned dates, does not invent a finish, pure');

// ---- 24. RULE (CLAUDE.md "Plan from the whole profile"): the planner always plans from approved + waiting cards.
//          An independent replay walks every planned entry and fails if it targets a gap that approved cards, waiting
//          cards or an EARLIER new card already cover (a "double up"). ----
// Points come from the independent oracle (pubPts on the waiting cards and on the new cards AS WRITTEN), never from the code under
// test, so a wrong waiting-card estimate fails here too, not only a planner that ignores it (review 28/10/2026, MINOR 4). The fixtures
// are verified UEE30820 accounts, so pubPts is eProfiling's own arithmetic. 1e-6 absorbs float noise only.
// Demonstrations are counted by the independent oracle too (29/10/2026): a waiting or new card takes EVERY element any of its lines
// satisfies (one occurrence per card; a card with a ';' line anywhere takes nothing, the documented conservative rule), so a planner
// that books a line against only the element it was aimed at, and later re-targets one it already met by the way, fails here.
// Ordinary lines (weeks or hours with nothing left to target) aim at nothing, so they cannot double up; their points still count.
const rawElsOf = (q) => (q.demonstration || []).flatMap(d => d.elements_not_satisfied || []);
// v1.6.1: `oc` (oracleCat below) replays with eProfiling's name rules: areas without case, "Any" areas, joined names, the card form's
// activity names. Without it the replay is exactly the v1.6.0 one.
function replayNoDoubleUps(g, waitingCards, result, label, rawEls, oc) {
  assert.ok(Array.isArray(rawEls) && rawEls.length === g.demonstrationGaps.length, `${label}: replay needs the raw elements`);
  const sat = oc ? (w, el) => entrySatisfiesCat(w, el, oc) : entrySatisfies;
  const pts = { ...g.progress.workAreaPoints };
  const inQual = (a) => Object.prototype.hasOwnProperty.call(g.progress.workAreaPoints, a);
  const semi = (c) => c.work_areas.some(w => String(w.work_area || '').includes(';'));
  waitingCards.forEach(c => { if (semi(c)) return;   // a ';' card earns nothing
    c.work_areas.forEach(w => { if (inQual(w.work_area)) pts[w.work_area] += pubPts(w); }); });
  const occ = g.demonstrationGaps.map(x => x.occurrencesMet);
  // a ';' card takes nothing, except (v1.6.1, with the name rules) for an "Any" element, which eProfiling credits with one
  const takeCard = (c) => rawEls.forEach((el, gi) => { if ((!semi(c) || (oc && isAnyEl(el))) && c.work_areas.some(w => sat(w, el))) occ[gi]++; });
  waitingCards.forEach(takeCard);
  const met = (c) => c.options.filter(o => (pts[o.workArea] || 0) >= o.pointsRequired - 1e-6).length >= c.minimumWorkAreas;
  result.plan.forEach((pl, i) => { if (pl.leave) return; const written = workEntries(result.cards[i]);
    const aimed = pl.entries.filter(e => e.gapIndex !== null && e.gapIndex !== undefined).map(e => e.gapIndex);
    assert.strictEqual(new Set(aimed).size, aimed.length, `${label}: week ${pl.week.start} aims two lines at one element`);
    pl.entries.forEach((e, j) => {
      if (e.ordinary) { assert.ok(e.element === null && e.unit === null, `${label}: an ordinary line aims at nothing`); }
      else if (e.element === null || e.element === undefined) {
        assert.ok(g.experienceGaps.some(c => !met(c) && c.options.some(o => o.workArea === e.workArea && (pts[e.workArea] || 0) < o.pointsRequired - 1e-6)),
          `${label}: week ${pl.week.start} spends hours on ${e.workArea} points that no unmet criterion still needs (a double up)`);
      } else {
        const gap = g.demonstrationGaps[e.gapIndex];
        assert.ok(occ[e.gapIndex] < gap.minimumOccurrences,
          `${label}: week ${pl.week.start} repeats element "${e.element}" that approved/waiting/earlier cards already satisfy (a double up)`);
      }
      assert.strictEqual(written[j].work_area, e.workArea, `${label}: entry ${j} of week ${pl.week.start} is written as planned`);
      pts[e.workArea] = (pts[e.workArea] || 0) + pubPts(written[j]);
    });
    takeCard(result.cards[i]);
  });
  // and the plan delivers what it claims at the oracle's points: the criteria it leaves open are exactly the ones still unmet
  assert.strictEqual(g.experienceGaps.filter(c => !met(c)).length, result.progress.remaining.experienceCriteria.length,
    `${label}: the planner's open point criteria equal the oracle's (a waiting or new estimate that is off shows here)`);
  // and its open elements are exactly the ones the oracle still finds short
  assert.strictEqual(g.demonstrationGaps.filter((x, gi) => occ[gi] < x.minimumOccurrences).length, result.progress.remaining.demonstrationElements.length,
    `${label}: the planner's open elements equal the oracle's`);
}
[['Sept', LIVE_QUAL], ['July', RAW_QUAL]].forEach(([label, q]) => {
  const g = verified(q), wks = manyWeeks(150);
  const scratch = A.generateBatch({ gapData: g, missingWeeks: wks, config: cfg40 });
  const N = targeted(scratch);
  let prevNew = Infinity;
  [...new Set([0, 5, 10, 20, 30, 40, N - 1, N])].filter(k => k >= 0).sort((x, y) => x - y).forEach(k => {
    const waiting = scratch.cards.slice(0, k).map(c => ({ ...c, status: 'SUBMITTED' }));
    const g2 = { ...g, demonstrationGaps: A.projectPendingOccurrences(waiting, g.demonstrationGaps), pendingPoints: A.projectPendingPoints(waiting, g) };
    const r = A.generateBatch({ gapData: g2, missingWeeks: wks.slice(k), config: cfg40 });
    replayNoDoubleUps(g, waiting, r, `${label}, ${k} waiting`, rawElsOf(q));
    const kT = scratch.plan.slice(0, k).filter(p => !p.leave && !p.ordinary).length;   // waiting cards that targeted something
    assert.ok(targeted(r) <= prevNew, `${label}: new cards never rise as more cards wait (${k} waiting -> ${targeted(r)} new)`);
    assert.ok(kT + targeted(r) <= N + 1, `${label}: waiting + new (${kT + targeted(r)}) never exceeds planning from scratch (${N})`);
    assert.strictEqual(r.cards.length, wks.length - k, `${label}, ${k} waiting: every week still gets a card`);
    const core = new Set(g.progress.coreUnits);
    assert.deepStrictEqual(r.progress.remaining.units.filter(u => core.has(u)), [], `${label}, ${k} waiting: still reaches 100 %`);
    prevNew = targeted(r);
  });
});
// the replay is not vacuous: a plan made while IGNORING the waiting cards (the old behaviour) is caught as double ups
{
  const g = verified(LIVE_QUAL), wks = manyWeeks(150);
  const scratch = A.generateBatch({ gapData: g, missingWeeks: wks, config: cfg40 });
  const waiting = scratch.cards.slice(0, 30).map(c => ({ ...c, status: 'SUBMITTED' }));
  const blind = A.generateBatch({ gapData: g, missingWeeks: wks.slice(30), config: cfg40 });
  assert.throws(() => replayNoDoubleUps(g, waiting, blind, 'blind', rawElsOf(LIVE_QUAL)), /double up/, 'ignoring waiting cards produces double ups, and the replay sees them');
}
// and the contract the content script must keep: the planner's input always carries the waiting cards
// waiting cards that are not all planner-made INTERMITTENT: mixed levels (incl. CONSTANT) and a ';' card among them
{
  const g = verified(LIVE_QUAL), wks = manyWeeks(150);
  const scratch = A.generateBatch({ gapData: g, missingWeeks: wks, config: cfg40 });
  const lv = ['MINIMAL', 'CONSTANT', 'INTERMITTENT'];
  const waiting = scratch.cards.slice(0, 30).map((c, i) => ({ ...c, status: 'SUBMITTED', work_areas: c.work_areas.map(e => ({ ...e, supervision_level: lv[i % 3] })) }));
  waiting.push({ status: 'SUBMITTED', work_areas: [{ work_area: 'A; B', minutes_worked: 600, supervision_level: 'MINIMAL', activities: [{ activity: 'Hazard / risk assessment' }] }] });
  const g2 = { ...g, demonstrationGaps: A.projectPendingOccurrences(waiting, g.demonstrationGaps), pendingPoints: A.projectPendingPoints(waiting, g) };
  const r = A.generateBatch({ gapData: g2, missingWeeks: wks.slice(30), config: cfg40 });
  replayNoDoubleUps(g, waiting, r, 'mixed levels', rawElsOf(LIVE_QUAL));
  assert.strictEqual(g2.pendingPoints.skipped, 1, 'the ; card is skipped, not counted');
}
ok('24. RULE: planning always starts from approved + waiting cards: no planned entry repeats a gap they cover, new cards never rise as more wait');

// ---- 25. The points models (independent copies above). PUBLISHED, for UEE30820 / UEE33020: hours x 1.564 x support scaling x the
//          mean scaling of the distinct listed activities, reproducing eProfiling's own per-area points exactly. MEASURED, for every
//          other qualification: hours x level rate x the share of listed activities that are real work (no fitted parameters). ----
// which qualifications take the published formula: only the two whose specification carries the table
assert.deepStrictEqual([A.extractGapData(LIVE_QUAL).pointsModel, A.extractGapData(RAW_QUAL).pointsModel], ['published', 'published'], 'the fixtures (UEE30820 - Non Simulated) use the published formula');
['UEE30820', 'UEE30820 - Non Simulated', 'uee33020', ' UEE33020 - Non Simulated'].forEach(c => assert.strictEqual(A.pointsModelFor(c), 'published', c));
['UEE32220', 'UEE30811', 'UEE308201', 'UEE30820A', 'XUEE30820', 'MEM30219', 'AUR30620', '', null, undefined].forEach(c => assert.strictEqual(A.pointsModelFor(c), 'measured', `${c}: not a published table, keeps the measured rates`));
// (a) the exact rates. A standard entry (the 12 activities Smart Batch writes, mean scaling 16/15)
const stdRate = (lv, m) => A.pointsPerHour(lv, m) * A.activityFactorOf(STD12, m);
near(A.activityFactorOf(STD12, 'published'), 16 / 15, 'the standard 12: four at 1.2, eight at 1.0');
near(stdRate('MINIMAL', 'published'), 1.564 * 16 / 15, 'MINIMAL'); assert.strictEqual(stdRate('MINIMAL', 'published').toFixed(6), '1.668267');
near(stdRate('MINIMAL', 'published'), RM, 'equals the MINIMAL rate measured on the account (F3), to the last digit');
near(stdRate('CONSTANT', 'published'), 1.564 * 0.6 * 16 / 15, 'CONSTANT'); assert.strictEqual(stdRate('CONSTANT', 'published').toFixed(3), '1.001', 'CONSTANT 1.001 an hour: the old guess, now published');
near(stdRate('INTERMITTENT', 'published'), 1.564 * 0.8 * 16 / 15, 'INTERMITTENT standard entry'); assert.strictEqual(stdRate('INTERMITTENT', 'published').toFixed(6), '1.334613');
// the measured INTERMITTENT 1.340571 was measured on the account's usual INTERMITTENT entry (14 activities: the 12 + Dogging / rigging + Update drawings, mean 15/14)
const ACT14 = STD12.concat(['Dogging / rigging', 'Update drawings / documentation']);
near(A.pointsPerHour('INTERMITTENT', 'published') * A.activityFactorOf(ACT14, 'published'), RI, '1.564 x 0.8 x 15/14 is the measured INTERMITTENT rate exactly');
assert.strictEqual((A.pointsPerHour('INTERMITTENT', 'published') * A.activityFactorOf(ACT14, 'published')).toFixed(6), '1.340571');
// (b) entries listing other activities get the exact mean: the 2020 card's 8- and 7-activity entries
{
  const old = LIVE_CARDS.find(c => String(c.start_time).startsWith('2020-01-27'));
  const sets = {}; old.work_areas.forEach(e => { const n = new Set(e.activities.map(a => a.activity)).size; if (n) sets[n] = e.activities.map(a => a.activity); });
  assert.deepStrictEqual(Object.keys(sets).sort(), ['7', '8'], 'the 2020 card lists 7 or 8 activities (one entry none)');
  near(A.activityFactorOf(sets[8], 'published') / A.activityFactorOf(STD12, 'published'), 249 / 256, '8 activities (8.3 / 8) earn 249/256 of the standard rate');
  near(A.activityFactorOf(sets[7], 'published') / A.activityFactorOf(STD12, 'published'), 219 / 224, '7 activities (7.3 / 7) earn 219/224 of the standard rate');
  near(A.activityFactorOf(sets[8], 'published'), pubFactor(sets[8]), 'and the code agrees with the oracle');
}
near(A.activityFactorOf(STD12.concat(['Leave/Training']), 'published'), 12.8 / 13, 'Leave/Training counts in the mean at 0 (dilution)');
assert.strictEqual(A.activityFactorOf(['Leave/Training'], 'published'), 0); assert.strictEqual(A.activityFactorOf([], 'published'), 0, 'no activity, or only Leave-type, earns nothing');
near(A.activityFactorOf(['Dogging'], 'published'), 1.1, 'the spec\'s "Dogging"'); near(A.activityFactorOf(['Dogging / rigging'], 'published'), 1.1, 'the card form\'s "Dogging / rigging"');
near(A.activityFactorOf(['Hazard / risk assessment', 'Hazard / risk assessment', 'Notify supervisor'], 'published'), 1.1, 'duplicates collapse');
near(A.activityFactorOf(['Brand new activity'], 'published'), 1, 'a real activity not in the table counts at 1.0');
assert.deepStrictEqual([A.isMeasuredLevel('CONSTANT', 'published'), A.isMeasuredLevel('INTERMITTENT', 'published'), A.isMeasuredLevel('MINIMAL', 'published'), A.isMeasuredLevel('NIL', 'published')], [true, true, true, false], 'published: CONSTANT is known, NIL (not in the table) is still flagged');
// NIL (the web app does not offer it) on the formula path: taken as "Minimal / None" 1.0, so 1.564 an hour, and its hours flagged (review MINOR 5)
assert.strictEqual(A.pointsPerHour('NIL', 'published'), 1.564); assert.strictEqual(A.pointsPerHour('NIL', 'published', 1.238), 1.238, 'and the PWR factor carries to it');
{
  const pN = A.projectPendingPoints([{ work_areas: [wa('Develop and Connect Control Circuits', 600, 'NIL', STD12.map(a => ({ activity: a })))] }], A.extractGapData(LIVE_QUAL));
  near(pN.byArea['Develop and Connect Control Circuits'], 10 * 1.564 * 16 / 15, 'a NIL waiting line earns 1.564 x 16/15 an hour on the formula path');
  assert.deepStrictEqual(pN.unmeasuredHours, { NIL: 10 }, 'and its hours are flagged as an assumed rate');
}
// the measured model is unchanged (the fallback): the share of real activities
near(A.activityFactorOf(STD12), 1, 'measured: the standard 12 are all real work, factor exactly 1, so Smart Batch\'s own entries earn the level rate');
assert.strictEqual(A.activityFactorOf([]), 0); assert.strictEqual(A.activityFactorOf(['Leave/Training']), 0, 'Leave/Training only earns nothing');
near(A.activityFactorOf(STD12.concat(['Leave/Training'])), 12 / 13, 'Leave/Training beside real work counts in the average and dilutes it by 12/13');
near(A.activityFactorOf(['Brand new activity']), 1, 'an activity we have not seen counts as real work');
near(A.activityFactorOf(['Hazard / risk assessment', 'Hazard / risk assessment']), 1, 'duplicates collapse');
near(A.activityFactorOf(LEAVE_ACTS.concat(['Hazard / risk assessment'])), 1 / 5, 'four Leave-type activities and one real one: a fifth');
// equipment ranges, how an entry is split and how many entries share a card change nothing
const eqA = wa('A', 120), eqB = { ...wa('A', 120), equipment_ranges: [{ equipment_range: 'x' }, { equipment_range: 'y' }, { equipment_range: 'z' }] };
assert.strictEqual(A.projectPendingPoints([{ work_areas: [eqA] }], synthGap(0)).byArea.A, A.projectPendingPoints([{ work_areas: [eqB] }], synthGap(0)).byArea.A, 'equipment ranges do not change points');
near(A.projectPendingPoints([{ work_areas: [wa('A', 60), wa('A', 60)] }], synthGap(0)).byArea.A, A.projectPendingPoints([{ work_areas: [wa('A', 120)] }], synthGap(0)).byArea.A, 'two entries equal one of the same total (linear in minutes)');
// the fixtures: the published formula reproduces eProfiling's own per-area points on EVERY area, 2020 card included
{
  const modelAreas = (qual, cards, pts) => {
    const actual = {}; qual.benchmark_progress.work_areas.forEach(w => { actual[w.work_area] = w.points || 0; });
    const model = {};
    cards.forEach(c => c.work_areas.forEach(e => {
      if (!(e.work_area in actual) || String(e.work_area).includes(';')) return;   // ';' entries earn nothing; the rest of the card does
      model[e.work_area] = (model[e.work_area] || 0) + pts(e);
    }));
    const areas = Object.keys(actual);
    return { areas, actual, model, rmse: Math.sqrt(areas.reduce((t, a) => t + (actual[a] - (model[a] || 0)) ** 2, 0) / areas.length), worst: Math.max(...areas.map(a => Math.abs(actual[a] - (model[a] || 0)))) };
  };
  const approved = LIVE_CARDS.filter(c => c.status === 'APPROVED');
  const julyCards = approved.filter(c => (c.approval_time || '') < '2026-07-05T24');   // the July state: before the 2020 card was approved
  const codePts = (e) => e.minutes_worked / 60 * A.pointsPerHour(e.supervision_level, 'published') * A.activityFactor(e, 'published');
  [['July', RAW_QUAL, julyCards], ['September', LIVE_QUAL, approved]].forEach(([label, q, cards]) => {
    const byOracle = modelAreas(q, cards, pubPts), byCode = modelAreas(q, cards, codePts);
    assert.ok(cards.length >= 140 && byOracle.areas.length === 23 && byOracle.areas.filter(a => byOracle.actual[a] > 0).length >= 20, `${label}: non-vacuous (${cards.length} cards)`);
    byOracle.areas.forEach(a => {
      assert.ok(Math.abs(byOracle.actual[a] - (byOracle.model[a] || 0)) < 1e-6, `${label}, ${a}: published formula ${byOracle.model[a]} vs eProfiling ${byOracle.actual[a]}`);
      assert.ok(Math.abs((byCode.model[a] || 0) - (byOracle.model[a] || 0)) < 1e-9, `${label}, ${a}: the code equals the oracle`);
    });
    console.log(`      ${label} state, ${cards.length} approved cards: published formula RMS ${byOracle.rmse.toExponential(1)}, worst ${byOracle.worst.toExponential(1)} points over ${byOracle.areas.length} areas`);
  });
  assert.ok(approved.some(c => String(c.start_time).startsWith('2020-01-27')) && !julyCards.some(c => String(c.start_time).startsWith('2020-01-27')), 'the September state holds the 2020 card, the July state does not');
  // it can fail: the measured model is off by points on the same September data (the 2020 card), and so is a wrong factor
  assert.ok(modelAreas(LIVE_QUAL, approved, oraclePts).rmse > 5, 'the measured model misses the 2020 card (RMS > 5): the check discriminates');
  assert.ok(modelAreas(LIVE_QUAL, approved, (e) => pubPts(e) * 1.238 / 1.564).worst > 1, 'the Previous Work Recognition factor (1.238) would not fit this account');
  // the code's own pending projection on clean approved cards equals the oracle
  const clean = julyCards.filter(c => !c.work_areas.some(e => String(e.work_area).includes(';')));
  const byCode = A.projectPendingPoints(clean, A.extractGapData(RAW_QUAL)).byArea, byOracle = {};
  clean.forEach(c => c.work_areas.forEach(e => { if (RAW_QUAL.benchmark_progress.work_areas.some(w => w.work_area === e.work_area)) byOracle[e.work_area] = (byOracle[e.work_area] || 0) + pubPts(e); }));
  Object.keys(byOracle).forEach(a => assert.ok(Math.abs((byCode[a] || 0) - byOracle[a]) < 1e-6, `${a}: projectPendingPoints equals the independent oracle`));
}
// the planner's own entries: estimated from the activities actually written
{
  const gd = synthGap(0); gd.experienceGaps = [];
  const demo = (rs) => [{ gapIndex: 0, unit: 'U1', element: 'E1', workArea: 'A', minimumSupport: 'CONSTANT', minimumOccurrences: 1, occurrencesMet: 0, roleSpecifics: rs, equipmentCriteria: null }];
  const run = (g, rs) => { const r = A.generateBatch({ gapData: { ...g, demonstrationGaps: demo(rs) }, missingWeeks: oneWk, config: cfg40 }); return [r.plan[0].entries[0], r.cards[0].work_areas[0]]; };
  const [std, stdW] = run(gd, ['Any']), [rsp] = run(gd, ['Solder / de-solder']);
  near(std.est, std.hours * ORI, 'measured: a standard entry earns exactly the level rate');
  near(rsp.est, rsp.hours * ORI, 'measured: a role-specific activity is real work too, same rate');
  const pg = { ...gd, pointsModel: 'published' };
  const [pStd, pStdW] = run(pg, ['Any']), [pUpd, pUpdW] = run(pg, ['Update drawings / documentation']);
  near(pStd.est, pubPts(pStdW), 'published: the standard entry at 1.564 x 0.8 x 16/15');
  near(pUpd.est, pubPts(pUpdW), 'published: a role specific at 1.1 joins the mean (13.9 / 13)');
  near(pUpd.est / pUpd.hours, 1.564 * 0.8 * 13.9 / 13, 'exactly');
  assert.deepStrictEqual(pStdW.activities, stdW.activities, 'the activities written do not depend on the model (never tuned for points)');
}
// (c) a qualification without a published table keeps today's behaviour exactly: measured rates, CONSTANT assumed and flagged, 10 % margin
{
  const OTHER = { ...LIVE_QUAL, qualification_details: { ...LIVE_QUAL.qualification_details, code: 'UEE32220 - Non Simulated' } };
  const gO = A.extractGapData(OTHER), gP = verified(LIVE_QUAL);
  assert.strictEqual(gO.pointsModel, 'measured');
  const waiting = LIVE_CARDS.filter(c => c.status === 'SUBMITTED').concat([{ status: 'SUBMITTED', work_areas: [wa('Develop and Connect Control Circuits', 600, 'CONSTANT', STD12.map(a => ({ activity: a })))] }]);
  const pO = A.projectPendingPoints(waiting, gO), pP = A.projectPendingPoints(waiting, gP);
  let rawO = 0, rawP = 0;
  waiting.filter(c => !c.work_areas.some(w => String(w.work_area).includes(';'))).forEach(c => c.work_areas.forEach(w => { if (rawAreas.has(w.work_area)) { rawO += oraclePts(w); rawP += pubPts(w); } }));
  near(pO.corePoints + pO.electivePoints, rawO, 'measured: waiting cards at the measured rates'); near(pP.corePoints + pP.electivePoints, rawP, 'published: the same cards at the formula');
  assert.ok(pO.unmeasuredHours.CONSTANT === 10 && !('CONSTANT' in pP.unmeasuredHours), 'CONSTANT hours flagged as assumed only on the measured path');
  const one = [{ start: '2026-09-14', end: '2026-09-20' }];
  const fc = { ...cfg40, focusUnits: ['UEEEL0005'] };   // the near miss first, so its line is the one sized to finish it
  const eO = A.generateBatch({ gapData: gO, missingWeeks: one, config: fc }).plan[0].entries[0];
  const eP = A.generateBatch({ gapData: gP, missingWeeks: one, config: fc }).plan[0].entries[0];
  const eU = A.generateBatch({ gapData: A.extractGapData(LIVE_QUAL), missingWeeks: one, config: fc }).plan[0].entries[0];   // formula, never checked
  assert.deepStrictEqual([eO.workArea, eO.targetHours, eP.workArea, eP.targetHours, eU.targetHours], ['Develop and Connect Control Circuits', 22, 'Develop and Connect Control Circuits', 21, 22], 'the 26.4-point near miss: 22 h at the measured rate and 10 % margin (as before), 21 h on the verified formula (26.4 x 1.01 / 1.3346 = 19.98 h, plus the safety hour, check 32), 22 h on the formula unchecked (10 %, no safety hour)');
  near(eO.pointsPerHour, RI, 'measured: the measured INTERMITTENT rate'); near(eP.pointsPerHour, 1.564 * 0.8 * 16 / 15, 'published: the formula for the standard entry');
  assert.deepStrictEqual([A.crossMargin('measured'), A.crossMargin(undefined), A.crossMargin('measured', 'verified'), A.crossMargin('published'), A.crossMargin('published', 'unchecked'), A.crossMargin('published', 'verified'), A.crossMargin('published', 'pwr'), A.crossMargin('calibrated', 'calibrated')],
    [1.10, 1.10, 1.10, 1.10, 1.10, 1.01, 1.01, 1.10], '1 % only on the formula AND verified on the account (or PWR detected); 10 % otherwise');
}
// the published path's margin: 1 % is enough for every card to cross its mark, and some margin is needed
{
  const sets = [STD12, STD12.concat(['Update drawings / documentation']), STD12.concat(['Solder / de-solder']), ACT14];
  const sweep = (margin) => { let short = 0, n = 0;
    ['CONSTANT', 'INTERMITTENT', 'MINIMAL'].forEach(lv => sets.forEach(set => {
      const rate = A.pointsPerHour(lv, 'published') * A.activityFactorOf(set, 'published');
      for (let i = 1; i <= 9000; i++) {   // shortfalls 0.05 .. 450 points
        const s = i * 0.05, minutes = Math.round(A.hoursToCross(s, rate, margin) * 60);
        n++; if (pubPts({ minutes_worked: minutes, supervision_level: lv, activities: set.map(a => ({ activity: a })) }) < s) short++;
      }
    })); return { short, n }; };
  const at = sweep(A.PUBLISHED_CROSS_MARGIN), none = sweep(1);
  assert.strictEqual(at.short, 0, `with the ${A.PUBLISHED_CROSS_MARGIN} margin all ${at.n} sized entries cross their mark, as eProfiling would compute them from the written minutes`);
  assert.ok(none.short > 0, `with no margin at all floating point alone leaves ${none.short} of ${none.n} a hair short, so a margin is needed`);
  // and on the planner itself: every entry it says crosses really does, replayed at the oracle's own points from the written cards
  let crossed = 0;
  [LIVE_QUAL, RAW_QUAL].forEach(q => ['Intermittent', 'Minimal', 'Constant'].forEach(floor => {
  const g = verified(q), r = A.generateBatch({ gapData: g, missingWeeks: manyWeeks(100), config: { ...cfg40, supportFloor: floor } });   // verified: the 1 % path
  const pts = { ...g.progress.workAreaPoints };
  r.plan.forEach((pl, i) => { if (pl.leave) return; workEntries(r.cards[i]).forEach((w, j) => {
    const e = pl.entries[j], p = pubPts(w);
    if (e.crosses) {
      const need = Math.min(...g.experienceGaps.flatMap(c => c.options).filter(o => o.workArea === w.work_area && (pts[w.work_area] || 0) < o.pointsRequired).map(o => o.pointsRequired - pts[w.work_area]));
      assert.ok(p >= need, `week ${pl.week.start}, ${w.work_area}: ${w.minutes_worked} min earn ${p.toFixed(4)} >= the ${need.toFixed(4)} still needed`); crossed++;
    }
    pts[w.work_area] = (pts[w.work_area] || 0) + p;
  }); });
  }));
  assert.ok(crossed >= 10, `non-vacuous: ${crossed} entries sized to cross`);
}
ok('25. points: the published formula (UEE30820/UEE33020) reproduces eProfiling\'s own points on every area of the July and September states (2020 card included), exact rates 1.668267 / 1.334613 (1.340571 for the 14-activity entry) / 1.001, the 2020 card\'s 249/256 and 219/224, other qualifications keep the measured model and 10 % margin, the 1 % margin always crosses');

// ---- 26. unitState / unitBrief: one unit explained, and always consistent with the planner's own result ----
{
  // one waiting card and a one-week, two-line plan (29/10/2026: the rolling planner touches so many units per card that bigger
  // plans leave no unit untouched; this one exercises all five states)
  const g = A.extractGapData(LIVE_QUAL), wks = manyWeeks(1);
  const waiting = A.generateBatch({ gapData: g, missingWeeks: manyWeeks(12), config: cfg40 }).cards.slice(0, 1).map(c => ({ ...c, status: 'SUBMITTED' }));
  const g2 = { ...g, demonstrationGaps: A.projectPendingOccurrences(waiting, g.demonstrationGaps), pendingPoints: A.projectPendingPoints(waiting, g) };
  const res = A.generateBatch({ gapData: g2, missingWeeks: wks, config: { ...cfg40, maxEntries: 2 } });
  const states = {};
  g2.progress.units.forEach(u => {
    const st = A.unitState(g2, res, u.unit); states[st] = (states[st] || 0) + 1;
    // exactly the planner's own sets
    assert.strictEqual(st === 'done', u.complete, `${u.unit}: done iff complete in eProfiling`);
    assert.strictEqual(st === 'pend', !u.complete && res.progress.pending.unitsClosed.includes(u.unit), `${u.unit}: pend iff waiting cards finish it`);
    assert.strictEqual(st === 'closes', !u.complete && !res.progress.pending.unitsClosed.includes(u.unit) && res.progress.onceApproved.unitsClosed.includes(u.unit), `${u.unit}: closes iff this plan finishes it`);
    const b = A.unitBrief({ gapData: g2, result: res, unit: u.unit, config: cfg40 });
    assert.strictEqual(b.state, st, `${u.unit}: the brief and unitState agree`);
    // what is still open after the plan equals the planner's remaining lists
    const remEl = res.progress.remaining.demonstrationElements.filter(e => e.unit === u.unit).reduce((n, e) => n + e.need, 0);
    assert.strictEqual(b.demonstration.reduce((n, d) => n + d.stillNeeded, 0), remEl, `${u.unit}: elements still needed equal the planner's remaining`);
    const remCrit = res.progress.remaining.experienceCriteria.filter(c => c.unit === u.unit).length;
    assert.strictEqual(b.experience.filter(c => !c.metAfter).length, remCrit, `${u.unit}: open point criteria equal the planner's remaining`);
    b.experience.forEach(c => c.options.forEach(o => {
      near(o.afterPlan, res.progress.onceApproved.workAreaPoints[o.workArea], `${u.unit} ${o.workArea}: points after the plan are the planner's projection`);
      near(o.shortfallAfter, Math.max(0, o.required - o.afterPlan), 'shortfall is required minus projected');
      near(o.hoursAtYourLevel, o.shortfallAfter / (pubRate('INTERMITTENT') * pubFactor(STD12)), 'hours = shortfall / (INTERMITTENT rate x standard activity value, published formula)');
      assert.ok(o.hoursAtMinimal <= o.hoursAtYourLevel + 1e-9, 'MINIMAL needs fewer hours than INTERMITTENT');
      assert.ok(o.approved <= o.withWaiting + 1e-9 && o.withWaiting <= o.afterPlan + 1e-9, 'now <= with waiting cards <= after the plan');
    }));
    b.demonstration.forEach(d => assert.ok(d.approvedMet <= d.withWaiting && d.withWaiting <= d.afterPlan && d.afterPlan <= d.needed, `${u.unit}: occurrences only go up, never past the need`));
    b.plan.forEach(pl => assert.ok(res.plan.some(x => x.week.start === pl.weekStart), 'every listed card is a planned card'));
    if (st === 'todo') assert.strictEqual(b.plan.length, 0, 'an untouched unit lists no planned cards');
    if (st === 'done') assert.deepStrictEqual(b.steps.map(x => x.kind), ['none']);
  });
  assert.ok(states.done && states.pend && states.closes && states.moves && states.todo, 'the September scenario exercises every state: ' + JSON.stringify(states));
  assert.strictEqual(A.unitState(g2, res, 'NOPE'), null); assert.strictEqual(A.unitBrief({ gapData: g2, result: res, unit: 'NOPE', config: cfg40 }), null);
  assert.strictEqual(A.unitState(g2, null, g2.progress.units.find(x => !x.complete).unit), 'todo', 'without a plan an open unit is simply still to go');
}
// a hand-built case with a known answer: two units compete for area A, one is 20 points short, the other 60
{
  const g3 = synthGap(80); g3.progress.workAreaPoints = { A: 80, B: 0 }; g3.progress.coreAreas = ['A', 'B']; g3.progress.coreUnits = ['U1', 'U2'];
  g3.progress.units = [{ unit: 'U1', complete: false, isCore: true, percent: 50, experiencePercent: 80, demonstrationPercent: null }, { unit: 'U2', complete: false, isCore: true, percent: 10, experiencePercent: 10, demonstrationPercent: null }];
  g3.experienceGaps = [{ unit: 'U1', isCore: true, minimumWorkAreas: 1, options: [{ workArea: 'A', points: 80, pointsRequired: 100, shortfall: 20 }] },
                       { unit: 'U2', isCore: true, minimumWorkAreas: 2, options: [{ workArea: 'A', points: 80, pointsRequired: 140, shortfall: 60 }, { workArea: 'B', points: 0, pointsRequired: 30, shortfall: 30 }] }];
  g3.demonstrationGaps = [{ gapIndex: 0, unit: 'U2', isCore: true, element: 'E1', workArea: 'B', workAreas: ['B', 'A'], minimumSupport: 'MINIMAL', minimumOccurrences: 3, occurrencesMet: 1, roleSpecifics: ['Any'], equipmentCriteria: { mode: 'ranges', minOccurrences: 1, ranges: ['Tool X', 'Tool Y'] } }];
  const b = A.unitBrief({ gapData: g3, result: null, unit: 'U2', config: cfg40 });
  assert.strictEqual(b.state, 'todo');
  const optA = b.experience[0].options.find(o => o.workArea === 'A'), optB = b.experience[0].options.find(o => o.workArea === 'B');
  near(optA.hoursAtYourLevel, 60 / (ORI * oracleFactor(STD12)), '60 points short of area A at the INTERMITTENT standard rate'); assert.deepStrictEqual(optA.alsoHelps, ['U1'], 'area A also helps U1');
  assert.deepStrictEqual(b.experience[0].cheapest.map(o => o.workArea), ['B', 'A'], 'both areas are needed (2 of 2), cheapest (30 points short) first');
  assert.strictEqual(b.experience[0].metAfter, false);
  const el = b.demonstration[0];
  assert.deepStrictEqual([el.needed, el.approvedMet, el.stillNeeded, el.supportText, el.equipment, el.workArea, el.otherWorkAreas], [3, 1, 2, 'at MINIMAL support or more independent', 'any of: Tool X, Tool Y', 'B', ['A']]);
  const elStep = b.steps.find(x => x.kind === 'elements'); assert.deepStrictEqual([elStep.count, elStep.occurrences, elStep.minCards], [1, 2, 2]);
  assert.strictEqual(b.cardsLeft, Math.max(2, Math.ceil(b.hoursLeft / 40)), 'cards = the larger of the element repeats and the hours at a normal week');
  assert.strictEqual(b.bestShared.workArea, 'A', 'the best first move is the area that also helps another unit');
  assert.strictEqual(A.supportPhrase('CONSTANT'), 'at any support level'); assert.strictEqual(A.supportPhrase('intermittent'), 'at INTERMITTENT support or more independent');
  assert.strictEqual(A.describeEquipment({ mode: 'combinations', combinations: [{ left: ['a', 'b'], right: ['c'], operator: 'AND' }] }), '(a or b) AND (c)'); assert.strictEqual(A.describeEquipment(null), '');
  // the unit pending behind waiting cards says so
  const g4 = { ...g3, pendingPoints: A.projectPendingPoints([{ work_areas: [wa('A', 60 * 20)] }], g3) };   // 20 h INTERMITTENT -> well past 100
  const r4 = A.generateBatch({ gapData: g4, missingWeeks: [], config: cfg40 });
  assert.strictEqual(A.unitState(g4, r4, 'U1'), 'pend'); assert.strictEqual(A.unitBrief({ gapData: g4, result: r4, unit: 'U1', config: cfg40 }).steps[0].kind, 'wait');
}
// "moved forward": an entry aimed at U1 also crosses one of U2's two criteria, so U2 advances without finishing
{
  const g5 = synthGap(80); g5.progress.workAreaPoints = { A: 80, B: 0 }; g5.progress.coreAreas = ['A', 'B']; g5.progress.coreUnits = ['U1', 'U2'];
  g5.progress.units = [{ unit: 'U1', complete: false, isCore: true, percent: 0 }, { unit: 'U2', complete: false, isCore: true, percent: 0 }];
  g5.experienceGaps = [{ unit: 'U1', isCore: true, minimumWorkAreas: 1, options: [{ workArea: 'A', points: 80, pointsRequired: 100, shortfall: 20 }] },
                       { unit: 'U2', isCore: true, minimumWorkAreas: 1, options: [{ workArea: 'A', points: 80, pointsRequired: 100, shortfall: 20 }] },
                       { unit: 'U2', isCore: true, minimumWorkAreas: 1, options: [{ workArea: 'B', points: 0, pointsRequired: 900, shortfall: 900 }] }];
  const r5 = A.generateBatch({ gapData: g5, missingWeeks: oneWk, config: cfg40 });
  assert.strictEqual(r5.plan[0].entries[0].unit, 'U1', 'the card is aimed at U1');
  assert.deepStrictEqual([A.unitState(g5, r5, 'U1'), A.unitState(g5, r5, 'U2')], ['closes', 'moves'], 'U1 is finished; U2 only moved forward because its criterion was crossed by an entry aimed elsewhere');
  const b5 = A.unitBrief({ gapData: g5, result: r5, unit: 'U2', config: cfg40 });
  assert.deepStrictEqual(b5.plan.map(p => p.workArea), ['A', 'B'], 'U2 lists the entry that merely crossed its criterion (area A) AND the entry aimed at its other criterion (area B)'); assert.strictEqual(b5.plan[0].finishesUnit, false); assert.strictEqual(b5.plan[0].crossesMark, true);
  assert.strictEqual(b5.experience.filter(c => !c.metAfter).length, 1, 'one criterion is left (area B)');
}
ok('26. unit brief: state and open requirements equal the planner\'s own result for every unit; hours, shortfalls, shared areas, element repeats and the cheapest route are right on a hand-built case');

// ---- 27. Plan options: fewer lines per card, units first, work areas never used. They narrow the choice, never break the rules. ----
{
  const g = A.extractGapData(LIVE_QUAL), wks = manyWeeks(60);
  const base = A.generateBatch({ gapData: g, missingWeeks: wks, config: cfg40 });
  assert.ok(base.plan.some(p => p.entries.length >= 2), 'by default some cards use more than one line (the option is off)');
  [1, 2].forEach(n => {
    const r = A.generateBatch({ gapData: g, missingWeeks: wks, config: { ...cfg40, maxEntries: n } });
    assert.ok(r.plan.every(p => p.entries.length <= n), `maxEntries ${n}: no card has more than ${n} work lines`);
    assert.ok(r.plan.every((p, i) => p.leave || workEntries(r.cards[i]).length <= n), 'and the written cards agree');
    const core = new Set(g.progress.coreUnits);
    assert.deepStrictEqual(r.progress.remaining.units.filter(u => core.has(u)), [], `maxEntries ${n}: with enough weeks every core unit still closes`);
    replayNoDoubleUps(g, [], r, `maxEntries ${n}`, rawElsOf(LIVE_QUAL));
    if (n === 1) assert.ok(targeted(r) >= targeted(base), `one line per card needs at least as many cards (${targeted(r)} against ${targeted(base)})`);
  });
  assert.strictEqual(A.generateBatch({ gapData: g, missingWeeks: wks, config: { ...cfg40, maxEntries: 99 } }).plan.every(p => p.entries.length <= 3), true, 'more than three is clamped to three');
  assert.ok(A.generateBatch({ gapData: g, missingWeeks: wks, config: { ...cfg40, maxEntries: 0 } }).plan.every(p => p.entries.length <= 1), 'zero is clamped to one');
  // never use some work areas
  const firstAreas = [...new Set(base.plan.slice(0, 3).flatMap(p => p.entries.map(e => e.workArea)))];
  const ex = A.generateBatch({ gapData: g, missingWeeks: wks, config: { ...cfg40, excludeAreas: firstAreas } });
  ex.plan.forEach(p => p.entries.forEach(e => assert.ok(!firstAreas.includes(e.workArea), `${e.workArea} is excluded and never planned`)));
  ex.cards.forEach(c => workEntries(c).forEach(e => assert.ok(!firstAreas.includes(e.work_area), 'nor written on a card')));
  replayNoDoubleUps(g, [], ex, 'excluded areas', rawElsOf(LIVE_QUAL));
}
{
  // hand-built: unit U1 (area A, 20 short) and U2 (area B, 30 short); an element that may be logged in B or A
  const gd = synthGap(80); gd.progress.workAreaPoints = { A: 80, B: 0 }; gd.progress.coreAreas = ['A', 'B']; gd.progress.coreUnits = ['U1', 'U2'];
  gd.progress.units = [{ unit: 'U1', complete: false, isCore: true, percent: 0 }, { unit: 'U2', complete: false, isCore: true, percent: 0 }];
  gd.experienceGaps = [{ unit: 'U1', isCore: true, minimumWorkAreas: 1, options: [{ workArea: 'A', points: 80, pointsRequired: 100, shortfall: 20 }] },
                       { unit: 'U2', isCore: true, minimumWorkAreas: 1, options: [{ workArea: 'B', points: 0, pointsRequired: 30, shortfall: 30 }] }];
  gd.demonstrationGaps = [];
  const plain = A.generateBatch({ gapData: gd, missingWeeks: oneWk, config: cfg40 });
  assert.strictEqual(plain.plan[0].entries[0].workArea, 'A', 'by default the tie goes to area A');
  const focused = A.generateBatch({ gapData: gd, missingWeeks: oneWk, config: { ...cfg40, focusUnits: ['U2'] } });
  assert.strictEqual(focused.plan[0].entries[0].workArea, 'B', 'with U2 in focus its area goes first');
  assert.strictEqual(A.generateBatch({ gapData: gd, missingWeeks: oneWk, config: { ...cfg40, focusUnits: ['NOT-A-UNIT'] } }).plan[0].entries[0].workArea, 'A', 'a focus unit that does not exist changes nothing');
  assert.strictEqual(A.generateBatch({ gapData: gd, missingWeeks: oneWk, config: { ...cfg40, focusUnits: ['U2'], maxEntries: 1 } }).plan[0].entries.length, 1);
  // an element with two allowed areas: the first allowed one that is not excluded; none left means blocked, said plainly
  gd.experienceGaps = [];
  gd.demonstrationGaps = [{ gapIndex: 0, unit: 'U1', isCore: true, element: 'E1', workArea: 'B', workAreas: ['B', 'A'], minimumSupport: 'CONSTANT', minimumOccurrences: 1, occurrencesMet: 0, roleSpecifics: ['Any'], equipmentCriteria: null }];
  assert.strictEqual(A.generateBatch({ gapData: gd, missingWeeks: oneWk, config: cfg40 }).plan[0].entries[0].workArea, 'B');
  const viaA = A.generateBatch({ gapData: gd, missingWeeks: oneWk, config: { ...cfg40, excludeAreas: ['B'] } });
  assert.strictEqual(viaA.plan[0].entries[0].workArea, 'A', 'B excluded: the element is logged in its other allowed area');
  assert.deepStrictEqual(viaA.blocked, []);
  const none = A.generateBatch({ gapData: gd, missingWeeks: oneWk, config: { ...cfg40, excludeAreas: ['A', 'B'] } });
  assert.deepStrictEqual(none.cards, [], 'every allowed area excluded: nothing is planned for it');
  assert.deepStrictEqual(none.blocked.map(b => [b.gapIndex, b.unit]), [[0, 'U1']], 'and it is reported as blocked, not silently dropped');
  const bb = A.unitBrief({ gapData: gd, result: none, unit: 'U1', config: { ...cfg40, excludeAreas: ['A', 'B'] } });
  assert.ok(bb.steps.some(x => x.kind === 'blocked') && bb.demonstration[0].blocked, 'the unit detail says it cannot be planned');
  const bv = A.unitBrief({ gapData: gd, result: viaA, unit: 'U1', config: { ...cfg40, excludeAreas: ['B'] } });
  assert.deepStrictEqual([bv.demonstration[0].workArea, bv.demonstration[0].otherWorkAreas], ['A', []], 'the unit detail names the area the planner will use');
}
ok('27. plan options: lines per card (clamped 1 to 3), focus units go first, excluded work areas are never planned or written, an element uses its other allowed area or is reported blocked; no double ups; every unit still closes');

// ---- 28. Pre-flight and calibration (v1.3.0): eProfiling's own catalogue, card checks, and the CONSTANT rate measured
//          from the account's own approved cards. ----
{
  const g = A.extractGapData(LIVE_QUAL);
  assert.ok(Object.values(g.unitCodes).some(c => /non simulated/i.test(c)), 'the record\'s own unit codes are kept verbatim (the unit progression endpoint needs them)');
  assert.strictEqual(Object.keys(g.unitCodes).length, g.progress.units.length, 'one code per unit');
  // catalogue-aware activities: a renamed standard activity is dropped, a requirement's role specific is kept
  const cat = { workAreas: {}, activities: { Plan: A.STANDARD_ACTIVITIES.filter(a => a !== 'Measure and mark out') } };
  assert.ok(!A.deriveActivities([], cat).includes('Measure and mark out'), 'an activity eProfiling no longer lists is not written');
  assert.ok(A.deriveActivities(['Solder / de-solder'], cat).includes('Solder / de-solder'), 'a role specific from the requirement is always kept');
  assert.deepStrictEqual(A.deriveActivities([]), A.STANDARD_ACTIVITIES, 'without a catalogue nothing changes');
  // checkCards: blocks what eProfiling refuses, warns on the rest, never checks equipment ranges
  const areas = {}; new Set(g.experienceGaps.flatMap(c => c.options.map(o => o.workArea))).forEach(a => { areas[a] = { core: true }; });
  g.demonstrationGaps.forEach(d => (d.workAreas || []).forEach(a => { areas[a] = { core: true }; }));
  const full = { workAreas: areas, activities: { Plan: A.STANDARD_ACTIVITIES } };
  const r = A.generateBatch({ gapData: g, missingWeeks: manyWeeks(10), config: { ...cfg40, catalogue: full } });
  assert.deepStrictEqual(A.checkCards(r.cards, { catalogue: full }), [], 'a normal batch passes (equipment ranges outside the catalogue are fine)');
  const bad = JSON.parse(JSON.stringify(r.cards.slice(0, 1)));
  bad[0].work_areas[0].work_area = 'Renamed Area';
  bad[0].work_areas[0].activities.push({ activity: 'Made up' });
  bad[0].work_areas[0].minutes_worked = 7 * 24 * 60 + 60;
  const probs = A.checkCards(bad, { catalogue: full, rules: { noteRequired: true } });
  assert.deepStrictEqual([...new Set(probs.map(p => p.kind))].sort(), ['activity', 'area', 'day', 'long', 'note'], 'each problem kind is found');
  assert.deepStrictEqual([...new Set(probs.filter(p => p.block).map(p => p.kind))].sort(), ['area', 'day', 'note'], 'unknown area, too many hours for the days and a missing required note block; the rest warn');
  const noted = A.generateBatch({ gapData: g, missingWeeks: manyWeeks(3), config: { ...cfg40, note: 'Site work' } });
  assert.ok(noted.cards.every(c => c.work_areas.every(e => e.note === 'Site work')), 'a note is written on every line, leave lines too, when given');
  assert.deepStrictEqual(A.checkCards(noted.cards, { rules: { noteRequired: true } }).filter(p => p.kind === 'note'), [], 'and then the note rule passes');
  const lc = A.buildLeaveCard({ start: '2026-07-06', end: '2026-07-12', offHours: 40 }, { ...cfg40, note: 'Site work' });
  assert.strictEqual(lc.work_areas[0].note, 'Site work', 'a leave-only card carries the note too');
  const sp = A.buildCardPayload({ start: '2026-07-06', end: '2026-07-12', hours: 32, offHours: 8 }, { workArea: 'A', roleSpecifics: [], equipmentCriteria: null }, { ...cfg40, note: 'Site work' });
  assert.deepStrictEqual(sp.work_areas.map(e => e.note), ['Site work', 'Site work'], 'so does the leave line beside work');
  assert.ok(r.cards.every(c => workEntries(c).every(e => !('note' in e))), 'no note key at all when none is given (payload unchanged)');
  // CONSTANT calibration from the account's own cards, against an oracle that writes eProfiling's points directly
  const RI = A.pointsPerHour('INTERMITTENT'), RM = A.pointsPerHour('MINIMAL'), TRUE_C = 1.0731;
  const acts12 = A.STANDARD_ACTIVITIES.map(a => ({ activity: a }));
  const ent = (area, level, h, acts = acts12) => ({ work_area: area, supervision_level: level, minutes_worked: h * 60, activities: acts });
  const cards = [{ work_areas: [ent('A', 'CONSTANT', 40)] }, { work_areas: [ent('A', 'MINIMAL', 20), ent('B', 'CONSTANT', 30), ent('B', 'INTERMITTENT', 10)] },
    { work_areas: [ent('C', 'INTERMITTENT', 40), ent('X;Y', 'CONSTANT', 40), ent('', 'CONSTANT', 40)] }];
  const pts = { A: 40 * TRUE_C + 20 * RM, B: 30 * TRUE_C + 10 * RI, C: 40 * RI };
  const lh = A.levelHoursByArea(cards, pts);
  assert.deepStrictEqual(lh.map(a => a.area).sort(), ['A', 'B', 'C'], '";" and blank areas are left out');
  const m = A.measureConstantRate(lh);
  assert.ok(m && Math.abs(m.rate - TRUE_C) < 1e-9 && m.areas === 2, `the CONSTANT rate is recovered exactly from two areas (${m && m.rate})`);
  assert.strictEqual(A.measureConstantRate(A.levelHoursByArea([cards[2]], pts)), null, 'no CONSTANT on a real area: nothing measured (the guess stays)');
  assert.strictEqual(A.measureConstantRate(A.levelHoursByArea(cards, { ...pts, B: pts.B * 1.2 })), null, 'two areas that disagree by more than 5 %: not trusted');
  const leave2 = [...acts12, { activity: 'Leave/Training' }, { activity: 'Training' }];
  const diluted = A.levelHoursByArea([{ work_areas: [ent('D', 'CONSTANT', 40, leave2)] }], { D: 40 * TRUE_C * 12 / 14 });
  assert.ok(Math.abs(A.measureConstantRate(diluted).rate - TRUE_C) < 1e-9, 'Leave-type activities are diluted before measuring');
  assert.strictEqual(A.isMeasuredLevel('CONSTANT'), false, 'CONSTANT starts unmeasured');
  const guess = A.pointsPerHour('CONSTANT');
  A.setMeasuredRate('CONSTANT', m.rate);
  assert.ok(A.isMeasuredLevel('CONSTANT') && A.pointsPerHour('CONSTANT') === m.rate, 'once measured it is used and labelled measured');
  A.setMeasuredRate('CONSTANT', NaN); assert.strictEqual(A.pointsPerHour('CONSTANT'), m.rate, 'a bad value is ignored');
  delete A.MEASURED_POINTS_PER_HOUR.CONSTANT; assert.strictEqual(A.pointsPerHour('CONSTANT'), guess, '(reset for any later check)');
}
ok('28. pre-flight: unit codes kept, catalogue-aware activities, checkCards blocks refused cards and warns on the rest (never on equipment ranges), notes written when required; CONSTANT measured exactly from the account\'s own cards, distrusted when areas disagree');

// ---- 29. GUARD (review 28/10/2026, MAJOR 1): the published formula is trusted only when it reproduces the account's own approved
//          points. Previous Work Recognition (factor 1.238) is detected, any other disagreement is calibrated DOWN (never up) with the
//          10 % margin, and an account with no approved work cannot be checked. Replays the review's scenarios against an oracle. ----
{
  const scaleQual = (q, k) => ({ ...q, benchmark_progress: { ...q.benchmark_progress, work_areas: q.benchmark_progress.work_areas.map(w => ({ ...w, points: (w.points || 0) * k })) } });
  const truthAt = (factor) => (e) => pubPts(e) * factor / 1.564;   // eProfiling's arithmetic at another factor (spec section 4.1)
  // entries the planner says cross a mark, replayed at the TRUE points of the written cards: how many fall short
  const shortCrossings = (g, r, truePts) => { const pts = { ...g.progress.workAreaPoints }; let short = 0, crossing = 0;
    r.plan.forEach((pl, i) => { if (pl.leave) return; workEntries(r.cards[i]).forEach((w, j) => {
      const p = truePts(w);
      if (pl.entries[j].crosses) { crossing++; const need = Math.min(...g.experienceGaps.flatMap(c => c.options).filter(o => o.workArea === w.work_area && (pts[w.work_area] || 0) < o.pointsRequired).map(o => o.pointsRequired - pts[w.work_area])); if (Number.isFinite(need) && p < need) short++; }
      pts[w.work_area] = (pts[w.work_area] || 0) + p; }); });
    return { short, crossing }; };
  const total = (p) => p.corePoints + p.electivePoints;
  // (1) the real account, both states: verified, nothing overridden, the 1 % margin, "exact"
  [['July', RAW_QUAL, APPROVED_JULY], ['September', LIVE_QUAL, APPROVED_SEPT]].forEach(([label, q, cards]) => {
    const g = A.extractGapData(q), chk = A.checkPointsModel(cards, g);
    assert.strictEqual(chk.pointsCheck.status, 'verified', label); assert.ok(Math.abs(chk.pointsCheck.ratio - 1) < 1e-9, `${label}: ratio ${chk.pointsCheck.ratio}`);
    assert.ok(!('pointsModel' in chk) && !('pointsFactor' in chk), `${label}: no override`);
    assert.ok(A.pointsVerified({ ...g, ...chk }) && !A.pointsVerified(g), `${label}: "exact" only once checked`);
  });
  // (2) Previous Work Recognition: the same cards, every area's points x 1.238 / 1.564
  {
    const q = scaleQual(LIVE_QUAL, 1.238 / 1.564), g0 = A.extractGapData(q), chk = A.checkPointsModel(APPROVED_SEPT, g0), g = { ...g0, ...chk };
    assert.deepStrictEqual([chk.pointsCheck.status, chk.pointsFactor, g.pointsModel], ['pwr', 1.238, 'published']);
    assert.ok(A.pointsVerified(g) && A.crossMargin(g.pointsModel, chk.pointsCheck.status) === 1.01, 'PWR is exact at 1.238: 1 % margin');
    const waiting = APPROVED_SEPT.slice(-20).map(c => ({ ...c, status: 'SUBMITTED' }));
    let truth = 0; waiting.forEach(c => { if (c.work_areas.some(w => String(w.work_area).includes(';'))) return; c.work_areas.forEach(w => { if (rawAreas.has(w.work_area)) truth += truthAt(1.238)(w); }); });
    near(total(A.projectPendingPoints(waiting, g)), truth, 'guarded: waiting cards at the true PWR points');
    assert.ok(total(A.projectPendingPoints(waiting, g0)) / truth > 1.25, 'unguarded they come out 26 % high (the guard is what fixes it)');
    const r = A.generateBatch({ gapData: g, missingWeeks: manyWeeks(60), config: cfg40 }), s = shortCrossings(g, r, truthAt(1.238));
    assert.ok(s.crossing >= 3 && s.short === 0, `guarded: all ${s.crossing} sized crossings hold at the true PWR points`);
    const rU = A.generateBatch({ gapData: { ...g0, pointsCheck: { status: 'verified' } }, missingWeeks: manyWeeks(60), config: cfg40 });
    assert.ok(shortCrossings(g0, rU, truthAt(1.238)).short > 0, 'as shipped before the guard (1.564 called exact) crossings fall short: non-vacuous');
  }
  // (3) some other disagreement (points x 0.9): calibrated down, 10 % margin, crossings still hold, never "exact"
  {
    const g0 = A.extractGapData(scaleQual(LIVE_QUAL, 0.9)), chk = A.checkPointsModel(APPROVED_SEPT, g0), g = { ...g0, ...chk };
    assert.deepStrictEqual([chk.pointsCheck.status, g.pointsModel], ['calibrated', 'calibrated']); near(chk.pointsFactor, 1.564 * 0.9, 'factor from the account\'s own points');
    assert.ok(!A.pointsVerified(g) && A.crossMargin(g.pointsModel, chk.pointsCheck.status) === 1.10, 'calibrated: 10 % margin, not exact');
    near(A.pointsPerHour('INTERMITTENT', g.pointsModel, g.pointsFactor), 1.564 * 0.9 * 0.8, 'the calibrated factor carries into the rate');
    near(A.activityFactorOf(STD12, 'calibrated'), 16 / 15, 'and keeps the formula\'s activity values');
    const r = A.generateBatch({ gapData: g, missingWeeks: manyWeeks(60), config: cfg40 }), s = shortCrossings(g, r, truthAt(1.564 * 0.9));
    assert.ok(s.crossing >= 3 && s.short === 0, `calibrated: all ${s.crossing} crossings hold at the true points`);
  }
  // (4) an incomplete card pull (half the approved cards missing): ratio above 1, NEVER calibrated up
  {
    const chk = A.checkPointsModel(APPROVED_SEPT.filter((_, i) => i % 2), A.extractGapData(LIVE_QUAL));
    assert.ok(chk.pointsCheck.ratio > 1.5 && chk.pointsCheck.status === 'calibrated' && chk.pointsFactor === 1.564, `ratio ${chk.pointsCheck.ratio.toFixed(3)}: factor capped at 1.564, 10 % margin`);
  }
  // (5) nothing to check: no approved cards, or only ';' and out-of-qualification lines -> unchecked, formula kept, 10 % margin, not exact
  {
    const g = A.extractGapData(LIVE_QUAL);
    [[], [{ work_areas: [wa('A; B', 6000, 'MINIMAL', STD12.map(a => ({ activity: a })))] }, { work_areas: [wa('Not an area', 6000)] }], [{ work_areas: [wa('Develop and Connect Control Circuits', 600)] }]].forEach((cards, i) => {
      const chk = A.checkPointsModel(cards, g);
      assert.deepStrictEqual([chk.pointsCheck.status, 'pointsModel' in chk, A.pointsVerified({ ...g, ...chk }), A.crossMargin(g.pointsModel, chk.pointsCheck.status)], ['unchecked', false, false, 1.10], `case ${i}: cannot check`);
    });
  }
  // (6) a qualification on the measured rates: untouched
  assert.deepStrictEqual(A.checkPointsModel(APPROVED_SEPT, A.extractGapData({ ...LIVE_QUAL, qualification_details: { ...LIVE_QUAL.qualification_details, code: 'UEE32220' } })), {});
  assert.deepStrictEqual(A.checkPointsModel(APPROVED_SEPT, null), {});
}
ok('29. guard: the formula is verified on the account\'s own approved points (July and September: ratio 1); PWR detected (factor 1.238, waiting cards and crossings exact); other disagreement calibrated down, never up, 10 % margin; no approved work: unchecked, 10 %; measured qualifications untouched');

// ---- 30. Unit detail: points held versus needed per work area, both experience shapes, and the extra hours at the configured
//          support level (areaPointsGap; same rate and sizing as the planner). Checked against eProfiling's raw record and the oracle. ----
{
  // two waiting cards (six before 29/10/2026: the multi-line planner's first six cards already close every "N criteria" gap)
  const g = gL, waiting = A.generateBatch({ gapData: g, missingWeeks: manyWeeks(12), config: cfg40 }).cards.slice(0, 2).map(c => ({ ...c, status: 'SUBMITTED' }));
  const g2 = { ...g, demonstrationGaps: A.projectPendingOccurrences(waiting, g.demonstrationGaps), pendingPoints: A.projectPendingPoints(waiting, g) };
  const rawPts = {}; LIVE_QUAL.benchmark_progress.work_areas.forEach(w => { rawPts[w.work_area] = w.points || 0; });
  const oracleWaiting = {}; waiting.forEach(c => c.work_areas.forEach(w => { if (rawAreas.has(w.work_area)) oracleWaiting[w.work_area] = (oracleWaiting[w.work_area] || 0) + pubPts(w); }));
  const shapes = { criteria: 0, areas: 0 };
  const rawUnits = {}; LIVE_QUAL.experience.units.forEach(u => { rawUnits[A.cleanUnitCode(u.unit_code)] = u; });
  [['Intermittent', 'INTERMITTENT'], ['Minimal', 'MINIMAL']].forEach(([floor, LV]) => {
    const cfg = { ...cfg40, supportFloor: floor };
    [...new Set(g2.experienceGaps.map(c => c.unit))].forEach(unit => {
      const b = A.unitBrief({ gapData: g2, result: null, unit, config: cfg });
      b.experience.forEach(c => c.options.forEach(o => {
        const x = o.gap;
        near(x.held, rawPts[o.workArea], `${unit} ${o.workArea}: held = eProfiling's own approved points`);
        near(x.waiting, oracleWaiting[o.workArea] || 0, `${unit} ${o.workArea}: waiting = the waiting cards at the oracle's points, shown apart`);
        near(x.left, Math.max(0, x.required - x.held - x.waiting), 'left = required - held - waiting');
        assert.strictEqual(x.level, LV); assert.strictEqual(x.estimated, false, 'verified account, known level: exact');
        if (x.left > 0) {
          const rate = 1.564 * PSUP[LV] * pubFactor(STD12);
          assert.strictEqual(x.hours, Math.max(1, Math.ceil((x.left * 1.01 / rate + 1) * 2) / 2), `${unit} ${o.workArea}: hours sized as the planner sizes a crossing (1 % margin plus the safety hour on a verified account)`);
          assert.ok(pubPts({ minutes_worked: (x.hours - 1) * 60, supervision_level: LV, activities: STD12.map(a => ({ activity: a })) }) >= x.left, 'and a line of that many hours really closes the gap, even an hour shorter');
          shapes[rawUnits[unit].criterias_not_met_details && rawUnits[unit].criterias_not_met_details.length ? 'criteria' : 'areas']++;
        } else assert.strictEqual(x.hours, 0);
      }));
    });
  });
  assert.ok(shapes.criteria > 0 && shapes.areas > 0, `both experience shapes exercised: ${JSON.stringify(shapes)}`);
  // waiting cards really are shown apart (non-vacuous) and the hours fall with a more independent level
  const anyWaiting = A.unitBrief({ gapData: g2, result: null, unit: 'UEEEL0039', config: cfg40 }).experience.flatMap(c => c.options).find(o => o.gap.waiting > 0);
  assert.ok(anyWaiting, 'some area has waiting points in this scenario');
  // hand-built on the measured path: held 80, a 10 h INTERMITTENT waiting line, 100 needed -> 6.59 left, 5.5 h at the 10 % margin, estimated
  const gm = synthGap(80); gm.pendingPoints = A.projectPendingPoints([{ work_areas: [wa('A', 600, 'INTERMITTENT', STD12.map(a => ({ activity: a })))] }], gm);
  const xm = A.areaPointsGap(gm, gm.experienceGaps[0].options[0], cfg40);
  near(xm.waiting, 10 * ORI, 'measured waiting'); near(xm.left, 100 - 80 - 10 * ORI, 'left');
  assert.deepStrictEqual([xm.hours, xm.estimated], [5.5, true], 'ceil(6.594 x 1.10 / 1.3406 x 2) / 2 = 5.5 h, an estimate');
  // the formula, never checked, and calibrated: estimates with the 10 % margin; a closed area needs 0 h; a level that earns nothing gives null
  const gu = A.extractGapData(LIVE_QUAL), ou = gu.experienceGaps.flatMap(c => c.options).find(o => o.shortfall > 0);
  const xu = A.areaPointsGap(gu, ou, cfg40);
  assert.ok(xu.estimated && xu.hours === Math.max(1, Math.ceil(xu.left * 1.10 / (1.564 * 0.8 * 16 / 15) * 2) / 2), 'unchecked: about, 10 % margin');
  assert.ok(A.areaPointsGap({ ...gu, pointsModel: 'calibrated', pointsFactor: 1.4, pointsCheck: { status: 'calibrated' } }, ou, cfg40).estimated, 'calibrated: about');
  assert.strictEqual(A.areaPointsGap(gu, { ...ou, pointsRequired: 0 }, cfg40).hours, 0, 'nothing left: 0 h');
  assert.strictEqual(A.areaPointsGap({ ...gu, pointsModel: 'calibrated', pointsFactor: 0 }, ou, cfg40).hours, null, 'a zero rate gives no hours, never Infinity');
}
ok('30. unit detail: held (eProfiling\'s own), waiting (estimate, apart), required, left and the extra hours at the chosen level for every open area of both experience shapes; hours sized as the planner sizes a crossing and enough to close it; "about" unless verified');

// ==== BEGIN CHECK 31 (self-contained: uses only the preamble above check 1, so findings/2026-10-29-planner-fix/mutate.js can run
//      each part on its own against a broken planner)
// ---- 31. The rolling, multi-line planner (29/10/2026). A hand-built account (measured model, INTERMITTENT, 40 h weeks):
//          U1 is 10 points short in A; U2 needs one more occurrence of two elements in B (ranges R1 and R2); U4 needs an element in C
//          twice; U3 needs points in 3 of A, B, C and E (E far away). The queue is U2, U1, U4, U3 (fewest cards, then hours). ----
const C31 = (() => {
  const RI31 = 62.56 / (2800 / 60), M31 = 1.10;                                  // measured INTERMITTENT rate, 10 % crossing margin
  const cross31 = (short) => Math.max(1, Math.ceil(short * M31 / (RI31 * oracleFactor(STD12)) * 2) / 2);
  const cfg = { supervisorId: 'sup-0001', hoursPerWeek: 40, supportFloor: 'Intermittent' };
  const weeks = (n) => Array.from({ length: n }, (_, i) => { const f = (t) => new Date(t).toISOString().slice(0, 10), t0 = Date.UTC(2026, 10, 2) + i * 7 * 864e5; return { start: f(t0), end: f(t0 + 6 * 864e5) }; });
  const el = (gapIndex, unit, element, area, ranges, met = 1) => ({ gapIndex, unit, isCore: true, element, workArea: area, workAreas: [area], minimumSupport: 'CONSTANT',
    minimumOccurrences: 2, occurrencesMet: met, roleSpecifics: ['Any'], equipmentCriteria: { mode: 'ranges', minOccurrences: 1, ranges } });
  const opt = (workArea, points, pointsRequired) => ({ workArea, points, pointsRequired, shortfall: Math.max(0, pointsRequired - points) });
  const account = (units = ['U1', 'U2', 'U3', 'U4']) => {
    const exp = [{ unit: 'U1', isCore: true, minimumWorkAreas: 1, options: [opt('A', 90, 100)] },
      { unit: 'U3', isCore: true, minimumWorkAreas: 3, options: [opt('A', 90, 150), opt('B', 0, 60), opt('C', 0, 60), opt('E', 0, 9999)] }];
    const dem = [el(0, 'U2', 'E2a', 'B', ['R1']), el(1, 'U2', 'E2b', 'B', ['R2']), el(2, 'U4', 'E4', 'C', ['R3'], 0)];
    return { progress: { workAreaPoints: { A: 90, B: 0, C: 0, D: 500, E: 0 }, coreAreas: ['A', 'B', 'C', 'D'], coreUnits: units,
        units: units.map(unit => ({ unit, complete: false, isCore: true, percent: 50 })), coreThresholds: [880, 2460, 4500, 6000], electiveThresholds: [60, 160, 300, 400],
        corePoints: 590, electivePoints: 0, coreUnitsTotal: units.length, coreUnitsComplete: 0 },
      experienceGaps: exp.filter(c => units.includes(c.unit)), demonstrationGaps: dem.filter(g => units.includes(g.unit)) };
  };
  const run = (gd, n, extra = {}) => A.generateBatch({ gapData: gd, missingWeeks: weeks(n), config: { ...cfg, ...extra } });
  const sumH = (card) => r2rnd(workEntries(card).reduce((t, e) => t + e.minutes_worked, 0) / 60);
  return { RI31, cross31, cfg, weeks, account, run, sumH, el };
})();
// -- 31a. multi-line card: the first card carries three lines in three areas, in queue order, adding up to the week
{
  const r = C31.run(C31.account(), 12), p = r.plan[0];
  assert.deepStrictEqual(p.entries.map(e => [e.workArea, e.unit]), [['B', 'U2'], ['A', 'U1'], ['C', 'U4']], '31a: line 1 for the closest unit, then the next ones, on one card');
  assert.strictEqual(C31.sumH(r.cards[0]), 40, '31a: the lines add up to the week');
}
// -- 31b. the line for a unit is sized to finish it: exactly the hours to cross, and it closes the unit
{
  const r = C31.run(C31.account(['U1', 'U2', 'U4']), 4), a = r.plan[0].entries.find(e => e.workArea === 'A');
  assert.strictEqual(a.targetHours, C31.cross31(10), `31b: 10 points short -> ${C31.cross31(10)} h at the measured INTERMITTENT rate and 10 % margin`);
  assert.ok(a.closesUnits.includes('U1') && a.crosses, '31b: and that line closes U1');
}
// -- 31c. one line is booked against EVERY element it satisfies: B carries R1 and R2 and closes both of U2's elements
{
  const r = C31.run(C31.account(), 12), b = r.plan[0].entries[0];
  assert.deepStrictEqual([b.ranges, b.credits], [['R1', 'R2'], [0, 1]], '31c: one B line, both ranges, both elements booked');
  assert.ok(b.closesUnits.includes('U2'), '31c: so U2 closes on the first card with one line');
  assert.ok(r.plan.slice(1).every(p => p.entries.every(e => !(e.credits || []).some(g => g === 0 || g === 1))), '31c: and is never booked again');
}
// -- 31d. rolling: each week starts from the updated state, so finished units drop out and the queue moves on
{
  const r = C31.run(C31.account(), 12);
  const e4 = r.plan.map((p, i) => p.entries.some(e => (e.credits || []).includes(2)) ? i : -1).filter(i => i >= 0);
  assert.deepStrictEqual(e4, [0, 1], '31d: the twice-needed element goes on two different cards, one per card, then stops');
  assert.ok(r.plan[1].closesUnits.includes('U4'), '31d: U4 closes on the second card');
  assert.ok(r.plan.slice(1).every(p => p.entries.every(e => e.unit !== 'U1' && e.unit !== 'U2')), '31d: units finished on card 1 are never aimed at again');
  assert.deepStrictEqual(r.progress.remaining.units, [], '31d: every unit closes');
}
// -- 31e. a unit needing points in several areas gets them planned in EVERY area it needs (the cheapest 3 of its 4), at once
{
  const r = C31.run(C31.account(['U3']), 12), p = r.plan[0];
  assert.deepStrictEqual(p.entries.map(e => e.workArea).sort(), ['A', 'B', 'C'], '31e: the first card already climbs in A, B and C, spread across three lines');
  assert.ok(p.entries.every(e => e.hours >= 13 && e.hours <= 14), '31e: shared evenly, not a whole week in one area');
  const pts = r.progress.onceApproved.workAreaPoints;
  assert.ok(pts.A >= 150 && pts.B >= 60 && pts.C >= 60 && pts.E === 0, '31e: all three reach their mark; the far-away E is never used');
  assert.ok(r.progress.onceApproved.unitsClosed.includes('U3'), '31e: and U3 closes');
}
// -- 31f. no lost hours: every card adds up to its week, including the 48 h week whose only need takes 8.5 h (it was an 8.5 h card)
{
  const r = C31.run(C31.account(['U1']), 1, { hoursPerWeek: 48 });
  assert.strictEqual(C31.sumH(r.cards[0]), 48, '31f: 8.5 h to cross, the other 39.5 h kept on the card');
  assert.ok(r.plan[0].entries.slice(1).every(e => e.ordinary), '31f: as ordinary core work');
  const all = C31.run(C31.account(), 12);
  all.cards.forEach((c, i) => assert.strictEqual(C31.sumH(c), 40, `31f: card ${i} adds up to the week`));
}
// -- 31g. a week with nothing left to target still gets a normal card: ordinary work in the most-worked core areas, never excluded ones
{
  const r = C31.run(C31.account(), 12);
  const firstOrd = r.plan.findIndex(p => p.ordinary);
  assert.ok(firstOrd > 0 && r.cards.length === 12, '31g: no missing week');
  r.plan.slice(firstOrd).forEach((p, i) => {
    assert.ok(p.ordinary && p.entries.every(e => e.ordinary && e.unit === null && e.element === null && (e.credits || []).length === 0), '31g: ordinary lines aim at nothing');
    assert.deepStrictEqual(p.entries.map(e => e.workArea), ['D', 'A'], '31g: two lines, the most-worked core areas first');
    assert.strictEqual(C31.sumH(r.cards[firstOrd + i]), 40);
  });
  const ex = C31.run(C31.account(), 12, { excludeAreas: ['D'] });
  assert.ok(ex.plan.every(p => p.entries.every(e => e.workArea !== 'D')) && ex.cards.length === 12, '31g: an excluded area is never used, ordinary weeks included');
  const leaveWk = A.applyHours([{ start: '2027-01-04', end: '2027-01-10', worked: [8, 8, 8, 0, 0, 0, 0] }], C31.cfg);
  const lw = A.generateBatch({ gapData: C31.account([]), missingWeeks: leaveWk, config: C31.cfg });
  assert.deepStrictEqual(lw.cards[0].work_areas.map(w => [w.work_area, w.minutes_worked]), [['D', 720], ['A', 720], [LEAVE, 960]], '31g: nothing open at all: ordinary lines plus the leave line');
}
// -- 31h. the options work: lines per card, focus units, excluded areas
{
  const g = C31.account();
  const one = C31.run(g, 16, { maxEntries: 1 }), two = C31.run(g, 16, { maxEntries: 2 }), three = C31.run(g, 16);
  assert.ok(one.plan.every(p => p.entries.length === 1) && two.plan.every(p => p.entries.length <= 2) && two.plan.some(p => p.entries.length === 2), '31h: maxEntries 1 and 2 are kept');
  [one, two].forEach(r => assert.deepStrictEqual(r.progress.remaining.units, [], '31h: and everything still closes'));
  assert.ok(targeted(one) >= targeted(three), '31h: one line per card needs at least as many cards');
  assert.strictEqual(C31.run(g, 12, { focusUnits: ['U3'] }).plan[0].entries[0].unit, 'U3', '31h: a focus unit goes first');
  assert.ok(C31.run(g, 12, { excludeAreas: ['E'] }).plan.every(p => p.entries.every(e => e.workArea !== 'E')), '31h: an excluded area is never planned');
}
// -- 31i. plausible lines: a demonstration line is at least a working day and 2 h per range, and never stacks more than 12 ranges
{
  const many = C31.account(['U2']);
  many.demonstrationGaps = Array.from({ length: 14 }, (_, i) => C31.el(i, 'U2', 'S' + i, 'B', ['S' + i], 0, 1)).map(g => ({ ...g, minimumOccurrences: 1 }));
  const r = C31.run(many, 4);
  r.plan.forEach(p => p.entries.filter(e => e.ranges.length).forEach(e => {
    assert.ok(e.ranges.length <= A.MAX_RANGES_PER_LINE, `31i: ${e.ranges.length} ranges on one line`);
    assert.ok(e.hours >= Math.max(8, e.ranges.length * A.HOURS_PER_RANGE) - 1e-9, `31i: ${e.hours} h for ${e.ranges.length} ranges`);
  }));
  assert.ok(r.plan[0].entries[0].ranges.length === 12 && r.plan[1].entries.some(e => e.ranges.length === 2), '31i: the 13th and 14th wait for the next card');
  assert.deepStrictEqual(r.progress.remaining.units, [], '31i: and still close');
}
// -- 31j. the real September record: most planned cards carry two or three lines, every core unit closes, no line over the cap
{
  const g = A.extractGapData(LIVE_QUAL), wk = Array.from({ length: 60 }, (_, i) => { const f = (t) => new Date(t).toISOString().slice(0, 10), t0 = Date.UTC(2026, 8, 14) + i * 7 * 864e5; return { start: f(t0), end: f(t0 + 6 * 864e5) }; });
  const r = A.generateBatch({ gapData: g, missingWeeks: wk, config: { ...C31.cfg, supportFloor: 'Minimal' } });
  const t = r.plan.filter(p => !p.ordinary);
  assert.ok(t.filter(p => p.entries.length >= 2).length >= 0.7 * t.length, `31j: ${t.filter(p => p.entries.length >= 2).length} of ${t.length} planned cards carry 2 to 3 lines`);
  assert.deepStrictEqual(r.progress.remaining.units.filter(u => g.progress.coreUnits.includes(u)), [], '31j: every core unit closes');
  assert.ok(r.plan.every(p => p.entries.every(e => e.ranges.length <= A.MAX_RANGES_PER_LINE)), '31j: no line over the cap');
  console.log(`      September at MINIMAL: ${t.length} planned cards close every core unit (${t.filter(p => p.entries.length >= 2).length} with 2 to 3 lines)`);
}
ok('31. rolling multi-line planner: line 1 finishes the closest unit, the rest of the week goes to the next ones on the same card; each line booked against every element it satisfies; weeks roll on from the updated state; multi-area points planned in every area; no lost hours; empty weeks get ordinary cards; options and plausibility limits hold');
// ==== END CHECK 31

// ==== BEGIN CHECK 32 (self-contained like check 31: findings/2026-10-29-v140/mutate-safety.js runs each part on its own)
// ---- 32. Safety top-up (29/10/2026). On a VERIFIED formula account every line sized to cross a points mark gets one more hour at
//          its own rate, so ONE supervisor edit to that line (up to 60 minutes trimmed, hours rounded down to the hour, one 1.2-value
//          activity removed) still leaves the mark crossed. The hour comes out of the same week (no card grows); a week that cannot
//          afford it gets the plain 1 % crossing, flagged `thin`; a climbing line that would land inside the hour takes it from a
//          line that crosses nothing this week. Unverified accounts keep the 10 % margin and no top-up. Replayed with the
//          independent published-formula oracle (pubPts) from the WRITTEN minutes and activities. ----
const C32 = (() => {
  const RM = 1.564 * 16 / 15;                                                       // a standard MINIMAL line, published formula
  const weeks = (n, hours) => Array.from({ length: n }, (_, i) => { const f = (t) => new Date(t).toISOString().slice(0, 10), t0 = Date.UTC(2026, 10, 2) + i * 7 * 864e5; return { start: f(t0), end: f(t0 + 6 * 864e5), ...(hours ? { hours } : {}) }; });
  const approved = LIVE_CARDS.filter(c => c.status === 'APPROVED');
  const verifiedOf = (q, cards) => { const g = A.extractGapData(q); return { ...g, ...A.checkPointsModel(cards, g) }; };
  const opt = (workArea, points, pointsRequired) => ({ workArea, points, pointsRequired, shortfall: Math.max(0, pointsRequired - points) });
  // a hand-built VERIFIED formula account: U1 is 12 points short in A (7.5 h plain at MINIMAL, 8.5 h with the safety hour),
  // U2 needs B far away (climbs), U3 needs 2 of 2 areas: A 32 short (19.5 h plain, 20.5 h safe) and B far away
  const custom = (exp, pts, dem = []) => {
    const units = [...new Set(exp.map(c => c.unit).concat(dem.map(g => g.unit)))];
    return { pointsModel: 'published', pointsCheck: { status: 'verified', ratio: 1, formulaPoints: 1000 },
      progress: { workAreaPoints: { ...pts }, coreAreas: Object.keys(pts), coreUnits: units, units: units.map(unit => ({ unit, complete: false, isCore: true, percent: 50 })),
        coreThresholds: [880, 2460, 4500, 6000], electiveThresholds: [60, 160, 300, 400], corePoints: 588, electivePoints: 0, coreUnitsTotal: units.length, coreUnitsComplete: 0 },
      experienceGaps: exp, demonstrationGaps: dem };
  };
  const account = (units, pts = { A: 88, B: 0, D: 500 }) => custom([
    { unit: 'U1', isCore: true, minimumWorkAreas: 1, options: [opt('A', pts.A, 100)] },
    { unit: 'U2', isCore: true, minimumWorkAreas: 1, options: [opt('B', pts.B, 9999)] },
    { unit: 'U3', isCore: true, minimumWorkAreas: 2, options: [opt('A', pts.A, 32), opt('B', pts.B, 9999)] },
    { unit: 'U4', isCore: true, minimumWorkAreas: 1, options: [opt('A', pts.A, 95)] }].filter(c => units.includes(c.unit)), pts);
  const cfg = { supervisorId: 'sup-0001', hoursPerWeek: 40, supportFloor: 'Minimal', maxEntries: 3 };
  const run = (gd, wk, extra = {}) => A.generateBatch({ gapData: gd, missingWeeks: wk, config: { ...cfg, ...extra } });
  const minutesOf = (card) => workEntries(card).reduce((t, e) => t + e.minutes_worked, 0);
  return { RM, weeks, approved, verifiedOf, opt, custom, account, cfg, run, minutesOf };
})();
// -- 32a. real records, verified: every crossing line survives one edit to that line alone (or is flagged thin), and its cushion is reported right
{
  let safe = 0, thin = 0;
  [[LIVE_QUAL, C32.approved], [RAW_QUAL, C32.approved.filter(c => (c.approval_time || '') < '2026-07-05T24')]].forEach(([q, cards]) => ['Intermittent', 'Minimal', 'Constant'].forEach(floor => {
    const g = C32.verifiedOf(q, cards);
    assert.strictEqual(g.pointsCheck.status, 'verified', '32a: the fixture account is verified');
    const r = A.generateBatch({ gapData: g, missingWeeks: C32.weeks(60), config: { ...C32.cfg, supportFloor: floor } });
    const pts = { ...g.progress.workAreaPoints };
    const met = (c) => c.options.filter(o => (pts[o.workArea] || 0) >= o.pointsRequired).length >= c.minimumWorkAreas;
    r.plan.forEach((pl, i) => { if (pl.leave) return; workEntries(r.cards[i]).forEach((w, j) => {
      const e = pl.entries[j], before = pts[w.work_area] || 0, p = pubPts(w);
      const marks = g.experienceGaps.filter(c => !met(c)).flatMap(c => c.options).filter(o => o.workArea === w.work_area && before < o.pointsRequired && before + p >= o.pointsRequired).map(o => o.pointsRequired);
      assert.strictEqual(e.crosses, marks.length > 0, `32a: ${w.work_area} week ${pl.week.start}: crosses as the oracle sees it`);
      pts[w.work_area] = before + p;   // lines are booked in order, as eProfiling would add them
      if (!marks.length) return;
      const need = Math.max(...marks) - before, rate = pubRate(w.supervision_level) * pubFactor(w.activities.map(a => a.activity));
      assert.ok(Math.abs(e.cushion - (p - need)) < 1e-6, `32a: the reported cushion is the oracle's (${e.cushion} vs ${p - need})`);
      assert.ok(p >= need, `32a: ${w.work_area}: the line crosses at all (${p.toFixed(3)} >= ${need.toFixed(3)})`);
      if (e.thin) { thin++; assert.ok(e.cushion < rate, '32a: thin means under an hour to spare'); return; }
      safe++;
      const trimmed = pubPts({ ...w, minutes_worked: w.minutes_worked - 60 });
      const acts = w.activities.map(a => a.activity), drop = acts.includes('Hazard / risk assessment') ? acts.filter(a => a !== 'Hazard / risk assessment') : acts;
      const lessActs = pubPts({ ...w, activities: drop.map(a => ({ activity: a })) });
      assert.ok(trimmed >= need - 1e-9, `32a: ${w.work_area} week ${pl.week.start}: still crosses with 60 minutes trimmed (${trimmed.toFixed(3)} >= ${need.toFixed(3)})`);
      if (w.minutes_worked <= 88 * 60) assert.ok(lessActs >= need - 1e-9, `32a: ${w.work_area}: still crosses with one 1.2-value activity removed (a line up to 88 h)`);
    }); });
  }));
  assert.ok(safe >= 10, `32a: non-vacuous: ${safe} crossing lines with the safety hour (${thin} thin)`);
  console.log(`      verified Sept and July records, three support levels: ${safe} crossing lines carry the safety hour, ${thin} flagged thin`);
}
// -- 32b. no hours invented: every card still adds up to its week, demonstration lines keep their working day, nothing grows
{
  const g = C32.verifiedOf(LIVE_QUAL, C32.approved), wk = C32.weeks(30);
  const r = A.generateBatch({ gapData: g, missingWeeks: wk, config: C32.cfg });
  r.cards.forEach((c, i) => assert.strictEqual(C32.minutesOf(c), 2400, `32b: card ${i} adds up to the 40 h week`));
  r.plan.forEach(p => p.entries.filter(e => e.ranges.length).forEach(e => assert.ok(e.hours >= Math.max(8, e.ranges.length * A.HOURS_PER_RANGE) - 1e-9, `32b: a demonstration line keeps its working day (${e.hours} h, ${e.ranges.length} ranges)`)));
  const one = A.generateBatch({ gapData: g, missingWeeks: [{ start: '2026-09-14', end: '2026-09-20' }], config: { ...C32.cfg, supportFloor: 'Intermittent' } });
  assert.strictEqual(C32.minutesOf(one.cards[0]), 2400, '32b: the one-week Sept card is still 40 h');
  const dc = one.plan[0].entries.find(e => e.workArea === 'Develop and Connect Control Circuits');
  assert.deepStrictEqual([dc.hours, dc.thin], [20, true], '32b: the near miss behind two demonstration lines cannot have its hour (they keep their working day): plain 1 % crossing, flagged thin');
}
// -- 32c. unverified accounts are untouched: no top-up, never thin, sized at the 10 % margin as before
{
  assert.deepStrictEqual([A.safetyHours('published', 'verified'), A.safetyHours('published', 'pwr'), A.safetyHours('published', 'unchecked'), A.safetyHours('calibrated', 'calibrated'), A.safetyHours('measured'), A.safetyHours(undefined)],
    [1, 1, 0, 0, 0, 0], '32c: the safety hour only where the formula is verified on the account (or PWR detected)');
  const OTHER = { ...LIVE_QUAL, qualification_details: { ...LIVE_QUAL.qualification_details, code: 'UEE32220 - Non Simulated' } };
  [A.extractGapData(LIVE_QUAL), A.extractGapData(OTHER), { ...C32.account(['U1']), pointsCheck: { status: 'unchecked' } }].forEach((g, k) => {
    const r = A.generateBatch({ gapData: g, missingWeeks: C32.weeks(20), config: C32.cfg });
    assert.ok(r.plan.every(p => !p.thin && p.entries.every(e => !e.thin)), `32c: case ${k}: nothing is flagged thin without a verified formula`);
  });
  const u = A.generateBatch({ gapData: { ...C32.account(['U1']), pointsCheck: { status: 'unchecked' } }, missingWeeks: C32.weeks(1), config: C32.cfg }).plan[0].entries[0];
  assert.strictEqual(u.targetHours, Math.max(1, Math.ceil(12 * 1.10 / C32.RM * 2) / 2), '32c: unchecked: 12 x 1.10 / 1.6683 = 7.9 -> 8 h, no safety hour');
}
// -- 32d. the hour comes out of the same week: the next line gets less; a week too short for it gets the plain crossing, flagged
{
  const r = C32.run(C32.account(['U1', 'U2']), C32.weeks(1)), [a, b] = r.plan[0].entries;
  assert.deepStrictEqual([a.workArea, a.targetHours, b.workArea, b.hours], ['A', 8.5, 'B', 31.5], '32d: 12 points short: 7.3 h plain + 1 h = 8.5 h in A; the climbing line B gives the hour (31.5 h, not 32.5)');
  assert.ok(a.crosses && !a.thin && a.cushion >= C32.RM && a.closesUnits.includes('U1'), '32d: A crosses with at least an hour to spare and closes U1');
  assert.strictEqual(C32.minutesOf(r.cards[0]), 2400, '32d: the card is still 40 h');
  const s = C32.run(C32.account(['U1']), C32.weeks(1), { hoursPerWeek: 8 }), e = s.plan[0].entries[0];
  assert.deepStrictEqual([e.workArea, e.targetHours, e.hours, e.thin], ['A', 7.5, 8, true], '32d: an 8 h week: the 1 % crossing (7.5 h, the leftover half hour joins it), flagged thin');
  assert.ok(e.closesUnits.includes('U1') && C32.minutesOf(s.cards[0]) === 480, '32d: the unit still closes this week and the card is still 8 h');
  assert.ok(e.cushion < C32.RM && e.cushion > 0, '32d: thin = crossed with under an hour to spare');
  // one line past two marks (U4 at 95, U1 at 100): the cushion and the hour are measured from the HIGHER one
  const two = C32.run(C32.account(['U1', 'U4']), C32.weeks(1)).plan[0].entries.find(x => x.workArea === 'A');
  assert.ok(Math.abs(two.cushion - (88 + two.est - 100)) < 1e-9 && two.cushion >= C32.RM && two.closesUnits.length === 2, '32d: two marks on one line: cushion over the higher mark (100), at least an hour');
}
// -- 32f. a later requirement that changes a crossing line's activities (so its rate) gets the line re-sized WITH the hour
{
  // U1 is 12.37 points short in A and goes first (focus); U5's element then joins the same line and adds three 1.0-value activities, so
  // the line's rate drops from 1.6683 to 1.564 x 15.8 / 15 = 1.6474. 8.5 h was enough with the hour at the old rate, not at the new one.
  const el = { gapIndex: 0, unit: 'U5', isCore: true, element: 'E5', workArea: 'A', workAreas: ['A'], minimumSupport: 'CONSTANT', minimumOccurrences: 1, occurrencesMet: 0,
    roleSpecifics: ['Solder / de-solder', 'Access permit with LV isolations', 'Access permit with HV isolations'], equipmentCriteria: { mode: 'ranges', minOccurrences: 1, ranges: ['R1'] } };
  const g = C32.custom([{ unit: 'U1', isCore: true, minimumWorkAreas: 1, options: [C32.opt('A', 87.63, 100)] }], { A: 87.63, B: 0, D: 500 }, [el]);
  const r = C32.run(g, C32.weeks(1), { focusUnits: ['U1'] }), a = r.plan[0].entries.find(x => x.workArea === 'A');
  const w = workEntries(r.cards[0]).find(x => x.work_area === 'A');
  assert.ok(w.activities.length === 15 && (a.credits || []).includes(0), '32f: the element joined the points line (15 activities)');
  assert.deepStrictEqual([a.hours, a.thin], [9, false], '32f: re-sized to 9 h (12.37 x 1.01 / 1.6474 + 1 = 8.58 -> 9), not left at 8.5 h');
  assert.ok(pubPts({ ...w, minutes_worked: w.minutes_worked - 60 }) >= 12.37, '32f: and still crosses with an hour trimmed');
}
// -- 32g. the mid-climb hour is taken only from a line that crosses nothing this week, never from one that does
{
  // U6 needs all of A (25.5 short: 15.5 h plain, 16.5 h safe), B (24.5 short: 15 h plain, 16 h safe) and C (far away), 48 h a week:
  // even shares of 16 h land A inside its hour; B crosses this week with exactly its hour, so only C may give
  const g = C32.custom([{ unit: 'U6', isCore: true, minimumWorkAreas: 3, options: [C32.opt('A', 0, 25.5), C32.opt('B', 0, 24.5), C32.opt('C', 0, 9999)] }], { A: 0, B: 0, C: 0, D: 500 });
  const p = C32.run(g, C32.weeks(1), { hoursPerWeek: 48 }).plan[0], h = (k) => p.entries.find(x => x.workArea === k);
  assert.deepStrictEqual(['A', 'B', 'C'].map(k => h(k).hours), [16.5, 16, 15.5], '32g: A takes its half hour from C, not from B');
  assert.ok(h('A').crosses && h('B').crosses && !h('A').thin && !h('B').thin, '32g: A and B both cross with the hour to spare');
}
// -- 32e. mid-climb: a climbing line that passes its mark this week takes the rest of its safety hour from a line that crosses nothing yet
{
  const r = C32.run(C32.account(['U3'], { A: 0, B: 0, D: 500 }), C32.weeks(1)), p = r.plan[0];
  const a = p.entries.find(e => e.workArea === 'A'), b = p.entries.find(e => e.workArea === 'B');
  assert.deepStrictEqual([a.hours, b.hours], [20.5, 19.5], '32e: even shares (20 / 20) would land A inside its hour (19.5 h plain, 20.5 h safe), so B gives half an hour');
  assert.ok(a.crosses && !a.thin && a.cushion >= C32.RM, '32e: A crosses with the hour to spare');
  assert.strictEqual(C32.minutesOf(r.cards[0]), 2400, '32e: the card is still 40 h');
}
ok('32. safety top-up: on a verified account every crossing line has an extra hour at its own rate (survives 60 minutes trimmed or one 1.2 activity removed, replayed by the oracle) taken from the same week, or the plain crossing flagged thin when the week cannot afford it; climbing lines take it from lines that cross nothing; unverified accounts unchanged');
// ==== END CHECK 32

// ---- 33. Card period (v1.4.1, findings/2026-11-05-monthly-cards-report/). eProfiling's RTO setting "Allowed Card Duration" is ANY,
//          WEEKLY or MONTHLY (its RTO manual and card form). Smart Batch's Monday-Sunday cards suit WEEKLY and ANY; MONTHLY (or any value
//          it does not know) blocks before Review with eProfiling's own value in the message; a missing value is weekly. At send time a
//          monthly refusal, or the first two cards refused word for word, stops the batch. The Download log carries the settings and the
//          pre-flight problem texts, never a name or id. ----
{
  const sum = (cs) => ({ card_submission: cs });
  const MONTHLY_400 = 'API error 400: {"message":"Monthly card should start 1st of Month and end on the last day of the month."}';
  // reading the setting
  const wk = A.readCardDuration(sum({ card_duration: 'WEEKLY', missing_months: 0, missing_month_values: [] }));
  assert.deepStrictEqual([wk.value, wk.known, wk.supported], ['WEEKLY', true, true], '33: WEEKLY is supported');
  assert.deepStrictEqual([A.readCardDuration(sum({ card_duration: 'any' })).value, A.readCardDuration(sum({ card_duration: 'any' })).supported], ['ANY', true], '33: ANY (any dates) accepts weekly cards, case-insensitive');
  const mo = A.readCardDuration(sum({ card_duration: ' monthly ', missing_months: 3, missing_month_values: ['2026-08', '2026-09', 7, '2026-10'] }));
  assert.deepStrictEqual([mo.value, mo.known, mo.supported, mo.missingMonths, mo.missingMonthValues], ['MONTHLY', true, false, 3, ['2026-08', '2026-09', '2026-10']], '33: MONTHLY is not supported; its months are kept (strings only)');
  const odd = A.readCardDuration(sum({ card_duration: 'FORTNIGHTLY' }));
  assert.deepStrictEqual([odd.value, odd.supported], ['FORTNIGHTLY', false], '33: a value Smart Batch does not know is not supported');
  [null, {}, sum({}), sum({ card_duration: '' }), sum({ card_duration: 42 }), sum({ card_duration: null })].forEach((s, i) => {
    const cd = A.readCardDuration(s);
    assert.deepStrictEqual([cd.value, cd.known, cd.supported], ['WEEKLY', false, true], `33: missing or unreadable (${i}) is taken as weekly and never blocks`);
  });
  // the message names the setting in plain words and in eProfiling's own value
  assert.strictEqual(A.cardDurationMessage(wk), '', '33: nothing to say for a weekly account');
  assert.ok(/monthly cards/.test(A.cardDurationMessage(mo)) && /card setting: MONTHLY/.test(A.cardDurationMessage(mo)) && /weekly cards only/.test(A.cardDurationMessage(mo)) && /refuse every one/.test(A.cardDurationMessage(mo)), '33: the monthly message');
  assert.ok(/card setting: FORTNIGHTLY/.test(A.cardDurationMessage(odd)) && !/monthly/.test(A.cardDurationMessage(odd)), '33: another value is shown as it is');
  assert.ok(!/exemplar/i.test(A.cardDurationMessage(mo) + A.cardDurationMessage(odd)), '33: no trademark');
  // pre-flight: one blocking problem for the whole batch on a monthly account; weekly, ANY and "not given" change nothing
  const g = A.extractGapData(LIVE_QUAL);
  const r = A.generateBatch({ gapData: g, missingWeeks: manyWeeks(6), config: cfg40 });
  const base = A.checkCards(r.cards, {});
  [wk, A.readCardDuration(sum({ card_duration: 'ANY' })), A.readCardDuration(null), undefined].forEach(cd => assert.deepStrictEqual(A.checkCards(r.cards, { cardDuration: cd }), base, '33: a weekly account\'s pre-flight is unchanged'));
  const mp = A.checkCards(r.cards, { cardDuration: mo });
  assert.deepStrictEqual(mp.filter(p => p.kind === 'duration').map(p => [p.block, p.text]), [[true, A.cardDurationMessage(mo)]], '33: exactly one blocking "duration" problem with the message');
  assert.deepStrictEqual(mp.filter(p => p.kind !== 'duration'), base, '33: the other checks still run');
  assert.deepStrictEqual(A.checkCards([], { cardDuration: mo }), [], '33: no cards, no problem');
  // eProfiling's own words out of a failed call
  assert.strictEqual(A.apiErrorMessage(MONTHLY_400), 'Monthly card should start 1st of Month and end on the last day of the month.', '33: the JSON message');
  assert.strictEqual(A.apiErrorMessage('API error 500: boom'), 'boom', '33: a plain body');
  assert.strictEqual(A.apiErrorMessage('Not authenticated'), 'Not authenticated', '33: anything else as it was');
  // the send-time stop
  const f = (status, error) => ({ ok: false, status, error }), s = { ok: true };
  assert.deepStrictEqual(A.batchStopReason([f(400, MONTHLY_400)]), { reason: 'card_duration', message: A.apiErrorMessage(MONTHLY_400) }, '33: the first monthly refusal stops at once');
  assert.deepStrictEqual(A.batchStopReason([s, s, f(400, MONTHLY_400)]).reason, 'card_duration', '33: so does a later one');
  assert.strictEqual(A.batchStopReason([f(500, MONTHLY_400)]), null, '33: only a 400 is a refusal');
  const X = 'API error 400: {"message":"Some rule"}';
  assert.strictEqual(A.batchStopReason([f(400, X)]), null, '33: one refusal of another kind does not stop the batch');
  assert.deepStrictEqual(A.batchStopReason([f(400, X), f(400, X)]), { reason: 'same_refusal', message: 'Some rule' }, '33: the first two refused word for word stop it');
  assert.strictEqual(A.batchStopReason([f(400, X), f(400, 'API error 400: {"message":"Other"}')]), null, '33: two different refusals do not');
  assert.strictEqual(A.batchStopReason([s, f(400, X), f(400, X)]), null, '33: nor two identical ones after a card went in');
  assert.strictEqual(A.batchStopReason([f(500, 'API error 500: x'), f(500, 'API error 500: x')]), null, '33: nor two server errors');
  assert.strictEqual(A.batchStopReason([s]), null, '33: nor a success');
  assert.strictEqual(A.SAME_REFUSAL_STOP, 2);
  // the Download log lines: the new fields, and nothing identifying
  const line = A.diagAccountLine({ qualification: 'UEE30820 - Non Simulated', cardDuration: mo, orgFlags: ['host_employer', 'mandatory_work_area_note'], summaryFields: ['card_duration', 'missing_month_values', 'missing_months'], missingWeeks: 44, pointsModel: 'measured', pointsCheck: '' });
  ['qualification UEE30820 - Non Simulated', 'card period MONTHLY', 'NOT SUPPORTED', 'missing weeks 44', 'missing months 3 (3: 2026-08, 2026-09, 2026-10)', 'points measured', 'org settings on: host_employer mandatory_work_area_note', 'summary fields: card_duration missing_month_values missing_months']
    .forEach(t => assert.ok(line.includes(t), `33: the account line has "${t}": ${line}`));
  assert.ok(A.diagAccountLine({ cardDuration: A.readCardDuration(null) }).includes('card period WEEKLY (not given, taken as weekly)'), '33: a missing period says so');
  assert.ok(!A.diagAccountLine({}).includes('undefined') && A.diagAccountLine({}).includes('org settings on: none read'), '33: no "undefined" when nothing was read');
  const bad = JSON.parse(JSON.stringify(r.cards.slice(0, 2)));
  bad.forEach(c => c.work_areas[0].activities.push({ activity: 'Made up' }));
  const pl = A.diagProblemLines(A.checkCards(bad, { catalogue: { workAreas: null, activities: { Plan: A.STANDARD_ACTIVITIES } }, cardDuration: mo }));
  assert.deepStrictEqual(pl, [`1x blocks duration: ${A.cardDurationMessage(mo)}`, '2x warns activity: "Made up" is not in eProfiling\'s activity list.'], '33: one line per distinct problem with its count, kind and text');
  assert.strictEqual(A.diagProblemLines(Array.from({ length: 20 }, (_, i) => ({ block: false, kind: 'k', text: 't' + i }))).length, 13, '33: capped, with an "and N more" line');
}
ok('33. card period: WEEKLY and ANY build, MONTHLY or an unknown value blocks with eProfiling\'s own value, missing is weekly; a monthly refusal or two identical first refusals stop the send; the log has the settings and problem texts');

// ---- 34. Date handling audit (v1.4.1, item 2 of the 05/11/2026 report). Cards carry eProfiling's own week strings and every day count
//          is UTC, so year ends, leap days and daylight saving cannot move a card. Checked in this process and again in child processes
//          set to time zones with daylight saving (Adelaide, and Santiago where the clocks change at midnight). ----
{
  // a 44-card batch (the size of the reported one) from 14 Sep 2026: crosses the October DST change and the new year
  const weeks = manyWeeks(44);
  const r = A.generateBatch({ gapData: A.extractGapData(LIVE_QUAL), missingWeeks: weeks, config: cfg40 });
  assert.strictEqual(r.cards.length, 44, '34: 44 weeks, 44 cards');
  r.cards.forEach((c, i) => {
    assert.strictEqual(c.start_time, `${weeks[i].start}T00:00:00`, `34: card ${i} starts on its week's own date`);
    assert.strictEqual(c.end_time, `${weeks[i].end}T23:59:59.999999999`, `34: card ${i} ends on its week's own date`);
    const s = Date.parse(weeks[i].start + 'T00:00:00Z'), e = Date.parse(weeks[i].end + 'T00:00:00Z');
    assert.ok(new Date(s).getUTCDay() === 1 && e - s === 6 * 864e5, `34: card ${i} runs Monday to Sunday`);
  });
  assert.ok(r.cards.some(c => c.start_time.startsWith('2026-12-28') && c.end_time.startsWith('2027-01-03')), '34: the year-end week is one card, as eProfiling lists it');
  assert.deepStrictEqual(A.checkCards(r.cards, {}).filter(p => p.kind === 'day'), [], '34: no week is short of days (DST, year end)');
  // a week of exactly 7 x 24 h on one line is allowed whatever the week; one minute more is not
  [['2026-09-28', '2026-10-04'], ['2026-03-30', '2026-04-05'], ['2026-12-28', '2027-01-03'], ['2028-02-28', '2028-03-05'], ['2026-03-23', '2026-03-29']].forEach(([s, e]) => {
    const card = (m) => ({ start_time: `${s}T00:00:00`, end_time: `${e}T23:59:59.999999999`, work_areas: [{ work_area: 'A', minutes_worked: m, activities: [] }] });
    assert.deepStrictEqual(A.checkCards([card(7 * 24 * 60)], {}).filter(p => p.kind === 'day'), [], `34: ${s} has 7 days`);
    assert.strictEqual(A.checkCards([card(7 * 24 * 60 + 1)], {}).filter(p => p.kind === 'day').length, 1, `34: ${s} has no 8th day`);
  });
  // holiday calendar: two editions meeting inside a week cover it together (before v1.4.1 one edition had to hold the whole week, so
  // New Year's Day was not taken off); a gap, a bad date or no calendar is still "uncovered"
  const cal = { editions: [{ covers: { from: '2026-01-01', to: '2026-12-30' } }, { covers: { from: '2026-12-31', to: '2027-12-31' } }],
    days: [{ date: '2027-01-01', weekday: 'Fri', category: 'public_holiday', name: "New Year's Day" }] };
  const [ny] = A.applyCalendar([{ start: '2026-12-28', end: '2027-01-03' }], cal, cfg40);
  assert.deepStrictEqual([ny.uncovered, ny.hours, ny.offHours, ny.offDays.map(d => d.label)], [false, 32, 8, ["New Year's Day"]], '34: a week across two editions is covered and the holiday is off');
  const gap = { ...cal, editions: [{ covers: { from: '2026-01-01', to: '2026-12-29' } }, { covers: { from: '2026-12-31', to: '2027-12-31' } }] };
  assert.strictEqual(A.applyCalendar([{ start: '2026-12-28', end: '2027-01-03' }], gap, cfg40)[0].uncovered, true, '34: a day no edition covers leaves the week uncovered');
  assert.deepStrictEqual([A.calendarCovers(cal, 'x', '2027-01-03'), A.calendarCovers(null, '2026-12-28', '2027-01-03'), A.calendarCovers(cal, '2027-01-03', '2026-12-28')], [false, false, false], '34: a bad date, no calendar or a reversed week is never covered');
  assert.strictEqual(A.applyCalendar([{ start: '2026-04-06', end: '2026-04-12' }], CAL, cfg40)[0].hours, 24, '34: the real SA calendar is unchanged (Easter Monday + RDO)');
  // the same checks in daylight-saving time zones, in fresh processes (the zone is read when the process starts)
  const { execFileSync } = require('child_process');
  const probe = `const A=require(${JSON.stringify(require.resolve('./algorithm.js'))});
    const days=(s,e)=>A.checkCards([{start_time:s+'T00:00:00',end_time:e+'T23:59:59.999999999',work_areas:[{work_area:'A',minutes_worked:7*24*60+1,activities:[]}]}],{}).filter(p=>p.kind==='day').map(p=>p.text);
    const f=A.forecastFinish({gapData:A.extractGapData(require(${JSON.stringify(require.resolve('./__fixtures__/quals-2026-09.json'))})),missingWeeks:[],config:{supervisorId:'s',hoursPerWeek:40,supportFloor:'Intermittent'},from:'2026-10-03'});
    const cal={editions:[{covers:{from:'2026-01-01',to:'2026-12-30'}},{covers:{from:'2026-12-31',to:'2027-12-31'}}]};
    console.log(JSON.stringify({dst:days('2026-09-28','2026-10-04'),santiago:days('2026-08-31','2026-09-06'),apr:days('2026-03-30','2026-04-05'),fin:f&&f.finishDate,cov:A.calendarCovers(cal,'2026-09-28','2026-10-04')&&A.calendarCovers(cal,'2026-12-28','2027-01-03')}));`;
  const outs = ['Australia/Adelaide', 'America/Santiago', 'UTC'].map(TZ => JSON.parse(execFileSync(process.execPath, ['-e', probe], { env: { ...process.env, TZ } }).toString()));
  outs.forEach((o, i) => {
    assert.deepStrictEqual([o.dst.length, o.santiago.length, o.apr.length], [1, 1, 1], `34: zone ${i}: 7 days in every DST week, the 8th refused`);
    assert.ok(o.dst[0].includes('7 days') && o.santiago[0].includes('7 days') && o.apr[0].includes('7 days'), `34: zone ${i}: "7 days" in the text`);
    assert.strictEqual(new Date(o.fin + 'T00:00:00Z').getUTCDay(), 0, `34: zone ${i}: the forecast ends on a Sunday`);
    assert.strictEqual(o.cov, true, `34: zone ${i}: calendar coverage is zone-free`);
  });
  assert.deepStrictEqual(outs[0], outs[1], '34: Adelaide and Santiago agree');
  assert.deepStrictEqual(outs[0], outs[2], '34: and agree with UTC');
}
ok('34. dates: a 44-week batch across DST and the year end keeps eProfiling\'s own Monday-Sunday weeks; day counts and calendar coverage are zone-free (Adelaide, Santiago, UTC); two holiday editions meeting mid-week cover the week');

// ==== v1.5.0 PERIOD-AWARE CARDS (findings/2026-11-06-period-aware-cards/report.md). Checks 35 to 40. The monthly and fortnightly
//      fixtures are SYNTHETIC (period-*.json, make-fixtures.js): eProfiling's shapes, values unverified on a real account. Expected values
//      below are written out by hand (month lengths, weekdays, holiday dates), never computed with the code under test. ====
const PM = require('./__fixtures__/period-monthly.json'), PF = require('./__fixtures__/period-fortnightly.json');
const sumOf = (cs) => ({ card_submission: cs });
const detOf = (value, spans) => A.detectCardPeriod({ cardDuration: value === undefined ? A.readCardDuration(null) : A.readCardDuration(sumOf({ card_duration: value })), recentCards: spans || [] });
const spn = (start, end, status = 'APPROVED', hours = 40) => ({ start, end, status, hours });
const WK = (s) => spn(s, new Date(Date.parse(s + 'T00:00:00Z') + 6 * 864e5).toISOString().slice(0, 10));
const FN = (s) => spn(s, new Date(Date.parse(s + 'T00:00:00Z') + 13 * 864e5).toISOString().slice(0, 10), 'APPROVED', 80);
const MO = (ym, last) => spn(`${ym}-01`, `${ym}-${last}`, 'APPROVED', 160);
const cfgM = { ...cfg40, dayHours: [8, 8, 8, 8, 8, 0, 0] };

// ---- 35. Detection: the RTO setting and the account's own recent cards, both reported with the decision and its confidence ----
{
  assert.deepStrictEqual(['2026-02-01|2026-02-28', '2028-02-01|2028-02-29', '2026-04-01|2026-04-30', '2026-12-01|2026-12-31', '2026-09-14|2026-09-20', '2026-09-14|2026-09-27',
    '2026-09-15|2026-09-21', '2026-02-01|2026-02-27', '2028-02-01|2028-02-28', '2026-09-14|2026-09-13', 'x|2026-01-01'].map(k => A.spanKind(...k.split('|'))),
  ['month', 'month', 'month', 'month', 'week', 'fortnight', 'other', 'other', 'other', 'other', 'other'], '35: spans: whole months (28/29/30/31 days), Monday weeks and fortnights; anything else is other');
  // the setting decides when it is WEEKLY or MONTHLY; history only confirms (and is reported)
  const months = [MO('2026-08', '31'), MO('2026-07', '31'), MO('2026-06', '30')], weeks8 = ['2026-10-19', '2026-10-12', '2026-10-05', '2026-09-28', '2026-09-21', '2026-09-14', '2026-09-07', '2026-08-31'].map(WK);
  let d = detOf('MONTHLY', weeks8);
  assert.deepStrictEqual([d.period, d.blocked, d.confidence, d.decision, d.setting, d.history.majority, d.history.used], ['month', false, 'high', 'setting', { value: 'MONTHLY', known: true }, 'week', 8], '35: MONTHLY decides even against weekly history, and both are reported');
  assert.ok(/monthly cards only/.test(d.reason) && d.notes.some(t => /setting decides/.test(t)) && d.notes.some(t => /not been tried on a real monthly account/.test(t)), '35: and says so, with the unverified note');
  d = detOf('WEEKLY', months);
  assert.deepStrictEqual([d.period, d.confidence, d.decision], ['week', 'high', 'setting'], '35: WEEKLY decides');
  // ANY or not given: the history vote (the most recent 8 cards), weekly when there is none
  assert.deepStrictEqual([detOf('ANY').period, detOf('ANY').decision, detOf('ANY').confidence, detOf(undefined).period, detOf(undefined).decision], ['week', 'default', 'low', 'week', 'default'], '35: no cards: weekly, and it says so');
  assert.ok(/no cards yet/.test(detOf('ANY').reason) && /didn't say/.test(detOf(undefined).reason), '35: the default is explained');
  assert.deepStrictEqual([detOf('ANY', weeks8).period, detOf('ANY', weeks8).confidence, detOf('ANY', months).period, detOf(undefined, months).period, detOf(undefined, months).decision], ['week', 'medium', 'month', 'month', 'history'], '35: ANY or not given follow the majority of the cards');
  assert.ok(/3 of your last 3 cards are calendar months/.test(detOf('ANY', months).reason), '35: the reason counts the cards: ' + detOf('ANY', months).reason);
  // the window: only the 8 most recent cards vote (12 old months then 8 newer weeks -> weekly), given in any order
  const old = Array.from({ length: 12 }, (_, i) => MO(`2025-${String(i + 1).padStart(2, '0')}`, ['31', '28', '31', '30', '31', '30', '31', '31', '30', '31', '30', '31'][i]));
  d = detOf('ANY', [...old, ...weeks8].reverse());
  assert.deepStrictEqual([d.period, d.history.used, d.history.counts.month], ['week', 8, 0], '35: only the 8 most recent cards vote');
  // ties and odd cards: weekly, which ANY accepts, low confidence
  d = detOf('ANY', [weeks8[0], months[0]]);
  assert.deepStrictEqual([d.period, d.decision, d.confidence, d.history.majority], ['week', 'fallback', 'low', null], '35: a tie has no majority: weekly, low');
  d = detOf('ANY', [spn('2026-09-02', '2026-09-10'), spn('2026-08-02', '2026-08-10'), WK('2026-07-06')]);
  assert.deepStrictEqual([d.period, d.decision], ['week', 'fallback'], '35: mostly odd cards: weekly');
  assert.ok(/don't follow one weekly, fortnightly or monthly pattern/.test(d.reason) && /which your RTO also accepts/.test(d.reason), '35: explained');
  // fortnights: only under ANY, only lined up
  const fns = ['2026-10-12', '2026-09-28', '2026-09-14', '2026-08-31'].map(FN);
  d = detOf('ANY', fns);
  assert.deepStrictEqual([d.period, d.decision, d.confidence, d.anchor], ['fortnight', 'history', 'low', '2026-10-12'], '35: ANY + lined-up fortnights: fortnight, low confidence, anchored on the latest');
  assert.ok(/submit fortnightly/.test(d.reason) && d.notes.some(t => /no fortnightly setting/.test(t)), '35: said plainly, with the unverified note');
  d = detOf('ANY', [FN('2026-10-12'), FN('2026-09-21'), FN('2026-09-07')]);
  assert.deepStrictEqual([d.period, d.decision, d.anchor], ['week', 'fallback', null], '35: fortnights that do not line up: no guess, weekly');
  assert.ok(/do not line up/.test(d.reason), '35: explained');
  d = detOf(undefined, fns);
  assert.deepStrictEqual([d.period, d.decision], ['week', 'fallback'], '35: fortnights with no setting given: weekly (only ANY can take them)');
  // a value Smart Batch does not know: every recent card (3+) agreeing on a week or a month, else blocked with eProfiling's value
  d = detOf('FORTNIGHTLY');
  assert.deepStrictEqual([d.period, d.blocked, d.decision], [null, true, 'blocked'], '35: unknown value, no cards: blocked');
  assert.ok(/card setting: FORTNIGHTLY/.test(d.message) && /does not support yet/.test(d.message) && !/exemplar/i.test(d.message), '35: the v1.4.1-style message');
  assert.strictEqual(detOf('DAILY', months).period, 'month', '35: unknown value + 3 of 3 monthly cards: monthly');
  assert.strictEqual(detOf('DAILY', months).confidence, 'low', '35: low confidence');
  assert.strictEqual(detOf('DAILY', months.slice(0, 2)).blocked, true, '35: two cards are not enough');
  assert.strictEqual(detOf('DAILY', [...months, weeks8[0]]).blocked, true, '35: mixed cards: blocked');
  assert.strictEqual(detOf('DAILY', fns).blocked, true, '35: unanimous fortnights under an unknown value: blocked (no fortnight rule is known)');
  // the Plan options override: only where eProfiling accepts both (ANY), only weekly or monthly
  const anyW = detOf('ANY', weeks8);
  assert.deepStrictEqual([A.overridePeriod(anyW, 'month').period, A.overridePeriod(anyW, 'month').decision, A.overridePeriod(anyW, 'fortnight'), A.overridePeriod(anyW, 'auto')], ['month', 'override', anyW, anyW], '35: ANY: weekly or monthly by choice');
  [detOf('MONTHLY'), detOf('WEEKLY'), detOf(undefined, weeks8), detOf('FORTNIGHTLY')].forEach(x => assert.strictEqual(A.overridePeriod(x, x.period === 'week' ? 'month' : 'week'), x, '35: no override where eProfiling decides'));
  // the fixtures: the monthly account by its setting, the fortnightly one by its cards (dates and hours only leave content.js)
  const spansM = A.cardSpans(PM.cards), spansF = A.cardSpans(PF.cards);
  assert.ok(spansF.every(s => Object.keys(s).join() === 'start,end,status,hours'), '35: card spans carry dates, status and hours only');
  assert.strictEqual(A.detectCardPeriod({ cardDuration: A.readCardDuration(PM.summary), recentCards: spansM }).period, 'month', '35: monthly fixture');
  const dF = A.detectCardPeriod({ cardDuration: A.readCardDuration(PF.summary), recentCards: spansF });
  assert.deepStrictEqual([dF.period, dF.anchor, dF.history.counts], ['fortnight', '2026-06-29', { week: 1, fortnight: 7, month: 0, other: 0 }], '35: fortnightly fixture');
  // The maintainer's real account history (September snapshot: 178 weekly cards and two long backfills) votes weekly
  assert.strictEqual(detOf(undefined, A.cardSpans(LIVE_CARDS)).period, 'week', '35: the real weekly history votes weekly');
  assert.ok(/^period month by setting \(confidence high\); setting MONTHLY; history 4 cards: 0 week, 0 fortnight, 4 month, 0 other; cap 10 h a day \(default, unverified\)$/.test(A.diagPeriodLine(A.detectCardPeriod({ cardDuration: A.readCardDuration(PM.summary), recentCards: spansM }), A.periodHourCap('month', []))), '35: the log line');
}
ok('35. card period detection: WEEKLY / MONTHLY settings decide; ANY or not given follow the last 8 cards (ties, odd cards and no cards -> weekly, low); fortnights only under ANY and only lined up; an unknown value needs 3+ agreeing cards or blocks; override only under ANY');

// ---- 36. Period dates: eProfiling's missing months, month lengths, the year end, fortnight pairs, and the same in DST time zones ----
{
  assert.deepStrictEqual(['2026-10', '2026-1', '2026-10-01', ' 2027-02', '10-2026', '2026-13', '2026-00', '', null, 202610, '2026-100'].map(v => A.parseMonthValue(v)),
    [{ start: '2026-10-01', end: '2026-10-31' }, { start: '2026-01-01', end: '2026-01-31' }, { start: '2026-10-01', end: '2026-10-31' }, { start: '2027-02-01', end: '2027-02-28' }, null, null, null, null, null, null, null],
    '36: "<year>-<month>" as eProfiling\'s dashboard reads it; anything else is not a month');
  const mm = A.missingMonthsFrom(['2026-12', '2026-11', '2026-11', '2027-01', 'junk', '2026-10'], { from: '2026-10-15', to: '2027-01-02', cards: [{ start_time: '2026-11-01T00:00:00' }] });
  assert.deepStrictEqual(mm.map(m => m.start), ['2026-10-01', '2026-12-01', '2027-01-01'], '36: overlap the range, once each, oldest first, never one that already has a card');
  const det = detOf('MONTHLY');
  const months = A.missingMonthsFrom(['2027-01', '2027-02', '2028-02', '2026-04', '2026-12', '2026-11'], {});
  const ps = A.buildPeriods(det, { months, notAfter: '2028-12-31', trainingStart: '2026-04-15' });
  assert.deepStrictEqual(ps.map(p => [p.start, p.end, p.days, p.activeFrom || '']), [['2026-04-01', '2026-04-30', 30, '2026-04-15'], ['2026-11-01', '2026-11-30', 30, ''], ['2026-12-01', '2026-12-31', 31, ''],
    ['2027-01-01', '2027-01-31', 31, ''], ['2027-02-01', '2027-02-28', 28, ''], ['2028-02-01', '2028-02-29', 29, '']], '36: 28, 29, 30 and 31-day months, December to January, a part first month');
  assert.deepStrictEqual(A.buildPeriods(det, { months, notAfter: '2026-12-30' }).map(p => p.start), ['2026-04-01', '2026-11-01'], '36: a month that has not ended is left for later');
  const der = A.buildPeriods(det, { weeks: [{ start: '2026-09-28', end: '2026-10-04' }, { start: '2026-10-05', end: '2026-10-11' }], months: [], notAfter: '2026-11-04' });
  assert.deepStrictEqual(der.map(p => [p.start, p.end, p.derived]), [['2026-09-01', '2026-09-30', true], ['2026-10-01', '2026-10-31', true]], '36: no missing months listed: the months the missing weeks touch, marked derived');
  const wk = [{ start: '2026-09-14', end: '2026-09-20' }];
  assert.strictEqual(A.buildPeriods(detOf('WEEKLY'), { weeks: wk, months }), wk, '36: weekly: eProfiling\'s own missing weeks, the same array, untouched');
  assert.deepStrictEqual(A.buildPeriods(detOf('FORTNIGHTLY'), { weeks: wk }), [], '36: a blocked period builds nothing');
  // fortnights: pairs on the anchor; a half whose other half is taken stays a week; anchor in the past or the future both align
  const dF = detOf('ANY', ['2026-06-29', '2026-06-15'].map(FN));
  const fw = ['2026-07-13', '2026-07-20', '2026-07-27', '2026-08-17', '2026-08-24', '2026-08-31', '2026-12-21', '2026-12-28', '2027-01-04'].map(s => ({ start: s, end: new Date(Date.parse(s + 'T00:00:00Z') + 6 * 864e5).toISOString().slice(0, 10) }));
  const fp = A.buildPeriods(dF, { weeks: fw, notAfter: '2027-12-31' });
  assert.deepStrictEqual(fp.map(p => [p.start, p.end, p.kind || 'week', !!p.lone]), [['2026-07-13', '2026-07-26', 'fortnight', false], ['2026-07-27', '2026-08-02', 'week', true], ['2026-08-17', '2026-08-23', 'week', true],
    ['2026-08-24', '2026-09-06', 'fortnight', false], ['2026-12-21', '2026-12-27', 'week', true], ['2026-12-28', '2027-01-10', 'fortnight', false]], '36: aligned pairs (one across the year end), lone halves stay weeks');
  assert.deepStrictEqual(A.buildPeriods(dF, { weeks: fw, notAfter: '2027-01-08' }).map(p => p.start), ['2026-07-13', '2026-07-27', '2026-08-17', '2026-08-24', '2026-12-21'], '36: a fortnight still running waits, and so does a lone half of it');
  assert.deepStrictEqual(A.buildPeriods({ ...dF, anchor: '2027-02-22' }, { weeks: fw.slice(0, 2) }).map(p => p.start), ['2026-07-13'], '36: an anchor after the weeks aligns the same way');
  // the same month and fortnight maths in daylight-saving zones (Adelaide: Oct and Apr changes; Santiago: changes at midnight), fresh processes
  const { execFileSync } = require('child_process');
  const probe = `const A=require(${JSON.stringify(require.resolve('./algorithm.js'))});
    const cal=require(${JSON.stringify(require.resolve('./__fixtures__/calendar-sa-2026.json'))});
    const d=A.detectCardPeriod({cardDuration:A.readCardDuration({card_submission:{card_duration:'MONTHLY'}})});
    const m=A.applyCalendar(A.buildPeriods(d,{months:A.missingMonthsFrom(['2026-04','2026-09','2026-10','2026-12','2027-01'],{})}),cal,{dayHours:[8,8,8,8,8,0,0],skipPublicHolidays:true,skipRdos:true,skipShutdowns:true});
    const f=A.buildPeriods({...d,period:'fortnight',anchor:'2026-09-28'},{weeks:[{start:'2026-09-28',end:'2026-10-04'},{start:'2026-10-05',end:'2026-10-11'},{start:'2026-03-30',end:'2026-04-05'},{start:'2026-04-06',end:'2026-04-12'}]});
    console.log(JSON.stringify({m:m.map(p=>[p.start,p.end,p.days,p.worked.length,p.hours,p.offHours]),f:f.map(p=>[p.start,p.end,p.kind]),wd:['2026-10-04','2026-10-05','2026-04-05','2026-09-06'].map(A.weekdayOf)}));`;
  const outs = ['Australia/Adelaide', 'America/Santiago', 'UTC'].map(TZ => JSON.parse(execFileSync(process.execPath, ['-e', probe], { env: { ...process.env, TZ } }).toString()));
  assert.deepStrictEqual(outs[0], outs[1], '36: Adelaide and Santiago agree');
  assert.deepStrictEqual(outs[0], outs[2], '36: and agree with UTC');
  assert.deepStrictEqual(outs[0].m.map(x => x.slice(0, 4)), [['2026-04-01', '2026-04-30', 30, 30], ['2026-09-01', '2026-09-30', 30, 30], ['2026-10-01', '2026-10-31', 31, 31], ['2026-12-01', '2026-12-31', 31, 31], ['2027-01-01', '2027-01-31', 31, 31]], '36: DST months keep every day');
  assert.deepStrictEqual(outs[0].wd, [6, 0, 6, 6], '36: Sunday 4 Oct (DST starts), Monday 5 Oct, Sunday 5 Apr (DST ends), Sunday 6 Sep (Santiago) in every zone');
  assert.deepStrictEqual(outs[0].f, [['2026-03-30', '2026-04-12', 'fortnight'], ['2026-09-28', '2026-10-11', 'fortnight']], '36: fortnights across both DST changes');
}
ok('36. period dates: missing_month_values read as eProfiling\'s dashboard reads them; 28/29/30/31-day months, December to January, part months, months derived from weeks; fortnight pairs and lone weeks; identical in Adelaide, Santiago and UTC');

// ---- 37. Monthly hours: the normal week over every real day, calendar days off (real SA 2026 rows), Leave/Training for the shortfall ----
{
  const det = detOf('MONTHLY');
  const ms = (vals, extra = {}) => A.applyCalendar(A.buildPeriods(det, { months: A.missingMonthsFrom(vals, {}), ...extra }), CAL, cfgM);
  // weekdays by hand: Feb 2026 has 20, Apr 2026 22, Oct 2026 22, Jan 2026 22 (from Wednesday 14 Jan: 13 of them)
  const [feb, apr, oct] = ms(['2026-02', '2026-04', '2026-10']);
  assert.deepStrictEqual([feb.days, feb.worked.length, r2rnd(feb.normal.reduce((s, x) => s + x, 0))], [28, 28, 160], '37: February: 28 days, 20 weekdays x 8 h');
  // April 2026 (SA): Good Friday 3rd, Easter Monday 6th, Anzac Day Sat 25th (not a work day), and the calendar's RDOs
  const aprOff = apr.offDays.map(o => o.date);
  ['2026-04-03', '2026-04-06'].forEach(dt => assert.ok(aprOff.includes(dt), '37: April: ' + dt + ' off'));
  assert.ok(!aprOff.includes('2026-04-25'), '37: a Saturday holiday takes nothing off a Monday-Friday month');
  assert.deepStrictEqual([apr.hours + apr.offHours, apr.hours, apr.offHours], [176, 176 - 8 * aprOff.length, 8 * aprOff.length], '37: April: 176 normal hours, 8 h of leave per day off');
  assert.ok(oct.offDays.some(o => o.date === '2026-10-05' && /Labour Day/.test(o.label)), '37: October: Labour Day (Monday 5th, the day after DST starts) is off');
  const toggled = A.applyCalendar(A.buildPeriods(det, { months: A.missingMonthsFrom(['2026-04'], {}) }), CAL, { ...cfgM, skipRdos: false })[0];
  assert.ok(toggled.offDays.length < apr.offDays.length && toggled.offDays.every(o => o.label !== 'RDO'), '37: the toggles still apply per category');
  const uncovered = A.applyCalendar(A.buildPeriods(det, { months: A.missingMonthsFrom(['2026-04'], {}) }), null, cfgM)[0];
  assert.deepStrictEqual([uncovered.uncovered, uncovered.hours, uncovered.offHours], [true, 176, 0], '37: no calendar: the plain normal month, flagged uncovered');
  // a part month: nothing before the start date, neither work nor leave
  const [jan] = ms(['2026-01'], { trainingStart: '2026-01-14' });
  assert.deepStrictEqual([jan.normal.slice(0, 13).every(x => x === 0), r2rnd(jan.normal.reduce((s, x) => s + x, 0))], [true, 104], '37: from Wednesday 14 January: 13 weekdays x 8 h, nothing before');
  assert.ok(!jan.offDays.some(o => o.date < '2026-01-14') && jan.offDays.some(o => o.date === '2026-01-26'), '37: holidays before the start are not leave; Australia Day is');
  // the Hours step for a month: weekday boxes spread over the month equal the calendar's own days; typed weekend hours add work
  assert.deepStrictEqual(A.fillPeriodDays(apr, [8, 8, 8, 8, 8, 0, 0]), apr.worked, '37: the weekday boxes reproduce the month');
  const sat = A.applyHours([{ ...apr, worked: A.fillPeriodDays(apr, [8, 8, 8, 8, 8, 4, 0]) }], cfgM)[0];
  assert.deepStrictEqual([sat.hours, sat.offHours], [apr.hours + 4 * 4, apr.offHours - 4 * 4], '37: 4 h every Saturday of April (4 Saturdays) is work, and makes up that much of the days off (the weekly rule)');
  const short = A.applyHours([{ ...apr, worked: A.fillPeriodDays(apr, [8, 8, 8, 8, 4, 0, 0]) }], cfgM)[0];
  const fridaysWorked = ['2026-04-10', '2026-04-17', '2026-04-24'].filter(dt => !aprOff.includes(dt)).length;   // 3 Apr is Good Friday
  assert.ok(fridaysWorked >= 1, '37: some Fridays are worked');
  assert.deepStrictEqual([short.hours + short.offHours, short.offHours - apr.offHours], [176, 4 * fridaysWorked], '37: 4 h short on every Friday worked becomes leave');
  const bare = A.applyHours([{ start: '2026-02-01', end: '2026-02-28', kind: 'month' }], cfgM)[0];
  assert.deepStrictEqual([bare.hours, bare.normal.length], [160, 28], '37: applyHours alone works out a month\'s normal days');
  // the card carries the work lines plus one Leave/Training line, summing to the month
  const r = A.generateBatch({ gapData: A.extractGapData(LIVE_QUAL), missingWeeks: [apr], config: cfgM });
  const lines = r.cards[0].work_areas, leave = lines.filter(e => e.work_area === LEAVE);
  assert.deepStrictEqual([r.cards[0].start_time, r.cards[0].end_time], ['2026-04-01T00:00:00', '2026-04-30T23:59:59.999999999'], '37: the card runs the 1st to the last day');
  assert.deepStrictEqual([leave.length, leave[0].minutes_worked, r2rnd(lines.reduce((s, e) => s + e.minutes_worked, 0) / 60)], [1, apr.offHours * 60, 176], '37: work + leave = the normal month');
}
ok('37. monthly hours: the normal week over every real day, SA 2026 holidays and RDOs off by date (toggles, Saturday holidays, no calendar), part months, weekday boxes, Leave/Training for the shortfall');

// ---- 38. Planning by period: the rolling planner over monthly and fortnightly cards, waiting cards of any length, no double ups ----
{
  const g = verified(LIVE_QUAL);
  const ym = (i) => { const d = new Date(Date.UTC(2024, 10 + i, 1)); return d.toISOString().slice(0, 7); };
  const det = detOf('MONTHLY');
  const months = A.applyCalendar(A.buildPeriods(det, { months: A.missingMonthsFrom(Array.from({ length: 36 }, (_, i) => ym(i)), {}) }), null, cfgM);
  const scratch = A.generateBatch({ gapData: g, missingWeeks: months, config: cfgM });
  assert.strictEqual(scratch.cards.length, 36, '38: one card per month');
  scratch.cards.forEach((c, i) => {
    assert.strictEqual(A.spanKind(c.start_time.slice(0, 10), c.end_time.slice(0, 10)), 'month', `38: card ${i} is a calendar month`);
    assert.ok(workEntries(c).length <= 5, `38: card ${i}: at most 5 work lines (3 + 2 for a month)`);
    assert.strictEqual(r2rnd(c.work_areas.reduce((s, e) => s + e.minutes_worked, 0) / 60), months[i].hours + months[i].offHours, `38: card ${i} carries its month's hours`);
  });
  assert.ok(scratch.cards.some(c => workEntries(c).length > 3), '38: a month uses the extra lines');
  const core = new Set(g.progress.coreUnits);
  assert.deepStrictEqual(scratch.progress.remaining.units.filter(u => core.has(u)), [], '38: monthly cards close every core unit');
  assert.ok(scratch.plan.some(p => p.closesUnits.length), '38: and say which month closes which unit');
  // waiting MONTHLY cards: projected (hours credit their areas, a card counts once per element), never doubled up (the check 24 replay)
  const N = targeted(scratch);
  let prev = Infinity;
  [...new Set([0, 1, 2, 3, 6, N - 1, N])].filter(k => k >= 0 && k <= N).sort((x, y) => x - y).forEach(k => {
    const waiting = scratch.cards.slice(0, k).map(c => ({ ...c, status: 'SUBMITTED' }));
    const g2 = { ...g, demonstrationGaps: A.projectPendingOccurrences(waiting, g.demonstrationGaps), pendingPoints: A.projectPendingPoints(waiting, g) };
    const r = A.generateBatch({ gapData: g2, missingWeeks: months.slice(k), config: cfgM });
    replayNoDoubleUps(g, waiting, r, `monthly, ${k} waiting`, rawElsOf(LIVE_QUAL));
    assert.ok(targeted(r) <= prev, `38: monthly: new cards never rise as more months wait (${k} -> ${targeted(r)})`);
    assert.deepStrictEqual(r.progress.remaining.units.filter(u => core.has(u)), [], `38: monthly, ${k} waiting: still 100 %`);
    prev = targeted(r);
  });
  // a waiting monthly card's hours credit its areas: 160 h on one area at MINIMAL with one real activity = 160 x 1.564 points (oracle)
  const wcard = { status: 'SUBMITTED', start_time: '2026-03-01T00:00:00', end_time: '2026-03-31T23:59:59.999999999', work_areas: [{ work_area: g.progress.coreAreas[0], minutes_worked: 160 * 60, supervision_level: 'MINIMAL', activities: [{ activity: 'Obtain tools / materials' }] }] };
  assert.ok(Math.abs(A.projectPendingPoints([wcard], g).byArea[g.progress.coreAreas[0]] - pubPts(wcard.work_areas[0])) < 1e-9, '38: a waiting monthly card\'s hours credit its area');
  // the replay is not vacuous on months either: ignoring the waiting monthly cards is caught
  const waiting8 = scratch.cards.slice(0, Math.min(8, N - 1)).map(c => ({ ...c, status: 'SUBMITTED' }));
  assert.throws(() => replayNoDoubleUps(g, waiting8, A.generateBatch({ gapData: g, missingWeeks: months.slice(waiting8.length), config: cfgM }), 'blind monthly', rawElsOf(LIVE_QUAL)), /double up/, '38: a monthly plan blind to waiting cards double-ups');
  // FORTNIGHTS from the fixture: aligned 14-day cards (lone weeks stay 7 days), the fixture's own waiting cards planned around
  const spansF = A.cardSpans(PF.cards), dF = A.detectCardPeriod({ cardDuration: A.readCardDuration(PF.summary), recentCards: spansF });
  const weeksF = PF.summary.card_submission.missing_week_dates.map(s => { const [a, b] = s.split(' - '); return { start: a, end: b }; });
  const fps = A.applyCalendar(A.buildPeriods(dF, { weeks: weeksF, notAfter: '2026-11-04' }), CAL, cfgM);
  const waitingF = PF.cards.filter(c => c.status === 'SUBMITTED');
  const gF = { ...g, demonstrationGaps: A.projectPendingOccurrences(waitingF, g.demonstrationGaps), pendingPoints: A.projectPendingPoints(waitingF, g) };
  const rF = A.generateBatch({ gapData: gF, missingWeeks: fps, config: cfgM });
  assert.deepStrictEqual(rF.cards.map(c => A.spanKind(c.start_time.slice(0, 10), c.end_time.slice(0, 10))), fps.map(p => p.kind || 'week'), '38: fortnight cards where both weeks are missing, week cards for lone halves');
  assert.ok(A.cardsMatchPeriod(rF.cards, dF).ok && rF.cards.filter((c, i) => fps[i].kind === 'fortnight').length === 6 && rF.cards.length === 8, '38: every card keeps the fortnight rule (6 fortnights, 2 lone weeks: 17 Aug beside the waiting week, 19 Oct whose other half is not missing)');
  replayNoDoubleUps(g, waitingF, rF, 'fortnightly fixture', rawElsOf(LIVE_QUAL));
  assert.ok(rF.cards.every((c, i) => workEntries(c).length <= (fps[i].kind === 'fortnight' ? 4 : 3)), '38: a fortnight gets one more line, a week the usual 3');
  // the MONTHLY fixture end to end: its waiting monthly cards planned around, its missing months filled
  const wM = PM.cards.filter(c => c.status === 'SUBMITTED');
  const gM = { ...g, demonstrationGaps: A.projectPendingOccurrences(wM, g.demonstrationGaps), pendingPoints: A.projectPendingPoints(wM, g) };
  const pM = A.applyCalendar(A.buildPeriods(det, { months: A.missingMonthsFrom(PM.summary.card_submission.missing_month_values, { cards: PM.cards }), notAfter: '2026-11-04' }), CAL, cfgM);
  const rM = A.generateBatch({ gapData: gM, missingWeeks: pM, config: cfgM });
  assert.deepStrictEqual(rM.cards.map(c => c.start_time.slice(0, 7)), ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'], '38: the monthly fixture\'s six missing months');
  replayNoDoubleUps(g, wM, rM, 'monthly fixture', rawElsOf(LIVE_QUAL));
  // the forecast counts months (or fortnights) and ends on a month's last day (or a fortnight's second Sunday)
  const f = A.forecastFinish({ gapData: g, missingWeeks: months.slice(0, 2), config: cfgM, from: '2026-11-05', period: det });
  assert.ok(f.kind === 'month' && f.finishes && f.weeksAfterBatch > 0 && f.finishDate === A.lastOfMonth(f.finishDate), '38: the monthly forecast: ' + JSON.stringify(f));
  const ff = A.forecastFinish({ gapData: g, missingWeeks: [], config: cfgM, from: '2026-11-05', period: dF });
  assert.ok(ff.kind === 'fortnight' && ff.finishes && A.weekdayOf(ff.finishDate) === 6 && (Date.parse(ff.finishDate) - Date.parse('2026-06-29') + 864e5) % (14 * 864e5) === 0, '38: the fortnightly forecast ends on an aligned second Sunday: ' + ff.finishDate);
}
ok('38. planning by period: monthly cards (5 lines) close every core unit; waiting monthly and fortnightly cards are planned around with no double up (replay, and a blind plan is caught); fortnight cards stay aligned; forecasts count months and fortnights');

// ---- 39. Pre-flight: the period rule, the self-heal, the hour cap, and the send's canary ----
{
  const g = A.extractGapData(LIVE_QUAL), detM = detOf('MONTHLY'), detW = detOf('WEEKLY');
  const weekly = A.applyCalendar(manyWeeks(9), null, cfgM);
  const rw = A.generateBatch({ gapData: g, missingWeeks: weekly, config: cfgM });
  // weekly cards against a monthly decision: every one is a blocking 'period' problem; weekly cards on a weekly account: none
  const pp = A.checkCards(rw.cards, { period: detM }).filter(p => p.kind === 'period');
  assert.ok(pp.length === 9 && pp.every(p => p.block && /1st to the last day/.test(p.text)), '39: weekly cards on a monthly account block, card by card');
  assert.deepStrictEqual(A.checkCards(rw.cards, { period: detW }), A.checkCards(rw.cards, {}), '39: a weekly account\'s pre-flight is unchanged by the period');
  assert.deepStrictEqual(A.checkCards(rw.cards, { period: detOf('FORTNIGHTLY') }).filter(p => p.kind === 'period').map(p => [p.block, p.text]), [[true, detOf('FORTNIGHTLY').message]], '39: an unknown period: one blocking problem with the message');
  // SELF-HEAL: plan from weekly periods on a monthly account -> rebuilt as months from the sources, every card fits, nothing blocks
  const sources = { weeks: manyWeeks(9), months: [], notAfter: '2026-12-31' };
  const h = A.healPlan({ gapData: g, periods: weekly, config: cfgM, det: detM, sources, prepare: (p) => A.applyCalendar(p, CAL, cfgM) });
  assert.deepStrictEqual([h.healed, h.was.bad.length, h.was.bad[0].start, h.check.ok], [true, 9, '2026-09-14', true], '39: the weekly cards were caught and rebuilt');
  assert.deepStrictEqual(h.result.cards.map(c => [c.start_time.slice(0, 10), c.end_time.slice(0, 10)]), [['2026-09-01', '2026-09-30'], ['2026-10-01', '2026-10-31'], ['2026-11-01', '2026-11-30']], '39: as the calendar months those weeks touch');
  assert.deepStrictEqual(A.checkCards(h.result.cards, { period: detM }).filter(p => p.block), [], '39: and nothing blocks now');
  const fine = A.healPlan({ gapData: g, periods: weekly, config: cfgM, det: detW, sources });
  assert.ok(!fine.healed && fine.periods === weekly && fine.check.ok, '39: cards that already fit are left alone');
  // the hour cap: weekly is eProfiling's 70 h flag (unchanged); a long card uses the account's largest accepted one, else 10 h a day, unverified
  const capD = A.periodHourCap('month', []), capH = A.periodHourCap('month', [MO('2026-03', '31'), { ...MO('2026-04', '30'), hours: 184 }, WK('2026-05-04')]);
  assert.deepStrictEqual([A.periodHourCap('week', []).hours, capD.source, capD.verified, A.capHours(capD, 31), A.capHours(capD, 28), capH.source, capH.hours, capH.cards], [70, 'default', false, 310, 280, 'history', 184, 2], '39: the caps');
  const big = { start_time: '2026-03-01T00:00:00', end_time: '2026-03-31T23:59:59.999999999', work_areas: [{ work_area: 'A', minutes_worked: 200 * 60, activities: [] }] };
  const longD = A.checkCards([big], { hourCap: capD }).filter(p => p.kind === 'long'), longH = A.checkCards([big], { hourCap: capH }).filter(p => p.kind === 'long');
  assert.deepStrictEqual([longD.length, longH.length], [0, 1], '39: 200 h is under the default 310 h for March but over the account\'s own 184 h');
  assert.ok(!longH[0].block && /largest accepted month card \(184 h\)/.test(longH[0].text), '39: a warning, with the account\'s own figure');
  const huge = { ...big, work_areas: [{ work_area: 'A', minutes_worked: 320 * 60, activities: [] }] };
  assert.ok(/310 h, Smart Batch's limit for a month card \(not checked with eProfiling/.test(A.checkCards([huge], { hourCap: capD }).find(p => p.kind === 'long').text), '39: the default says it is unverified');
  assert.deepStrictEqual(A.checkCards([big], {}).filter(p => p.kind === 'long').length, 1, '39: without a cap the weekly 70 h rule applies as before');
  // the canary: refused for dates / period / hours -> stop; other refusals and server errors -> carry on (the v1.4.1 rules); stored dates checked
  const f = (status, msg) => ({ ok: false, status, error: `API error ${status}: ${JSON.stringify({ message: msg })}` });
  const sent = { start: '2026-10-01', end: '2026-10-31' };
  ['Card hours exceed the maximum allowed for the period.', 'Too many hours on one card', 'Invalid start date', 'Weekly card should start on Monday', 'Card duration not allowed', 'End date must be after start date']
    .forEach(m => assert.deepStrictEqual(A.canaryStopReason(f(400, m), sent), { reason: 'canary', message: m }, '39: canary stops on: ' + m));
  [f(400, 'Some rule'), f(400, 'Nominated supervisor is required'), f(500, 'Invalid start date'), { ok: true, id: 'c1' }, { ok: true, stored: { start: '2026-10-01', end: '2026-10-31' } }, null]
    .forEach((x, i) => assert.strictEqual(A.canaryStopReason(x, sent), null, `39: canary carries on (${i})`));
  assert.deepStrictEqual(A.canaryStopReason({ ok: true, stored: { start: '2026-10-01', end: '2026-10-30' } }, sent).reason, 'canary_dates', '39: stored with other dates: stop');
}
ok('39. pre-flight: a card breaking the period rule blocks; weekly cards on a monthly account are rebuilt as months (self-heal) before eProfiling is asked; hour caps from the account\'s own cards or 10 h a day (unverified); the canary stops on a dates / period / hours refusal or changed dates');

// ---- 40. REGRESSION: a weekly account's output is byte-identical to v1.4.1 (snapshot taken before any v1.5.0 change: 44 weeks of 2026 with
//          the real SA calendar, cards, plan, projection and forecast), through the new detection and period paths ----
{
  const B = require('./__fixtures__/weekly-baseline-v141.json');
  const cfgB = { supervisorId: 'sup-0001', hoursPerWeek: 40, supportFloor: 'Intermittent', skipPublicHolidays: true, skipRdos: true, skipShutdowns: true, dayHours: [8, 8, 8, 8, 8, 0, 0] };
  const wk = Array.from({ length: 44 }, (_, i) => { const s = new Date(Date.UTC(2026, 0, 5 + 7 * i)); return { start: s.toISOString().slice(0, 10), end: new Date(s.getTime() + 6 * 864e5).toISOString().slice(0, 10) }; });
  [detOf('WEEKLY'), detOf('ANY', A.cardSpans(LIVE_CARDS)), detOf(undefined), detOf(undefined, A.cardSpans(LIVE_CARDS))].forEach((det, i) => {
    assert.strictEqual(det.period, 'week', `40: (${i}) detected weekly`);
    const weeks = A.applyCalendar(A.buildPeriods(det, { weeks: wk, months: [{ start: '2026-01-01', end: '2026-01-31' }] }), CAL, cfgB);
    const r = A.generateBatch({ gapData: A.extractGapData(LIVE_QUAL), missingWeeks: weeks, config: cfgB });
    const fc = A.forecastFinish({ gapData: A.extractGapData(LIVE_QUAL), missingWeeks: weeks, config: cfgB, from: '2026-11-05', period: det });
    assert.strictEqual(JSON.stringify({ weeks, cards: r.cards, plan: r.plan, progress: r.progress, forecast: fc }), JSON.stringify(B), `40: (${i}) weekly output is byte-identical to v1.4.1`);
    assert.deepStrictEqual(A.cardsMatchPeriod(r.cards, det), { ok: true, bad: [] }, `40: (${i}) and keeps the weekly rule`);
  });
}
ok('40. regression: a weekly account (WEEKLY, ANY with weekly cards, or not given) plans byte-identically to v1.4.1: the same 44 cards, plan, projection and forecast');

// ==== v1.6.0: every record of the qualification (findings/2026-11-20-v160-full-record/). The anonymised 20/11/2026 account holds
//      "UEE30820 - Non Simulated" (the workplace subset, 11 of 11 core complete) and plain "UEE30820" (the full unit, 9 core units short
//      on demonstrations). Everything below is checked against the RAW records with the independent oracle, never the planner's word.
const REC = require('./__fixtures__/quals-2026-11-records.json').qualifications;
const REC_CARDS = require('./__fixtures__/cards-2026-11.json');
const SCEN = require('./__fixtures__/single-record-scenarios.js');
const NOV_WEEKS = SCEN.NOV_WEEKS;
const cleanU = (c) => String(c || '').replace(/\s*-\s*non simulated.*$/i, '').trim();
// Load as content.js does: primary + companions, the guard on the approved cards, waiting cards folded into every record's gaps
const loadRecords = (quals, waiting) => {
  const i = quals.findIndex(q => /non simulated/i.test(q.qualification_details.code));
  let g = A.gapDataFromRecords(quals[i], A.companionIndices(quals, i).map(j => quals[j]));
  g = { ...g, ...A.checkPointsModel(REC_CARDS.filter(c => c.status === 'APPROVED'), g) };
  const w = waiting || [];
  return { ...g, demonstrationGaps: A.projectPendingOccurrences(w, g.demonstrationGaps), pendingPoints: A.projectPendingPoints(w, g) };
};
// The raw unmet elements of every record the planner should see, in record order, written out independently of algorithm.js:
// the primary's all, each companion's only for units core in it or in the primary (never a companion elective).
const rawRecordEls = (quals) => {
  const p = quals.find(q => /non simulated/i.test(q.qualification_details.code));
  const pCore = new Set(p.demonstration.filter(d => d.is_core_unit).map(d => cleanU(d.unit_code)));
  return [p, ...quals.filter(q => q !== p && cleanU(q.qualification_details.code) === cleanU(p.qualification_details.code))].flatMap((q, k) =>
    q.demonstration.filter(d => k === 0 || d.is_core_unit || pCore.has(cleanU(d.unit_code))).flatMap(d => (d.elements_not_satisfied || []).map(el => ({ el, unit: cleanU(d.unit_code), record: q.qualification_details.code }))));
};
// Every raw core unit of every record (independent): is_core_unit in its own record
const rawCoreUnits = (quals) => new Set(quals.flatMap(q => [...q.demonstration, ...q.experience.units].filter(d => d.is_core_unit).map(d => cleanU(d.unit_code))));
// A derived account where BOTH records are short: four satisfied UEEEL0008 elements of the Non Simulated record made unmet again
const BOTH = (() => {
  const q = JSON.parse(JSON.stringify(REC));
  const d = q[0].demonstration.find(x => x.unit_code.startsWith('UEEEL0008'));
  d.elements_not_satisfied = d.elements_satisfied.splice(0, 4).map(e => ({ ...e, occurrences_met: 0, requirements_met: false, element_met_cards: [] }));
  d.percentage = 50;
  return q;
})();
const cfg48 = { supervisorId: 'sup-0001', hoursPerWeek: 48, supportFloor: 'Minimal', maxEntries: 3 };

// ---- 41. REGRESSION: an account with ONE record plans byte-identically to v1.5.1 (hashes taken at 817821c before any v1.6.0 change:
//          gapData, cards, plan, projection, forecast and the unit detail of every core unit, over July, September, monthly cards and the
//          20/11 workplace record alone), and the v1.6.0 load path (gapDataFromRecords with no companion) changes nothing the planner sees ----
{
  const crypto = require('crypto');
  const B = require('./__fixtures__/single-record-baseline-v151.json').sha256;
  const S = SCEN(A);
  assert.deepStrictEqual(Object.keys(S).sort(), Object.keys(B).sort(), '41: the same scenarios');
  Object.entries(S).forEach(([k, v]) => assert.strictEqual(crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex'), B[k], `41: ${k} is byte-identical to v1.5.1`));
  [[LIVE_QUAL, NOV_WEEKS], [RAW_QUAL, missingWeeks], [REC[0], NOV_WEEKS]].forEach(([q, w], i) => {
    assert.deepStrictEqual(A.companionIndices([q], 0), [], `41: (${i}) one record, no companion`);
    const old = A.extractGapData(q), now = A.gapDataFromRecords(q, []);
    const { records, ...rest } = now;
    assert.strictEqual(JSON.stringify(rest), JSON.stringify(old), `41: (${i}) one record: gapData is extractGapData's own, plus records`);
    assert.deepStrictEqual([records.length, records[0].role, records[0].code], [1, 'primary', q.qualification_details.code], `41: (${i}) one record summary`);
    assert.strictEqual(JSON.stringify(A.generateBatch({ gapData: now, missingWeeks: w, config: cfg48 })), JSON.stringify(A.generateBatch({ gapData: old, missingWeeks: w, config: cfg48 })), `41: (${i}) the planner output is the same`);
  });
}
ok('41. regression: a one-record account plans byte-identically to v1.5.1 (8 scenarios: gapData, cards, plan, projection, forecast, unit detail), and the new load path adds only the record summary');

// ---- 42. Two records, read and merged: the full record's CORE gaps join the workplace record's, each tagged with its record and its own
//          gapIndex; a companion's electives are never read in; a unit is complete only when complete in every record ----
{
  assert.deepStrictEqual(A.companionIndices(REC, 0), [1], '42: plain UEE30820 is the companion of UEE30820 - Non Simulated');
  assert.deepStrictEqual(A.companionIndices([REC[0], { qualification_details: { code: 'UEE31220' } }, REC[1]], 0), [2], '42: another qualification is not a companion');
  const g = loadRecords(REC), one = A.extractGapData(REC[0]), full = A.extractGapData(REC[1]);
  const els = rawRecordEls(REC), core = rawCoreUnits(REC);
  assert.strictEqual(g.demonstrationGaps.length, els.length, '42: every core element of both records, nothing else');
  assert.ok(g.demonstrationGaps.every((x, i) => x.gapIndex === i && x.record === els[i].record && x.unit === els[i].unit && x.minimumOccurrences === els[i].el.minimum_occurrences), '42: gapIndex is the merged position, every gap tagged with its own record');
  assert.ok(g.demonstrationGaps.every(x => core.has(x.unit)) && g.experienceGaps.every(x => core.has(x.unit)), '42: no companion elective is read in');
  assert.ok(full.demonstrationGaps.some(x => !core.has(x.unit)), '42: the full record does list electives (so the filter is not vacuous)');
  assert.strictEqual(g.demonstrationGaps.filter(x => x.record === 'UEE30820').length, 41, '42: the 41 short elements of the full record');
  // records: what Connect shows and the Download log writes
  const [rp, rc] = g.records;
  assert.deepStrictEqual([rp.label, rp.coreComplete, rp.coreTotal, rp.openCore], ['Workplace record', 11, 11, []], '42: workplace record complete');
  assert.deepStrictEqual([rc.label, rc.coreComplete, rc.coreTotal, rc.openCore], ['Full record', 16, 25, ['UEEEL0003', 'UEEEL0005', 'UEEEL0008', 'UEEEL0009', 'UEEEL0010', 'UEEEL0012', 'UEEEL0014', 'UEEEL0023', 'UEEEL0047']], '42: full record 9 core units short');
  assert.ok(/^2 records: UEE30820 - Non Simulated \(primary\) core 11\/11, open none; UEE30820 \(companion\) core 16\/25, open UEEEL0003 UEEEL0005 UEEEL0008/.test(A.diagRecordsLine(g.records)), '42: the Download log line: ' + A.diagRecordsLine(g.records));
  // a unit is complete only when complete in every record
  const u8 = g.progress.units.find(u => u.unit === 'UEEEL0008');
  assert.deepStrictEqual([one.progress.units.find(u => u.unit === 'UEEEL0008').complete, u8.complete, u8.records], [true, false, ['UEE30820 - Non Simulated', 'UEE30820']], '42: UEEEL0008 complete in the workplace record, open in the full one, so open');
  assert.deepStrictEqual([g.progress.coreUnitsTotal, g.progress.coreUnitsComplete], [25, 16], '42: core counts cover every record');
  assert.ok(g.progress.units.filter(u => u.isCore && !u.complete).every(u => g.demonstrationGaps.some(x => x.unit === u.unit) || g.experienceGaps.some(x => x.unit === u.unit)), '42: every open core unit has a gap to plan');
  // the unit progression endpoint: each record asked with its own id and its own unit code
  assert.deepStrictEqual(A.unitProgressionRequests(g, 'UEEEL0008').map(r => [r.qualificationId, r.unitCode]),
    [[REC[0].qualification_details.id, 'UEEEL0008 - Non simulated only'], [REC[1].qualification_details.id, 'UEEEL0008']], '42: one request per record, own id and code');
  assert.deepStrictEqual(A.unitProgressionRequests(g, 'UEECD0007').map(r => r.unitCode), ['UEECD0007'], '42: a unit only the full record lists asks only that record');
  assert.deepStrictEqual(A.unitProgressionRequests(one, 'UEEEL0008', 'qid'), [{ record: '', label: '', qualificationId: 'qid', unitCode: 'UEEEL0008 - Non simulated only' }], '42: an old load without records asks the primary as before');
  // the unit detail says where the unit stands in each record
  const b = A.unitBrief({ gapData: g, result: null, unit: 'UEEEL0008', config: cfg48 });
  assert.deepStrictEqual(b.records.map(r => [r.label, r.demosNow]), [['Workplace record', 0], ['Full record', 11]], '42: unit detail per record');
  assert.ok(b.demonstration.every(d => d.recordLabel === 'Full record'), '42: each requirement says its record');
  assert.strictEqual(A.unitBrief({ gapData: one, result: null, unit: 'UEEEL0008', config: cfg48 }).records, undefined, '42: a one-record brief has no records field');
  // the full record's "AT LEAST THREE OF THE FOLLOWING" lists: no minimum_equipment_range_occurrences, a grouped minimum of 3 (eProfiling's
  // own element_met_cards agree, findings/2026-11-20-v160-full-record/full-record-matcher-check-output.txt): the gap needs 3 ranges, not 1
  const grp = A.extractGapData({ qualification_details: { code: 'UEE30820' }, experience: { units: [] }, demonstration: [{ unit_code: 'U1', is_core_unit: true, percentage: 50, elements_not_satisfied: [{
    element: 'E', minimum_occurrences: 2, occurrences_met: 0, element_work_areas: [{ work_area: 'A' }], role_specifics: [],
    equipment_range_criteria: { minimum_grouped_equipment_range_occurrences: 3, equipment_ranges: ['r1', 'r2', 'r3', 'r4'].map(r => ({ equipment_range: r })) } }] }] });
  assert.deepStrictEqual([grp.demonstrationGaps[0].equipmentCriteria.minOccurrences, A.rangesToAdd(grp.demonstrationGaps[0].equipmentCriteria, new Set()).length], [3, 3], '42: a grouped minimum of 3 needs 3 ranges');
}
ok('42. two records: the full record\'s core gaps join the workplace record\'s, tagged by record with their own gapIndex; electives never read in; a unit is complete only in every record; each record asked with its own id and unit code');

// ---- 43. Unit percentages are capped at 100 everywhere they are averaged or shown (the full record reports up to 350 %) ----
{
  const raw = REC[1].experience.units.map(u => u.percentage_progress).filter(x => x > 100);
  assert.ok(raw.length >= 10 && Math.max(...raw) === 350, '43: the raw full record really reports over 100 (non-vacuous)');
  const full = A.extractGapData(REC[1]), g = loadRecords(REC);
  [full, g, A.extractGapData(REC[0]), A.extractGapData(LIVE_QUAL)].forEach((x, i) => {
    assert.ok(x.progress.units.every(u => u.percent <= 100 && (u.experiencePercent === null || u.experiencePercent <= 100) && (u.demonstrationPercent === null || u.demonstrationPercent <= 100)), `43: (${i}) every unit at most 100`);
    assert.ok(x.progress.corePercent <= 100, `43: (${i}) the core percentage at most 100`);
  });
  assert.ok(g.records.every(r => r.corePercent <= 100), '43: each record\'s percentage at most 100');
  assert.strictEqual(full.progress.corePercent, 98, '43: the full record reads 98 %, not 124 %');
  assert.ok(A.unitBrief({ gapData: g, result: null, unit: 'UEECD0046', config: cfg48 }).percent.experience === 100, '43: the unit detail shows 100, not 350');
}
ok('43. percentages: every unit\'s experience, demonstration and combined percent, and every core average, are capped at 100 (the full record\'s 350 % reads 100, its average 98 %, not 124 %)');

// ---- 44. ACCEPTANCE on the 20/11/2026 account: the 9 missing weeks (24/11/2025 to 09/11/2026, 48 h, MINIMAL, 3 lines) close every core
//          unit of BOTH records by the oracle's count over the cards as written; no line aims at a companion elective; the workplace
//          record stays complete. Then a derived account short in BOTH records: one line credits gaps in both, and both close. ----
const acceptance = (quals, label) => {
  const g = loadRecords(quals), els = rawRecordEls(quals), core = rawCoreUnits(quals);
  const r = A.generateBatch({ gapData: g, missingWeeks: NOV_WEEKS, config: cfg48 });
  assert.strictEqual(r.cards.length, 9, `${label}: one card a week`);
  assert.ok(r.cards.every(c => workEntries(c).length <= 3 && workEntries(c).reduce((s, e) => s + e.minutes_worked, 0) === 48 * 60), `${label}: at most 3 lines, 48 h on every card`);
  // the oracle: occurrences per raw element over the WRITTEN cards (one per card), from the record's own occurrences_met
  const occ = els.map(x => x.el.occurrences_met || 0);
  r.cards.forEach(c => els.forEach((x, i) => { if (rawOracle(c, x.el)) occ[i]++; }));
  const short = els.filter((x, i) => occ[i] < x.el.minimum_occurrences);
  assert.deepStrictEqual(short.map(x => `${x.record} ${x.unit}`), [], `${label}: every core element of every record reaches its occurrences`);
  // experience: no record has an open core criterion (both records carry the same points per area, checked here on the raw records)
  quals.slice(1).forEach(q => q.benchmark_progress.work_areas.forEach(w => { if (Object.prototype.hasOwnProperty.call(g.progress.workAreaPoints, w.work_area)) assert.strictEqual(w.points, g.progress.workAreaPoints[w.work_area], `${label}: ${w.work_area} carries the same points in both records`); }));
  assert.deepStrictEqual(g.experienceGaps.filter(c => c.isCore), [], `${label}: no open core points criterion in either record`);
  // no line aims at a companion elective: every aimed line's unit is core in some record (raw), and so is every unit it credits
  r.plan.forEach(p => p.entries.forEach(e => {
    assert.ok(e.ordinary || core.has(e.unit), `${label}: week ${p.week.start} aims a line at ${e.unit}, not a core unit of any record`);
    assert.ok((e.creditedUnits || []).every(u => core.has(u)), `${label}: week ${p.week.start} credits only core units`);
  }));
  assert.deepStrictEqual(r.progress.remaining.units.filter(u => g.progress.coreUnits.includes(u)), [], `${label}: the planner agrees nothing core is left`);
  replayNoDoubleUps(g, [], r, label, els.map(x => x.el));
  return { g, r, els };
};
{
  const { g, r } = acceptance(REC, '44 (20/11 account)');
  const lastClose = r.plan.reduce((n, p, i) => (p.closesUnits.length ? i + 1 : n), 0);
  assert.ok(lastClose <= 4, '44: the 9 full-record units close within 4 weeks, then ordinary work: ' + lastClose);
  assert.deepStrictEqual(r.plan.slice(lastClose).map(p => p.ordinary), Array(9 - lastClose).fill(true), '44: the weeks after are ordinary cards, never electives');
  assert.deepStrictEqual(r.plan.filter(p => p.thin).length, 0, '44: no thin week');
  assert.deepStrictEqual(g.records[0].openCore, [], '44: the workplace record stays complete (no gap of its own to break)');
  // the derived account short in both records
  const both = acceptance(BOTH, '44 (both records short)');
  assert.deepStrictEqual([both.g.records[0].openCore, both.g.records[1].openCore.length], [['UEEEL0008'], 9], '44: the derived account is short in both');
  const recOf = (gi) => both.g.demonstrationGaps[gi].record;
  assert.ok(both.r.plan.some(p => p.entries.some(e => new Set((e.credits || []).map(recOf)).size === 2)), '44: one line credits gaps in both records (booked against both)');
}
ok('44. acceptance (20/11 account, 9 weeks, 48 h, MINIMAL, 3 lines): every core unit of both records closes by the oracle (within 4 weeks, then ordinary cards), no line aims at an elective, the workplace record stays complete; an account short in both closes both, one line crediting both');

// ---- 45. RULE across records (check 24's replay): waiting cards are projected into EVERY record's gaps, and no new line repeats a gap
//          approved, waiting or earlier new cards already cover in either record. A plan blind to the waiting cards is caught. ----
[['full record', REC], ['both records', BOTH]].forEach(([label, quals]) => {
  const els = rawRecordEls(quals).map(x => x.el), g = loadRecords(quals), wks = manyWeeks(20);
  const scratch = A.generateBatch({ gapData: g, missingWeeks: wks, config: cfg48 });
  const N = targeted(scratch);
  assert.ok(N >= 3, `45 ${label}: the scratch plan targets something (${N})`);
  for (let k = 0; k <= N; k++) {
    const waiting = scratch.cards.slice(0, k).map(c => ({ ...c, status: 'SUBMITTED' }));
    const g2 = loadRecords(quals, waiting);
    const r = A.generateBatch({ gapData: g2, missingWeeks: wks.slice(k), config: cfg48 });
    replayNoDoubleUps(g, waiting, r, `45 ${label}, ${k} waiting`, els);
    assert.deepStrictEqual(r.progress.remaining.units.filter(u => g.progress.coreUnits.includes(u)), [], `45 ${label}, ${k} waiting: still reaches 100 % in every record`);
  }
  const waiting = scratch.cards.slice(0, 2).map(c => ({ ...c, status: 'SUBMITTED' }));
  const blind = A.generateBatch({ gapData: g, missingWeeks: wks.slice(2), config: cfg48 });
  assert.throws(() => replayNoDoubleUps(g, waiting, blind, 'blind', els), /double up/, `45 ${label}: ignoring waiting cards double-ups a record's gaps, and the replay sees it`);
});
ok('45. RULE across records: waiting cards fold into every record\'s gaps; the independent replay finds no double up for 0 to N waiting cards on the full record and on an account short in both; a blind plan is caught');

// ==== v1.6.0 round 2 (findings/2026-11-20-v160-verification and -round2): the reviewer's fixes and opt-in electives ====

// ---- 46. Waiting cards are matched with the planner's own activity rule (activitiesSatisfy): a waiting line without an element's
//          role-specific activity does not count toward it (eProfiling's element_met_cards agree: full-record over-credits 62 -> 2) ----
{
  // the reviewer's case: a full-record UEEEL0005 element needing "Interpret drawings / documentation", one occurrence short
  const g0 = A.gapDataFromRecords(REC[0], [REC[1]]);
  const t = g0.demonstrationGaps.find(g => g.record === 'UEE30820' && g.unit === 'UEEEL0005' && (g.roleSpecifics || []).includes('Interpret drawings / documentation') && g.minimumOccurrences - g.occurrencesMet === 1);
  assert.ok(t, '46: the reviewer\'s UEEEL0005 element is in the fixture');
  const line = (acts) => ({ status: 'SUBMITTED', start_time: '2026-11-16T00:00:00', end_time: '2026-11-22T23:59:59', work_areas: [{ work_area: t.workAreas[0], minutes_worked: 2400, supervision_level: 'MINIMAL',
    equipment_ranges: A.deriveEquipmentRanges(t.equipmentCriteria).map(r => ({ equipment_range: r })), activities: acts.map(a => ({ activity: a })) }] });
  const without = line(A.STANDARD_ACTIVITIES.filter(a => a !== 'Interpret drawings / documentation')), withIt = line(A.STANDARD_ACTIVITIES);
  const occOf = (card) => A.projectPendingOccurrences([card], g0.demonstrationGaps).find(g => g.gapIndex === t.gapIndex).occurrencesMet;
  assert.deepStrictEqual([occOf(without), occOf(withIt)], [t.occurrencesMet, t.occurrencesMet + 1], '46: without the activity the waiting card counts nothing, with it one');
  const g = { ...g0, demonstrationGaps: A.projectPendingOccurrences([without], g0.demonstrationGaps), pendingPoints: A.projectPendingPoints([without], g0) };
  const r = A.generateBatch({ gapData: g, missingWeeks: NOV_WEEKS, config: cfg48 });
  assert.ok(r.plan.some(pl => !pl.leave && pl.entries.some(e => (e.credits || []).includes(t.gapIndex))), '46: so the planner still plans that element');
  replayNoDoubleUps(g0, [without], r, '46 waiting card without the activity', rawRecordEls(REC).map(x => x.el));
  // the projection and the independent oracle agree on every (waiting line, element) pair of the July and September accounts
  [[RAW_QUAL, RAW_CARDS], [LIVE_QUAL, LIVE_CARDS]].forEach(([q, cards], k) => {
    const gaps = A.extractGapData(q).demonstrationGaps, els = rawElsOf(q);
    let n = 0;
    cards.forEach(c => c.work_areas.forEach(w => gaps.forEach((gp, i) => { n++; assert.strictEqual(A.pendingEntrySatisfies(w, gp), entrySatisfies(w, els[i]), `46: (${k}) projection and oracle agree on ${gp.unit} element ${i}`); })));
    assert.ok(n > 200, '46: many pairs checked ' + n);
  });
}
ok('46. waiting cards: a line without an element\'s role-specific activity no longer counts toward it (the reviewer\'s UEEEL0005 case), the planner still plans it, and the projection agrees with the oracle on every waiting line and element of July and September');

// ---- 47. The reviewer's surviving mutations: a merged unit stands at its LOWER record; a core points gap only the full record has is
//          planned and closed; the unit detail lists only the records that hold the unit; only ACTIVE records are companions ----
{
  const g = loadRecords(REC);
  g.progress.units.filter(u => u.records && u.records.length === 2).forEach(u => {
    const a = A.extractGapData(REC[0]).progress.units.find(x => x.unit === u.unit), b = A.extractGapData(REC[1]).progress.units.find(x => x.unit === u.unit);
    assert.strictEqual(u.percent, Math.min(a.percent, b.percent), `47: ${u.unit} stands at its lower record`);
  });
  assert.deepStrictEqual(g.progress.units.find(u => u.unit === 'UEEEL0008').percent < 100, true, '47: UEEEL0008 reads the full record\'s bar, not 100');
  // a core points gap only the full record has (UEECD0007 is core there and absent from Non Simulated), 60 points short in a core area
  const P = JSON.parse(JSON.stringify(REC));
  const area = P[1].benchmark_progress.work_areas.find(w => w.core_work_area).work_area, pts = P[1].benchmark_progress.work_areas.find(w => w.work_area === area).points;
  const u7 = P[1].experience.units.find(x => cleanU(x.unit_code) === 'UEECD0007');
  assert.ok(u7.is_core_unit && !P[0].experience.units.some(x => cleanU(x.unit_code) === 'UEECD0007'), '47: UEECD0007 is core in the full record only');
  Object.assign(u7, { requirements_met: false, percentage_progress: 90, criterias_not_met_details: [{ minimum_work_areas: 1, work_areas: [{ work_area: area, points: pts, points_required: pts + 60 }] }] });
  const gp = loadRecords(P);
  assert.deepStrictEqual(gp.experienceGaps.filter(c => c.unit === 'UEECD0007').map(c => c.record), ['UEE30820'], '47: the full record\'s points gap is read in');
  assert.ok(gp.records[1].openCore.includes('UEECD0007'), '47: and the full record lists it open');
  const r = A.generateBatch({ gapData: gp, missingWeeks: NOV_WEEKS, config: cfg48 });
  assert.ok(r.progress.onceApproved.unitsClosed.includes('UEECD0007') && !r.progress.remaining.units.includes('UEECD0007'), '47: the planner closes it');
  replayNoDoubleUps(gp, [], r, '47 full-record points gap', rawRecordEls(P).map(x => x.el));   // the oracle's points cross the 60
  assert.deepStrictEqual(A.unitBrief({ gapData: gp, result: r, unit: 'UEECD0007', config: cfg48 }).records.map(x => [x.label, x.criteriaNow, x.criteriaAfter]), [['Full record', 1, 0]], '47: the unit detail lists only the full record');
  // only ACTIVE records are companions
  const withdrawn = { ...REC[1], status: 'WITHDRAWN' };
  assert.deepStrictEqual([A.companionIndices([REC[0], withdrawn], 0), A.companionIndices([REC[0], { ...REC[1], status: undefined }], 0), A.companionIndices([REC[0], { ...REC[1], status: 'active' }], 0)], [[], [], [1]], '47: a withdrawn or status-less record is not a companion');
  assert.deepStrictEqual(A.gapDataFromRecords(REC[0], A.companionIndices([REC[0], withdrawn], 0).map(i => [REC[0], withdrawn][i])).records.length, 1, '47: so it is never read');
}
ok('47. merged units stand at their lower record; a core points gap only the full record has is read, planned and closed (oracle replay); the unit detail lists only the records holding the unit; only ACTIVE records are companions');

// ---- 48. Opt-in electives, kept apart: the full record's open electives are offered (optIn) but never planned, counted or listed unless
//          chosen; nothing core changes when one is chosen ----
const pickElective = (g, u) => A.withElectives(g, [u]);
{
  const g = loadRecords(REC);
  const offered = g.optIn.units;
  assert.ok(offered.length > 40 && offered.every(u => !rawCoreUnits(REC).has(u.unit)), '48: the full record\'s open electives are offered, none of them core');
  assert.ok(offered.find(u => u.unit === 'UEEIC0013').started && offered.find(u => u.unit === 'UEEIC0013').name.length > 10, '48: started flag and the unit name come with it');
  assert.ok(g.optIn.demonstrationGaps.every(x => x.optIn && x.record === 'UEE30820') && g.optIn.experienceGaps.every(x => x.optIn), '48: tagged optIn and by record');
  assert.ok(!g.demonstrationGaps.some(x => x.optIn) && !g.experienceGaps.some(x => x.optIn) && !g.progress.units.some(u => u.optIn), '48: not in the arrays the planner, counts and lists read');
  assert.strictEqual(A.withElectives(g, []), g, '48: no choice: the same object');
  assert.strictEqual(A.withElectives(g, ['NOT-A-UNIT']), g, '48: an unknown or stale choice: the same object');
  const e = pickElective(g, 'UEEIC0013');
  assert.deepStrictEqual([e.progress.coreUnitsTotal, e.progress.coreUnitsComplete, e.progress.corePercent, e.progress.coreUnits], [g.progress.coreUnitsTotal, g.progress.coreUnitsComplete, g.progress.corePercent, g.progress.coreUnits], '48: core counts, the percentage and the core list unchanged');
  assert.deepStrictEqual(e.records, g.records, '48: the record lines on Connect unchanged');
  assert.ok(e.demonstrationGaps.every((x, i) => x.gapIndex === i) && e.demonstrationGaps.slice(g.demonstrationGaps.length).every(x => x.unit === 'UEEIC0013' && x.optIn), '48: the chosen elective\'s gaps follow, gapIndex continuing');
  const eu = e.progress.units.find(u => u.unit === 'UEEIC0013');
  assert.deepStrictEqual([eu.isCore, eu.optIn, eu.complete], [false, true, false], '48: the unit joins as a chosen, non-core unit');
  // unticked electives never appear in a plan
  const r0 = A.generateBatch({ gapData: g, missingWeeks: NOV_WEEKS, config: cfg48 });
  const offeredSet = new Set(offered.map(u => u.unit));
  assert.ok(r0.plan.every(p => p.entries.every(x => !offeredSet.has(x.unit) && (x.creditedUnits || []).every(u => !offeredSet.has(u)))), '48: unticked, no line aims at or credits an elective');
  // waiting cards are folded into the offered gaps too (content.js), so a chosen elective never repeats waiting work
  const ws = A.generateBatch({ gapData: e, missingWeeks: NOV_WEEKS.slice(0, 6), config: cfg48 }).cards.map(c => ({ ...c, status: 'SUBMITTED' }));
  const gw = loadRecords(REC, ws);
  const foldOpt = { ...gw, optIn: { ...gw.optIn, demonstrationGaps: A.projectPendingOccurrences(ws, gw.optIn.demonstrationGaps) } };
  assert.ok(foldOpt.optIn.demonstrationGaps.some((x, i) => x.occurrencesMet > gw.optIn.demonstrationGaps[i].occurrencesMet), '48: the waiting cards move the elective\'s gaps (non-vacuous)');
  // the Download log line
  assert.strictEqual(A.diagElectivesLine(g, ['UEEIC0013', 'NOT-A-UNIT']), `electives offered ${offered.length} (${offered.filter(u => u.started).length} started), chosen UEEIC0013`, '48: the log names the chosen electives');
  assert.ok(/chosen none$/.test(A.diagElectivesLine(g, [])) && /offered 0/.test(A.diagElectivesLine(A.extractGapData(LIVE_QUAL), [])), '48: none chosen, and a one-record account offers none');
  // one record: no optIn store, so nothing about a one-record account changes (check 41)
  assert.strictEqual(A.gapDataFromRecords(LIVE_QUAL, []).optIn, undefined, '48: a one-record account has no optIn store');
}
ok('48. opt-in electives: offered with name and started flag, tagged and kept out of every core path; unticked never planned; a chosen one joins as non-core with continuing gapIndex and leaves the core counts, percentage and record lines unchanged; waiting cards fold into it; the log names it');

// ---- 49. A chosen elective is planned AFTER the core units and, on the 20/11 account, how far it gets in the 9 weeks (oracle count over
//          the cards as written), with the no-double-up replay over core and elective gaps together ----
{
  const g = loadRecords(REC);
  [['UEERE0077', true], ['UEEIC0013', true]].forEach(([unit, mustClose]) => {
    const e = pickElective(g, unit);
    const r = A.generateBatch({ gapData: e, missingWeeks: NOV_WEEKS, config: cfg48 });
    const core = new Set(g.progress.coreUnits);
    // after core: no line aims at the elective before the last week that still targets a core unit
    const lastCore = r.plan.reduce((n, p, i) => (p.entries.some(x => core.has(x.unit)) ? i : n), -1);
    // planned: a line aimed at it, or (UEERE0077) core lines that credit its elements on the way
    const firstEl = r.plan.findIndex(p => p.entries.some(x => x.unit === unit || (x.creditedUnits || []).includes(unit)));
    assert.ok(firstEl >= 0, `49 ${unit}: the chosen elective is planned`);
    assert.ok(!r.plan.some(p => p.entries.some(x => x.unit === unit)) || r.plan.findIndex(p => p.entries.some(x => x.unit === unit)) >= lastCore, `49 ${unit}: the first line aimed at it comes in or after the last week still aiming at a core unit`);
    assert.ok(r.plan.slice(0, Math.max(0, lastCore)).every(p => !p.entries.some(x => x.unit === unit) || p.entries.filter(x => core.has(x.unit)).length > 0), `49 ${unit}: never ahead of the core units in a week`);
    assert.deepStrictEqual(r.progress.remaining.units.filter(u => core.has(u)), [], `49 ${unit}: every core unit still closes`);
    // the raw elements of the elective, counted by the oracle over the written cards
    const raw = REC[1].demonstration.find(d => d.unit_code === unit).elements_not_satisfied;
    const occ = raw.map(el => (el.occurrences_met || 0) + r.cards.filter(c => rawOracle(c, el)).length);
    const met = raw.filter((el, i) => occ[i] >= el.minimum_occurrences).length;
    const closed = r.progress.onceApproved.unitsClosed.includes(unit);
    console.log(`        49 ${unit}: ${met} of ${raw.length} open elements met after 9 weeks (oracle); planner: ${closed ? 'closes it' : 'still open'}; first planned week ${r.plan[firstEl].week.start}`);
    assert.strictEqual(closed, met === raw.length && !r.progress.remaining.experienceCriteria.some(x => x.unit === unit), `49 ${unit}: the planner says closed exactly when the oracle meets every element and no points criterion is left`);
    if (mustClose) assert.ok(closed && met === raw.length, `49 ${unit}: closes in the 9 weeks`);
    replayNoDoubleUps(e, [], r, `49 ${unit}`, rawRecordEls(REC).map(x => x.el).concat(REC[1].demonstration.find(d => d.unit_code === unit).elements_not_satisfied));
    // the unit detail of a chosen elective: an elective of the full record only
    const b = A.unitBrief({ gapData: e, result: r, unit, config: cfg48 });
    assert.deepStrictEqual([b.isCore, b.records.map(x => x.label)], [false, ['Full record']], `49 ${unit}: the detail says elective, full record`);
  });
}
ok('49. a chosen elective is planned after the core units (which all still close): UEERE0077 closes on the core lines\' way, UEEIC0013 gets its own lines from week 4 and closes; the replay finds no double up over core and elective gaps');

// ==== v1.6.1: names the card form offers (findings/2026-11-24-catalogue-names). Two users' v1.6.0 sends were blocked on 24/11/2026: the
//      planner wrote record names the card form does not have ("Test and Connect LV machines", "Any", "Fault Find / Repair Amplifiers",
//      split or squashed activity names). canonicalNames maps them onto the catalogue once, where gapData is built. catalogue-2026-11.json
//      is the 20/11/2026 card-form catalogue as content.js slims it; quals-2026-11-fresh.json is the 20/11 two-record account made FRESH
//      (every core element open), so every odd record name a new apprentice meets is open. JAY: both records (like the second user);
//      BEN: plain "UEE30820" as the only, primary record (like the first). ====
const CATF = require('./__fixtures__/catalogue-2026-11.json');
const CAT = { workAreas: CATF.workAreas, activities: CATF.activities };
const OC = oracleCat(CAT);
const FRESH = require('./__fixtures__/quals-2026-11-fresh.json').qualifications;
const JAY = FRESH, BEN = [FRESH[1]];
const cfgCat = { ...cfg48, catalogue: CAT };
const catActs = new Set(Object.values(CAT.activities).flat());
// Load as content.js does with a catalogue: records, canonicalNames, the guard, then the waiting cards folded in
const loadCat = (quals, waiting) => {
  const i = Math.max(0, quals.findIndex(q => /non simulated/i.test(q.qualification_details.code)));
  let g = A.gapDataFromRecords(quals[i], A.companionIndices(quals, i).map(j => quals[j]));
  g = A.canonicalNames(g, CAT);
  g = { ...g, ...A.checkPointsModel(REC_CARDS.filter(c => c.status === 'APPROVED'), g) };
  const w = waiting || [];
  return { ...g, demonstrationGaps: A.projectPendingOccurrences(w, g.demonstrationGaps), pendingPoints: A.projectPendingPoints(w, g) };
};
// the raw elements in gapIndex order (a one-record account: every unit, as extractGapData reads it)
const rawElsAny = (quals) => (quals.length === 1 ? rawElsOf(quals[0]) : rawRecordEls(quals).map(x => x.el));
const FRESH_WEEKS = manyWeeks(56);
// every written line: a card-form area (or Leave/Training), never "Any", every activity a card-form activity
const linesOk = (r, label) => r.cards.forEach(c => c.work_areas.forEach(e => {
  assert.ok(e.work_area === LEAVE || Object.prototype.hasOwnProperty.call(CAT.workAreas, e.work_area), `${label}: "${e.work_area}" is a card-form area`);
  assert.ok(!/^any$/i.test(String(e.work_area).trim()), `${label}: "Any" is never written as a work area`);
  (e.activities || []).forEach(a => assert.ok(catActs.has(a.activity), `${label}: activity "${a.activity}" is a card-form activity`));
}));

// ---- 50. canonicalNames: the real odd names map onto the card form's; names that already match are left exactly as they were (the same
//          objects); no catalogue, no change at all (v1.6.0); applying it twice changes nothing ----
{
  const g = A.gapDataFromRecords(REC[0], [REC[1]]);
  assert.strictEqual(A.canonicalNames(g, null), g, '50: no catalogue: the same object (v1.6.0 behaviour)');
  assert.strictEqual(A.canonicalNames(g, { workAreas: CAT.workAreas }), g, '50: a catalogue without activities: the same object');
  const idx = A.catalogueIndex(CAT);
  const area = (n) => A.canonicalArea(n, idx);
  assert.deepStrictEqual(area('Test and Connect LV machines'), { how: 'recased', names: ['Test and Connect LV Machines'] }, '50: the re-cased area');
  assert.deepStrictEqual(area('Overhaul / Repair Electrical Machines '), { how: 'recased', names: ['Overhaul / Repair Electrical Machines'] }, '50: a trailing space');
  assert.deepStrictEqual(area('Test and Connect LV Machines Overhaul / Repair Switchgear and Controlgear'), { how: 'joined', names: ['Test and Connect LV Machines', 'Overhaul / Repair Switchgear and Controlgear'] }, '50: two areas run together');
  assert.deepStrictEqual(area('Maintain / Fault Find Circuits and Equipment in Hazardous Areas Overhaul / Repair Explosion-Protected Electrical Equipment').names,
    ['Maintain / Fault Find Circuits and Equipment in Hazardous Areas', 'Overhaul / Repair Explosion-Protected Electrical Equipment'], '50: the hazardous-areas pair');
  assert.deepStrictEqual([area('Any').how, area('Fault Find / Repair Amplifiers').how, area('Test / Verify ').how, area('Install / Fabricate Wiring Systems and Supports').how, area('Terminate LV Cables and Conductors').how],
    ['any', 'missing', 'missing', 'missing', 'exact'], '50: Any, areas the form does not offer (a prefix of real names is not one), an exact name');
  // the first user's activity names, exactly as his log printed them
  assert.deepStrictEqual(A.canonicalActivities(['Select wiring /equipment', ' Reportrespond to workplace incident', 'Report / respond to', 'workplace incident', 'Notify supervisor', 'Dogging ', 'Any'], idx),
    { names: ['Select wiring / equipment', 'Report / respond to workplace incident', 'Notify supervisor', 'Any'], mapped: ['Select wiring /equipment', ' Reportrespond to workplace incident', 'Report / respond to + workplace incident'], dropped: ['Dogging '] },
    '50: squashed, split and unknown activity names');
  // a no-op where the names already match: July, September, the workplace record and the two-record account's core gaps
  [['July', A.extractGapData(RAW_QUAL)], ['Sept', A.extractGapData(LIVE_QUAL)], ['Nov workplace', A.extractGapData(REC[0])], ['Nov two records', g]].forEach(([label, x]) => {
    const c = A.canonicalNames(x, CAT);
    assert.ok(c.demonstrationGaps.every((y, i) => y === x.demonstrationGaps[i]) && c.experienceGaps.every((y, i) => y === x.experienceGaps[i]) && c.progress === x.progress, `50 ${label}: every gap the same object`);
    assert.deepStrictEqual([c.names.areasRecased, c.names.areasJoined, c.names.anyElements, c.names.areasNotOffered.length, c.names.activitiesMapped, c.names.activitiesDropped.length], [0, 0, 0, 0, 0, 0], `50 ${label}: nothing mapped`);
  });
  // the fresh accounts: what is mapped, and idempotence
  const jay = A.canonicalNames(A.gapDataFromRecords(JAY[0], [JAY[1]]), CAT), ben = A.canonicalNames(A.gapDataFromRecords(BEN[0], []), CAT);
  assert.strictEqual(A.canonicalNames(jay, CAT), jay, '50: a second call returns it as it is');
  const again = A.canonicalNames({ ...jay, names: undefined }, CAT);
  assert.ok(again.demonstrationGaps.every((y, i) => y === jay.demonstrationGaps[i]), '50: canonical gaps map onto themselves');
  assert.deepStrictEqual([jay.names.areasRecased, jay.names.anyElements, jay.names.activitiesMapped, jay.names.activitiesDropped], [46, 12, 3, ['Access permit with HV isolations', 'Access permit with LV isolations', 'Dogging ']], '50: the fresh two-record account: re-cased areas, Any elements, activities');
  const r24 = jay.demonstrationGaps.find(x => (x.rawRoleSpecifics || []).includes('workplace incident'));
  assert.deepStrictEqual([r24.unit, r24.workAreas, r24.roleSpecifics, r24.rawWorkAreas], ['UEEEL0024', ['Test and Connect LV Machines'], ['Notify supervisor', 'Report / respond to workplace incident'], ['Test and Connect LV machines']], '50: UEEEL0024 (the first user\'s "Report / respond to" + "workplace incident")');
  assert.ok(jay.demonstrationGaps.filter(x => x.anyArea).every(x => x.workAreas.length === 0 && !x.offeredNone), '50: an Any element lists no area and is plannable');
  assert.ok(/^names: 46 areas re-cased, \d+ joined names split, 12 Any elements, \d+ areas not offered \("/.test(A.diagNamesLine(jay.names)) && A.diagNamesLine(undefined) === 'names: no catalogue, record names used as they are', '50: the Download log line: ' + A.diagNamesLine(jay.names));
  assert.ok(ben.names.optionsNotOffered > 0 && ben.experienceGaps.some(c => c.options.some(o => o.notOffered)), '50: a one-record full account: point options in areas the form does not offer are marked');
}
ok('50. canonicalNames: re-cased, trailing-space and joined areas, "Any", areas not offered, the first user\'s squashed and split activity names all map onto the card form; names that already match stay the same objects; no catalogue, no change; idempotent');

// ---- 51. Only card-form names are ever written, and the pre-flight finds nothing: every fixture with the catalogue, the two users' shapes,
//          one to three lines, a chosen elective ----
{
  const cases = [
    ['July', A.canonicalNames(verified(RAW_QUAL), CAT), manyWeeks(30)], ['Sept', A.canonicalNames(verified(LIVE_QUAL), CAT), manyWeeks(30)],
    ['Nov two records', loadCat(REC), NOV_WEEKS], ['Nov + elective UEEIC0013', A.withElectives(loadCat(REC), ['UEEIC0013']), NOV_WEEKS],
    ['fresh two records (second user)', loadCat(JAY), FRESH_WEEKS], ['fresh full record alone (first user)', loadCat(BEN), FRESH_WEEKS]];
  cases.forEach(([label, g, w]) => [1, 2, 3].forEach(n => {
    const r = A.generateBatch({ gapData: g, missingWeeks: w, config: { ...cfgCat, maxEntries: n } });
    linesOk(r, `51 ${label}, ${n} lines`);
    assert.deepStrictEqual(A.diagProblemLines(A.checkCards(r.cards, { catalogue: CAT })), [], `51 ${label}, ${n} lines: the pre-flight finds no problem`);
    r.plan.forEach(p => p.entries.forEach(e => assert.ok(Object.prototype.hasOwnProperty.call(CAT.workAreas, e.workArea), `51 ${label}: planned area ${e.workArea}`)));
  }));
  // non-vacuous: the same fresh accounts WITHOUT canonicalNames (the v1.6.0 gapData; even with this planner's catalogue filter) still
  // write activities the form does not list, and the first user's split activity reaches the pre-flight
  const raw = A.gapDataFromRecords(BEN[0], []);
  const r0 = A.generateBatch({ gapData: raw, missingWeeks: FRESH_WEEKS, config: cfgCat });
  assert.ok(A.checkCards(r0.cards, { catalogue: CAT }).some(p => p.kind === 'activity'), '51: without canonicalNames the pre-flight still sees odd activity names (the check bites)');
  // the planner's own second line of defence: given the catalogue, it never writes an area the form lacks even from un-mapped names
  assert.ok(r0.cards.every(c => c.work_areas.every(e => e.work_area === LEAVE || Object.prototype.hasOwnProperty.call(CAT.workAreas, e.work_area))) && !A.checkCards(r0.cards, { catalogue: CAT }).some(p => p.kind === 'area'),
    '51: without canonicalNames, generateBatch with the catalogue still writes only card-form areas');
}
ok('51. only card-form work areas and activities are written ("Any" never), and the pre-flight finds no problem, on July, September, the 20/11 two-record account (with an elective) and both users\' fresh shapes, at 1, 2 and 3 lines');

// ---- 52. "Any" elements: credited by a line in any area (planned in the apprentice's usual core work), and by waiting cards in any area,
//          ';' and Leave/Training cards included, as eProfiling credits them; a normal element still is not ----
{
  // a tiny account: one core unit, one "Any" element (the UEECD0020 shape: any area, CONSTANT, one named range, 2 occurrences)
  const anyEl = { element: 'Isolate safely', minimum_occurrences: 2, occurrences_met: 0, minimum_support: 'CONSTANT', element_work_areas: [{ work_area: 'Any' }],
    role_specifics: [{ role_specific: 'Any' }], equipment_range_criteria: { minimum_equipment_range_occurrences: 1, equipment_ranges: [{ equipment_range: 'Safe isolation / lock out tag out' }] } };
  const normEl = { ...anyEl, element: 'Normal', element_work_areas: [{ work_area: 'Develop and Connect Control Circuits' }] };
  const q = { qualification_details: { code: 'UEE30820', id: 'q' }, status: 'ACTIVE', experience: { units: [] },
    benchmark_progress: { work_areas: [{ work_area: 'Terminate LV Cables and Conductors', core_work_area: true, points: 900 }, { work_area: 'Test / Verify LV Circuits and Equipment', core_work_area: true, points: 500 }] },
    demonstration: [{ unit_code: 'U1', is_core_unit: true, percentage: 0, elements_not_satisfied: [anyEl, normEl] }] };
  const g = A.canonicalNames(A.extractGapData(q), CAT);
  assert.deepStrictEqual([g.demonstrationGaps[0].anyArea, g.demonstrationGaps[0].workAreas, g.demonstrationGaps[1].anyArea], [true, [], undefined], '52: the "Any" element is marked, the normal one not');
  const r = A.generateBatch({ gapData: g, missingWeeks: manyWeeks(2), config: cfgCat });
  linesOk(r, '52 tiny');
  const credit = r.plan.flatMap(p => p.entries.filter(e => (e.credits || []).includes(0)));
  assert.ok(credit.length === 2 && credit.every(e => e.workArea === 'Terminate LV Cables and Conductors' || e.workArea === 'Develop and Connect Control Circuits'), '52: credited twice, by a line in a real area: ' + credit.map(e => e.workArea));
  assert.ok(r.progress.onceApproved.unitsClosed.includes('U1'), '52: the unit closes');
  const occ = [anyEl, normEl].map(el => r.cards.filter(c => c.work_areas.some(w => entrySatisfiesCat(w, el, OC))).length);
  assert.deepStrictEqual(occ.map(n => n >= 2), [true, true], '52: the oracle agrees both elements are met by the cards as written');
  // an "Any" element on its own (no other line to join): the planner opens a line for it in the most-worked core area
  const qa = { ...q, demonstration: [{ ...q.demonstration[0], elements_not_satisfied: [anyEl] }] };
  const ra = A.generateBatch({ gapData: A.canonicalNames(A.extractGapData(qa), CAT), missingWeeks: manyWeeks(2), config: cfgCat });
  assert.deepStrictEqual(ra.plan.map(p => p.entries.filter(e => (e.credits || []).includes(0)).map(e => e.workArea)), [['Terminate LV Cables and Conductors'], ['Terminate LV Cables and Conductors']], '52: alone, it gets a line of its own in the most-worked core area each week');
  assert.ok(ra.progress.onceApproved.unitsClosed.includes('U1'), '52: and closes');
  // waiting cards: a ';' card and a Leave/Training-only card carrying the range count for the Any element only; without canonicalNames, nothing
  const leaveCard = { status: 'SUBMITTED', work_areas: [{ ...A.leaveEntry(480), equipment_ranges: [{ equipment_range: 'Safe isolation / lock out tag out' }] }] };
  const semiCard = { status: 'SUBMITTED', work_areas: [{ work_area: 'Develop and Connect Control Circuits; Leave/Training', minutes_worked: 2400, supervision_level: 'MINIMAL', activities: [{ activity: 'Hazard / risk assessment' }], equipment_ranges: [{ equipment_range: 'Safe isolation / lock out tag out' }] }] };
  const folded = A.projectPendingOccurrences([leaveCard, semiCard], g.demonstrationGaps).map(x => x.occurrencesMet);
  assert.deepStrictEqual(folded, [2, 0], '52: both waiting cards count for "Any", neither for the normal element');
  assert.deepStrictEqual(A.projectPendingOccurrences([leaveCard, semiCard], A.extractGapData(q).demonstrationGaps).map(x => x.occurrencesMet), [0, 0], '52: no catalogue: v1.6.0 counts nothing');
  assert.deepStrictEqual([leaveCard, semiCard].map(c => [anyEl, normEl].map(el => (!String(c.work_areas[0].work_area).includes(';') || isAnyEl(el)) && c.work_areas.some(w => entrySatisfiesCat(w, el, OC)))), [[true, false], [true, false]], '52: and the oracle agrees');
  // the second user's shape: every open "Any" element of the fresh two-record account is met by the 56 weeks as written (oracle)
  const gj = loadCat(JAY), rj = A.generateBatch({ gapData: gj, missingWeeks: FRESH_WEEKS, config: cfgCat });
  const els = rawElsAny(JAY);
  const anyIdx = els.map((el, i) => (isAnyEl(el) ? i : -1)).filter(i => i >= 0);
  assert.strictEqual(anyIdx.length, 12, '52: 12 open Any elements in the fresh account');
  anyIdx.forEach(i => assert.ok(rj.cards.filter(c => c.work_areas.some(w => entrySatisfiesCat(w, els[i], OC))).length >= els[i].minimum_occurrences, `52: Any element ${i} met by the cards as written`));
  // the projection agrees with the oracle on every (approved card line, element) pair of the 20/11 account, Any elements and odd names included
  const gaps = gj.demonstrationGaps;
  let n = 0;
  REC_CARDS.slice(0, 120).forEach(c => c.work_areas.forEach(w => gaps.forEach((gp, i) => { if (i % 3) return; n++; assert.strictEqual(A.pendingEntrySatisfies(w, gp), entrySatisfiesCat(w, els[i], OC), `52: projection and oracle agree on ${gp.unit} element ${i}`); })));
  assert.ok(n > 50000, '52: many pairs checked ' + n);
}
ok('52. "Any" elements: a line in the apprentice\'s usual core area credits them (never "Any"), the unit closes; waiting ";" and Leave/Training cards count for them and nothing else; all 12 open Any elements of the fresh account are met; the projection agrees with the oracle on every line and element');

// ---- 53. Elements (and points requirements) whose areas the card form does not offer: never planned, reported plainly, never counted as
//          closing; an element with one offered area is planned there ----
{
  const el = (areas, name) => ({ element: name, minimum_occurrences: 1, occurrences_met: 0, minimum_support: 'CONSTANT', element_work_areas: areas.map(work_area => ({ work_area })),
    role_specifics: [{ role_specific: 'Any' }], equipment_range_criteria: { minimum_equipment_range_occurrences: 1, equipment_ranges: [{ equipment_range: 'Power supply' }] } });
  const q = { qualification_details: { code: 'UEE30820', id: 'q' }, status: 'ACTIVE',
    experience: { units: [{ unit_code: 'U3', is_core_unit: true, requirements_met: false, percentage_progress: 50, criterias_not_met_details: [{ minimum_work_areas: 1, work_areas: [{ work_area: 'Install / Maintain Underground Cables', points: 0, points_required: 50 }] }] }] },
    benchmark_progress: { work_areas: [{ work_area: 'Terminate LV Cables and Conductors', core_work_area: true, points: 900 }] },
    demonstration: [{ unit_code: 'U1', is_core_unit: true, percentage: 0, elements_not_satisfied: [el(['Fault Find / Repair Amplifiers'], 'Amplifier only')] },
      { unit_code: 'U2', is_core_unit: true, percentage: 0, elements_not_satisfied: [el(['Fault Find / Repair Amplifiers', 'Fault Find / Repair Power Supplies'], 'Either')] }] };
  const g = A.canonicalNames(A.extractGapData(q), CAT);
  assert.deepStrictEqual([g.demonstrationGaps[0].offeredNone, g.demonstrationGaps[0].notOffered, g.demonstrationGaps[1].workAreas], [true, ['Fault Find / Repair Amplifiers'], ['Fault Find / Repair Power Supplies']], '53: marked');
  const r = A.generateBatch({ gapData: g, missingWeeks: manyWeeks(3), config: cfgCat });
  linesOk(r, '53');
  assert.deepStrictEqual(r.notOffered.map(x => [x.unit, x.element, x.recordAreas]), [['U1', 'Amplifier only', ['Fault Find / Repair Amplifiers']]], '53: reported in result.notOffered with the record\'s own area');
  assert.deepStrictEqual(r.blocked, [], '53: not the user\'s "don\'t use" list');
  assert.ok(r.plan.every(p => p.entries.every(e => !(e.credits || []).includes(0) && e.unit !== 'U1' && e.unit !== 'U3')), '53: no line aims at or credits them');
  assert.ok(r.plan.some(p => p.entries.some(e => e.workArea === 'Fault Find / Repair Power Supplies' && (e.credits || []).includes(1))), '53: the element with one offered area is planned there');
  assert.deepStrictEqual([r.progress.onceApproved.unitsClosed, r.progress.remaining.units], [['U2'], ['U1', 'U3']], '53: U1 and U3 never count as closing');
  const b1 = A.unitBrief({ gapData: g, result: r, unit: 'U1', config: cfgCat }), b3 = A.unitBrief({ gapData: g, result: r, unit: 'U3', config: cfgCat });
  assert.deepStrictEqual([b1.demonstration[0].notOffered, b1.demonstration[0].blocked, b1.steps.map(s => s.kind)], [true, true, ['notOffered']], '53: the unit detail says so');
  assert.ok(/eProfiling's card form doesn't offer any work area this requirement allows, so Smart Batch can't plan it/.test(b1.steps[0].text), '53: in plain words: ' + b1.steps[0].text);
  assert.deepStrictEqual([b3.experience[0].notOffered, b3.experience[0].cheapest, b3.steps.map(s => s.kind)], [true, [], ['notOffered']], '53: a points requirement in an area not offered, the same');
  // the first user's shape: on the real record every element keeps at least one offered area (the areas the form lacks are always
  // alternatives), so nothing is wholly unplannable and every core unit still closes, in offered areas only (check 51)
  const gb = loadCat(BEN), rb = A.generateBatch({ gapData: gb, missingWeeks: FRESH_WEEKS, config: cfgCat });
  assert.ok(gb.names.areasNotOffered.length > 40 && gb.names.elementsNotOffered === 0 && rb.notOffered === undefined, '53: the fresh full record: ' + gb.names.areasNotOffered.length + ' areas not offered, no requirement without an offered one');
  assert.deepStrictEqual(rb.progress.remaining.units.filter(u => gb.progress.coreUnits.includes(u)), [], '53: every core unit still closes');
}
ok('53. requirements the card form offers no area for are never planned or credited, listed in result.notOffered (not the "don\'t use" list), never closing; the unit detail says so in plain words; an element with one offered area is planned there; on the first user\'s shape no requirement is wholly unplannable and every core unit closes');

// ---- 54. RULE (check 24 / 45's replay) with the name rules: on both users' fresh shapes, waiting cards fold in and no new line repeats a gap
//          approved, waiting or earlier cards cover, by the independent oracle with eProfiling's name rules; every core unit still closes;
//          a plan blind to the waiting cards is caught ----
[['second user (two records)', JAY], ['first user (full record alone)', BEN]].forEach(([label, quals]) => {
  const els = rawElsAny(quals), g = loadCat(quals), wks = FRESH_WEEKS;
  const scratch = A.generateBatch({ gapData: g, missingWeeks: wks, config: cfgCat });
  const N = targeted(scratch);
  assert.ok(N >= 10, `54 ${label}: the scratch plan targets something (${N})`);
  [0, 3, 10, N].forEach(k => {
    const waiting = scratch.cards.slice(0, k).map(c => ({ ...c, status: 'SUBMITTED' }));
    const r = A.generateBatch({ gapData: loadCat(quals, waiting), missingWeeks: wks.slice(k), config: cfgCat });
    replayNoDoubleUps(g, waiting, r, `54 ${label}, ${k} waiting`, els, OC);
    assert.deepStrictEqual(r.progress.remaining.units.filter(u => g.progress.coreUnits.includes(u)), [], `54 ${label}, ${k} waiting: every core unit of every record still closes`);
  });
  const waiting = scratch.cards.slice(0, 3).map(c => ({ ...c, status: 'SUBMITTED' }));
  const blind = A.generateBatch({ gapData: g, missingWeeks: wks.slice(3), config: cfgCat });
  assert.throws(() => replayNoDoubleUps(g, waiting, blind, 'blind', els, OC), /double up/, `54 ${label}: a plan blind to the waiting cards is caught`);
});
ok('54. RULE with the name rules: on both users\' fresh shapes the independent replay (areas without case, "Any", joined names, card-form activities) finds no double up for 0, 3, 10 and all waiting cards, every core unit closes, a blind plan is caught');

// ---- 55. REGRESSION: where every name already matches the card form, the catalogue changes nothing: the same cards, plan, projection,
//          blocked list and unit detail as planning without canonicalNames (July, September, the workplace record, the two-record account) ----
{
  [['July', verified(RAW_QUAL), manyWeeks(30)], ['Sept', verified(LIVE_QUAL), manyWeeks(44)], ['Nov workplace', loadRecords([REC[0]]), NOV_WEEKS], ['Nov two records', loadRecords(REC), NOV_WEEKS]].forEach(([label, g, w]) => {
    const c = A.canonicalNames(g, CAT);
    const run = (x) => { const r = A.generateBatch({ gapData: x, missingWeeks: w, config: cfgCat });
      return JSON.stringify([r, A.forecastFinish({ gapData: x, missingWeeks: w, config: cfgCat, from: '2026-11-24' }), x.progress.coreUnits.slice().sort().map(u => A.unitBrief({ gapData: x, result: r, unit: u, config: cfgCat }))]); };
    assert.strictEqual(run(c), run(g), `55 ${label}: byte-identical`);
  });
}
ok('55. regression: where the names already match the card form, canonicalNames changes no card, plan, projection, forecast or unit detail (July, September, the workplace record, the two-record account)');


// ---- 56. BUNDLED CALENDAR (v1.7.0): lib/calendar-data.js has every state in the shape applyCalendar reads, the SA 2026 days match the
//          DataQuoll response verbatim, a holiday week reads the same from the bundle as from the API fixture, and the popup sends no
//          calendar request and carries no key ----
{
  const fs = require('fs'), path = require('path');
  const { CALENDAR_DATA } = require('./calendar-data.js');
  assert.deepStrictEqual(Object.keys(CALENDAR_DATA).sort(), ['act', 'nsw', 'nt', 'qld', 'sa', 'tas', 'vic', 'wa'], '56: every state');
  Object.entries(CALENDAR_DATA).forEach(([s, c]) => {
    assert.ok(c.editions.length && c.editions.every(e => e.covers.from <= e.covers.to), `56 ${s}: editions with covers`);
    assert.ok(c.days.every(d => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && ['public_holiday', 'rdo', 'industry_shutdown'].includes(d.category) && d.weekday && d.name), `56 ${s}: day rows`);
  });
  const key = (d) => [d.date, d.category, d.name].join('|');
  const want = CAL.days.filter(d => ['public_holiday', 'rdo', 'industry_shutdown'].includes(d.category)).map(key).sort();
  const got = CALENDAR_DATA.sa.days.filter(d => d.date >= '2026-01-01' && d.date <= '2026-12-31').map(key).sort();
  assert.deepStrictEqual(got.filter(k => k < '2027'), want.filter(k => k < '2027'), '56: SA 2026 rows match the DataQuoll response');
  const cfg = { dayHours: [8, 8, 8, 8, 8, 0, 0], skipPublicHolidays: true, skipRdos: true, skipShutdowns: true };
  const xmas = [{ start: '2026-12-21', end: '2026-12-27', missing: true }];
  const strip = (w) => w.map(x => [x.uncovered, x.hours, x.offHours, x.offDays.map(d => d.label)]);
  assert.deepStrictEqual(strip(A.applyCalendar(xmas, CALENDAR_DATA.sa, cfg)), strip(A.applyCalendar(xmas, CAL, cfg)), '56: Christmas week, bundle = API');
  assert.strictEqual(A.applyCalendar([{ start: '2023-06-05', end: '2023-06-11' }], CALENDAR_DATA.sa, cfg)[0].uncovered, true, '56: a week before every edition stays uncovered');
  const popup = fs.readFileSync(path.join(__dirname, '..', 'popup', 'popup.js'), 'utf8');
  assert.ok(!/eak_live|api\/v1\/calendars|Authorization:/.test(popup), '56: no calendar request or key in popup.js');
  assert.ok(/calendar-data\.js[\s\S]*algorithm\.js/.test(fs.readFileSync(path.join(__dirname, '..', 'popup', 'popup.html'), 'utf8')), '56: popup.html loads the bundle');
}
ok('56. bundled calendar: every state, SA 2026 rows equal the DataQuoll response, the Christmas week reads the same from the bundle as from the API, weeks before every edition stay uncovered, popup.js sends no calendar request and holds no key');

console.log(`\nALL ${passed} CHECKS PASSED`);
