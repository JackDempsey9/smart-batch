#!/usr/bin/env python3
"""
Smart Batch store-asset generator (Daylight / v1.4.0).

Every screenshot is the REAL popup: popup.html, popup.css, popup.js and lib/algorithm.js, run in the
headless Chrome already on the Mac. Only the outside world is stubbed (chrome.runtime, the eProfiling
tab), answered from the ANONYMISED test fixtures in extension/lib/__fixtures__/
(no names, no user or supervisor ids). The driver then clicks through the wizard the way a user would,
so the Review cards, the Hours grid and the Result numbers are what the shipping planner produces.
Invented display names only: apprentice "Jordan Blake", employer "Site Services Pty Ltd", supervisors
"David Rowe" / "Priya Nair", admin account "Site Services Admin".

Each screen is shown at the real popup size (400 x 600), scaled 1.2x inside a light marketing frame.

Usage:  python3 gen.py [name ...]      # no args = build everything
        python3 gen.py full            # also shoot each screen at full length into ../_gen/full/ (layout check)
Outputs land in ../Web-App-Media/.  Intermediates (screens/, frames/, full/) are git-ignored.
"""
import json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, "..", "Web-App-Media"))
EXT = os.path.abspath(os.path.join(HERE, "..", "..", "extension"))
FIX = os.path.join(EXT, "lib", "__fixtures__")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

FONT_FROM_FRAME = "../../../extension/fonts"             # from _gen/frames/
BRAND = "#1e5488"
POPUP_W, POPUP_H, SCALE = 400, 600, 1.2                  # Chrome caps a popup at 600 px tall

# ---------------------------------------------------------------------------
# 1. The real popup, driven through the wizard against the anonymised fixtures
# ---------------------------------------------------------------------------

# The missing weeks after the fixture's last card (31 Aug 2026) up to the week before 29/10/2026.
# SA's 2026 calendar (fixture) has RDOs on 7 Sep, 28 Sep and 19 Oct, and Labour Day + RDOs in the week of 5 Oct.
WEEKS = [("2026-09-07", "2026-09-13"), ("2026-09-14", "2026-09-20"), ("2026-09-21", "2026-09-27"),
         ("2026-09-28", "2026-10-04"), ("2026-10-05", "2026-10-11"), ("2026-10-12", "2026-10-18"),
         ("2026-10-19", "2026-10-25")]
SUPERVISORS = {"sup-0001": "David Rowe", "sup-0002": "Priya Nair"}
ADMINS = {"adm-0001": "Site Services Admin"}

STUB = r'''<script src="_data.js"></script>
<script>
try { localStorage.clear(); } catch (e) {}
(function () {
  var F = window.FIX, listeners = [];
  var WEEKS = %(weeks)s, SUP = %(sup)s, ADM = %(adm)s;
  var user = { id: 'anon-user-0000', first_name: 'Jordan', last_name: 'Blake', training_start_date: '2023-02-06',
    organisation_ids: [], _resolvedEmployer: 'Site Services Pty Ltd', _resolvedState: 'sa' };
  // What content.js LOAD_ALL_DATA does, on the fixture: guard, then waiting cards folded in (standing rule).
  function loadAll() {
    var approved = F.cards.filter(function (c) { return c.status === 'APPROVED'; });
    var submitted = F.cards.filter(function (c) { return c.status === 'SUBMITTED'; });
    var gd = extractGapData(F.qual);
    gd = Object.assign({}, gd, checkPointsModel(approved, gd));
    gd = Object.assign({}, gd, { demonstrationGaps: projectPendingOccurrences(submitted, gd.demonstrationGaps), pendingPoints: projectPendingPoints(submitted, gd) });
    return { ok: true, data: { user: user, qualifications: { index: 0, all: [], details: F.qual.qualification_details },
      catalogue: null, orgRules: { noteRequired: false, locationRequired: false, nominationRequired: false }, constantRate: null,
      gapData: gd, pointsSample: null, hasRichData: !!(gd && gd.progress), supervisors: SUP, adminAccounts: ADM,
      missingWeeks: WEEKS, pendingWeeks: [], draftWeeks: [], cardStatusCounts: [], missingWeeksCount: WEEKS.length,
      totalApproved: approved.length, totalSubmitted: submitted.length } };
  }
  function answer(m) {
    var p = (m && m.payload) || m || {};
    switch (p.type) {
      case 'FIND_EXEMPLAR_TAB': return { found: true };
      case 'LOAD_ALL_DATA': return loadAll();
      case 'FIND_MISSING_WEEKS': return { ok: true, data: WEEKS };
      case 'CHECK_WEEKS': return { ok: true, data: p.weeks.map(function (w) { return { start: w.start, overlapping: false }; }) };
      case 'SUBMIT_CARDS': return { ok: true, results: p.cards.map(function (c, i) { return { index: i, ok: true, id: 'card-' + i }; }) };
      default: return { ok: false, error: 'not stubbed' };
    }
  }
  window.chrome = {
    runtime: {
      sendMessage: function (m, cb) { var r = answer(m); setTimeout(function () { if (cb) cb(r); }, 30); return Promise.resolve(); },
      getManifest: function () { return { version: '%(version)s' }; },
      onMessage: { addListener: function (f) { listeners.push(f); }, removeListener: function () {} }
    },
    tabs: { create: function () {} }
  };
})();
</script>'''

DRIVER = r'''<script>
(function () {
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var $ = function (id) { return document.getElementById(id); };
  async function until(f) { for (var i = 0; i < 200; i++) { if (f()) return; await wait(50); } throw new Error('timed out'); }
  async function connect() { await until(function () { return $('connect-found').style.display === 'block'; }); }
  async function configure() { await connect(); $('btn-configure').click(); await wait(100); }
  async function hours() {
    await configure();
    var m = $('cfg-hours-mode'); m.value = 'weekend'; m.dispatchEvent(new Event('change'));
    $('btn-scan').click();
    await until(function () { return $('screen-hours').classList.contains('active'); });
    // a couple of Saturdays worked, typed the way a user would
    var rows = $('hours-grid').querySelectorAll('tr');
    [[2, 5, '6'], [6, 5, '4']].forEach(function (x) { var inp = rows[x[0]] && rows[x[0]].querySelectorAll('input')[x[1]]; if (inp) { inp.value = x[2]; inp.dispatchEvent(new Event('input')); } });
  }
  async function review() { await hours(); $('btn-hours-continue').click(); await until(function () { return $('screen-review').classList.contains('active'); }); }
  async function result() {
    await review(); $('btn-submit').click(); await wait(50); $('btn-confirm-submit').click();
    await until(function () { return $('result-done').style.display === 'block'; });
    await wait(4200); // let the confetti finish and remove itself: a still shot never shows it
  }
  // Bring an element up under the sticky header. Done by pulling the screen up (a negative margin) rather than scrolling:
  // a scrolled document inside the scaled iframe let a sliver of content paint above the header in headless Chrome.
  // The view is the same one a user gets by scrolling to that point.
  function scrollToEl(el, pad) {
    var top = document.querySelector('.top').getBoundingClientRect().height;
    var scr = document.querySelector('.screen.active');
    var shift = Math.max(0, Math.round(el.getBoundingClientRect().top - top - (pad || 10)));
    scr.style.marginTop = (-shift) + 'px';
  }
  var SCREENS = {
    connect: async function () { await connect(); selectTab('plan'); },
    configure: async function () {
      await configure();
      var sel = $('cfg-supervisor'); sel.value = 'adm-0001'; updateSignOffHint();
      sel.size = sel.options.length + sel.querySelectorAll('optgroup').length; sel.style.height = 'auto'; sel.style.padding = '6px'; sel.style.backgroundImage = 'none';
      scrollToEl(document.querySelectorAll('#screen-configure .card')[1], 8);
    },
    hours: async function () { await hours(); },
    review: async function () { await review(); scrollToEl(%(review_anchor)s, 8); },
    review_check: async function () { await review(); var a = document.querySelector('#screen-review .actions'); scrollToEl($('rev-honest'), window.innerHeight - a.getBoundingClientRect().height - document.querySelector('.top').getBoundingClientRect().height - $('rev-honest').getBoundingClientRect().height - 6); }, // the reminder sits just above the Send bar
    result: async function () { await result(); },
    info: async function () { await connect(); showScreen('info'); },
    calc: async function () { await connect(); showScreen('calc'); await wait(50); scrollToEl(document.querySelectorAll('#screen-calc .card')[2], 8); }
  };
  window.addEventListener('load', function () {
    setTimeout(function () {
      SCREENS['%(screen)s']().then(function () { document.body.setAttribute('data-ready', '1'); }, function (e) {
        var pre = document.createElement('pre'); pre.style.color = 'red'; pre.textContent = String(e && e.stack || e); document.body.prepend(pre);
      });
    }, 50);
  });
})();
</script>'''

# Review, cards: open at the second card (in this scenario a three-line card that crosses points marks with the spare
# hour and lists its ticked equipment). Review, check: the bottom of the screen, the reminder above Send.
REVIEW_ANCHOR = "document.querySelectorAll('#rev-unit-list .plan-card')[1]"

SCREEN_NAMES = ["connect", "configure", "hours", "review", "review_check", "result", "info", "calc"]

def write_data():
    data = {
        "qual": json.load(open(os.path.join(FIX, "quals-2026-09.json"))),
        "cards": json.load(open(os.path.join(FIX, "cards-2026-09.json"))),
    }
    with open(os.path.join(HERE, "screens", "_data.js"), "w") as f:
        f.write("window.FIX = " + json.dumps(data, separators=(",", ":")) + ";\n")

def write_screen(name):
    version = json.load(open(os.path.join(EXT, "manifest.json")))["version"]
    html = open(os.path.join(EXT, "popup", "popup.html")).read()
    rel = "../../../extension/"
    html = html.replace('href="popup.css"', f'href="{rel}popup/popup.css"')
    # a still shot: skip the screen's entrance animation (the end state is unchanged; headless virtual time
    # does not always advance a CSS animation inside the frame's iframe, which left the screen half faded)
    html = html.replace("</head>", "<style>*,*::before,*::after{animation:none!important;transition:none!important}</style>\n</head>")
    stub = STUB % dict(weeks=json.dumps([{"start": s, "end": e} for s, e in WEEKS]), sup=json.dumps(SUPERVISORS),
                       adm=json.dumps(ADMINS), version=version)
    html = html.replace('<script src="../lib/algorithm.js"></script>', stub + f'\n<script src="{rel}lib/algorithm.js"></script>')
    html = html.replace('<script src="popup.js"></script>', f'<script src="{rel}popup/popup.js"></script>')
    html = html.replace('<script src="../lib/calendar-data.js"></script>', f'<script src="{rel}lib/calendar-data.js"></script>')   # v1.7.0: the bundled calendar
    html = html.replace("</body>", DRIVER % dict(screen=name, review_anchor=REVIEW_ANCHOR) + "\n</body>")
    assert rel + "popup/popup.js" in html and rel + "lib/calendar-data.js" in html and "_data.js" in html, "popup.html changed shape: update gen.py"
    with open(os.path.join(HERE, "screens", f"{name}.html"), "w") as f:
        f.write(html)

def build_screens():
    os.makedirs(os.path.join(HERE, "screens"), exist_ok=True)
    write_data()
    for name in SCREEN_NAMES:
        write_screen(name)

# ---------------------------------------------------------------------------
# 2. Marketing frame (light Daylight) wrapping a screen render in an iframe
# ---------------------------------------------------------------------------

FRAME_CSS = f'''
@font-face{{font-family:'DM Sans';font-weight:400 700;font-display:swap;src:url('{FONT_FROM_FRAME}/dm-sans-latin.woff2') format('woff2');}}
@font-face{{font-family:'JetBrains Mono';font-weight:500;font-display:swap;src:url('{FONT_FROM_FRAME}/jetbrains-mono-latin.woff2') format('woff2');}}
*{{margin:0;padding:0;box-sizing:border-box;}}
body{{font-family:'DM Sans',system-ui,sans-serif;-webkit-font-smoothing:antialiased;}}
.stage{{position:relative;overflow:hidden;background:#f4f6f8;}}
/* faint blueprint grid + brand-tint glow: technical, no bolt */
.stage::before{{content:'';position:absolute;inset:0;
  background-image:linear-gradient(#1e548808 1px,transparent 1px),linear-gradient(90deg,#1e548808 1px,transparent 1px);
  background-size:44px 44px;}}
.stage::after{{content:'';position:absolute;inset:0;
  background:radial-gradient(120% 90% at 82% 20%,#1e548814,transparent 55%),radial-gradient(90% 80% at 6% 92%,#16875f0f,transparent 55%);}}
.inner{{position:relative;z-index:2;height:100%;display:flex;align-items:center;}}
.copy{{flex:1;padding:0 56px 0 64px;}}
.eyebrow{{font-size:13px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:#93a0ad;margin-bottom:18px;}}
.eyebrow b{{color:{BRAND};}}
h2{{font-size:50px;line-height:1.05;font-weight:700;letter-spacing:-0.025em;color:#17202b;text-wrap:balance;}}
h2 .accent{{color:{BRAND};}}
.sub{{font-size:19px;line-height:1.5;color:#63707f;margin-top:20px;max-width:32ch;}}
.ticks{{display:flex;flex-wrap:wrap;gap:12px 18px;margin-top:26px;max-width:620px;}}
.tick{{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;color:#17202b;}}
.tick svg{{flex:none;}}
.device{{flex:none;padding-right:64px;}}
.device .shell{{width:{int(POPUP_W*SCALE)}px;height:{int(POPUP_H*SCALE)}px;border-radius:16px;overflow:hidden;background:#fff;
  box-shadow:0 2px 6px rgba(20,32,48,.06),0 24px 60px -12px rgba(20,32,48,.22);}}
.device iframe{{width:{POPUP_W}px;height:{POPUP_H}px;border:0;display:block;background:#f4f6f8;
  transform:scale({SCALE});transform-origin:0 0;}}
'''

def check_svg(size=17):
    return (f'<svg width="{size}" height="{size}" viewBox="0 0 17 17" fill="none">'
            f'<circle cx="8.5" cy="8.5" r="8.5" fill="#16875f"/>'
            f'<path d="M4.6 8.8l2.4 2.4L12 6.2" stroke="#fff" stroke-width="1.6" '
            f'stroke-linecap="round" stroke-linejoin="round"/></svg>')

def write_frame(name, screen, eyebrow, headline_html, sub, ticks, w=1280, h=800):
    tick_html = "".join(f'<div class="tick">{check_svg()}<span>{t}</span></div>' for t in ticks)
    html = f'''<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<style>{FRAME_CSS}
.stage{{width:{w}px;height:{h}px;}}</style></head><body>
<div class="stage"><div class="inner">
  <div class="copy">
    <div class="eyebrow">{eyebrow}</div>
    <h2>{headline_html}</h2>
    <p class="sub">{sub}</p>
    <div class="ticks">{tick_html}</div>
  </div>
  <div class="device"><div class="shell">
    <iframe src="../screens/{screen}.html" scrolling="no"></iframe>
  </div></div>
</div></div>
</body></html>'''
    os.makedirs(os.path.join(HERE, "frames"), exist_ok=True)
    path = os.path.join(HERE, "frames", f"{name}.html")
    with open(path, "w") as f:
        f.write(html)
    return path

# ---------------------------------------------------------------------------
# 3. Screenshot driver (headless Chrome already on the Mac)
# ---------------------------------------------------------------------------

def shoot(html_path, out_png, w, h, transparent=False, budget=9000):
    args = [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
            "--allow-file-access-from-files",
            f"--screenshot={out_png}", f"--window-size={w},{h}",
            f"--virtual-time-budget={budget}", "--force-device-scale-factor=1"]
    if transparent:
        args.append("--default-background-color=00000000")
    args.append("file://" + html_path)
    import time
    t0 = time.time()
    r = subprocess.run(args, capture_output=True)
    # Chrome 156 exits non-zero (2) after writing the screenshot; accept that only if the file is fresh.
    if r.returncode != 0 and not (os.path.exists(out_png) and os.path.getmtime(out_png) >= t0 - 1):
        raise subprocess.CalledProcessError(r.returncode, args, r.stdout, r.stderr)
    print("  ->", os.path.relpath(out_png, os.path.dirname(OUT)), f"({w}x{h})")

# ---------------------------------------------------------------------------
# Build definitions. Frame copy: plain statements of what the screen does. No price, rank or
# status words (Red Nickel): never "free", "new", "best", "#1", "top", "premium", "recommended".
# ---------------------------------------------------------------------------

FRAMES = {
    "screenshot_connect_1280x800": dict(
        screen="connect", eyebrow="Step 1 &middot; <b>Connect</b>",
        headline_html='Your whole profile,<br><span class="accent">read from eProfiling.</span>',
        sub="Approved cards and cards still waiting for sign-off, unit by unit: where you are now and where the missing weeks can take you.",
        ticks=["Approved and waiting cards", "One box per core unit", "Account data never stored"]),
    "screenshot_configure_1280x800": dict(
        screen="configure", eyebrow="Step 2 &middot; <b>Set up</b>",
        headline_html='Pick who signs off.<br><span class="accent">Supervisor or admin account.</span>',
        sub="eProfiling's own sign-off list, with your normal week, your state's days off and up to three work lines a card.",
        ticks=["Supervisors and admin accounts", "Public holidays and RDOs", "All missing weeks"]),
    "screenshot_hours_1280x800": dict(
        screen="hours", eyebrow="Step 3 &middot; <b>Hours</b>",
        headline_html='Your week, day by day.<br><span class="accent">Days off already taken out.</span>',
        sub="Public holidays, RDOs and shutdowns come off the week. Type the hours you worked; the rest goes on the card as Leave/Training.",
        ticks=["Seven-day week", "Weekend hours", "Your state's calendar"]),
    "screenshot_review_1280x800": dict(
        screen="review", eyebrow="Step 4 &middot; <b>Review</b>",
        headline_html='One card,<br><span class="accent">several units forward.</span>',
        sub="Line 1 finishes the closest unit, the rest of the week moves the next ones. Each line says what it does and which equipment it ticks.",
        ticks=["Up to three lines a card", "A spare hour on points lines", "Days off as Leave/Training"]),
    "screenshot_review_check_1280x800": dict(
        screen="review_check", eyebrow="Step 4 &middot; <b>Review</b>",
        headline_html='Your record, your work.<br><span class="accent">Check every line first.</span>',
        sub="Smart Batch picks areas and hours that finish units, but it doesn't know what you did. Make sure each line matches your week before you send.",
        ticks=["Checked with eProfiling", "Editable until approved", "Nothing sends until you say"]),
    "screenshot_result_1280x800": dict(
        screen="result", eyebrow="Step 5 &middot; <b>Done</b>",
        headline_html='Sent for sign-off,<br><span class="accent">in one go.</span>',
        sub="Your supervisor still approves every card. The points shown count once they do.",
        ticks=["Sent together", "Supervisor approves", "Points once approved"]),
    "screenshot_calc_1280x800": dict(
        screen="calc", eyebrow="How it's calculated",
        headline_html='No black box.<br><span class="accent">Every rule on one page.</span>',
        sub="eProfiling's published points formula, checked against your own approved cards each time it loads.",
        ticks=["Published formula", "Checked on your cards", "Plain English"]),
}

def build_frames(only=None):
    for name, cfg in FRAMES.items():
        if only and name not in only:
            continue
        path = write_frame(name, **cfg)
        shoot(path, os.path.join(OUT, name + ".png"), 1280, 800)

def build_full():
    """Each screen at full length (no frame), for checking the layout and choosing the scroll position."""
    d = os.path.join(HERE, "full"); os.makedirs(d, exist_ok=True)
    for name in SCREEN_NAMES:
        shoot(os.path.join(HERE, "screens", f"{name}.html"), os.path.join(d, f"{name}.png"), POPUP_W, 2600)

# --- Marquee 1400x560: brand left, one Review card (the shipping planner's real output) right ---
def mini_card(week, total, lines):
    rows = "".join(f'<div class="ln"><div class="a"><span class="h mono">{h}</span>{area}</div><div class="w">{why}</div></div>'
                   for h, area, why in lines)
    return f'<div class="mini"><div class="mh"><span class="mono">{week}</span><span class="mono">{total}</span></div>{rows}</div>'

def build_marquee():
    html = f'''<!DOCTYPE html><html><head><meta charset="UTF-8"><style>{FRAME_CSS}
.stage{{width:1400px;height:560px;}}
.wrap{{position:relative;z-index:2;height:100%;display:flex;align-items:center;padding:0 80px;gap:64px;}}
.brand{{flex:1;}}
.logo{{width:76px;height:76px;border-radius:20px;background:{BRAND};display:grid;place-items:center;box-shadow:0 12px 30px -8px rgba(30,84,136,.5);}}
.word{{font-size:60px;font-weight:700;letter-spacing:-0.03em;color:#17202b;margin-top:26px;}}
.tag{{font-size:23px;color:#63707f;margin-top:14px;max-width:26ch;line-height:1.4;}}
.mono{{font-family:'JetBrains Mono',monospace;}}
.mini{{flex:none;width:560px;background:#fff;border:1px solid #e7eaee;border-radius:16px;padding:22px 26px 10px;
  box-shadow:0 2px 6px rgba(20,32,48,.06),0 24px 60px -12px rgba(20,32,48,.20);}}
.mh{{display:flex;gap:14px;font-size:14px;font-weight:600;color:#63707f;padding-bottom:12px;border-bottom:1px solid #eef1f4;}}
.ln{{padding:13px 0;border-bottom:1px solid #eef1f4;}}
.ln:last-child{{border-bottom:0;}}
.ln .a{{font-size:16px;font-weight:600;color:#17202b;}}
.ln .h{{display:inline-block;min-width:64px;color:{BRAND};}}
.ln .w{{font-size:14px;color:#63707f;margin:3px 0 0 64px;}}
</style></head><body>
<div class="stage"><div class="wrap">
  <div class="brand">
    <div class="logo"><svg width="40" height="40" viewBox="0 0 15 15" fill="none"><path d="M2.5 8l3.2 3.2L12.5 4" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
    <div class="word">Smart Batch</div>
    <div class="tag">Fills your missing eProfiling cards from your real progress.</div>
  </div>
  {mini_card(*MARQUEE_CARD)}
</div></div></body></html>'''
    os.makedirs(os.path.join(HERE, "frames"), exist_ok=True)
    path = os.path.join(HERE, "frames", "marquee.html")
    open(path, "w").write(html)
    shoot(path, os.path.join(OUT, "marquee_1400x560.png"), 1400, 560, budget=3500)

# One card from the Review screen of this same scenario, copied from the render (week of 14 Sep 2026, 46 h).
MARQUEE_CARD = ("WK 14 SEP", "46h", [
    ("7.67h", "Maintain / Repair LV Circuits and Equipment", "Final sign-off for UEEEL0008"),
    ("20.33h", "Develop and Connect Control Circuits", "Tips UEEEL0005 past the points mark"),
    ("18h", "Select / Arrange LV Wiring and Equipment", "Tips UEEEL0018 past the points mark"),
])

# --- Small promo 440x280 ---
def build_promo():
    html = f'''<!DOCTYPE html><html><head><meta charset="UTF-8"><style>{FRAME_CSS}
.stage{{width:440px;height:280px;}}
.wrap{{position:relative;z-index:2;height:100%;display:flex;flex-direction:column;justify-content:center;padding:0 34px;}}
.logo{{width:52px;height:52px;border-radius:14px;background:{BRAND};display:grid;place-items:center;box-shadow:0 8px 20px -6px rgba(30,84,136,.5);}}
.word{{font-size:30px;font-weight:700;letter-spacing:-0.02em;color:#17202b;margin-top:16px;}}
.tag{{font-size:15px;color:#63707f;margin-top:8px;line-height:1.4;max-width:30ch;}}
</style></head><body>
<div class="stage"><div class="wrap">
  <div class="logo"><svg width="28" height="28" viewBox="0 0 15 15" fill="none"><path d="M2.5 8l3.2 3.2L12.5 4" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
  <div class="word">Smart Batch</div>
  <div class="tag">Fill your missing eProfiling cards from your real progress.</div>
</div></div></body></html>'''
    os.makedirs(os.path.join(HERE, "frames"), exist_ok=True)
    path = os.path.join(HERE, "frames", "promo.html")
    open(path, "w").write(html)
    shoot(path, os.path.join(OUT, "small_promo_440x280.png"), 440, 280, budget=3500)

# --- Icons: steel-blue rounded tile + white check (matches header) ---
def build_icon(size, out_name, transparent=True):
    r = round(size * (0.30 if size >= 48 else 0.22))
    sw = max(1.4, size * 0.09)
    pad = size * (0.26 if size >= 48 else 0.18)
    x0, y0, x1, x2, y2 = pad, size*0.52, size*0.44, size-pad, size*0.34
    html = f'''<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
*{{margin:0;padding:0;}}html,body{{background:transparent;}}
.tile{{width:{size}px;height:{size}px;border-radius:{r}px;background:{BRAND};display:grid;place-items:center;}}
</style></head><body>
<div class="tile"><svg width="{size}" height="{size}" viewBox="0 0 {size} {size}" fill="none">
<path d="M{x0} {y0}L{x1} {size-pad}L{x2} {y2}" stroke="#fff" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>
</svg></div></body></html>'''
    os.makedirs(os.path.join(HERE, "frames"), exist_ok=True)
    path = os.path.join(HERE, "frames", f"icon{size}.html")
    open(path, "w").write(html)
    shoot(path, out_name, size, size, transparent=transparent, budget=2000)

def build_icons():
    """Store icon only. The toolbar icons in extension/icons/ ship in the package and are left alone
    (rebuild them with `python3 gen.py toolbar_icons` only when the mark changes)."""
    build_icon(128, os.path.join(OUT, "store_icon_128x128.png"))

def build_toolbar_icons():
    for s in (16, 48, 128):
        build_icon(s, os.path.join(EXT, "icons", f"icon{s}.png"))

# ---------------------------------------------------------------------------

BUILDERS = {
    "frames": build_frames,
    "marquee": build_marquee,
    "promo": build_promo,
    "icons": build_icons,
    "toolbar_icons": build_toolbar_icons,
    "full": build_full,
}

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    build_screens()  # always regenerate the screen pages first
    only = sys.argv[1:] or ["frames", "marquee", "promo", "icons"]
    for name in only:
        if name in BUILDERS:
            print(name + ":")
            BUILDERS[name]()
        elif name in FRAMES:
            print(name + ":")
            build_frames(only={name})
