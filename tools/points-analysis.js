#!/usr/bin/env node
// Points-system analysis for one eProfiling account snapshot (read-only, no network).
//   node tools/points-analysis.js <snapshotDir>              model vs eProfiling's real points, plus the waiting cards
//   node tools/points-analysis.js <snapshotDir> --since <oldDir>   exact marginal points/hour from cards approved since <oldDir>
// A snapshot dir holds what the extension's API calls return (tools/live/ is git-ignored, it is account data):
//   qualifications.json  GET /users/{id}/qualifications
//   cards-APPROVED.json  GET /users/{id}/cards?page=0&size=300&status=APPROVED   (and cards-SUBMITTED.json)
// What the findings mean, and what is still unknown: docs/eprofiling-points-system.md
const fs = require('fs'), path = require('path');
const A = require('../extension/lib/algorithm.js');   // the shipped model: level rates x the mean value of the entry's activities

const FLAT = 1.4; // what Smart Batch assumed before v1.2.0
const earns = (e) => A.entryEarnsPoints(e);
function load(dir) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const quals = read('qualifications.json').qualifications || [];
  const qual = quals.find(q => /non simulated/i.test((q.qualification_details || {}).code || '')) || quals[0];
  const approved = read('cards-APPROVED.json').content || [];
  let submitted = [];
  try { submitted = read('cards-SUBMITTED.json').content || []; } catch (e) { /* optional */ }
  const areas = {};
  qual.benchmark_progress.work_areas.forEach(w => { areas[w.work_area] = w; });
  return { areas, approved, submitted };
}
const hasSemi = (c) => (c.work_areas || []).some(e => String(e.work_area).includes(';'));
const level = (e) => String(e.supervision_level || '').toUpperCase();
// Points the rule predicts for one entry (null rate = unknown level -> reported separately, counted as 0 here)
function modelPoints(e, areas, measuredOnly) {
  if (String(e.work_area).includes(';') || !areas[e.work_area] || !earns(e)) return 0;
  if (measuredOnly && !A.isMeasuredLevel(level(e))) return 0;
  return (e.minutes_worked / 60) * A.pointsPerHour(level(e)) * A.activityFactor(e);
}

function report(dir) {
  const { areas, approved, submitted } = load(dir);
  const pred = {};
  const plainPred = {};
  approved.forEach(c => (c.work_areas || []).forEach(e => { pred[e.work_area] = (pred[e.work_area] || 0) + modelPoints(e, areas, true); plainPred[e.work_area] = (plainPred[e.work_area] || 0) + (earns(e) && A.isMeasuredLevel(level(e)) && areas[e.work_area] && !String(e.work_area).includes(';') ? e.minutes_worked / 60 * A.pointsPerHour(level(e)) : 0); }));
  console.log(`Snapshot ${dir}: ${approved.length} approved, ${submitted.length} waiting cards\n`);
  console.log('1) The model against eProfiling\'s own points (APPROVED cards): hours x level rate x share of real activities (no fitted parameters)');
  console.log('   area'.padEnd(50) + 'actual'.padStart(10) + 'model'.padStart(10) + 'diff'.padStart(9));
  let aC = 0, pC = 0, aE = 0, pE = 0, exact = 0;
  Object.values(areas).filter(w => w.minutes_worked > 0).forEach(w => {
    const p = pred[w.work_area] || 0, d = w.points - p;
    if (Math.abs(d) < 0.01) exact++; else console.log('   ' + w.work_area.slice(0, 44).padEnd(47) + w.points.toFixed(2).padStart(10) + p.toFixed(2).padStart(10) + d.toFixed(2).padStart(9));
    if (w.core_work_area) { aC += w.points; pC += p; } else { aE += w.points; pE += p; }
  });
  console.log(`   ${exact} areas match to 0.01 (not listed). Core pool: actual ${aC.toFixed(1)}, model ${pC.toFixed(1)} (${((pC - aC) / aC * 100).toFixed(2)}%). Elective: actual ${aE.toFixed(1)}, model ${pE.toFixed(1)} (${((pE - aE) / aE * 100).toFixed(2)}%).`);
  const ws = Object.values(areas).filter(w => w.minutes_worked > 0);
  const rmse = (f) => Math.sqrt(ws.reduce((t, w) => t + (w.points - (f[w.work_area] || 0)) ** 2, 0) / ws.length);
  console.log(`   RMS over ${ws.length} areas: model ${rmse(pred).toFixed(2)} points, plain per-level rule (any real activity = full rate) ${rmse(plainPred).toFixed(2)} points.`);

  console.log('\n2) Cards waiting for approval: the rule vs the old flat 1.4');
  let mod = 0, flat = 0, constHours = 0, noAct = 0, semi = 0;
  const byLevel = { INTERMITTENT: 0, MINIMAL: 0, CONSTANT: 0, OTHER: 0 };
  submitted.forEach(c => {
    if (hasSemi(c)) { semi++; return; }
    (c.work_areas || []).forEach(e => {
      const w = areas[e.work_area]; if (!w || !w.core_work_area) return;
      const h = e.minutes_worked / 60;
      if (!earns(e)) { noAct += h; return; }
      const L = level(e); byLevel[byLevel[L] === undefined ? 'OTHER' : L] += h;
      flat += h * FLAT; mod += modelPoints(e, areas, false); if (!A.isMeasuredLevel(L)) constHours += h;
    });
  });
  console.log(`   ${semi} cards skipped (";" entries earn nothing). Core hours that earn: ${JSON.stringify(byLevel)}; ${noAct.toFixed(1)} h with no real activity earn 0.`);
  const sens = (rc) => { let t = 0; submitted.forEach(c => { if (hasSemi(c)) return; (c.work_areas || []).forEach(e => { const w = areas[e.work_area]; if (!w || !w.core_work_area || !earns(e)) return; const L = level(e); t += (e.minutes_worked / 60) * (L === 'CONSTANT' ? rc : A.pointsPerHour(L)) * A.activityFactor(e); }); }); return t; };
  console.log(`   Core points added: ${mod.toFixed(1)} with CONSTANT (${constHours.toFixed(1)} h) at the ASSUMED ${A.pointsPerHour('CONSTANT').toFixed(3)} an hour; the old flat-1.4 estimate said ${flat.toFixed(1)}.`);
  console.log(`   CONSTANT is unobserved, so: if it paid 0 -> ${sens(0).toFixed(0)}; assumed -> ${sens(A.pointsPerHour('CONSTANT')).toFixed(0)}; the INTERMITTENT rate -> ${sens(A.pointsPerHour('INTERMITTENT')).toFixed(0)}; the MINIMAL rate -> ${sens(A.pointsPerHour('MINIMAL')).toFixed(0)}.`);
  summaryRates(dir, approved);
}

// The card summary's two rates, rebuilt from the approved cards (docs/eprofiling-points-system.md F10, F13). Needs summary.json
// (GET /users/me/cards/summary) and work-areas.json (GET /users/{id}/cards/work-areas, the activity -> category catalogue).
function summaryRates(dir, approved) {
  let summary, catalogue;
  try { summary = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8')); catalogue = JSON.parse(fs.readFileSync(path.join(dir, 'work-areas.json'), 'utf8')).activities; } catch (e) { return; }
  const cat = {}; Object.entries(catalogue).forEach(([c, list]) => list.forEach(a => { cat[a] = c; }));
  const bySupport = {}, byCategory = {}; let total = 0;
  approved.forEach(c => (c.work_areas || []).forEach(e => {
    total += e.minutes_worked;
    const L = level(e).charAt(0) + level(e).slice(1).toLowerCase();
    bySupport[L] = (bySupport[L] || 0) + e.minutes_worked;
    const acts = (e.activities || []).map(a => a.activity);   // an entry with no activities counts in the denominator only
    acts.forEach(a => { byCategory[cat[a]] = (byCategory[cat[a]] || 0) + e.minutes_worked / acts.length; });
  }));
  console.log('\n3) The card summary rebuilt from approved minutes (eProfiling\'s figure, ours, difference)');
  [['minimum_support_rate', bySupport], ['activity_category_rate', byCategory]].forEach(([k, ours]) => Object.entries(summary[k] || {}).forEach(([key, v]) => {
    const mine = 100 * (ours[key] || 0) / total;
    console.log('   ' + `${k}.${key}`.padEnd(36) + v.toFixed(10).padStart(16) + mine.toFixed(10).padStart(16) + (mine - v).toExponential(1).padStart(10));
  }));
}

function since(dir, oldDir) {
  const now = load(dir), old = load(oldDir);
  const oldIds = new Set(old.approved.map(c => c.card_id));
  const fresh = now.approved.filter(c => !oldIds.has(c.card_id));
  console.log(`Cards approved since ${oldDir}: ${fresh.length} (of ${now.approved.length} now)\n`);
  const hrs = {};
  fresh.forEach(c => (c.work_areas || []).forEach(e => {
    if (String(e.work_area).includes(';') || !now.areas[e.work_area]) return;
    const h = hrs[e.work_area] = hrs[e.work_area] || { I: 0, M: 0, C: 0, zero: 0 };
    const m = e.minutes_worked / 60;
    if (!earns(e)) h.zero += m; else if (level(e) === 'MINIMAL') h.M += m; else if (level(e) === 'INTERMITTENT') h.I += m; else h.C += m;
  }));
  console.log('   area'.padEnd(50) + 'hrs I/M/C/zero'.padStart(24) + 'dPoints'.padStart(11) + 'dPts/h'.padStart(10) + '  pure level');
  Object.entries(hrs).forEach(([a, h]) => {
    const prev = old.areas[a] ? old.areas[a].points : 0, dp = now.areas[a].points - prev, tot = h.I + h.M + h.C;
    const pure = [h.I > 0 && 'INTERMITTENT', h.M > 0 && 'MINIMAL', h.C > 0 && 'CONSTANT'].filter(Boolean);
    console.log('   ' + a.slice(0, 44).padEnd(47) + `${h.I.toFixed(1)}/${h.M.toFixed(1)}/${h.C.toFixed(1)}/${h.zero.toFixed(1)}`.padStart(24) + dp.toFixed(4).padStart(11) + (tot ? (dp / tot).toFixed(6) : '-').padStart(10) + '  ' + (pure.length === 1 ? pure[0] : pure.join('+') || 'none'));
  });
  const drift = Object.keys(now.areas).filter(a => (now.areas[a].minutes_worked === (old.areas[a] || {}).minutes_worked) && Math.abs(now.areas[a].points - ((old.areas[a] || {}).points || 0)) > 1e-9);
  console.log(`\n   Areas whose points changed with no new minutes: ${drift.length ? drift.join(', ') : 'none (earlier points are never restated)'}`);
  console.log('   A row with a single level gives that level\'s exact points-per-hour. CONSTANT is the unmeasured one.');
}

const [dir, flag, other] = process.argv.slice(2);
if (!dir) { console.error('usage: node tools/points-analysis.js <snapshotDir> [--since <oldDir>]'); process.exit(1); }
if (flag === '--since') since(dir, other); else report(dir);
