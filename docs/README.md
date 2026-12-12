# Smart Batch - Documentation Index

Start here if you are new to the code. This is the front door: what Smart Batch is, where every file lives, how to run it, and which doc to open next. Every section is short and points elsewhere. It is a map, not a manual.

## What Is Smart Batch

Smart Batch is a Chrome Manifest V3 extension for Australian apprentices. It works inside the apprentice's own eProfiling session (the training-record platform at `profiling.exemplarservices.com.au`), reads their real completion progress from eProfiling's own API, works out which weekly cards are missing, and fills those cards with one to three work-area entries aimed at the gaps that best close their outstanding qualification, with days off booked as Leave/Training on the same card. The goal is to get an apprentice's core units to 100 percent with as little manual data entry as possible, without ever generating a card for a week that is not genuinely missing (which would invite a supervisor rejection).

It is a free tool with an optional Buy Me a Coffee donation link, published by SEYSolutions. The source is published as source-available under the PolyForm Noncommercial licence (see the repo root). Smart Batch is an independent third-party tool and is not affiliated with the eProfiling platform or its owners.

## Current Status

| Item | Value |
|---|---|
| Current version | **v1.7.0** (manifest 1.7.0, 12/12/2026): the days-off calendar is bundled in `lib/calendar-data.js`, so the extension makes no calendar request and carries no key. Builds on v1.6.1 (only names the card form offers), v1.6.0 (every record of the qualification), v1.5.x (period-aware cards) and v1.4.0 (published points formula, rolling multi-line planner). See [Changelog](changelog.md) |
| Tests | Harness **56** checks (`node lib/algorithm.test.js`), content **15** checks (`node content/content.test.js`) |
| Store | Chrome Web Store extension ID `jdiliblpnejkdlnhhimjbmngiicgikgp` |
| Extension source | `extension/` |
| Monetisation | Free with optional Buy Me a Coffee donations |
| Build step | None - vanilla JS, no transpilation, no npm dependencies |

**Why v1.0.7 is a rewrite, not a patch:** v1.0.6 hardcoded the UEE30820 qualification model and generated multi-area cards. A check against a real live account proved that those multi-area cards (one entry with the areas joined by `;`) earned zero credit. The 11/09/2026 re-check refined the rule: eProfiling credits every separate `work_areas[]` entry on its own; it is the semicolon entry that earns nothing. v1.0.7 deleted the hardcoded model, reads eProfiling's own progress data, and generates cards against real gaps (single-area in v1.0.7; up to three distinct areas per card from v1.0.9). The ground truth behind that rebuild is in [eProfiling Completion Model](eprofiling-model.md).

v1.0.7 also **redesigned the popup** to a light, trade-neutral "Daylight" theme (steel-blue brand on off-white paper, deep-slate ink, semantic green/amber/red), replacing an earlier dark cockpit look. For the popup's current styling see [Frontend](frontend.md).

## Read These First (New Dev Order)

If you are new, read the docs in this order before touching code:

0. **Something broke or eProfiling changed?** Start at [eProfiling Change Log](eprofiling-changes.md): current hosts and auth, every dated breakage and probe, how to probe, and the "it stopped working" checklist. Add to it whenever you learn something new about eProfiling (standing project rule).
1. [eProfiling Guide](eprofiling-guide.md) - the plain-English overview: cards, the two tracks, the points formula, and why Smart Batch plans lines as it does. Then [eProfiling Completion Model](eprofiling-model.md) - the external truth the whole tool depends on.
2. [Architecture](architecture.md) - how the three extension contexts talk and where the data flows.
3. [Algorithm](algorithm.md) - how the rolling planner queues units, sizes lines and fills each card (with a worked example from a real plan).
4. [Harness](algorithm-harness.md) - the 56 checks (plus 15 content checks), what each proves, and how to run them. Run it before and after any change to `algorithm.js`.
5. [DataQuoll API](dataquoll-api.md) - the days-off calendar: the data source, how the bundled `lib/calendar-data.js` is built, and the live call used before v1.7.0.

Then dip into [API Reference](api-reference.md) and [Frontend](frontend.md) as needed (the Hours step lives in Frontend), and always read [Chrome Store Compliance](chrome-store-compliance.md) before any store submission. [Changelog](changelog.md) and [Changelog archive](changelog-archive.md) hold the history.

## Documentation Trail

Every doc in `docs/`, with a one-line purpose:

| Doc | Purpose |
|---|---|
| [Documentation Index](README.md) | This file. The front door, file map, quickstart, and doc trail. |
| [eProfiling Guide](eprofiling-guide.md) | **Start here if new.** Plain-English guide: cards and approval, the two completion tracks and the dashboard percentages, the published points formula with per-hour figures, the guard, how and why Smart Batch plans lines (rolling cards, safety hour), admin accounts, the honesty rule, open questions. Links to the owning docs. |
| [eProfiling Model](eprofiling-model.md) | **Ground truth.** How eProfiling actually computes completion: per-entry crediting (semicolon entries earn nothing), two-level benchmarks (total points + per-area tiers), two-track (experience + demonstration) units in both shapes, several records of one qualification, record names versus the card form, approved-only counting, the Leave/Training mechanism, and the dated verification. Read first. |
| [eProfiling Change Log](eprofiling-changes.md) | **Living** reverse-engineering log: current hosts/auth, dated probe findings and breakages (domain move 26/10/2026, monthly-card organisations, record names), how to run a probe, troubleshooting checklist. |
| [eProfiling Endpoints](eprofiling-endpoints.md) | **Every known API endpoint**: apprentice status (200 / 403 / 404 / 405, dated), what it returns, response schemas, value sets (statuses, levels, the activity catalogue by category), the server values reproduced exactly, and the web app's other calls. |
| [eProfiling Points System](eprofiling-points-system.md) | How points are really earned: eProfiling's published formula (exact on a real account), the per-account guard, the measured fallback for other qualifications, comparison with approved and waiting cards, how to re-measure. |
| [eProfiling Variables](eprofiling-variables.md) | The concrete fields and enums read from the eProfiling API - the variable-level companion to the model. |
| [Architecture](architecture.md) | Message flow across popup, background service worker, and content script; auth; data reduction; where `algorithm.js` loads. |
| [Algorithm](algorithm.md) | The `gapData` contract, the points guard, the rolling multi-line `generateBatch` (queue, line sizing with `hoursToCross`, booking every element a line satisfies, ordinary weeks, a worked example), card periods, `applyCalendar` / `applyHours` and the Leave/Training entry. |
| [Unit Brief](algorithm-unit-brief.md) | `unitState` / `unitBrief` / `areaPointsGap` (the unit detail) and the plan options (`maxEntries`, `focusUnits`, `excludeAreas`). |
| [Harness](algorithm-harness.md) | The Node harness (56 checks) and the content checks (15): fixtures, the independent per-entry oracle, and what every check asserts. |
| [API Reference](api-reference.md) | Backend deep-dive: every eProfiling endpoint, JWT auth, card payload shape, message protocol, permission audit, API quirks, supervisor resolution. |
| [DataQuoll API](dataquoll-api.md) | The days-off calendar source in full: endpoint, query, response shape, editions and categories, the bundled calendar, and the old live call (key, cache, rate limits). |
| [Frontend](frontend.md) | Popup deep-dive: wizard state machine, per-screen behaviour, the Configure inputs (state and days-off toggles, weekends mode and Sat/Sun hours), the Hours step, validation, design tokens. |
| [Changelog](changelog.md) | Version-by-version history from v1.0.8 to the current version. |
| [Changelog archive](changelog-archive.md) | v1.0.0 to v1.0.7 (the early store rejections and the core rewrite). |
| [Chrome Store Compliance](chrome-store-compliance.md) | Rejection history, submission checklist, hard rules. Read before every store submission. |

## Repo and File Map

```
smart-batch/
├── extension/                # Chrome extension source (load this unpacked)
│   ├── manifest.json         # MV3 manifest, version, host permissions
│   ├── popup/                # popup.html, popup.js, popup.css - the wizard UI
│   ├── content/              # content.js - API bridge in the eProfiling page; content.test.js (15 checks)
│   ├── background/           # background.js - message routing between popup and content
│   ├── lib/                  # algorithm.js, algorithm.test.js (56 checks), calendar-data.js (bundled days off)
│   │   └── __fixtures__/     # anonymised eProfiling snapshots (Jul 2026, 11/09/2026, the two-record 20/11/2026
│   │                         # account), the card-form catalogue, synthetic monthly / fortnightly accounts,
│   │                         # regression baselines, the DataQuoll SA 2026 calendar, anonymise.py
│   ├── fonts/                # Bundled DM Sans + JetBrains Mono WOFF2
│   └── icons/                # 16, 48, 128px PNGs
├── tools/                    # Account and analysis scripts (see tools/README.md); tools/live/ is git-ignored raw data
├── store-assets/             # Chrome Web Store materials
│   ├── Web-App-Media/        # Screenshots, marquee, promo, icon PNGs
│   ├── _gen/                 # gen.py - store asset generator (headless Chrome, runs the real popup)
│   └── store-listing.md      # Store description and metadata
└── docs/                     # This documentation
```

### The `lib/` folder

`lib/algorithm.js` is **one pure module** with no `chrome` or DOM dependencies, so it loads in three contexts:

- the **content script** (declared in the manifest `content_scripts` js array, loaded before `content.js`)
- the **popup** (via a script tag)
- the **Node test harness** (via `require`)

`lib/algorithm.test.js` is a standalone Node harness with **56 checks** and anonymised fixtures in `lib/__fixtures__/` (synthetic monthly and fortnightly accounts, weekly and single-record baselines for the byte-identical regressions, three eProfiling snapshots - July, 11/09/2026 and the two-record 20/11/2026 account, the last two produced by `anonymise.py` - the 20/11/2026 card-form catalogue, plus the verbatim DataQuoll SA 2026 calendar). It includes an independent per-entry oracle checked against eProfiling's own `element_met_cards` data, so the algorithm's card choices are validated against ground truth rather than against themselves. Check-by-check detail: [Harness](algorithm-harness.md).

### Data flow at a glance

`content.js` runs in the eProfiling page context, reads the Cognito JWT from `localStorage`, calls the API, and runs `extractGapData()` (and `gapDataFromRecords()` when the qualification has more than one record) to reduce the roughly 5 MB `/users/{id}/qualifications` payload to a slim `gapData` object. The raw payload is never forwarded across messaging. That slim object returns via the background service worker to the popup, which reads the state's days off from the bundled calendar (v1.7.0; v1.0.8 to v1.6.1 fetched it from `dataquoll.io`), runs `applyCalendar`, lets the user edit each week's hours by day (`applyHours`), then `generateBatch({ gapData, missingWeeks, config })`, and submits cards via a `SUBMIT_CARDS` message. Full detail in [Architecture](architecture.md).

## Quickstart for a New Dev

There is no build step. It is vanilla JS.

### 1. Load the extension in Chrome

1. Navigate to `chrome://extensions/`
2. Enable Developer Mode
3. Click "Load unpacked" and select `extension/`
4. Open `https://profiling.exemplarservices.com.au` and log in
5. Click the extension icon to test

### 2. Run the test harness

```bash
cd extension
node lib/algorithm.test.js
node content/content.test.js
```

The harness runs 56 checks against the anonymised fixtures with no browser and no network. Run it after any change to `algorithm.js`, and the content checks (15) after any change to `content.js`.

### 3. Package for the store

Bump the version in `manifest.json` first, then zip with `manifest.json` at the root:

```bash
cd extension
find . -type f ! -name '.DS_Store' ! -name '*.test.js' ! -path './lib/__fixtures__/*' | zip ../store-assets/smart-batch-v{VERSION}.zip -@
```

Work through the full checklist in [Chrome Store Compliance](chrome-store-compliance.md) before submitting. Submit readable source only - never obfuscate.

## Key Constraints

These are the rules that keep the tool correct and keep it on the store. Break any of them and either the tool misleads the apprentice or the submission is rejected.

- **Plan from the whole profile.** The planner must never plan from approved cards alone. It reads approved progress, cards submitted but not yet approved (their points and demonstrations are estimated and planned around), drafts (count nothing, may block a week), rejected cards and the missing weeks. Harness check 24 replays every plan and fails on any double up. See [Algorithm](algorithm.md#planning-invariants-standing-rule), "Planning invariants".
- **One work area per entry, never a semicolon.** eProfiling credits every `work_areas[]` entry on its own; an entry that joins areas with `;` earns zero. The tool writes one to three work entries per card, each a distinct single area (plus at most one Leave/Training entry for days off or hours short of the normal week), and never a joined string.
- **Only names the card form offers.** Work-area and activity names are mapped onto the card form's catalogue (`canonicalNames`, v1.6.1); an element with no offered area is reported, never planned.
- **Missing weeks only.** Cards are generated only for genuine missing weeks (or months / fortnights, per the account's card period), sourced from eProfiling's own summary. Never generate beyond real missing periods - it invites supervisor rejection.
- **Approved-only counting.** Submitted-but-pending cards do not count toward eProfiling's completion until a supervisor approves them. Smart Batch shows its estimates for waiting cards separately from eProfiling's approved figures.
- **Days-off calendar.** Since v1.7.0 the calendar ships in `lib/calendar-data.js` (refresh yearly with `tools/build-calendar.js`) and nothing is fetched. Before that (v1.0.8 to v1.6.1), days off came from at most one direct popup fetch per scan to `https://dataquoll.io/api/v1/calendars/{state}`, cached for 24 h, and any failure degraded to flat hours with a warning. Full detail: [DataQuoll API](dataquoll-api.md).
- **Core focus.** The UI and the planner both prioritise core units, since core is what completes the qualification and electives are usually already met. Electives on the full record are opt-in.
- **No "Exemplar" trademark** in any user-facing text. Use "eProfiling". Compliance violation otherwise.
- **No obfuscation.** Chrome Web Store rejected v1.0.3 for obfuscated code (violation "Red Titanium"). Submit readable source.
- **No unused permissions.** The manifest declares no `permissions` block, only `host_permissions` for the eProfiling domains. Audit before every submission (violation "Purple Potassium").
- **manifest.json at the zip root**, and **bump the version** before every resubmission.
- **Third-party disclaimer** required in the store listing; **privacy policy** must be live.
- **Record what you learn about eProfiling.** eProfiling is undocumented and changes without notice. Every probe, breakage or fix goes into [eProfiling Change Log](eprofiling-changes.md) and the reference doc that owns the fact, in the same change. Never write tokens or personal data into the docs.

## Trade-Agnostic Direction

Because v1.0.7 reads eProfiling's own data rather than hardcoding one qualification, the tool is positioned to serve **any trade on the eProfiling platform** - electrical, refrigeration, carpentry, plumbing, mechanics - not just electricians. Two electrician-shaped assumptions remain:

1. Track selection uses a `/non simulated/i` match, degrading gracefully to the first qualification if no match is found.
2. `extractGapData` groups by `coreWorkAreas` and `electiveWorkAreas`.

The published points formula is wired only for UEE30820 / UEE33020; other qualifications keep the measured model until their specification is read. Full multi-trade support needs sample payloads from other trades to generalise these points. Until then the tool works for electrical apprentices on eProfiling and should not crash for other trades, but it has only been validated against real electrical accounts.

## Navigation

[eProfiling Guide](eprofiling-guide.md) · [eProfiling Model](eprofiling-model.md) · [eProfiling Variables](eprofiling-variables.md) · [Architecture](architecture.md) · [Algorithm](algorithm.md) · [Harness](algorithm-harness.md) · [API Reference](api-reference.md) · [DataQuoll API](dataquoll-api.md) · [Frontend](frontend.md) · [Changelog](changelog.md) · [Changelog archive](changelog-archive.md) · [Chrome Store Compliance](chrome-store-compliance.md)
