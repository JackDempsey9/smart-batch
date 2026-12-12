#!/usr/bin/env node
// Render the REAL popup (popup.html/css/js + lib/algorithm.js) in headless Chrome against the anonymised September
// fixture, to look at a screen without loading the extension. No network, nothing written outside <out.png>.
//   [UNIT=UEEEL0039] [HEIGHT=3200] [ONLY=<element id> (hide its siblings except the action bar)] [CHECK=1 (Hours screens: also measure
//   that the grid fits the popup, Leave column included; prints the numbers and exits 1 if anything is clipped)] node tools/render-popup.js <connect|connect-plan|connect-left|connect-detail|connect-left-open|connect-monthly|configure|configure-signoff|review|review-monthly|result-stopped|calc|info|hours|hours-fortnight|hours-monthly|connect-period|configure-period|review-period|sending-canary|result-canary> <out.png> [--no-pending]
// RECORDS=1: the two-record account instead (v1.6.0). The default scenario: 20 weekly cards the planner wrote are "waiting for approval", plus one CONSTANT card and one ";" card,
// 8 further missing weeks, and a draft card on the first of them. (Chrome path: macOS default, or set CHROME.)
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const [screen, out, flag] = process.argv.slice(2);
if (!screen || !out) { console.error('usage: node tools/render-popup.js <connect|connect-plan|connect-left|connect-detail|connect-left-open|connect-monthly|configure|configure-signoff|review|review-monthly|result-stopped|calc|info|hours|hours-fortnight|hours-monthly|connect-period|configure-period|review-period|sending-canary|result-canary> <out.png> [--no-pending]'); process.exit(1); }
const ext = path.join(__dirname, '..', 'extension');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const url = (p) => 'file://' + path.join(ext, p);
// RECORDS=1 (v1.6.0): the anonymised 20/11/2026 account with TWO records (Non Simulated complete, the full UEE30820 9 core units short),
// loaded as content.js loads it (gapDataFromRecords), its 9 missing weeks at 48 h MINIMAL, no waiting cards.
const RECORDS = !!process.env.RECORDS;
const qual = RECORDS ? '(function(Q){return gapDataFromRecords(Q[0],[Q[1]]);})(' + JSON.stringify(require(path.join(ext, 'lib/__fixtures__/quals-2026-11-records.json')).qualifications) + ')'
  : 'extractGapData(' + fs.readFileSync(path.join(ext, 'lib/__fixtures__/quals-2026-09.json'), 'utf8') + ')';
// the approved cards, so the points guard (checkPointsModel) runs as content.js runs it on load
const approved = JSON.stringify(JSON.parse(fs.readFileSync(path.join(ext, RECORDS ? 'lib/__fixtures__/cards-2026-11.json' : 'lib/__fixtures__/cards-2026-09.json'), 'utf8')).filter(c => c.status === 'APPROVED'));
const NOV_WEEKS = JSON.stringify(require(path.join(ext, 'lib/__fixtures__/single-record-scenarios.js')).NOV_WEEKS);

let html = fs.readFileSync(path.join(ext, 'popup/popup.html'), 'utf8')
  .replace('href="popup.css"', `href="${url('popup/popup.css')}"`)
  .replace('src="../lib/calendar-data.js"', `src="${url('lib/calendar-data.js')}"`).replace('src="../lib/algorithm.js"', `src="${url('lib/algorithm.js')}"`).replace('src="popup.js"', `src="${url('popup/popup.js')}"`);
const stub = `<script>window.chrome={runtime:{sendMessage:function(m,cb){if(cb)cb({found:false});},getManifest:function(){return {version:'render'};},onMessage:{addListener:function(){}}},tabs:{create:function(){}}};</script>`;
html = html.replace(`<script src="${url('lib/algorithm.js')}"></script>`, stub + `<script src="${url('lib/algorithm.js')}"></script>`);
const cal = fs.readFileSync(path.join(ext, 'lib/__fixtures__/calendar-sa-2026.json'), 'utf8');
const CONNECT_BASE = "document.getElementById('connect-not-found').style.display='none';document.getElementById('connect-found').style.display='block';document.getElementById('progress-overview').style.display='block';document.getElementById('user-name').textContent='Sample Apprentice';document.getElementById('user-avatar').textContent='S';document.getElementById('user-qual').textContent='Certificate III in Electrotechnology Electrician';document.getElementById('user-employer').textContent='Sample Employer Pty Ltd';document.getElementById('btn-configure').disabled=false;";
const show = {
  connect: "document.getElementById('connect-not-found').style.display='none';document.getElementById('connect-found').style.display='block';document.getElementById('progress-overview').style.display='block';document.getElementById('user-name').textContent='Sample Apprentice';document.getElementById('user-avatar').textContent='S';document.getElementById('user-qual').textContent='Certificate III in Electrotechnology Electrician';document.getElementById('user-employer').textContent='Sample Employer Pty Ltd';document.getElementById('btn-configure').disabled=false;renderProgressOverview();renderConnectStatus();initTabs();",
  'connect-plan': "document.getElementById('connect-not-found').style.display='none';document.getElementById('connect-found').style.display='block';document.getElementById('progress-overview').style.display='block';document.getElementById('user-name').textContent='Sample Apprentice';document.getElementById('user-avatar').textContent='S';document.getElementById('user-qual').textContent='Certificate III in Electrotechnology Electrician';document.getElementById('user-employer').textContent='Sample Employer Pty Ltd';document.getElementById('btn-configure').disabled=false;renderProgressOverview();renderConnectStatus();initTabs();selectTab('plan');",
  'connect-left': "document.getElementById('connect-not-found').style.display='none';document.getElementById('connect-found').style.display='block';document.getElementById('progress-overview').style.display='block';document.getElementById('user-name').textContent='Sample Apprentice';document.getElementById('user-avatar').textContent='S';document.getElementById('user-qual').textContent='Certificate III in Electrotechnology Electrician';document.getElementById('user-employer').textContent='Sample Employer Pty Ltd';document.getElementById('btn-configure').disabled=false;renderProgressOverview();renderConnectStatus();initTabs();selectTab('left');",
  'connect-detail': "document.getElementById('connect-not-found').style.display='none';document.getElementById('connect-found').style.display='block';document.getElementById('progress-overview').style.display='block';document.getElementById('user-name').textContent='Sample Apprentice';document.getElementById('user-avatar').textContent='S';document.getElementById('user-qual').textContent='Certificate III in Electrotechnology Electrician';document.getElementById('user-employer').textContent='Sample Employer Pty Ltd';document.getElementById('btn-configure').disabled=false;renderProgressOverview();renderConnectStatus();initTabs();selectTab('plan');var r=document.querySelectorAll('#connect-status .jrow');var ps=r[r.length-1].querySelectorAll('button.pip');var pick=[].find.call(ps,function(b){return b.classList.contains('closes')})||[].find.call(ps,function(b){return b.classList.contains('moves')})||ps[0];pick.click();",
  'connect-left-open': "document.getElementById('connect-not-found').style.display='none';document.getElementById('connect-found').style.display='block';document.getElementById('progress-overview').style.display='block';document.getElementById('user-name').textContent='Sample Apprentice';document.getElementById('user-avatar').textContent='S';document.getElementById('user-qual').textContent='Certificate III in Electrotechnology Electrician';document.getElementById('user-employer').textContent='Sample Employer Pty Ltd';document.getElementById('btn-configure').disabled=false;renderProgressOverview();renderConnectStatus();initTabs();selectTab('left');var rows=document.querySelectorAll('button.left-row');var want=[].find.call(rows,function(b){return b.textContent.indexOf('" + (process.env.UNIT || '#') + "')===0||b.querySelector('.left-code').textContent==='" + (process.env.UNIT || '#') + "'});(want||rows[2]||rows[0]).click();",
  // v1.4.1 screens, as v1.5.0 shows them: a MONTHLY account on Connect (v1.5.0: the info note, no block), Review when weekly cards reach a
  // monthly account's pre-flight (v1.5.0: each card blocks with the period rule; normally healPlan rebuilds them first), and the Result
  // screen after a send that eProfiling refused as a monthly card (stopped after card 1 of 44).
  'connect-monthly': "document.getElementById('connect-not-found').style.display='none';document.getElementById('connect-found').style.display='block';document.getElementById('progress-overview').style.display='block';document.getElementById('user-name').textContent='Sample Apprentice';document.getElementById('user-avatar').textContent='S';document.getElementById('user-qual').textContent='Certificate III in Electrotechnology Electrician';document.getElementById('user-employer').textContent='Sample Employer Pty Ltd';document.getElementById('btn-configure').disabled=false;state.cardDuration=readCardDuration({card_submission:{card_duration:'MONTHLY',missing_months:3,missing_month_values:['2026-08','2026-09','2026-10']}});renderProgressOverview();renderConnectStatus();initTabs();applyCardDurationGate();",
  'review-monthly': "state.cardDuration=readCardDuration({card_submission:{card_duration:'MONTHLY'}});state.recentCards=[];refreshPeriod();state.batchResult=generateBatch({gapData:gd2,missingWeeks:weeks,config:config});state.preflight={checked:true,weeks:weeks.length,taken:[],unknown:0,problems:checkCards(state.batchResult.cards,{period:state.cardPeriod})};initReview();showScreen('review');",
  'result-stopped': "state.batchResult=generateBatch({gapData:gd2,missingWeeks:weeks,config:config});showScreen('result');renderSubmitResult({ok:true,results:[{index:0,ok:false,status:400,error:'API error 400: {\\\"message\\\":\\\"Monthly card should start 1st of Month and end on the last day of the month.\\\"}'}],stopped:{reason:'card_duration',message:'Monthly card should start 1st of Month and end on the last day of the month.',notSent:43}});",
  // v1.5.0 period-aware cards. Hours: the weekly grid (weekend mode, real SA 2026 days off), a fortnightly account (ANY, fortnight
  // history) and a monthly account (MONTHLY): the monthly grid has one weekday row per month with its days off under it.
  hours: "state.config=Object.assign({},config,{hoursMode:'weekend',dayHours:[8,8,8,8,8,0,0],skipPublicHolidays:true,skipRdos:true,skipShutdowns:true});state.missingWeeks=applyCalendar(wkPlain(7,-12),CALSA,state.config);state.missingWeeks[1].worked[5]=6;state.missingWeeks=applyHours(state.missingWeeks,state.config);initHours();showScreen('hours');",
  'hours-fortnight': "state.cardDuration=readCardDuration({card_submission:{card_duration:'ANY'}});state.recentCards=FN_HISTORY;refreshPeriod();state.config=Object.assign({},config,{hoursMode:'weekend',dayHours:[8,8,8,8,8,0,0],skipPublicHolidays:true,skipRdos:true,skipShutdowns:true});state.missingWeeks=applyCalendar(buildPeriods(state.cardPeriod,{weeks:wkPlain(7,-12)}),CALSA,state.config);initHours();showScreen('hours');",
  'hours-monthly': "state.cardDuration=readCardDuration({card_submission:{card_duration:'MONTHLY'}});state.recentCards=[];refreshPeriod();state.config=Object.assign({},config,{hoursMode:'weekend',dayHours:[8,8,8,8,8,0,0],skipPublicHolidays:true,skipRdos:true,skipShutdowns:true});state.missingWeeks=applyCalendar(buildPeriods(state.cardPeriod,{months:MONTHS}),CALSA,state.config);initHours();showScreen('hours');",
  // the detection note on Connect (a monthly account), the Plan options card-period field on an ANY account, Review on a monthly
  // account (period note, unverified items, calendar-month cards), the send's canary in flight and a canary stop
  'connect-period': CONNECT_BASE + "state.cardDuration=readCardDuration({card_submission:{card_duration:'MONTHLY',missing_months:4,missing_month_values:['2026-07','2026-08','2026-09','2026-10']}});state.missingMonths=MONTHS;state.recentCards=[];refreshPeriod();renderProgressOverview();renderConnectStatus();initTabs();applyCardDurationGate();",
  'configure-period': "state.cardDuration=readCardDuration({card_submission:{card_duration:'ANY'}});state.recentCards=FN_HISTORY;refreshPeriod();initConfigure();showScreen('configure');document.getElementById('plan-options').open=true;",
  'review-period': "state.cardDuration=readCardDuration({card_submission:{card_duration:'MONTHLY'}});state.recentCards=[];refreshPeriod();state.config=Object.assign({},config,{dayHours:[8,8,8,8,8,0,0],skipPublicHolidays:true,skipRdos:true,skipShutdowns:true});var mg=Object.assign({},gd,{demonstrationGaps:projectPendingOccurrences(MSENT,gd.demonstrationGaps),pendingPoints:projectPendingPoints(MSENT,gd)});state.gapData=mg;state.missingWeeks=applyCalendar(buildPeriods(state.cardPeriod,{months:MONTHS}),CALSA,state.config);state.batchResult=generateBatch({gapData:mg,missingWeeks:state.missingWeeks,config:state.config});state.preflight={checked:true,weeks:state.missingWeeks.length,taken:[],unknown:0,problems:checkCards(state.batchResult.cards,{period:state.cardPeriod,hourCap:state.hourCap})};initReview();showScreen('review');",
  'sending-canary': "state.batchResult=generateBatch({gapData:gd2,missingWeeks:weeks,config:config});showScreen('result');document.getElementById('result-submitting').style.display='block';document.getElementById('result-done').style.display='none';document.getElementById('submit-progress-text').textContent='0 / 8';document.getElementById('submit-status-text').textContent='Sending one card first to check eProfiling accepts it...';",
  'result-canary': "state.batchResult=generateBatch({gapData:gd2,missingWeeks:weeks,config:config});showScreen('result');renderSubmitResult({ok:true,results:[{index:0,ok:false,status:400,error:'API error 400: {\\\"message\\\":\\\"Card hours exceed the maximum allowed for the period.\\\"}'}],stopped:{reason:'canary',message:'Card hours exceed the maximum allowed for the period.',notSent:7}});",
  'configure-signoff': "initConfigure();showScreen('configure');var sel=document.getElementById('cfg-supervisor');sel.value='adm-0001';updateSignOffHint();sel.size=sel.options.length+2;sel.style.height='auto';sel.style.padding='6px';",
  configure: "initConfigure();showScreen('configure');document.getElementById('plan-options').open=true;var cb=document.querySelectorAll('#cfg-exclude input');if(cb[1])cb[1].checked=true;var fb=document.querySelectorAll('#cfg-focus input');if(fb[0])fb[0].checked=true;",
  // v1.6.0 round 2 (RECORDS=1): Plan options with the full record's electives (started ones, then "Show all"); ELECTIVES=U1,U2 ticks them
  // for the Review screen (it plans from planGd(), the loaded gapData plus the chosen electives)
  'configure-electives': "initConfigure();showScreen('configure');document.getElementById('plan-options').open=true;document.getElementById('cfg-electives-box').scrollIntoView();",
  'configure-electives-all': "initConfigure();showScreen('configure');document.getElementById('plan-options').open=true;document.getElementById('cfg-electives-all').click();document.getElementById('cfg-electives-box').scrollIntoView();",
  review: "state.batchResult=generateBatch({gapData:planGd(),missingWeeks:weeks,config:config});state.preflight={checked:true,weeks:weeks.length,taken:[],unknown:0,problems:checkCards(state.batchResult.cards,{})};initReview();showScreen('review');",
  calc: "showScreen('calc');", info: "showScreen('info');"
}[screen];
if (!show) { console.error('unknown screen ' + screen); process.exit(1); }
const run = `<script>window.addEventListener('load',function(){setTimeout(function(){try{
  var gd=${qual};gd=Object.assign({},gd,checkPointsModel(${approved},gd));
  var wk=function(n,o){var a=[];for(var i=0;i<n;i++){var s=new Date(Date.UTC(2026,8,14+7*(i+o))),e=new Date(s.getTime()+6*864e5);var f=function(x){return x.toISOString().slice(0,10)};a.push({start:f(s),end:f(e),hours:40,dayHours:[8,8,8,8,8,0,0],offHours:0});}return a;};
  var config=${RECORDS ? "{supervisorId:'sup-0001',hoursPerWeek:48,supportFloor:'Minimal',maxEntries:3,jurisdiction:'sa',electives:" + JSON.stringify((process.env.ELECTIVES || '').split(',').filter(Boolean)) + "}" : "{supervisorId:'sup-0001',hoursPerWeek:40,supportFloor:'Intermittent',jurisdiction:'nsw'}"};
  var CALSA=${cal};
  var wkPlain=function(n,o){return wk(n,o).map(function(w){return {start:w.start,end:w.end};});};
  var MONTHS=missingMonthsFrom(['2026-07','2026-08','2026-09','2026-10'],{});
  var MSENT=generateBatch({gapData:gd,missingWeeks:applyCalendar(missingMonthsFrom(['2026-03','2026-04','2026-05','2026-06'],{}).map(function(m){return Object.assign({},m,{kind:'month'});}),null,Object.assign({},config,{dayHours:[8,8,8,8,8,0,0]})),config:config}).cards.map(function(c){c.status='SUBMITTED';return c;});
  var FN_HISTORY=[0,1,2,3].map(function(i){var s=new Date(Date.UTC(2026,5,8+14*i));return {start:s.toISOString().slice(0,10),end:new Date(s.getTime()+13*864e5).toISOString().slice(0,10),status:'APPROVED',hours:80};});
  var gd2=gd, weeks=${RECORDS ? NOV_WEEKS : `wk(8,${flag === '--no-pending' ? 0 : 20})`};
  if (${flag !== '--no-pending' && !RECORDS}) {
    var sent=generateBatch({gapData:gd,missingWeeks:wk(20,0),config:config}).cards.map(function(c){c.status='SUBMITTED';return c;});
    var act=[{activity:'Hazard / risk assessment'},{activity:'Select wiring / equipment'}];
    sent.push({status:'SUBMITTED',work_areas:[{work_area:'Install LV Appliances and Accessories',minutes_worked:2400,supervision_level:'CONSTANT',activities:act}]});
    sent.push({status:'SUBMITTED',work_areas:[{work_area:'A; B',minutes_worked:600,supervision_level:'MINIMAL',activities:act}]});
    gd2=Object.assign({},gd,{demonstrationGaps:projectPendingOccurrences(sent,gd.demonstrationGaps),pendingPoints:projectPendingPoints(sent,gd)});
  }
  state.gapData=gd2;state.hasRichData=true;state.missingWeeks=weeks;state.config=config;state.supervisors={'sup-0001':'Test Supervisor','sup-0002':'Second Supervisor'};state.adminAccounts={'adm-0001':'Sample Contracting'};
  ${RECORDS ? "state.draftWeeks=[];state.cardStatusCounts=[];var cs=document.getElementById('cfg-support');if(cs)cs.value='Minimal';var ch=document.getElementById('cfg-hours');if(ch)ch.value='48';" : "state.draftWeeks=[{start:weeks[0].start,end:weeks[0].end}];state.cardStatusCounts=[{status:'DRAFT',count:1}];"}
  ${show}
  ${process.env.CHECK ? "var g=document.getElementById('hours-grid'),card=g.closest('.card'),cs=getComputedStyle(card),inner=card.getBoundingClientRect().right-parseFloat(cs.paddingRight)-parseFloat(cs.borderRightWidth);var cells=[].slice.call(g.querySelectorAll('th,td,input'));var worst=Math.max.apply(null,cells.map(function(e){return e.getBoundingClientRect().right;}));var clipped=cells.filter(function(e){return e.scrollWidth>e.clientWidth+1&&e.tagName!=='INPUT';}).map(function(e){return e.textContent;});var lv=[].slice.call(g.querySelectorAll('th:last-child,td.leave')).map(function(e){return e.getBoundingClientRect().right;});document.title='CHECK '+JSON.stringify({rows:g.querySelectorAll('tr').length,cardInnerRight:Math.round(inner*10)/10,gridRight:Math.round(g.getBoundingClientRect().right*10)/10,worstRight:Math.round(worst*10)/10,leaveRight:Math.round(Math.max.apply(null,lv)*10)/10,bodyWidth:document.body.getBoundingClientRect().width,wrapScrolls:g.parentNode.scrollWidth>g.parentNode.clientWidth,clippedText:clipped});" : ''}
  ${process.env.ONLY ? "var keep=document.getElementById('" + process.env.ONLY + "');[].forEach.call(keep.parentNode.children,function(c){if(c!==keep&&!c.classList.contains('actions'))c.style.display='none';});" : ''}
}catch(e){var pre=document.createElement('pre');pre.style.color='red';pre.textContent=e.stack;document.body.prepend(pre);}},300);});</script>`;
html = html.replace('</body>', run + '</body>');
const tmp = path.join(os.tmpdir(), `render-popup-${process.pid}.html`);
fs.writeFileSync(tmp, html);
const t0 = Date.now();
// Chrome 156 (Nov 2026) can exit non-zero ("Teardown watchdog expired") AFTER writing the screenshot: a fresh file is success.
const fresh = () => { try { return fs.statSync(path.resolve(out)).mtimeMs >= t0 - 1000; } catch (e) { return false; } };
try {
  try { execFileSync(CHROME,['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', `--screenshot=${path.resolve(out)}`,
    `--window-size=420,${process.env.HEIGHT || (/^(calc|info|connect-detail|connect-left-open|configure|configure-signoff|configure-electives|configure-electives-all)$/.test(screen) ? 2600 : 1500)}`, '--virtual-time-budget=5000', 'file://' + tmp], { stdio: 'ignore' }); } catch (e) { if (!fresh()) throw e; }
  console.log('wrote ' + out);
  if (process.env.CHECK) {
    // spawnSync: Chrome 156 may exit non-zero after printing the DOM (as with the screenshot above)
    const dom = String(require('child_process').spawnSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--window-size=420,1500', '--virtual-time-budget=5000', '--dump-dom', 'file://' + tmp], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }).stdout || '');
    const m = /<title>CHECK (.*?)<\/title>/.exec(dom);
    if (!m) { console.error('CHECK: no measurement in the page'); process.exitCode = 1; }
    else {
      const c = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
      const fits = c.worstRight <= c.cardInnerRight + 0.5 && c.leaveRight <= c.cardInnerRight + 0.5 && !c.wrapScrolls && !c.clippedText.length;
      console.log(`CHECK ${fits ? 'FITS' : 'CLIPPED'} ${JSON.stringify(c)}`);
      if (!fits) process.exitCode = 1;
    }
  }
} finally { fs.unlinkSync(tmp); }
