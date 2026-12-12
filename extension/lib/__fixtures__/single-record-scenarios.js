// Single-record scenarios for the v1.6.0 regression guard (harness check 41). Each scenario is everything the planner and the unit
// detail produce for an account with ONE qualification record (every account Smart Batch had before v1.6.0, and every fixture):
// gapData, cards, plan, projection, forecast and the unit detail of every core unit. single-record-baseline-v151.json holds the
// SHA-256 of each scenario's JSON as v1.5.1 produced it (findings/2026-11-20-v160-full-record/make-baseline.js, run before any
// v1.6.0 change). `A` is lib/algorithm.js. Pure; no network.
const JULY = require('./quals.json'), JULY_CARDS = require('./cards.json');
const SEPT = require('./quals-2026-09.json'), SEPT_CARDS = require('./cards-2026-09.json');
const NOV = require('./quals-2026-11-records.json').qualifications[0], NOV_CARDS = require('./cards-2026-11.json');
const PM = require('./period-monthly.json');
const CAL = require('./calendar-sa-2026.json');

const weeks = (n, from) => Array.from({ length: n }, (_, i) => {
  const s = new Date(Date.parse(from + 'T00:00:00Z') + i * 7 * 864e5), e = new Date(s.getTime() + 6 * 864e5);
  return { start: s.toISOString().slice(0, 10), end: e.toISOString().slice(0, 10) };
});
// the 9 missing weeks of the 20/11/2026 account (eProfiling's summary, less the current week)
const NOV_WEEKS = ['2025-11-24', '2025-12-22', '2026-09-21', '2026-09-28', '2026-10-05', '2026-10-12', '2026-10-26', '2026-11-02', '2026-11-09']
  .map(s => weeks(1, s)[0]);

module.exports = function scenarios(A) {
  const approved = (cards) => cards.filter(c => c.status === 'APPROVED');
  const submitted = (cards) => cards.filter(c => c.status === 'SUBMITTED');
  const load = (qual, cards) => {   // what content.js LOAD_ALL_DATA does for a one-record account
    let g = A.extractGapData(qual);
    g = { ...g, ...A.checkPointsModel(approved(cards), g) };
    const w = submitted(cards);
    return { ...g, demonstrationGaps: A.projectPendingOccurrences(w, g.demonstrationGaps), pendingPoints: A.projectPendingPoints(w, g) };
  };
  const run = (gapData, missingWeeks, config, from) => {
    const r = A.generateBatch({ gapData, missingWeeks, config });
    const fc = A.forecastFinish({ gapData, missingWeeks, config, from: from || '2026-11-20' });
    const briefs = (gapData.progress.coreUnits || []).slice().sort().map(u => A.unitBrief({ gapData, result: r, unit: u, config }));
    return { gapData, cards: r.cards, plan: r.plan, progress: r.progress, blocked: r.blocked, forecast: fc, briefs };
  };
  const c38 = { supervisorId: 'sup-0001', hoursPerWeek: 38, supportFloor: 'Intermittent' };
  const c40 = { supervisorId: 'sup-0001', hoursPerWeek: 40, supportFloor: 'Intermittent', skipPublicHolidays: true, skipRdos: true, skipShutdowns: true, dayHours: [8, 8, 8, 8, 8, 0, 0] };
  const c48 = { supervisorId: 'sup-0001', hoursPerWeek: 48, supportFloor: 'Minimal', maxEntries: 3 };
  const sept = load(SEPT, SEPT_CARDS), nov = load(NOV, NOV_CARDS);
  const det = A.detectCardPeriod({ cardDuration: A.readCardDuration(PM.summary), recentCards: A.cardSpans(PM.cards) });
  const months = A.applyCalendar(A.buildPeriods(det, { months: A.missingMonthsFrom(PM.summary.card_submission.missing_month_values, { cards: PM.cards }), notAfter: '2026-11-04' }), CAL, c40);
  return {
    'july-38h': run(A.extractGapData(JULY), weeks(5, '2025-12-22'), c38),
    'july-loaded-40h-calendar': run(load(JULY, JULY_CARDS), A.applyCalendar(weeks(30, '2026-01-05'), CAL, c40), c40),
    'sept-loaded-40h-calendar': run(sept, A.applyCalendar(weeks(44, '2026-01-05'), CAL, c40), c40),
    'sept-loaded-48h-minimal': run(sept, weeks(20, '2026-09-14'), c48),
    'sept-loaded-1-line': run(sept, weeks(20, '2026-09-14'), { ...c48, maxEntries: 1 }),
    'sept-monthly': run(sept, months, c40),
    'nov-workplace-record-only-48h': run(nov, NOV_WEEKS, c48),
    'nov-workplace-record-only-future': run(nov, weeks(12, '2026-11-23'), c48)
  };
};
module.exports.NOV_WEEKS = NOV_WEEKS;
