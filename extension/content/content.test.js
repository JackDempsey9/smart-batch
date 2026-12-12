// Standalone check for supervisor resolution in content.js: `node content/content.test.js`.
// Loads the content script with stubbed chrome / localStorage / fetch (no browser needed).
const fs = require('fs'), path = require('path'), assert = require('assert');

const ACTIVE = { organisation_users: [
  { user_id: 'sam', user_first_name: 'Sam', user_last_name: 'Carter', user_roles: ['SUPERVISOR'], status: 'ACTIVE' },
  { user_id: 'gone', user_first_name: 'Old', user_last_name: 'Hand', user_roles: ['SUPERVISOR'], status: 'INACTIVE' }
] };
const cards = [{ approver_id: 'lee', approver_name: 'Lee Morgan', nominated_supervisor: 'lee' }, { nominated_supervisor: 'unknown1' }];

function load(routes) {
  const calls = [];
  const src = fs.readFileSync(path.join(__dirname, 'content.js'), 'utf8');
  const sandbox = {
    chrome: { runtime: { onMessage: { addListener() {} } } },
    localStorage: { x_auth: 'a.b.c', getItem(k) { return this[k]; } },
    location: { hostname: 'profiling.exemplarservices.com.au' },
    window: {}, document: {}, console,
    fetch: async (url) => { calls.push(url); const hit = Object.entries(routes).find(([k]) => url.includes(k));
      const [status, body] = hit ? hit[1] : [404, {}];
      return { ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) }; }
  };
  sandbox.Object = Object; sandbox.URL = URL;
  const fn = new Function(...Object.keys(sandbox), src + '\nreturn { resolveSupervisors, computeMissingWeeks, orgFlagsOf };');
  return { api: fn(...Object.values(sandbox)), calls };
}

(async () => {
  // 1. The per-user organisation lists (what the web app's card form uses) win: SUPERVISOR and EMPLOYER_ADMIN, active only, named,
  //    no card-history leftovers (people who left) and no "Supervisor (id...)" placeholders. Two groups: admin accounts pass cards on.
  const ADMINS = { organisation_users: [
    { user_id: 'acme', user_first_name: 'Acme', user_last_name: 'Electrical', user_roles: ['EMPLOYER_ADMIN'], status: 'ACTIVE' },
    { user_id: 'oldadm', user_first_name: 'Old', user_last_name: 'Admin', user_roles: ['EMPLOYER_ADMIN'], status: 'INACTIVE' },
    { user_id: 'sam', user_first_name: 'Sam', user_last_name: 'Carter', user_roles: ['SUPERVISOR', 'EMPLOYER_ADMIN'], status: 'ACTIVE' }
  ] };
  const NONE = { organisation_users: [] };
  let { api, calls } = load({ 'roles=SUPERVISOR': [200, ACTIVE], 'roles=EMPLOYER_ADMIN': [200, ADMINS], '/organisations/': [403, {}], '/users/': [403, {}] });
  let out = await api.resolveSupervisors(cards, ['org1'], 'U1');
  assert.deepStrictEqual(out, { supervisors: { sam: 'Sam Carter' }, admins: { acme: 'Acme Electrical' } }, 'both groups, inactive hidden, someone with both roles is a supervisor: ' + JSON.stringify(out));
  assert.ok(calls.some(u => u.includes('/users/U1/organisations/users') && u.includes('roles=SUPERVISOR')) && calls.some(u => u.includes('/users/U1/organisations/users') && u.includes('roles=EMPLOYER_ADMIN')), 'one request per role');
  assert.ok(!calls.some(u => /roles=[^&]*(%2C|,)/.test(u)), 'never a comma list of roles (a 400)');
  assert.ok(!calls.some(u => u.includes('/organisations/org1')), 'should not fall through to the org endpoints');
  // an organisation with only an admin account: offered, no fallback to card history
  ({ api, calls } = load({ 'roles=SUPERVISOR': [200, NONE], 'roles=EMPLOYER_ADMIN': [200, ADMINS], '/organisations/': [403, {}], '/users/': [403, {}] }));
  out = await api.resolveSupervisors(cards, ['org1'], 'U1');
  assert.deepStrictEqual(out, { supervisors: {}, admins: { acme: 'Acme Electrical', sam: 'Sam Carter' } }, 'admin-only organisation works: ' + JSON.stringify(out));
  // the admin role failing keeps the supervisors
  ({ api } = load({ 'roles=SUPERVISOR': [200, ACTIVE], 'roles=EMPLOYER_ADMIN': [400, {}], '/organisations/': [403, {}], '/users/': [403, {}] }));
  assert.deepStrictEqual(await api.resolveSupervisors(cards, ['org1'], 'U1'), { supervisors: { sam: 'Sam Carter' }, admins: {} }, 'admin call failing loses nothing');
  // the supervisor role failing keeps the admins, and the supervisors come from the old fallback (card history), minus admin ids
  ({ api } = load({ 'roles=SUPERVISOR': [500, {}], 'roles=EMPLOYER_ADMIN': [200, { organisation_users: [ADMINS.organisation_users[0]] }], '/organisations/': [403, {}], '/users/': [403, {}] }));
  const cardsWithAdmin = cards.concat([{ nominated_supervisor: 'acme' }]);
  assert.deepStrictEqual(await api.resolveSupervisors(cardsWithAdmin, ['org1'], 'U1'), { supervisors: { lee: 'Lee Morgan', unknown1: 'Supervisor (unknown1...)' }, admins: { acme: 'Acme Electrical' } }, 'supervisor call failing keeps the admins; card history fills the supervisors, never doubling an admin');

  // 2. If both calls fail, the old strategy still applies (card history + placeholders).
  ({ api } = load({ '/users/U1/organisations/users': [403, {}], '/organisations/': [403, {}], '/users/': [403, {}] }));
  out = await api.resolveSupervisors(cards, ['org1'], 'U1');
  assert.deepStrictEqual(out, { supervisors: { lee: 'Lee Morgan', unknown1: 'Supervisor (unknown1...)' }, admins: {} }, 'fallback: ' + JSON.stringify(out));

  // 2b. The popup side: the grouped <select>, its default (never an admin account unless it is the only choice) and the helper line.
  //     popup.js runs on a tiny DOM stub; only initConfigure's sign-off part and the helpers are exercised.
  const popupSrc = fs.readFileSync(path.join(__dirname, '..', 'popup', 'popup.js'), 'utf8');
  const signOff = popupSrc.slice(popupSrc.indexOf('  // Populate who signs off'), popupSrc.indexOf('  restoreSettings(); // state'));
  const helpers = popupSrc.slice(popupSrc.indexOf('// Sign-off choices (content.js resolveSupervisors)'), popupSrc.indexOf('async function scanAndCalculate()'));
  const fakeDom = () => {
    const mk = (tag) => ({ tag, children: [], hidden: false, value: '', label: '', textContent: '', appendChild(c) { this.children.push(c); return c; },
      set innerHTML(v) { this.children = []; }, get options() { return this.children.flatMap(c => (c.tag === 'optgroup' ? c.children : [c])); } });
    const sel = mk('select'), hint = mk('p');
    Object.defineProperty(sel, 'value', { get() { return this._v === undefined ? '' : this._v; }, set(v) { this._v = this.options.some(o => o.value === v) ? v : ''; } });
    return { sel, hint, document: { getElementById: (id) => (id === 'cfg-supervisor' ? sel : hint), createElement: mk } };
  };
  const runSignOff = (sups, admins, pick) => {
    const d = fakeDom(), st = { supervisors: sups, adminAccounts: admins };
    new Function('document', 'state', helpers + signOff + (pick ? `select.value = ${JSON.stringify(pick)}; updateSignOffHint();` : ''))(d.document, st);
    return { groups: d.sel.children.filter(g => g.tag === 'optgroup').map(g => [g.label, g.children.map(o => o.value)]), value: d.sel.value, hint: !d.hint.hidden };
  };
  let ui = runSignOff({ sam: 'Sam Carter', jo: 'Jo Bloggs' }, { acme: 'Acme Electrical' });
  assert.deepStrictEqual(ui.groups, [['Supervisors', ['sam', 'jo']], ['Admin accounts (they pass cards on to a supervisor)', ['acme']]], 'two optgroups');
  assert.deepStrictEqual([ui.value, ui.hint], ['sam', false], 'default is the first supervisor, no helper line');
  ui = runSignOff({ sam: 'Sam Carter' }, { acme: 'Acme Electrical' }, 'acme');
  assert.deepStrictEqual([ui.value, ui.hint], ['acme', true], 'choosing the admin account shows the helper line');
  ui = runSignOff({}, { acme: 'Acme Electrical' });
  assert.deepStrictEqual([ui.groups.length, ui.value, ui.hint], [1, 'acme', true], 'the admin account is the default only when it is the only choice');
  ui = runSignOff({}, {});
  assert.deepStrictEqual([ui.groups.length, ui.value], [0, ''], 'nobody: the "No supervisors found" placeholder, nothing chosen');

  // 3. The real load path, end to end: algorithm.js + content.js in one scope, the September account served by a
  //    stubbed API, LOAD_ALL_DATA called as the popup does. Proves the waiting cards' points reach the planner's
  //    input while the approved figures stay eProfiling's own.
  const algSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'algorithm.js'), 'utf8');
  const A = require('../lib/algorithm.js');
  const QUAL = require('../lib/__fixtures__/quals-2026-09.json');
  const ALL = require('../lib/__fixtures__/cards-2026-09.json');
  const page = (cs) => [200, { content: cs, last: true }];
  const routes = {
    '/cards/summary': [200, { card_submission: { missing_week_dates: ['2026-10-12 - 2026-10-18'], pending_approval_dates: [] }, card_status_counts: [{ status: 'DRAFT', count: 1 }, { status: 'APPROVED', count: 163 }] }],
    'status=DRAFT': page([{ card_id: 'd1', status: 'DRAFT', start_time: '2026-10-12T00:00:00', end_time: '2026-10-18T23:59:59.999999999' }]),
    'status=SUBMITTED': page(ALL.filter(c => c.status === 'SUBMITTED')),
    'status=APPROVED': page(ALL.filter(c => c.status === 'APPROVED')),
    '/qualifications': [200, { qualifications: [QUAL] }],
    '/organisations/users': [200, ACTIVE],
    '/users/me': [200, { id: 'U1', organisation_ids: [] }]
  };
  let listener;
  const sb = {
    chrome: { runtime: { onMessage: { addListener(fn) { listener = fn; } } } },
    localStorage: { x_auth: 'a.b.c', getItem(k) { return this[k]; } },
    location: { hostname: 'profiling.exemplarservices.com.au' }, window: {}, document: {}, console,
    fetch: async (url) => { const hit = Object.entries(routes).find(([k]) => url.includes(k));
      const [status, body] = hit ? hit[1] : [404, {}];
      return { ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) }; }
  };
  sb.Object = Object; sb.URL = URL;
  new Function(...Object.keys(sb), algSrc + '\n' + fs.readFileSync(path.join(__dirname, 'content.js'), 'utf8'))(...Object.values(sb));
  const resp = await new Promise(res => { listener({ type: 'LOAD_ALL_DATA' }, {}, res); });
  assert.ok(resp.ok, 'LOAD_ALL_DATA ok: ' + JSON.stringify(resp).slice(0, 200));
  const gd = resp.data.gapData;
  const fresh = A.extractGapData(QUAL);
  const submitted = ALL.filter(c => c.status === 'SUBMITTED');
  assert.deepStrictEqual(gd.progress, fresh.progress, 'approved progress is untouched by the waiting cards');
  assert.deepStrictEqual(gd.pointsCheck && gd.pointsCheck.status, 'verified', 'the points guard ran on the approved cards before anything used a rate');
  assert.deepStrictEqual(gd.pendingPoints, A.projectPendingPoints(submitted, { ...fresh, ...A.checkPointsModel(ALL.filter(c => c.status === 'APPROVED'), fresh) }), 'pendingPoints computed from the SUBMITTED cards only');
  assert.deepStrictEqual([resp.data.supervisors, resp.data.adminAccounts], [{ sam: 'Sam Carter' }, {}], 'both sign-off groups reach the popup');
  assert.ok(gd.pendingPoints.cards > 0 && gd.pendingPoints.corePoints > 0, 'the September waiting cards really do count (non-vacuous)');
  assert.deepStrictEqual(gd.demonstrationGaps, A.projectPendingOccurrences(submitted, fresh.demonstrationGaps), 'demonstration folding kept');
  assert.strictEqual(resp.data.missingWeeks.length, 1, 'missing week from eProfiling\'s own list');
  assert.deepStrictEqual(resp.data.draftWeeks, [{ start: '2026-10-12', end: '2026-10-18' }], 'draft cards are read as weeks (they count toward nothing but may block a week)');
  assert.deepStrictEqual(resp.data.cardStatusCounts, [{ status: 'DRAFT', count: 1 }, { status: 'APPROVED', count: 163 }], 'summary status counts pass through');
  // The optional research export: reconciles with the account and identifies nobody.
  const ps = resp.data.pointsSample;
  assert.ok(ps && ps.kind === 'smart-batch-points-sample' && ps.work_areas.length === QUAL.benchmark_progress.work_areas.length, 'points sample covers every work area');
  const approvedAll = ALL.filter(c => c.status === 'APPROVED');
  QUAL.benchmark_progress.work_areas.forEach(w => {
    const got = ps.work_areas.find(a => a.work_area === w.work_area);
    assert.ok(got && got.api_points === (w.points || 0) && got.api_minutes === (w.minutes_worked || 0), `${w.work_area}: eProfiling's own minutes and points are carried across`);
    const mine = approvedAll.reduce((s, c) => s + c.work_areas.filter(e => e.work_area === w.work_area).reduce((t2, e) => t2 + e.minutes_worked, 0), 0);
    assert.strictEqual(got.groups.reduce((s, g) => s + g.minutes, 0), mine, `${w.work_area}: grouped minutes equal the approved cards' minutes`);
  });
  const blob = JSON.stringify(ps);
  assert.ok(!approvedAll.some(c => blob.includes(c.card_id)) && !/@|"user_id"|start_time|end_time|nominated_supervisor|approver/.test(blob), 'no card ids, dates, names, emails or supervisors in the research file');
  assert.strictEqual(ps.approved_cards, approvedAll.length);
  // 4. A draft listing that fails (404 here) is never fatal: same load, no drafts.
  delete routes['status=DRAFT'];
  const resp2 = await new Promise(res => { listener({ type: 'LOAD_ALL_DATA' }, {}, res); });
  assert.ok(resp2.ok && Array.isArray(resp2.data.draftWeeks) && resp2.data.draftWeeks.length === 0, 'a failing draft listing leaves the load working with no draft weeks');

  // 4b. A Previous Work Recognition account end to end: the same cards, every area's points x 1.238 / 1.564. The load detects it, and
  //     the waiting cards are projected at 1.238 (the guard runs before projectPendingPoints).
  const PWR_QUAL = { ...QUAL, benchmark_progress: { ...QUAL.benchmark_progress, work_areas: QUAL.benchmark_progress.work_areas.map(w => ({ ...w, points: (w.points || 0) * 1.238 / 1.564 })) } };
  routes['/qualifications'] = [200, { qualifications: [PWR_QUAL] }];
  const respP = await new Promise(res => { listener({ type: 'LOAD_ALL_DATA' }, {}, res); });
  routes['/qualifications'] = [200, { qualifications: [QUAL] }];
  const gp = respP.data.gapData;
  assert.deepStrictEqual([gp.pointsCheck.status, gp.pointsFactor, gp.pointsModel], ['pwr', 1.238, 'published'], 'PWR detected on load');
  const tot = (p) => p.corePoints + p.electivePoints;
  assert.ok(Math.abs(tot(gp.pendingPoints) / tot(gd.pendingPoints) - 1.238 / 1.564) < 1e-9, 'waiting cards projected at 1.238, not 1.564');

  // 5. v1.3.0 pre-flight inputs. The raw qualification record (~5 MB) never crosses messaging; the catalogue and the
  //    organisations' card rules arrive (any organisation requiring a note applies); CONSTANT is not "measured" on an account
  //    with no CONSTANT on a real area; and eProfiling's date check marks taken weeks, never calling an unchecked week clear.
  assert.ok(!('selected' in resp.data.qualifications) && resp.data.qualifications.details && resp.data.qualifications.details.code === QUAL.qualification_details.code, 'only the slim qualification details are sent');
  assert.ok(JSON.stringify(resp.data).length < 1.5e6, `the load response stays small (${JSON.stringify(resp.data).length} bytes)`);
  assert.strictEqual(resp.data.catalogue, null, 'no catalogue route: null, and the load still works');
  assert.strictEqual(resp.data.orgRules, null, 'no organisations route: null, and the load still works');
  assert.strictEqual(resp.data.constantRate, null, 'the September account has no CONSTANT on a real area: nothing measured');
  routes['/cards/work-areas'] = [200, { work_areas: [{ work_area: 'Area A', core_work_area: true }], activities: { Plan: ['Hazard / risk assessment'] } }];
  routes['U1/organisations'] = [200, { user_organisations: [{ organisation_id: 'e', mandatory_work_area_note: false }, { organisation_id: 'rto', mandatory_work_area_note: true }] }];
  const resp3 = await new Promise(res => { listener({ type: 'LOAD_ALL_DATA' }, {}, res); });
  assert.deepStrictEqual(resp3.data.catalogue, { workAreas: { 'Area A': { core: true } }, activities: { Plan: ['Hazard / risk assessment'] } }, 'catalogue slimmed to areas and activities');
  assert.deepStrictEqual(resp3.data.orgRules, { noteRequired: true, locationRequired: false, nominationRequired: false }, 'the RTO\'s note rule applies');
  const posted = [];
  sb.fetch = async (url, opts) => {
    const body = JSON.parse((opts && opts.body) || '{}'); posted.push([url, opts && opts.method, body]);
    if (body.start_time === '2026-10-05') return { ok: true, status: 200, json: async () => ({ overlapping: true }), text: async () => '' };
    if (body.start_time === '2026-10-12') return { ok: false, status: 500, json: async () => ({}), text: async () => 'boom' };
    return { ok: true, status: 200, json: async () => ({ overlapping: false }), text: async () => '' };
  };
  new Function(...Object.keys(sb), algSrc + '\n' + fs.readFileSync(path.join(__dirname, 'content.js'), 'utf8'))(...Object.values(sb));
  const chk = await new Promise(res => { listener({ type: 'CHECK_WEEKS', userId: 'U1', weeks: [{ start: '2026-10-05', end: '2026-10-11' }, { start: '2026-10-12', end: '2026-10-18' }, { start: '2026-10-19', end: '2026-10-25' }] }, {}, res); });
  assert.deepStrictEqual(chk.data, [{ start: '2026-10-05', overlapping: true }, { start: '2026-10-12', overlapping: null }, { start: '2026-10-19', overlapping: false }], 'taken, unknown (error) and clear weeks');
  assert.ok(posted.every(([u, m, b]) => u.endsWith('/users/U1/cards/validate') && m === 'POST' && b.start_time && b.end_time), 'eProfiling\'s own validate route, start and end dates only');

  // 7. The Review reminder (v1.4.0): on the Review screen, right above the Send button, a calm note that every line must match the
  //    work really done, that the first listed equipment range is ticked for "any of" requirements, and that a card can be edited in
  //    eProfiling until approved. No trademark, no promotion. Review also shows each line's ticked ranges and flags thin crossings.
  const html = fs.readFileSync(path.join(__dirname, '..', 'popup', 'popup.html'), 'utf8');
  const review = html.slice(html.indexOf('<main id="screen-review"'), html.indexOf('</main>', html.indexOf('<main id="screen-review"')));
  const note = review.slice(review.indexOf('id="rev-honest"'), review.indexOf('<div class="actions">'));
  assert.ok(review.includes('id="rev-honest"') && review.indexOf('id="rev-honest"') < review.indexOf('id="btn-submit"'), 'the reminder is on the Review screen, before the Send button');
  assert.ok(/class="callout info" id="rev-honest"/.test(review) && !/<(section|div class="plan)/.test(note), 'it sits directly above the action bar, nothing between');
  assert.ok(/work you actually did/.test(note) && /supervisor/.test(note) && /doesn't know what you did/.test(note), 'it says lines must match the real work, and why');
  assert.ok(/first one listed is ticked/.test(note) && /edit a card in eProfiling until it's approved/.test(note), 'it explains the "any of" equipment choice and how to change it');
  assert.ok(!/exemplar/i.test(note) && !/free|best|easy|guarantee/i.test(note), 'no trademark, no promotional words');
  assert.ok(/\.callout\.info \{/.test(fs.readFileSync(path.join(__dirname, '..', 'popup', 'popup.css'), 'utf8')), 'the calm info style exists');
  assert.ok(popupSrc.includes('Equipment ticked: ') && popupSrc.includes('with under an hour to spare') && popupSrc.includes('const thin = result.plan.filter(p => p.thin)'), 'Review lists each line\'s ranges and flags thin crossings');

  // ---- v1.4.1 (findings/2026-11-05-monthly-cards-report/): the card period, the send-time stop, the Download log, dates ----
  const MONTHLY_400 = '{"message":"Monthly card should start 1st of Month and end on the last day of the month."}';
  // A fresh content script on its own stubbed API. `api(url, opts)` returns [status, body]; setTimeout runs at once.
  const contentWith = (api) => {
    let l; const posts = [];
    const box = {
      chrome: { runtime: { onMessage: { addListener(fn) { l = fn; } }, sendMessage() {} } },
      localStorage: { x_auth: 'a.b.c', getItem(k) { return this[k]; } },
      location: { hostname: 'profiling.exemplarservices.com.au' }, window: {}, document: {}, console: { log() {} }, setTimeout: (f) => f(),
      fetch: async (url, opts) => { if (opts && opts.method === 'POST') posts.push(url); const [status, body] = api(url, opts);
        return { ok: status < 300, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) }; }
    };
    box.Object = Object; box.URL = URL;
    new Function(...Object.keys(box), algSrc + '\n' + fs.readFileSync(path.join(__dirname, 'content.js'), 'utf8'))(...Object.values(box));
    return { send: (m) => new Promise(res => l(m, {}, res)), posts };
  };
  const routed = (extra) => (url) => { const hit = Object.entries({ ...routes, ...extra }).find(([k]) => url.includes(k)); return hit ? hit[1] : [404, {}]; };

  // 8. The load carries the card period. MONTHLY reaches the popup as not supported, with the months; the September account's summary
  //    has no card_duration and is taken as weekly; a summary that cannot be read is weekly too and the load still works. The
  //    organisations' switched-on settings travel as names only.
  const monthlySummary = [200, { card_submission: { missing_week_dates: ['2026-10-12 - 2026-10-18'], card_duration: 'MONTHLY', missing_months: 2, missing_month_values: ['2026-09', '2026-10'], pending_approval_dates: [] }, card_status_counts: [] }];
  let c8 = contentWith(routed({ '/cards/summary': monthlySummary }));
  let r8 = await c8.send({ type: 'LOAD_ALL_DATA' });
  assert.ok(r8.ok, 'monthly load ok');
  assert.deepStrictEqual(r8.data.cardDuration, { value: 'MONTHLY', known: true, supported: false, missingMonths: 2, missingMonthValues: ['2026-09', '2026-10'] }, 'MONTHLY reaches the popup, not supported');
  assert.deepStrictEqual(r8.data.summaryFields, ['card_duration', 'missing_month_values', 'missing_months', 'missing_week_dates', 'pending_approval_dates'], 'the summary\'s field names (names only) for the log');
  assert.deepStrictEqual(r8.data.orgFlags, ['mandatory_work_area_note'], 'organisation settings switched on, by name, no ids');
  r8 = await contentWith(routed({})).send({ type: 'LOAD_ALL_DATA' });
  assert.deepStrictEqual([r8.data.cardDuration.value, r8.data.cardDuration.known, r8.data.cardDuration.supported], ['WEEKLY', false, true], 'no card_duration: weekly, never blocked');
  r8 = await contentWith(routed({ '/cards/summary': [500, 'down'] })).send({ type: 'LOAD_ALL_DATA' });
  assert.ok(r8.ok && r8.data.cardDuration.supported && r8.data.cardDuration.value === 'WEEKLY' && r8.data.summaryFields === null, 'summary down: weekly, and the load still works');
  const flags = load({}).api.orgFlagsOf([{ organisation_id: 'secret-id', organisation_name: 'Secret Pty', status: 'ACTIVE', host_employer: true, supervisor_bulk_approval: false, allowed_card_duration: 'MONTHLY', note: 'Free text here', rto_provided_id: 'ABCDEF', trading_name: 'ACME_CO' }, { mandatory_work_area_note: true }]);
  assert.deepStrictEqual(flags, ['allowed_card_duration=MONTHLY', 'host_employer', 'mandatory_work_area_note'], 'only switched-on names and short setting values; no id, name, status or free text');

  // 9. The send stops on a refusal every card would get. A monthly account: ONE create, the other 43 not sent. The first two refused word
  //    for word: two creates. Server errors, or a card that went in, never stop it; a weekly account sends all 44.
  const cards44 = Array.from({ length: 44 }, (_, i) => ({ start_time: `w${i}` }));
  const sendWith = async (answer, cards = cards44) => { const c = contentWith((url, opts) => (opts && opts.method === 'POST' ? answer(c.posts.length) : [404, {}])); return { r: await c.send({ type: 'SUBMIT_CARDS', userId: 'U1', cards }), n: c.posts.length }; };
  let s9 = await sendWith(() => [400, MONTHLY_400]);
  assert.deepStrictEqual([s9.n, s9.r.results.length, s9.r.stopped], [1, 1, { reason: 'card_duration', message: 'Monthly card should start 1st of Month and end on the last day of the month.', notSent: 43 }], 'monthly: one request, 43 not sent');
  assert.deepStrictEqual([s9.r.results[0].status, s9.r.results[0].ok], [400, false], 'the refusal is reported with its status');
  s9 = await sendWith(() => [400, { message: 'Some rule' }]);
  assert.deepStrictEqual([s9.n, s9.r.stopped && s9.r.stopped.reason, s9.r.stopped && s9.r.stopped.notSent], [2, 'same_refusal', 42], 'two identical first refusals: two requests, 42 not sent');
  s9 = await sendWith((n) => (n === 1 ? [200, { card_id: 'c1' }] : [400, { message: 'Some rule' }]), cards44.slice(0, 5));
  assert.deepStrictEqual([s9.n, !!s9.r.stopped], [5, false], 'a card went in first: per-card failures as before, nothing stopped');
  s9 = await sendWith(() => [500, 'boom'], cards44.slice(0, 5));
  assert.deepStrictEqual([s9.n, !!s9.r.stopped], [5, false], 'server errors never stop the batch');
  s9 = await sendWith((n) => [200, { card_id: 'c' + n }]);
  assert.deepStrictEqual([s9.n, s9.r.results.filter(x => x.ok).length, !!s9.r.stopped], [44, 44, false], 'a weekly account sends all 44, unchanged');
  s9 = await sendWith(() => [401, 'expired'], cards44.slice(0, 5));
  assert.deepStrictEqual([s9.n, s9.r.aborted], [1, true], 'an expired login still aborts as before');

  // 10. The popup: popup.js's own functions on a stub DOM. An account whose card period cannot be worked out (v1.4.1: any non-weekly one;
  //     v1.5.0: an unknown setting with no clear history) gets the calm Connect note (eProfiling's value, "nothing has been sent", the
  //     email, the log link) and "Set up the batch" off; a monthly one gets an info note instead; a weekly one gets nothing. The pre-flight gets the period and
  //     logs the problem texts. A stopped send shows why, with eProfiling's words, and the log groups identical failures.
  const fnSrc = (name) => { const i = popupSrc.indexOf(`function ${name}(`); assert.ok(i >= 0, name); return popupSrc.slice(i, popupSrc.indexOf('\n}\n', i) + 3); };
  const constSrc = (name) => { const i = popupSrc.indexOf(`const ${name}`); assert.ok(i >= 0, name); return popupSrc.slice(i, popupSrc.indexOf(';\n', i) + 2); };
  const stubDom = () => {
    const els = {};
    const mk = (id) => ({ id, style: {}, textContent: '', disabled: false, className: '', children: [], appendChild(c) { this.children.push(c); return c; }, set innerHTML(v) { this.children = []; }, get innerHTML() { return ''; }, classList: { toggle() {} } });
    return { els, document: { getElementById: (id) => els[id] || (els[id] = mk(id)), querySelector: (q) => els[q] || (els[q] = mk(q)),
      createElement: (tag) => { const e = mk(); e.tag = tag; return e; } } };
  };
  const popupScope = (stateObj) => {
    const dom = stubDom();
    const body = algSrc + '\n' + ['SUPPORT_EMAIL', 'diag'].map(constSrc).join('\n') + '\n' + constSrc('periodOk') + '\n' +
      ['logDiag', 'refreshPeriod', 'applyCardDurationGate', 'elWith', 'renderSubmitResult'].map(fnSrc).join('\n') +
      '\nreturn { applyCardDurationGate, renderSubmitResult, logDiag, diag };';
    const api = new Function('document', 'state', 'renderProjections', 'celebrate', body)(dom.document, stateObj, () => { dom.projected = true; }, () => { dom.party = true; });
    return { ...api, dom };
  };
  const A41 = require('../lib/algorithm.js');
  // v1.5.0: MONTHLY is supported now (calendar-month cards): no block, a calm note saying which period and why. The v1.4.1 block stays
  //         for a period Smart Batch cannot work out: an unknown setting with no clear history (here FORTNIGHTLY, no cards).
  let p10 = popupScope({ cardDuration: A41.readCardDuration({ card_submission: { card_duration: 'MONTHLY', missing_months: 2 } }), recentCards: [] });
  p10.applyCardDurationGate();
  assert.ok(p10.dom.els['duration-unsupported'].style.display === 'none' && p10.dom.document.getElementById('btn-configure').disabled === false && !p10.diag.length, 'monthly: no block, the button untouched');
  assert.ok(p10.dom.els['period-note'].style.display === 'block' && /monthly cards only/.test(p10.dom.els['period-note'].textContent) && /first card is sent on its own/.test(p10.dom.els['period-note'].textContent), 'monthly: the period note, with the canary: ' + p10.dom.els['period-note'].textContent);
  p10 = popupScope({ cardDuration: A41.readCardDuration({ card_submission: { card_duration: 'FORTNIGHTLY', missing_months: 2 } }), recentCards: [] });
  p10.applyCardDurationGate();
  const E = p10.dom.els;
  assert.strictEqual(E['duration-unsupported'].style.display, 'block', 'an unknown period: the note shows');
  assert.ok(/does not support yet/.test(E['duration-msg'].textContent) && /card setting: FORTNIGHTLY/.test(E['duration-msg'].textContent) && /Nothing has been sent/.test(E['duration-msg'].textContent), 'the note shows the value and that nothing was sent: ' + E['duration-msg'].textContent);
  assert.ok(E['duration-ask'].textContent.includes('jack@seysolutions.com.au') && /download the log/i.test(E['duration-ask'].textContent) && /your card period can be added/.test(E['duration-ask'].textContent), 'it asks for the log by email');
  assert.strictEqual(p10.dom.document.getElementById('btn-configure').disabled, true, '"Set up the batch" is off');
  assert.strictEqual(E['missing-note'].textContent, 'eProfiling lists 2 months with no card.', 'the weekly "set up a batch" line is replaced');
  assert.ok(p10.diag.some(l => /card_period_unsupported FORTNIGHTLY/.test(l)), 'logged');
  for (const cd of [A41.readCardDuration({ card_submission: { card_duration: 'WEEKLY' } }), A41.readCardDuration({ card_submission: { card_duration: 'ANY' } }), A41.readCardDuration(null), null]) {
    p10 = popupScope({ cardDuration: cd, recentCards: [] });
    p10.applyCardDurationGate();
    assert.ok(p10.dom.els['duration-unsupported'].style.display === 'none' && p10.dom.document.getElementById('btn-configure').disabled === false && !p10.diag.length, 'weekly, any-dates or not given: no note, the button untouched');
  }
  p10 = popupScope({ cardDuration: A41.readCardDuration({ card_submission: { card_duration: 'WEEKLY' } }), recentCards: [] });
  p10.applyCardDurationGate();
  assert.strictEqual(p10.dom.els['period-note'].style.display, 'none', 'a WEEKLY account sees no period note (its screens are as before)');
  const conn = html.slice(html.indexOf('<main id="screen-connect"'), html.indexOf('</main>', html.indexOf('<main id="screen-connect"')));
  const note10 = conn.slice(conn.indexOf('id="duration-unsupported"'), conn.indexOf('id="qual-unsupported"'));
  assert.ok(/<div id="duration-unsupported" class="callout info"/.test(conn) && note10.includes('log-link') && conn.indexOf('id="duration-unsupported"') < conn.indexOf('id="btn-configure"'), 'the calm note sits above "Set up the batch", with the log link');
  assert.ok(popupSrc.includes("checkCards(state.batchResult.cards, { catalogue: state.catalogue, rules: state.orgRules, period: state.cardPeriod, ...(long ? { hourCap: state.hourCap } : {}) })"), 'pre-flight gets the card period (a card breaking it, or an unknown period, blocks Send) and the hour cap for long cards');
  assert.ok(popupSrc.includes("diagProblemLines(state.preflight.problems).forEach(line => logDiag('preflight_problem', line))"), 'pre-flight logs the problem texts');
  assert.ok(/logDiag\('account', diagAccountLine\(\{[\s\S]{0,200}cardDuration: state\.cardDuration, orgFlags: d\.orgFlags, summaryFields: d\.summaryFields/.test(popupSrc), 'the load logs the account line with the new fields');
  ['  refreshPeriod();\n  if (!periodOk()) { showScreen', "hideConfirmDialog();\n  if (!periodOk())", "addEventListener('click', () => {\n    if (!periodOk())"].forEach(t => assert.ok(popupSrc.includes(t), 'guarded: ' + t.slice(0, 30)));
  // a stopped send on the Result screen
  p10 = popupScope({ batchResult: {} });
  p10.renderSubmitResult({ ok: true, results: [{ index: 0, ok: false, status: 400, error: 'API error 400: ' + MONTHLY_400 }], stopped: { reason: 'card_duration', message: 'Monthly card should start 1st of Month and end on the last day of the month.', notSent: 43 } });
  const R = p10.dom.els, txt = (e) => e.children.map(c => c.textContent).join(' | ');
  assert.strictEqual(R['result-title'].textContent, 'Nothing sent.', 'no "Sent." when nothing went in');
  assert.ok(/0 sent, 1 refused, 43 not sent/.test(R['result-summary'].textContent), 'the counts, with "not sent": ' + R['result-summary'].textContent);
  assert.ok(R['result-stop'].style.display === 'block' && /monthly cards/.test(txt(R['result-stop-text'])) && /eProfiling said: "Monthly card should start 1st/.test(txt(R['result-stop-text'])) && txt(R['result-stop-text']).includes('jack@seysolutions.com.au'), 'why, in plain English and eProfiling\'s words');
  assert.ok(R['result-proj-card'].style.display === 'none' && !p10.dom.projected && !p10.dom.party, 'no "once approved" projection and no confetti');
  assert.ok(p10.diag.some(l => /submit 0 sent, 1 failed, 43 not sent \(stopped: card_duration\)/.test(l)) && p10.diag.some(l => /submit_stopped card_duration: Monthly card/.test(l)) && p10.diag.some(l => /card_failed #1 API error 400/.test(l)), 'the log says it stopped and why');
  // the old failure mode (no stop, 44 identical refusals) now fits the log in one line, so the load lines stay in it
  p10 = popupScope({ batchResult: {} });
  p10.logDiag('loaded', 'x');
  p10.renderSubmitResult({ ok: true, results: Array.from({ length: 44 }, (_, i) => ({ index: i, ok: false, status: 400, error: 'API error 400: ' + MONTHLY_400 })) });
  const failedLines = p10.diag.filter(l => / card_failed /.test(l));
  assert.ok(failedLines.length === 1 && /#1, #2, #3, #4, #5 and 39 more API error 400/.test(failedLines[0]) && /loaded x/.test(p10.diag[0]), 'identical failures are one line with the card numbers; the load line survives');
  assert.ok(/const diag = \[\], DIAG_MAX = 200;/.test(popupSrc), 'log holds 200 lines');

  // 11. Dates. "All missing weeks" starts at training_start_date: a week that OVERLAPS the range is offered, so the first week of an
  //     apprenticeship that began mid-week is no longer dropped (week starts before the date). Weeks wholly outside stay out. And
  //     "last Sunday" is right across daylight saving and the new year, in Adelaide and in Santiago (clocks change at midnight).
  const cmw = load({}).api.computeMissingWeeks;
  const sum11 = { card_submission: { missing_week_dates: ['2023-04-24 - 2023-04-30', '2023-05-01 - 2023-05-07', '2023-05-08 - 2023-05-14', '2026-10-26 - 2026-11-01', '2026-11-02 - 2026-11-08'] } };
  assert.deepStrictEqual(cmw(sum11, [], '2023-05-03', '2026-11-01').map(w => w.start), ['2023-05-01', '2023-05-08', '2026-10-26'], 'mid-week start: its week is in, the week before and the week still being worked are out');
  assert.deepStrictEqual(cmw(sum11, [{ start_time: '2023-05-08T00:00:00' }], '2023-05-01', '2023-05-31').map(w => w.start), ['2023-05-01'], 'a week that already has a card stays out');
  const lsSrc = fnSrc('localIso') + fnSrc('lastSundayIso');
  const cases = [['2026-10-05T00:30:00', '2026-10-04'], ['2026-10-05T01:00:00', '2026-10-04'], ['2026-10-04T12:00:00', '2026-09-27'], ['2026-04-06T00:30:00', '2026-04-05'], ['2026-04-05T02:30:00', '2026-03-29'],
    ['2027-01-07T09:00:00', '2027-01-03'], ['2027-01-04T00:10:00', '2027-01-03'], ['2026-09-07T00:30:00', '2026-09-06'], ['2026-09-13T00:15:00', '2026-09-06'], ['2028-03-01T08:00:00', '2028-02-27']];
  const { execFileSync } = require('child_process');
  ['Australia/Adelaide', 'America/Santiago', 'UTC'].forEach(TZ => {
    const got = JSON.parse(execFileSync(process.execPath, ['-e', `${lsSrc}\nconsole.log(JSON.stringify(${JSON.stringify(cases.map(c => c[0]))}.map(n => lastSundayIso(n))))`], { env: { ...process.env, TZ } }).toString());
    assert.deepStrictEqual(got, cases.map(c => c[1]), `last Sunday in ${TZ}`);
  });

  // 12. v1.5.0 period-aware cards. The load sends the account's recent card DATES (and hours, status: nothing else) and eProfiling's
  //     missing months; the scan sends the months in the range; the send's first card is a canary: refused for its dates / period /
  //     hours it is the ONLY request, accepted with changed dates it stops too, accepted as sent the rest follow. Uses the synthetic
  //     monthly fixture (lib/__fixtures__/period-monthly.json).
  const PM = require('../lib/__fixtures__/period-monthly.json');
  const mRoutes = { '/cards/summary': [200, PM.summary], 'status=APPROVED': page(PM.cards.filter(c => c.status === 'APPROVED')), 'status=SUBMITTED': page(PM.cards.filter(c => c.status === 'SUBMITTED')), 'status=DRAFT': page([]) };
  const c12 = contentWith(routed(mRoutes));
  const r12 = await c12.send({ type: 'LOAD_ALL_DATA' });
  assert.ok(r12.ok, 'monthly load ok');
  assert.deepStrictEqual(r12.data.missingMonths.map(m => m.start), ['2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01'], 'eProfiling\'s missing months reach the popup');
  assert.deepStrictEqual(r12.data.recentCards.map(c => c.start), ['2026-04-01', '2026-03-01', '2026-02-01', '2026-01-01'], 'the recent cards, newest first');
  assert.ok(r12.data.recentCards.every(c => Object.keys(c).join() === 'start,end,status,hours'), 'dates, status and hours only: no ids, names or text');
  const det12 = A.detectCardPeriod({ cardDuration: r12.data.cardDuration, recentCards: r12.data.recentCards });
  assert.deepStrictEqual([det12.period, det12.decision, det12.history.counts.month], ['month', 'setting', 4], 'the popup\'s detection from what the load sent: monthly, confirmed by 4 monthly cards');
  const f12 = await c12.send({ type: 'FIND_MISSING_WEEKS', userId: 'U1', startDate: '2026-06-15', endDate: '2026-09-02' });
  assert.deepStrictEqual([f12.ok, f12.months.map(m => m.start)], [true, ['2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01']], 'the scan sends the months overlapping the range');
  // the canary, end to end through SUBMIT_CARDS
  const mCards = A.generateBatch({ gapData: A.extractGapData(QUAL), missingWeeks: A.applyCalendar(A.buildPeriods(det12, { months: r12.data.missingMonths }), null, { hoursPerWeek: 40 }), config: { supervisorId: 's', hoursPerWeek: 40, supportFloor: 'Intermittent' } }).cards;
  assert.strictEqual(mCards.length, 6, 'six monthly cards');
  const HOURS_400 = { message: 'Card hours exceed the maximum allowed for the period.' };
  let s12 = await sendWith(() => [400, HOURS_400], mCards);
  assert.deepStrictEqual([s12.n, s12.r.results.length, s12.r.stopped], [1, 1, { reason: 'canary', message: HOURS_400.message, notSent: 5 }], 'refused for its hours: one request, nothing else sent, nothing retried');
  const stored = (start, end) => [200, { card_id: 'c1', start_time: `${start}T00:00:00`, end_time: `${end}T23:59:59.999999999` }];
  s12 = await sendWith(() => stored('2026-05-01', '2026-05-30'), mCards);
  assert.deepStrictEqual([s12.n, s12.r.stopped && s12.r.stopped.reason, s12.r.stopped && s12.r.stopped.notSent, s12.r.results[0].stored], [1, 'canary_dates', 5, { start: '2026-05-01', end: '2026-05-30' }], 'taken but stored with other dates: stop after one');
  s12 = await sendWith((n) => (n === 1 ? stored('2026-05-01', '2026-05-31') : [200, { card_id: 'c' + n }]), mCards);
  assert.deepStrictEqual([s12.n, s12.r.results.filter(x => x.ok).length, !!s12.r.stopped], [6, 6, false], 'taken as sent: the rest follow');
  s12 = await sendWith((n) => (n === 1 ? [400, { message: 'Nominated supervisor is required' }] : [200, { card_id: 'c' + n }]), mCards);
  assert.deepStrictEqual([s12.n, !!s12.r.stopped], [6, false], 'a refusal for another reason is not a canary stop (the v1.4.1 rules apply)');
  s12 = await sendWith((n) => (n === 3 ? [400, { message: 'Invalid start date' }] : [200, { card_id: 'c' + n }]), mCards);
  assert.deepStrictEqual([s12.n, !!s12.r.stopped, s12.r.results.filter(x => x.ok).length], [6, false, 5], 'only the FIRST card is the canary: a later date refusal fails that card alone');
  // and the progress message marks the first card as the check
  assert.ok(fs.readFileSync(path.join(__dirname, 'content.js'), 'utf8').includes('canary: i === 0'), 'SUBMIT_PROGRESS marks the canary');
  // the Hours grid fits the popup (fixed columns, no sideways scroll; tools/render-popup.js CHECK=1 measures it in Chrome)
  const css12 = fs.readFileSync(path.join(__dirname, '..', 'popup', 'popup.css'), 'utf8');
  assert.ok(/\.hours-grid \{[^}]*table-layout: fixed/.test(css12) && !/\.hours-wrap \{[^}]*overflow-x/.test(css12) && /col\.c-lv \{ width: \d+px/.test(css12), 'the Hours grid has fixed columns and no sideways scroll');
  // the popup says it is checking first, then sending the rest
  assert.ok(popupSrc.includes("'Sending one card first to check eProfiling accepts it...'") && popupSrc.includes("'eProfiling accepted the first card. Sending the rest...'"), 'the popup shows the canary step');

  // 13. v1.6.0 every record of the qualification. The real load path with the anonymised 20/11/2026 payload (Non Simulated + full
  //     UEE30820) and two waiting cards: both records reach the planner (the full record's core gaps only, tagged by record), the
  //     waiting cards are folded into EVERY record's gaps, approved progress is the merge of eProfiling's own numbers, the raw records
  //     stay in the page, and the popup logs one line for the records read.
  const REC = require('../lib/__fixtures__/quals-2026-11-records.json').qualifications;
  const REC_CARDS = require('../lib/__fixtures__/cards-2026-11.json');
  const approved13 = REC_CARDS.filter(c => c.status === 'APPROVED');
  const fresh13 = A.gapDataFromRecords(REC[0], [REC[1]]);
  const w13 = A.generateBatch({ gapData: { ...fresh13, ...A.checkPointsModel(approved13, fresh13) }, missingWeeks: [{ start: '2025-11-24', end: '2025-11-30' }, { start: '2025-12-22', end: '2025-12-28' }], config: { supervisorId: 's', hoursPerWeek: 48, supportFloor: 'Minimal' } })
    .cards.map(c => ({ ...c, card_id: 'w' + c.start_time.slice(0, 10), status: 'SUBMITTED' }));
  // a fresh page (later checks re-route fetch): the full record first in the payload, the primary is still Non Simulated
  // v1.6.1: served with eProfiling's real card-form catalogue of 20/11/2026 (check 5's one-area stub would make every name "not offered")
  const CAT = require('../lib/__fixtures__/catalogue-2026-11.json');
  const rawCat = { work_areas: Object.entries(CAT.workAreas).map(([work_area, v]) => ({ work_area, core_work_area: v.core })), activities: CAT.activities };
  const cat = { workAreas: CAT.workAreas, activities: CAT.activities };
  const routes13 = { ...routes, '/qualifications': [200, { qualifications: [REC[1], REC[0]] }], 'status=APPROVED': page(approved13), 'status=SUBMITTED': page(w13), '/cards/work-areas': [200, rawCat] };
  let listener13;
  const sb13 = { ...sb, chrome: { runtime: { onMessage: { addListener(fn) { listener13 = fn; } } } },
    fetch: async (url) => { const hit = Object.entries(routes13).find(([k]) => url.includes(k));
      const [status, body] = hit ? hit[1] : [404, {}];
      return { ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) }; } };
  new Function(...Object.keys(sb13), algSrc + '\n' + fs.readFileSync(path.join(__dirname, 'content.js'), 'utf8'))(...Object.values(sb13));
  const r13 = await new Promise(res => { listener13({ type: 'LOAD_ALL_DATA' }, {}, res); });
  const g13 = r13.data.gapData;
  assert.deepStrictEqual([r13.data.qualifications.index, r13.data.qualifications.details.code, g13.records.map(r => [r.role, r.code])],
    [1, 'UEE30820 - Non Simulated', [['primary', 'UEE30820 - Non Simulated'], ['companion', 'UEE30820']]], '13: the Non Simulated record is primary, the full record its companion');
  assert.deepStrictEqual(g13.progress, fresh13.progress, '13: approved progress is the merge of eProfiling\'s own numbers, untouched by waiting cards');
  const canon13 = A.canonicalNames(fresh13, cat);
  assert.deepStrictEqual(canon13.demonstrationGaps, fresh13.demonstrationGaps, '13: this account\'s core names are all the card form\'s (v1.6.1 maps nothing core)');
  assert.deepStrictEqual(g13.demonstrationGaps, A.projectPendingOccurrences(w13, fresh13.demonstrationGaps), '13: waiting cards folded into every record\'s gaps');
  const folded = g13.demonstrationGaps.filter((x, i) => x.occurrencesMet > fresh13.demonstrationGaps[i].occurrencesMet);
  assert.ok(folded.length > 5 && folded.every(x => x.record === 'UEE30820'), '13: the waiting cards really move the full record\'s gaps (non-vacuous)');
  assert.ok(!JSON.stringify(r13.data).includes('elements_not_satisfied') && !('companions' in r13.data.qualifications), '13: no raw record crosses messaging');
  assert.strictEqual(g13.pointsCheck.status, 'verified', '13: the guard still runs on the primary record\'s points');
  assert.ok(popupSrc.includes("logDiag('records', diagRecordsLine(state.gapData && state.gapData.records))"), '13: the popup logs the records read');
  // round 2: the full record's electives the user may opt into get the waiting cards folded in too
  assert.deepStrictEqual(g13.optIn.demonstrationGaps, A.projectPendingOccurrences(w13, canon13.optIn.demonstrationGaps), '13: waiting cards folded into the offered electives\' gaps (their names mapped onto the card form first)');

  // 14. Opt-in electives in Plan options (round 2), popup.js's own functions on a small DOM stub: the started electives listed unticked,
  //     "Show all electives" adds the rest, a tick is saved under sb-electives and comes back ticked next time, the scan passes the ticks as
  //     config.electives and logs them, and Review plans from withElectives (planGd) everywhere it plans.
  const mkEl = (tag) => ({ tag, children: [], hidden: false, textContent: '', className: '', value: '', checked: false, type: '', title: '',
    appendChild(c) { this.children.push(c); return c; }, append(...cs) { cs.forEach(c => this.children.push(c)); }, addEventListener(ev, fn) { this['on' + ev] = fn; },
    set innerHTML(v) { this.children = []; }, get childElementCount() { return this.children.length; } });
  const ids14 = {}; ['cfg-electives-box', 'cfg-electives', 'cfg-electives-all'].forEach(id => { ids14[id] = mkEl('div'); });
  const inputs = () => ids14['cfg-electives'].children.filter(l => l.children && l.children[0] && l.children[0].tag === 'input').map(l => l.children[0]);
  const store = {};
  const dom14 = { getElementById: (id) => ids14[id], createElement: mkEl, querySelectorAll: (q) => (q === '#cfg-electives input:checked' ? inputs().filter(i => i.checked) : []) };
  const ls14 = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const run14 = new Function('document', 'localStorage', 'withElectives', 'state', [fnSrc('elWith'), fnSrc('checkedValues') /* one-liner: runs on through ELECTIVES_KEY, savedElectives and initElectives */, 'initElectives(state.gapData);'].join('\n'));
  const st14 = { gapData: g13 };
  run14(dom14, ls14, A.withElectives, st14);
  const offered = g13.optIn.units, started = offered.filter(u => u.started);
  assert.deepStrictEqual([ids14['cfg-electives-box'].hidden, inputs().length, inputs().every(i => !i.checked)], [false, started.length, true], '14: the started electives, all unticked');
  assert.ok(!ids14['cfg-electives-all'].hidden && /Show all electives \(\d+ not started\)/.test(ids14['cfg-electives-all'].textContent), '14: a Show all control: ' + ids14['cfg-electives-all'].textContent);
  ids14['cfg-electives-all'].onclick();
  assert.strictEqual(inputs().length, offered.length, '14: Show all lists every offered elective');
  const pick = inputs().find(i => i.value === 'UEEIC0013'); pick.checked = true; pick.onchange();
  assert.deepStrictEqual(JSON.parse(store['sb-electives']), ['UEEIC0013'], '14: the tick is saved under sb-electives');
  run14(dom14, ls14, A.withElectives, st14);
  assert.deepStrictEqual(inputs().filter(i => i.checked).map(i => i.value), ['UEEIC0013'], '14: and comes back ticked');
  run14(dom14, ls14, A.withElectives, { gapData: A.extractGapData(QUAL) });
  assert.strictEqual(ids14['cfg-electives-box'].hidden, true, '14: a one-record account shows no elective list');
  assert.ok(popupSrc.includes("electives: checkedValues('cfg-electives')") && popupSrc.includes("logDiag('electives', diagElectivesLine(state.gapData, config.electives))"), '14: the scan passes the ticks and logs them');
  assert.strictEqual((popupSrc.match(/gapData: planGd\(\)/g) || []).length, 3, '14: the scan, the self-heal and the re-plan after Hours plan from planGd()');
  assert.ok(/function initReview\(\)[\s\S]{0,200}const gd = planGd\(\);/.test(popupSrc) && /function renderConnectStatus\(\)[\s\S]{0,300}const gd = state\.gapData;/.test(popupSrc), '14: Review uses the chosen electives, Connect stays core-only');

  // 15. v1.6.1 card-form names. The real load path with the FRESH two-record account (every core element open, as the second user of
  //     24/11/2026 had it), eProfiling's real catalogue and a waiting ';' card: canonicalNames runs before the waiting cards are folded in
  //     (the ';' card counts for an "Any" element only), the names summary reaches the popup, which logs it, and a plan from what arrives
  //     passes the pre-flight with no problem. Without the catalogue route the load is exactly v1.6.0's.
  const FR = require('../lib/__fixtures__/quals-2026-11-fresh.json').qualifications;
  const semi15 = { card_id: 'w15', status: 'SUBMITTED', start_time: '2025-11-17T00:00:00', end_time: '2025-11-23T23:59:59.999999999', work_areas: [{ work_area: 'Develop and Connect Control Circuits; Leave/Training',
    minutes_worked: 2400, supervision_level: 'MINIMAL', activities: [{ activity: 'Hazard / risk assessment' }], equipment_ranges: [{ equipment_range: 'Safe isolation / lock out tag out' }] }] };
  const load15 = async (withCat) => {
    const r15 = { ...routes13, '/qualifications': [200, { qualifications: [FR[1], FR[0]] }], 'status=SUBMITTED': page([semi15]) };
    if (!withCat) r15['/cards/work-areas'] = [404, {}];
    let l15;
    const sb15 = { ...sb, chrome: { runtime: { onMessage: { addListener(fn) { l15 = fn; } } } },
      fetch: async (url) => { const hit = Object.entries(r15).find(([k]) => url.includes(k)); const [status, body] = hit ? hit[1] : [404, {}];
        return { ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) }; } };
    new Function(...Object.keys(sb15), algSrc + '\n' + fs.readFileSync(path.join(__dirname, 'content.js'), 'utf8'))(...Object.values(sb15));
    return new Promise(res => { l15({ type: 'LOAD_ALL_DATA' }, {}, res); });
  };
  const fr = A.gapDataFromRecords(FR[0], [FR[1]]);
  const withCat = (await load15(true)).data, noCat = (await load15(false)).data;
  const canon = A.canonicalNames(fr, cat);
  assert.deepStrictEqual(withCat.gapData.names, canon.names, '15: the names summary reaches the popup');
  assert.deepStrictEqual([withCat.gapData.names.anyElements, withCat.gapData.names.areasRecased], [12, 46], '15: 12 Any elements, 46 re-cased areas on the fresh account');
  assert.deepStrictEqual(withCat.gapData.demonstrationGaps, A.projectPendingOccurrences([semi15], canon.demonstrationGaps), '15: the waiting cards are folded into the CANONICAL gaps');
  const anyGap = withCat.gapData.demonstrationGaps.find(x => x.anyArea && x.unit === 'UEECD0020');
  assert.ok(anyGap && anyGap.occurrencesMet === 1 && anyGap.occurrencesApproved === 0, '15: the ";" waiting card counts once for the "Any" element');
  assert.ok(withCat.gapData.demonstrationGaps.filter(x => !x.anyArea).every((x, i) => x.occurrencesMet === (x.occurrencesApproved === undefined ? x.occurrencesMet : x.occurrencesApproved)), '15: and for nothing else');
  const plan15 = A.generateBatch({ gapData: withCat.gapData, missingWeeks: Array.from({ length: 8 }, (_, i) => { const t = Date.UTC(2026, 2, 2) + i * 7 * 864e5; return { start: new Date(t).toISOString().slice(0, 10), end: new Date(t + 6 * 864e5).toISOString().slice(0, 10) }; }), config: { supervisorId: 's', hoursPerWeek: 48, supportFloor: 'Minimal', catalogue: withCat.catalogue } });
  assert.ok(plan15.cards.length === 8 && plan15.cards.every(c => c.work_areas.every(e => e.work_area !== 'Any')), '15: a plan from what arrives never writes "Any"');
  assert.deepStrictEqual(A.checkCards(plan15.cards, { catalogue: withCat.catalogue }), [], '15: and the pre-flight finds nothing');
  assert.ok(!('names' in noCat.gapData) && !noCat.gapData.demonstrationGaps.some(x => x.anyArea), '15: no catalogue: no names mapped');
  assert.deepStrictEqual(noCat.gapData.demonstrationGaps, A.projectPendingOccurrences([semi15], fr.demonstrationGaps), '15: no catalogue: exactly the v1.6.0 gaps');
  assert.ok(popupSrc.includes("logDiag('names', diagNamesLine(state.gapData && state.gapData.names))"), '15: the popup logs the names mapped');
  assert.ok(popupSrc.includes("doesn't offer any work area") && popupSrc.includes('result.notOffered') && popupSrc.includes("d.anyArea && 'any work area counts'"), '15: Review and the unit detail say what can\'t be planned and where "Any" counts');

  console.log('ALL 15 CONTENT CHECKS PASSED');
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
