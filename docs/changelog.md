# Changelog - Smart Batch

Chronological version history for the Smart Batch eProfiling Card Filler Chrome extension.

This is the release log: what shipped in each version, and the Chrome Web Store outcome. It weaves in the store rejection history because most early versions exist *because of* a rejection. For the full rejection detail (violation IDs, exact policy text, fixes) see [Chrome Store Compliance](chrome-store-compliance.md).

> [!NOTE]
> **Dating and numbering caveat.** Exact dates come from the project's session history and the compliance rejection log. The two earliest submissions (the Branding and Red Nickel rejections) predate detailed session notes, so their exact version numbers are reconstructed, not recorded. Everything from v1.0.3 onward is documented. Dates are Adelaide local (ACDT/ACST).

## Version Summary

| Version | Date | Headline | Store Outcome |
|---|---|---|---|
| v1.0.0 | Early Mar 2026 | Initial submission ("Exemplar Smart Batch") | Rejected - Branding |
| v1.0.1 | ~Early Mar 2026 | Rename + de-brand to "eProfiling" | Rejected - Red Nickel |
| v1.0.2 | ~6 Mar 2026 | Promotional text stripped from store assets | Resubmitted |
| v1.0.3 | 7 Mar 2026 | Store asset redesign, UI refresh, obfuscated build | Rejected - Red Titanium |
| v1.0.4 | 10 Mar 2026 | Obfuscation removed, readable source | Rejected - Purple Potassium |
| v1.0.5 | 17 Mar 2026 | Unused `storage` permission removed, UX v3.0, supervisor overhaul | Rejected - Purple Nickel |
| v1.0.6 | 25 Mar 2026 | Privacy policy URL fixed | **Live on store** |
| v1.0.7 | 3 Jul 2026 | Full core rewrite - reads eProfiling's own data | Packaged, submitted for review |
| v1.0.8 | 11 Sep 2026 | Holiday-aware cards (DataQuoll), honest core progress, multi-entry truth | Rolled into the v1.1.0 submission |
| v1.0.9 | 12 Sep 2026 | Split hours: just enough to cross a near-miss criterion, the rest of the week to the next target, on one card | Rolled into the v1.1.0 submission |
| v1.1.0 | 12 Sep 2026 | Hours by day: weekend hours, three weekend modes, a Hours step to edit each week, shortfall booked as leave | **The submission build** - one submission covering 1.0.8-1.1.0 (submitted 13/09/2026) |
| v1.1.1 | 26 Oct 2026 | eProfiling domain move fixed, a "Download log" link | Built; superseded by 1.2.0 |
| v1.1.2 | 27 Oct 2026 | "How it's calculated" screen, waiting cards' points counted | Built; superseded by 1.2.0 |
| v1.2.0 | 27 Oct 2026 | Measured points rates per support level, finish forecast, status view, draft warnings, the "plan from the whole profile" rule | Built; superseded by 1.3.0 |
| v1.3.0 | 27 Oct 2026 | Pre-flight checks with eProfiling, its own work-area and activity lists, CONSTANT measured per account, auto dates, front-end refine | Built; superseded by 1.4.0 |
| v1.4.0 | 29 Oct 2026 | eProfiling's published points formula with a per-account guard, the rolling multi-line planner, a safety hour on every points crossing, admin accounts in the sign-off dropdown, points held versus needed per unit, the Review reminder to check every line, confetti on a clean send | Live (a user was on it 05/11/2026) |
| v1.4.1 | 5 Nov 2026 | Monthly-card organisations stop before anything is built or sent; a send stops on the first monthly refusal (or two identical first refusals); the Download log carries the account's settings and pre-flight problem texts; date fixes (holiday editions meeting mid-week, mid-week apprenticeship start) | Built (manifest 1.4.1); superseded by 1.5.0 |
| v1.5.0 | 5 Nov 2026 | Period-aware cards: each account's card period (weekly / fortnightly / monthly) detected from its RTO setting and its own cards; calendar-month and fortnight cards built; a self-healing pre-flight; per-period hour limits; the first card sent alone as a check; the Hours grid fits the popup | Built (manifest 1.5.0; monthly and fortnightly untested on a real account); superseded by 1.5.1 |
| v1.5.1 | 6 Nov 2026 | Configure shows the detected card period (weekly / fortnightly / monthly submission detected, with why); the Info screen explains how the pre-flight adapts | Built (manifest 1.5.1); superseded by 1.6.0 |
| v1.6.0 | 20 Nov 2026 | Every record of the qualification: the full record's core units planned beside the Non Simulated record's, both shown on Connect, a unit complete only in every record, percentages capped at 100 | Built (manifest 1.6.0); superseded by 1.6.1 |
| v1.6.1 | 24 Nov 2026 | Only names eProfiling's card form offers: record names mapped onto the form's work areas and activities, "Any" areas planned in real work, requirements the form offers no area for reported instead of a blocked send | Built (manifest 1.6.1); superseded by 1.7.0 |
| v1.7.0 | 12 Dec 2026 | Days-off calendar bundled into the extension (`lib/calendar-data.js`): no calendar request, no key in the source, nothing sent outside eProfiling | Superseded by 1.7.1 |
| v1.7.1 | 12 Dec 2026 | Info screen wording: the developer has finished the apprenticeship | **Current version** (manifest 1.7.1) |

## v1.0.0 - v1.0.6 (March 2026)

The six pre-rewrite versions - five store rejections (Branding, Red Nickel, Red Titanium, Purple Potassium, Purple Nickel) and the v1.0.6 approval that is live today - are in [Changelog Archive](changelog-archive.md). The Version Summary table above still lists them. v1.0.7 (the core rewrite, 3 Jul 2026) is archived there too.

## v1.0.8 - Holiday-aware cards, honest core progress, multi-entry truth

- **Date:** 11 September 2026
- **Status:** code complete on branch `v1.0.8`, `manifest.json` at 1.0.8, harness at 15 assertions. Rolled into the v1.1.0 submission.

### The discovery: every entry is credited on its own

A second read-only pull of the maintainer's account (163 approved + 17 submitted cards) reconciled eProfiling's per-area minutes **exactly** for all 23 work areas as Σ solo cards + Σ every entry of multi-entry cards, approved only. `element_met_cards` lists 862 solo and 838 multi-entry cards. So the v1.0.7 rule "only solo cards earn credit" was half right: it is the **semicolon** entry (`"A; B; C"` in one entry - what v1.0.6 wrote) that earns nothing, and SUBMITTED cards earn nothing until approved. Per-area benchmark tiers also turned out to be real (`work_areas[].benchmark_progress[]`), with `current_benchmark` following them. Rules 1 and 2 are rewritten in [eProfiling Completion Model](eprofiling-model.md), with the dated G1-G7 findings.

### Part A - days off from the industry calendar (DataQuoll)

- **Configure gains a State select** (`#cfg-state`, pre-filled from the employer organisation's `state`) and three **"Days off"** toggles - public holidays, RDOs, industry shutdowns - all default on and remembered in the popup's `localStorage` (`sb-state`, `sb-skip-ph`, `sb-skip-rdo`, `sb-skip-shut`). Hours a week now defaults to **40** ("8h days = 40"); the stat reads "Avg pts per card".
- **One direct fetch** from the popup to `https://dataquoll.io/api/v1/calendars/{state}?from&to&category=public_holiday,rdo,industry_shutdown` with a calendar-only Bearer key (`CAL_KEY`, readable by design - the data is public union-calendar dates), 8 s timeout, `null` on any failure. Skipped when no toggle is on. Only the chosen state and week range are sent. The endpoint serves CORS `*`, so **no host permission** was added - `manifest.json` changed only its version.
- **`applyCalendar`** (new in `lib/algorithm.js`) annotates each missing week with `hours`, `offHours`, `offDays[{ date, label }]`, `offWeek`, `uncovered`: each off weekday is `hoursPerWeek / 5`; weekend rows, part-day holidays, optional annual-leave periods, regional show days and industry events never reduce hours; a public-holiday name wins over a stacked RDO/shutdown row.
- **Card A.** `buildCardPayload` puts the work entry at the reduced hours and a **Leave/Training** entry (`leaveEntry`: equipment `Leave`, activity `Leave/Training`, `MINIMAL` - the shape of the maintainer's own leave cards) for the off hours on the **same card**, so the week always totals `hoursPerWeek`. A fully-off week becomes a leave-only card (`buildLeaveCard`); `generateBatch` uses a per-week points estimate, `continue`s past weeks with nothing to target so later leave weeks still get cards, and plan entries for leave cards carry `leave: true`.
- **Review** shows each card's hours, "Leave Nh on the same card: Labour Day, RDO", a `leave` tag for leave-only cards, and amber warnings (`#rev-warn`) when the calendar could not be loaded, when no calendar covers some weeks (2026 editions only), and for each week booked entirely as leave. Failure never blocks a scan - it means flat hours plus the warning.
- **Info** gains a "Holidays, RDOs and shutdowns" section naming DataQuoll and what is sent; the "one work area per card" copy now reads that each line on a card is credited on its own and a line joining several areas earns nothing.

### Part B - honest core progress

- The v1.0.7 hero showed `corePoints / 6000` uncapped - "102 % of your ticket" - while eProfiling reported 2 of 11 core units complete. The hero now reads **"89% core progress"** - the figure the RTO quotes: per unit `floor(mean(experience %, demonstration %))` (matches every evidence-report bar), averaged over the core units (the RTO confirmed 89 % on 11/09/2026) - with **"2 of 11 units done · 6,147 core points · working on benchmark 3 · 3 of 8 areas at the final benchmark"** as the sub-line; the B1-B4 ticks light only when **every** core area has hit that tier (live: B1, B2); every percentage reaching the DOM is capped at 100. `extractGapData` now returns `progress.corePercent`, `units[].percent`, `coreAreaBenchmarks`, `coreUnitsTotal` and `coreUnitsComplete`.
- **Designed to finish.** Reaching 100 % means closing every element occurrence and every experience criterion of every core unit. The planner used to stall once the easy wins were gone: a points-only card for a "5 of 5 areas" criterion outscored every remaining element card and it poured week after week into one area without ever crossing. Points cards are now ranked by the weeks they need to cross the nearest criterion (`pointsNeeded / est`), and generic candidates exist for every area a criterion can still use (not only areas without elements). Assertion 15 proves both fixtures close every core unit and the planner then stops (September account: 52 weekly cards; July: 87).
- **Review fixes (12/09/2026, from the pre-ship review of the branch diff).** `applyCalendar` rounds `hours` / `offHours` to two decimals (31 h with three days off rendered "12.399999999999999h"); leave cards and the Review strings take their hours from the calendar's `week.offHours`, not from the config; a pending card carrying a semicolon entry anywhere is never assumed credited; `weekHours()` is the single "effective hours" rule for scoring and payloads; each plan entry carries its own `est`, `pointsPerCardEstimate` is the mean over work cards (0 for a leave-only batch) and the Configure stat reads it; `extractGapData` exports `coreAreasAtBenchmark` so the popup ticks and the harness read one tested value; the hero says "working on benchmark N" so the label and the ticks agree; the uncovered-weeks note quotes the fetched edition's real coverage span; the State select never lands on a value that is not one of its options; the DataQuoll fetch runs in parallel with the eProfiling week scan (range padded six days) instead of after it; `slotsLeft` is a counter again.
- **DataQuoll key and cache (12/09/2026).** The calendar-only key `DATAQUOLL_CALENDAR_KEY` ships in `popup.js` (server-restricted to the three calendar endpoints, 403 elsewhere; Authorization header only, never logged or put in a URL). `loadCalendar` asks once for the whole calendar year(s) a scan touches - `GET /api/v1/calendars/{state}?from=YYYY-01-01&to=YYYY-12-31&category=public_holiday,rdo,industry_shutdown`, about 22 KB a year - and keeps the response in the popup's `localStorage` for 24 h, so a rescan inside that range makes no request; a 429's `Retry-After` is honoured by holding off until it lapses; any non-2xx or non-JSON answer falls back to flat hours. No `storage` or host permission was added: CORS already allows the popup call, and a new host permission on update would disable the extension for every existing user until re-accepted. The Info screen carries DataQuoll's attribution text verbatim with a link.

## v1.0.9 - Split Hours (Part C)

- **Date:** 12 September 2026
- **Status:** built and tested on branch `v1.0.9` (off `v1.0.8`), `manifest.json` at 1.0.9, harness at 16 checks; no live split card yet.
- **Changed:** when the top pick for a week is a points card that can cross a criterion with fewer hours than the week has, it gets only those hours (`hoursToCross`: shortfall x 1.15 / `POINTS_PER_HOUR`, half-hour ceiling, minimum 1 h) and the remainder is re-scored and given to the next-best target as a further entry on the same card (up to three work entries, areas never repeated, split only if at least 1 h remains). Plan entries carry `entries[]`; `buildEntry` is the single work-entry builder; Review lists each line with its hours and reason. Live example: the week of 14 Sep 2026 becomes 22 h Develop and Connect Control Circuits (closes UEEEL0005) + 18 h on the next target. Designed-to-finish: September 52 -> 50 weekly cards, July 87 -> 82.

## v1.1.0 - Hours by Day

- **Date:** 12 September 2026
- **Status:** **submitted to the Chrome Web Store 13/09/2026** (tag `v1.1.0`, merged to `main`). Live-tested 12/09/2026: five real cards with proper lines, four with a Leave/Training line. Harness 17 + 2 checks.
- **Why:** apprentices work weekends (maintainer's account: a 10 h Saturday, an 8 + 8 weekend). Cards are Mon-Sun totals, so per-day hours only change the week total and which day a holiday takes off - one model covers every case.
- **Changed:** a seven-day **normal week** (`config.dayHours`: weekdays from "Hours a week (Mon-Fri)", Sat/Sun from two new boxes); a **Weekends** mode on Configure - *Same every week* (Sat/Sun boxes apply to every week), *I'll type Sat / Sun each week*, *I'll type every day each week*; a new **Hours** step (step 3 of 5) showing every missing week as a row of seven boxes, pre-filled from the normal week with calendar days off zeroed, editable per the mode, with live Work / Leave totals; `applyCalendar` now zeroes the day (a Saturday holiday counts only if Saturday carries hours) and `applyHours` totals the worked hours - any shortfall against the normal week goes on the card as Leave/Training, nothing worked at all makes a leave-only week; `hoursPerWeek` is the normal week's total; Review's Back returns to the Hours step. Remembered: hours, mode, Sat, Sun. Store screenshots: five-step bar and the Weekends row on Configure (no Hours screenshot yet).
- **Harness:** 17 checks. Test 17 covers the template, calendar zeroing (Anzac Day Saturday counts only with Saturday hours), per-week edits (56 h weekend week, sick Monday), shortfall-to-leave, leave-only weeks and card totals; the old `hoursPerWeek` shape still behaves exactly as before.
- **Support prompt (12/09/2026).** The Result screen's Buy Me a Coffee block is now a highlighted card that says who builds Smart Batch and what coffees pay for (the holiday-calendar service, Chrome Web Store fees, keeping up with eProfiling changes), with a "same tool either way, no pressure" line; the Info screen copy matches. No price words, so the Result screenshot stays clear of the Red Nickel pattern.
- **Store package and media (13/09/2026).** The store zip was built with the packaging command (12 files, tests and fixtures excluded, manifest at the root, host permissions unchanged, no `permissions`); swept for the trademark in visible strings and Red Nickel words - clean. New `screenshot_hours_1280x800.png` (the Hours step, weekend mode, calendar days already zeroed) and frame eyebrows renumbered (Review is step 4, Done step 5).
- **Supervisor list fixed (13/09/2026).** The maintainer's dropdown showed a supervisor who had left the employer by name and the current one as `Supervisor (<id prefix>...)`: the org endpoints the content script tried are refused to apprentices (403/405), so it fell back to card-history scraping. `resolveSupervisors` now calls what the eProfiling card form calls, `GET /users/{id}/organisations/users?roles=SUPERVISOR`, and offers active supervisors only; the old chain remains as fallback. New `content/content.test.js` (2 checks, stubbed fetch); packaging now excludes `*.test.js`.
- **Info screen: "Reading your eProfiling report" (13/09/2026).** The maintainer's smoke test raised "why 11 units, only 2 done, when the report shows 8 core?" The report's "Core units complete" table lists the 8 core work areas, and its unit chart stacks two qualification records (11 "Non Simulated" units, then the full 25-unit qualification). The new section explains units (floor of the mean of experience and demonstration), work areas, the two records, and what each Connect number counts. Static HTML only; left out of the store Info render.
- **Part B2 - "N work areas required" gaps (P0 correctness).** Units whose requirement is "N work areas required" (UEEEL0005, 0014, 0039) carry `criterias_not_met_details: null` and put their gap in `work_areas_not_met_details` + `minimum_work_areas` + `work_areas_met`. `extractGapData` now builds one experience gap from them (`minimumWorkAreas = minimum_work_areas - work_areas_met`). These gaps were previously invisible, which is why the popup counted UEEEL0005 (26.4 points short on Develop and Connect Control Circuits) as complete.
- **Part B3 - multi-entry truth.** `projectPendingOccurrences` matches **per entry** (`pendingEntrySatisfies`; an entry containing `;` never matches; one occurrence per card) instead of requiring `work_areas.length === 1`. The harness oracle is per entry too and accepts an entry in any of the element's work areas.

### Data layer and tests

- `content.js` `LOAD_ALL_DATA` returns `user._resolvedState` (the employer org's `state`, lowercased).
- Harness: **15 assertions** (`node lib/algorithm.test.js`). New fixtures `quals-2026-09.json` / `cards-2026-09.json` (the September snapshot, anonymised by `lib/__fixtures__/anonymise.py`) and `calendar-sa-2026.json` (the verbatim DataQuoll SA 2026 response). Assertion 3 now allows one work entry plus at most one leave entry; 11 covers the calendar end to end on real SA rows; 12 the hero numbers (July `[8, 3, 1, 1]`, September `[8, 8, 7, 3]`, benchmark 3, 6,146.6 core points); 13 the work-areas gaps; 14 pending projection and the oracle against eProfiling's `element_met_cards`.

### Compliance and packaging (outstanding)

- Privacy policy (`/apps-privacy/`) must name `dataquoll.io` and what is sent; store listing rewritten with the new Configure controls and every contacted domain in the permission justifications; Chrome Web Store dashboard privacy tab: Location (region) ticked for the chosen state; new screenshots re-vetted for promotional words. New compliance rule 10 in [Chrome Store Compliance](chrome-store-compliance.md).
- Phase 0 also surfaced **649 h of approved entries with an empty work area** (earning nothing) - a finding for the account holder, not a code change.

## v1.1.1 - Domain move + "Download log" (unreleased, 26/10/2026)

- **Domain:** eProfiling moved to `profiling.exemplarservices.com.au`; manifest and background updated, `content.js` derives `API_BASE` from `location.hostname`. See [eProfiling Change Log](eprofiling-changes.md).
- **Download log:** popup keeps a 50-line in-memory log (`logDiag`: load/scan/submit failures with the real `API error <status>: <body>`, missing eProfiling tab). A "Download log" link (not-logged-in screen, failed-send result, send error, Info) saves `smart-batch-log.txt` (version, user agent, log lines) and copies it to the clipboard; the link then says to email the file to jack@seysolutions.com.au. User-initiated only; no storage permission, no network call, no token or card contents logged. The first version opened a `mailto:` and did not work in testing (26/10/2026), so it was replaced with a file download. Motivated by a user report where "0 sent, 1 didn't go" hid the cause.
- **Version 1.1.1** in `manifest.json`; the not-logged-in screen now says eProfiling may have moved (check for an update). *Pending:* privacy-policy line (the log is only sent by the user emailing the file).

## v1.1.2 - "How it's calculated" (unreleased, 27/10/2026)

- **Transparency:** new popup screen "How Smart Batch calculates" (from Info and a Review link): what is read from eProfiling, what counts and what is estimated, the real scoring weights (100,000 / 25,000 / 8,000 / 1,500), split hours, the 1.4 points/hour estimate, days off, why "units to go" can stay high. Review gets a "you are here -> after everything is approved" row of boxes (one per core unit: done, finished by waiting cards, finished by this batch, moved forward, still to go) and a live "How this was worked out" panel with this run's numbers. Prompted by a user (27/10) asking why 19 core units remained; the old Info text had wrongly claimed pending cards were accounted for.
- **Waiting cards' points now count:** `projectPendingPoints` estimates points (hours x 1.4) from SUBMITTED cards and the planner starts from approved + waiting, so no week is spent on what they already cover and "units to go" no longer ignores them. Approved-now stays eProfiling's own figure; `;` cards earn nothing. Review shows approved, waiting and this batch separately. Harness 17 -> 21 checks, content checks 2 -> 3 (end to end through `LOAD_ALL_DATA`). Resolves the 27/10 backlog item.

## v1.2.0 - Measured points, finish forecast, plan from the whole profile (27/10/2026)

- **Points measured and modelled** ([Points System](eprofiling-points-system.md)): points = hours x level rate x the share of the entry's activities that are real work (Leave-type worth 0 but counted in the average), earned only on approval; equipment ranges, card shape and dates do nothing. INTERMITTENT 1.3406 and MINIMAL 1.6683 points an hour measured; **CONSTANT is a guess** (0.6 x MINIMAL, about 1.00) and NIL the MINIMAL rate, flagged (`isMeasuredLevel`, `unmeasuredHours`). With no fitted parameters it predicts the July state of a real account within 1.5 % per area (RMS 1.8 points against 4.8 without dilution); the odd 2020 card is not explained (RMS 7.6 with it). A 15-value per-activity model was built, then **removed after an independent review** showed the data cannot support it. New: `activityFactor`, harness check 25, `tools/fit-points-model.js` (exploratory).
- **Unit detail and Units-left drop-downs:** hover a square for what it means; click for the full detail (where you stand, exact requirements with points now / with waiting cards / after the plan, how to log each demonstration, what the plan does, the cheapest route and the other units the same area helps, a link to training.gov.au); Units left rows expand the same detail; Plan tab gains Milestones and "Where your hours do the most". One tested function, `unitBrief`, feeds all of it (harness check 26).
- **Plan options:** work lines per card (1 to 3), finish chosen units first, never use chosen work areas (another allowed area is used where the requirement allows it, otherwise it is reported as blocked); harness check 27.
- **Finish forecast** (`forecastFinish`): how many more weekly cards after this batch and roughly when; future weeks start the Monday after today.
- **Home screen redesign:** an identity card and three tabs (Overview, Where this gets you, Units left) instead of one crowded page; the unit boxes use one colour per state (green done, orange finished by waiting cards, orange-and-green stripes finished by this plan, blue moved forward, dark grey still to go).
- **Status view:** one box per core unit, now / after waiting cards are approved / after Smart Batch fills the missing weeks (a labelled preview).
- **Drafts, failures, research:** draft cards are read (never fatal) and warned about; the result screen shows why a card failed; an optional anonymous "Download points data" file (hours and points by work area, support level and activity list; no names, dates or ids) lets other accounts help pin the rates down.
- **Standing rule, "Plan from the whole profile"** (project rule): the planner must always see approved and waiting cards. Harness check **24** replays every plan and fails on any double up, and is proven to catch a plan made while ignoring waiting cards. On the maintainer's account ignoring them said 43 more weekly cards, counting them 20 (19 if they were all MINIMAL).
- **Verification:** harness 17 to 27 checks, content checks 2 to 4, mutation-tested twice; an independent review (no blockers) led to the assumed CONSTANT rate, six new tests and the doc fixes. Tools: `points-analysis.js`, `export-waiting-cards.js`, `render-popup.js`.

## v1.3.0 - Checks before sending, eProfiling's own lists, front-end refine (27/10/2026)

- **Pre-flight before Review:** every week goes through eProfiling's own date check (`POST /users/{id}/cards/validate`, the one its card form runs, read-only); a taken week (often a hidden draft) is left out and listed, an unchecked week is never called clear. Every line is checked (`checkCards`) against eProfiling's current work areas and activities and the organisation's card rules: anything eProfiling would refuse (unknown area, more hours than the days allow, a required note missing) turns Send off with the reason; a card over 70 h or an unlisted activity warns. Equipment ranges are deliberately not checked: eProfiling accepts and credits requirement group names its catalogue does not list.
- **eProfiling's own lists:** the card form's catalogue (`GET /users/{id}/cards/work-areas`) is read at Connect; a standard activity eProfiling no longer offers is never written. Organisation rules (`GET /users/{id}/organisations`): a required note gets a field on Configure and is written on every line, leave lines too; a required location (not settable) gets a plain warning.
- **CONSTANT measured per account:** `measureConstantRate` works the rate out from the account's own approved cards (points minus what INTERMITTENT and MINIMAL hours earn at the measured rates, areas must agree within 5 %) and the planner, waiting-card estimates and wording use it, labelled "measured on your account". The maintainer's account has none yet, so the guess stays there.
- **Auto dates:** Configure's "All missing weeks" runs from the apprenticeship start (`training_start_date`) to last Sunday, so the week still being worked is never filled; "Pick dates" keeps the manual range.
- **Cards already counting:** opening a unit asks eProfiling which cards count toward it (unit progression endpoint, once per unit).
- **Front-end refine:** one set of parts on every screen (card, section heading, field, callout, button) and a sticky action bar, a segmented step bar ("Step 2 of 5 · Configure"), Configure regrouped into Weeks / Sign-off / Your normal week / Days off with chip toggles, sentence-case labels, version in the header, the "about" dropped where the rates are exact, focus and scroll reset on every screen. Stylesheet rewritten (duplicate rules and dead legacy styles gone).
- **Audit fixes:** the raw ~5 MB qualification record crossed the message channel on every load (the code said it never did) - now only its details go; the never-seen "Missing weeks / Avg pts per card" boxes removed; red-for-under-70 % projection bars replaced; Review's points bar was invisible once past the final mark.
- **Verification:** harness 27 to 28 checks (pre-flight, catalogue, notes, CONSTANT measurement; three mutations caught), content checks 4 to 5 (slim payload, catalogue, rules, the date check's taken / unknown / clear), every screen rendered in headless Chrome. Not yet run in a real Chrome against eProfiling.

## v1.4.0 - Published points formula, rolling planner, safety hour, check-your-lines reminder (29/10/2026)

*Manifest bumped to 1.4.0 on 29/10/2026. The work below was built on `main` on 28-29/10/2026 as "Unreleased" and is now this version.*

**In short (the store What's New, which also covers v1.1.1 to v1.3.0, never released on their own):**

- **Rolling multi-line planner:** two or three lines a card, line 1 finishing the closest unit and the rest of the week moving the next ones; one line counts for every requirement it meets; units needing points in several areas climb in all of them; no hours lost; weeks with nothing left get ordinary cards.
- **eProfiling's published points formula** for UEE30820 / UEE33020 (hours x 1.564 x support x mean activity value), exact on the maintainer's account, with a **guard** that checks it against each account's own approved points every load (PWR detected, anything else scaled down and labelled an estimate).
- **Safety hour:** every line that takes an area past a points mark gets an extra hour from the same week on a verified account, so one supervisor edit does not leave the unit open.
- **Unit detail:** points held, waiting, needed, left and extra hours per work area.
- **Sign-off dropdown** grouped into supervisors and admin accounts (EMPLOYER_ADMIN), with a hint when an admin account is chosen.
- **Review reminder** to check every line matches the work really done, each line's ticked equipment ranges listed, and a note on any thin crossing.
- **"How Smart Batch calculates"** rewritten for the rolling planner and the spare hour; confetti on a clean send.

### Safety top-up on points crossings (29/10/2026, night)


- **Why:** on a verified account the 1 % margin is float cushion only, so the plan finished UEEEL0039 with 0.7 points to spare in three areas (600.7 / 600, 1000.7 / 1000, 1000.8 / 1000). Trimming 30 minutes off one of those lines before approval would leave the unit open.
- **What:** `SAFETY_HOURS = 1` and `safetyHours(model, status)` (1 only when `crossMargin` is the verified 1.01); `hoursToCross(shortfall, rate, margin, safety)`. Every line sized to cross a mark gets one more hour at its own rate (MINIMAL 1.67 points), which survives any one of: 60 minutes trimmed, hours rounded down to the hour, one 1.2-value activity removed (lines up to 88 h). It does not cover a lower support level (-20 %) or a rejected card; the next scan starts from eProfiling's own numbers.
- **Never invents hours:** the hour comes out of the same week (later lines or ordinary work get less). A week that cannot afford it gets the plain 1 % crossing, flagged `thin` (Review says so); a climbing line that lands inside its hour takes the rest from a climbing line that crosses nothing this week (a donor keeps 1 h, a demonstration line its working day); the rate re-check after a later element changes a line's activities keeps the hour. Unit detail hours (`areaPointsGap`) include it. Entries report `cushion` and `thin`.
- **Unverified accounts unchanged:** 10 % margin, no hour, never thin.
- **The maintainer's 29/10 snapshot (21 weeks, MINIMAL, 3 lines):** UEEEL0039 now finishes 2.4 points over in each area (602.4, 1002.4, 1002.4); all five crossing lines survive a 60-minute trim, rounding down or one activity removed (before: 1 of 5); every core unit still closes in week 11 (2 lines: week 12; 1 line: week 13, unchanged); every card still adds up to its week.
- **Tests:** harness 31 -> 32 (check 32, parts a to g, 11 mutants all killed, `mutate-safety.js`); checks 16, 25 and 30 adjusted (the verified 26.4-point near miss is 21 h when the week can afford the hour).

### Review reminder: check every line (29/10/2026, night)

- A calm note directly above "Send it" (`#rev-honest`, new `.callout.info` style): check every line is work you actually did; the cards go to your supervisor and your training record; Smart Batch picks areas and hours to finish units but doesn't know what you did; "ordinary" lines assume your usual core work; for "any of" equipment requirements the first listed range is ticked, change it to the one you worked on; a card can be edited in eProfiling until it's approved.
- Each Review line with ranges now shows "Equipment ticked: ...", and a crossing line says how much it has to spare.
- Content check 7 pins the note's place and wording (no trademark, no promotional words).

### eProfiling's published points formula (28/10/2026)

*Built before the version bump.*

- **The formula:** for UEE30820 and UEE33020, points of a line = hours x 1.564 x support scaling (CONSTANT 0.6, INTERMITTENT 0.8, MINIMAL 1.0) x the mean activity scaling of its distinct listed activities (1.2 / 1.1 / 1.0, Leave-type 0), from eProfiling's own specification ([Points System](eprofiling-points-system.md) section 0). It reproduces every work area of the committed July and September fixtures to about 1e-13 points, the 2020 card included. `extractGapData` sets `gapData.pointsModel` from the qualification code (`'published'` or `'measured'`); `pointsPerHour`, `activityFactorOf`, `activityFactor`, `isMeasuredLevel` take it as a second argument; `projectPendingPoints`, `generateBatch` and `unitBrief` read it from `gapData`.
- **CONSTANT is no longer a guess** on those qualifications (1.001 an hour for a standard line, not flagged in `unmeasuredHours`, no "about"); the content script no longer measures it there. **A standard INTERMITTENT line is 1.3346, not 1.3406**: the measured rate came from the account's usual 14-activity INTERMITTENT line (mean 15/14), so the old figure was 0.45 % high for Smart Batch's own 12-activity lines. Waiting cards on the maintainer's 27/10 account: 940.3 core points (was 940.9); plan length unchanged.
- **Crossing margin 1 %** on the published path (`PUBLISHED_CROSS_MARGIN`), 10 % kept for the measured path. A near miss of 26.4 points now takes 20 h instead of 22 h.
- **Every other qualification keeps v1.3.0's behaviour exactly** (measured rates, CONSTANT assumed or measured per account, "estimated" labels, 10 % margin).
- **Wording:** the "How Smart Batch calculates" Points section gives the published formula and its values for UEE30820 / UEE33020 and the measured rates for the rest; Review names the published formula and drops the CONSTANT guess notes there; the research export blurb now asks mainly for other qualifications.
- **Verification:** harness still 28 checks (check 25 rewritten: gate, exact rates, the 2020 card's 249/256 and 219/224, every fixture area, the fallback, a 108,000-case margin sweep and a planner replay), content 5 checks. Nine mutations killed, and check 24 on its own still catches a planner that ignores waiting cards.

### Points guard, sign-off groups, points per unit (29/10/2026)

*Built before the version bump.*

- **Points guard** (review MAJOR 1): `checkPointsModel(approved, gapData)` runs the formula over the account's approved cards and compares it with eProfiling's own per-area points. `verified` (within 0.5 %): formula as is, "exact". `pwr` (0.7916 of the formula): Previous Work Recognition, factor 1.238, exact. Anything else: `calibrated`, the factor scaled down to the account's points, never up. Under 50 formula points approved: `unchecked`. The content script merges it into `gapData` before measuring CONSTANT and projecting waiting cards; `pointsPerHour` takes the factor as a third argument everywhere.
- **Crossing margin:** 1 % only when the guard verified the account (or found PWR); 10 % otherwise, including a formula account with nothing approved yet.
- **Wording:** Review's points line and every "about" follow the guard; the calculation page says the formula is checked against your own approved points each load.
- **Sign-off dropdown:** the content script asks for `SUPERVISOR` and `EMPLOYER_ADMIN` (one role per request, active only) and returns `{ supervisors, admins }`; the popup shows two groups, never defaults to an admin account unless it is the only choice, and explains an admin account when one is chosen. Either request failing keeps the other; both failing uses the old fallback.
- **Unit detail:** per work area of each open points requirement: points held, waiting (estimate, apart), needed, left, and the extra hours at your support level (`areaPointsGap`, sized as the planner sizes a crossing).
- **Tests:** harness 28 -> 30 checks (29 guard, 30 unit numbers; check 24 now replays at an independent oracle's points; NIL on the formula path pinned in 25), content 5 -> 6 (sign-off groups, the guard on load, PWR end to end). 25 mutants, all killed.

### Rolling multi-line planner (29/10/2026, evening)

*Built before the version bump; nothing sent to eProfiling.*

- **Why:** a walkthrough (29/10/2026) found the planner worked through elements alphabetically, gave each card one line, booked a line against only the element it was aimed at, never planned UEEEL0039's four-area points, dropped hours (a 48 h week became a 6.5 h card) and left weeks with nothing to target without a card. On the maintainer's 29/10 snapshot it closed 4 of 6 open core units in 21 weeks.
- **Rolling queue:** each week ranks the open units (focus, core, fewest cards then hours to close) and walks them: line 1 finishes the closest unit with exactly the hours it needs, the rest of the week becomes lines 2 and 3 for the next units, and the next week starts from the updated state (this batch's earlier cards included). `maxEntries`, `focusUnits` and `excludeAreas` now act on this queue.
- **One line, many elements:** a demonstration line merges the open elements of its area (only the missing ranges added) and is booked against every element it satisfies, once per card (F4 left unconfirmed and unused). Points always moved every unit sharing an area.
- **Multi-area points:** a unit needing points in several areas gets a need in each of its cheapest areas; its needs finish together or climb together, shared evenly, so a week is not put into one area when it can be spread.
- **No lost hours, no missing weeks:** leftovers become ordinary core work (the most-worked core areas) or join the biggest line; a week with nothing to target gets an ordinary card (flagged `ordinary`; the Review list tags it). `forecastFinish` counts only targeted weeks.
- **Plausibility:** a demonstration line is at least a working day and 2 h per range and carries at most 12 ranges (from the maintainer's own approved lines: median 10, 75th percentile 14). Activities unchanged (never tuned for points); MINIMAL as configured.
- **Waiting cards:** `pendingEntrySatisfies` accepts any of an element's allowed areas (it took only the first, so a waiting line in an element's second area was not counted).
- **Result on the snapshot (21 deleted weeks, 48 to 50 h, MINIMAL):** all six open core units close by week 11 (UEEEL0014 week 1; 0003, 0008, 0018 week 2; 0012 week 3; 0039 week 11, limited by its 782 points); every card has 2 or 3 lines; every card adds up to its week; weeks 12 to 21 are ordinary cards. September fixture: 17 targeted cards to finish (was 51); July: 54 (was 85).
- **Tests:** harness 30 -> 31 (check 31: multi-line card, sizing, multi-element booking, rolling, multi-area points, no lost hours, ordinary weeks, options, plausibility, September); checks 6 and 24 now count demonstrations by the independent oracle over every line; checks 11, 15, 16, 19 to 23, 25 to 27 and 30 adapted to multi-line cards and ordinary weeks. 15 mutations, each caught (`mutate.js`, `mutation-results.md`). Content 6 checks unchanged and green.

### Confetti on a clean send (29/10/2026)

*Built before the version bump; nothing sent to eProfiling.*

- **What:** when "Send it" goes through cleanly, the Result screen opens with a short confetti burst (about 2.6 s, fading over the last 0.7 s) from the "Sent." tick plus a rain from the top, over the whole popup. Purely for the moment; the summary, projections, Done and the support card are unchanged and usable underneath.
- **When:** at least one card sent, none failed, login held (`!resp.aborted`). A partial send, an aborted send or a transport failure gets none. Once per batch (`celebrated` holds the `batchResult` already celebrated). Skipped under `prefers-reduced-motion: reduce`.
- **How:** `celebrate()` in `popup.js`, hand-written canvas (no library, nothing remote, no new permission). A fixed `canvas.confetti` (z-index 90, `pointer-events: none`, `aria-hidden`), brand colours (steel blue, green, amber) plus blue, orange, gold and pink tints, frame-rate independent. It cancels its frame and removes itself at the end; a failed `getContext`, a drawing error or frames that stop arriving (safety-net timer) all end in no canvas and no error.
- **Tests:** no popup unit harness exists, so a render script drives the real `submitBatch()` in headless Chrome with a stubbed background and a stepped `requestAnimationFrame`: 21 checks, 10 mutants all killed. Harness and content tests unaffected (popup only).

### Calculation page copy, docs drift pass, manual send (29/10/2026, night)

*Built before the version bump.*

- **"How Smart Batch calculates", section 3** still showed the old score table (100,000 / 25,000 / 8,000 / 1,500) and "split hours", which the rolling planner no longer uses. Rewritten in plain words: the queue (units chosen first, core, closest to done), line 1 to the closest unit and the rest of the week to the next ones, one line counting for several requirements, multi-area points, no hours lost, ordinary weeks marked on Review. Info's step 3 now says "aimed at the units closest to finishing". Text only (`popup.html`); tests unaffected.
- **Manual send (live, at the maintainer's instruction, not through the extension):** 14 cards for the weeks of 18 Aug to 17 Nov 2025, built by this planner (MINIMAL, two or three lines each, 48 h weeks), were each date-checked with `POST /cards/validate` and created with `POST /users/{id}/cards`, nominated to the employer's admin account (EMPLOYER_ADMIN): all 200, status SUBMITTED. Weeks 22 Dec 2025 and the 2026 weeks were held back, and the two draft weeks (24 Nov 2025, 19 Oct 2026) left alone. If approved as sent, the independent replay closes all six open core units (UEEEL0003, 0008, 0012, 0014, 0018, 0039); **unverified until approval**, and UEEEL0039 clears its three areas by under a point each (all 14 approved 20/11/2026). [Change Log](eprofiling-changes.md) 29/10/2026 (night).
- **Docs:** drift pass against the code (counts, status lines, the old scoring description, payload and supervisor sections, backlog); `algorithm.md` gained a worked example of the rolling planner on the maintainer's account.

## v1.4.1 - Monthly-card organisations, stop on a batch-wide refusal, a log that explains itself (05/11/2026)

*Manifest 1.4.1 on 05/11/2026.*

**Why:** a user on v1.4.0 sent 44 weekly cards and every one came back `400 "Monthly card should start 1st of Month and end on the last day of the month."`. The user's RTO uses **monthly cards**: eProfiling's RTO setting "Allowed Card Duration" is ANY, WEEKLY or MONTHLY (its RTO manual and the web app's card form, read offline), and reaches the apprentice as `card_submission.card_duration` on the card summary. Smart Batch never read it and always builds Monday to Sunday cards. Pre-flight could not catch it: eProfiling's date check only tests overlap, and the 8 pre-flight "problems" were warnings (their texts were not logged).

**In short (What's New):**

- **Monthly-card organisations are told, not failed:** Connect shows a calm note with eProfiling's own setting, "Set up the batch" is off, nothing is built or sent, and the user is asked to send the log so monthly cards can be added. Weekly and any-dates (ANY) organisations are unchanged; an account where eProfiling does not say is treated as weekly.
- **Pre-flight** gets a blocking problem for such an account, so Review can never say "ready to send".
- **The send stops early** when eProfiling refuses a card as a monthly card (after one request, not 44), or when the first two cards are refused with exactly the same message; the rest are "not sent" and the Result screen says why, in plain words and eProfiling's own. "Nothing sent." replaces "Sent." when nothing went in, with no projection and no confetti. Other failures are unchanged.
- **Download log:** one account line (qualification code, card period, missing weeks and months, points model, the names of the organisation settings switched on, the summary's field names), the pre-flight problem texts with counts, identical card failures on one line, room for 200 lines. Still no names, ids or tokens.
- **Dates (audit, item 2 of the report):** two holiday-calendar editions that meet inside a week now cover it together (one edition had to hold the whole week); a missing week that overlaps the chosen range is offered, so an apprenticeship that began mid-week no longer loses its first week under "All missing weeks". Everything else checked and held: see the report.
- **Verification:** harness 32 to 34 checks (33 card period, refusals and log lines; 34 a 44-week batch across DST and the year end, day counts and calendar coverage in Adelaide, Santiago and UTC), content checks 7 to 11 (the load carries the period; the send stops after 1 or 2 requests; the popup's note, guards, Result screen and log on a stub DOM; missing-week range and "last Sunday" across DST). Mutation test: 30 of 30 mutants killed. Screens rendered with `tools/render-popup.js` (`connect-monthly`, `review-monthly`, `result-stopped`).

## v1.5.0 - Period-aware cards: weekly, fortnightly or monthly per account (05/11/2026)

*Manifest 1.5.0 on 05/11/2026. **Not tried on a real monthly or fortnightly account**: the `missing_month_values` format, eProfiling's hour limit on a long card and any fortnight rule are unverified; the first-card check below makes the worst case one refused request.*

**Why:** v1.4.1 only stopped monthly-card accounts. The maintainer wanted Smart Batch to work out how each user submits and build the right cards, and a reviewer asked why pre-flight did not catch or fix the monthly refusals (it only asked eProfiling about overlapping dates; nothing read the card period).

**What's New (store text, under 500 characters):**

> Smart Batch now works out how your RTO wants cards: weekly, fortnightly or monthly. It reads eProfiling's card setting and your own recent cards, builds calendar-month or fortnight cards when that is what you submit, and says what it found and why. Before anything is sent it checks every card's dates and fixes them if needed, and it sends one card first so a problem costs one card, not all of them. The Hours screen now fits, Leave column included.

**In detail:**

- **Detection** (`detectCardPeriod`, pure): two sources, both reported with the decision and a confidence. eProfiling's setting `card_duration`: MONTHLY means calendar-month cards and WEEKLY weekly cards (high); ANY or not given follow the account's 8 most recent approved or waiting cards (7 days Monday-Sunday = week, 14 days from a Monday = fortnight, the 1st to the last day = month): the majority wins (medium), a tie, odd cards or no cards give weekly cards (low, said so). Fortnights only under ANY and only when the cards line up on the same fortnights (low); otherwise weekly. A value Smart Batch does not know needs 3 or more recent cards that all agree on a week or a month, else it stops as v1.4.1 did.
- **Periods** (`buildPeriods`): weekly accounts use eProfiling's missing weeks exactly as before (output byte-identical to v1.4.1, harness 40). Monthly accounts use eProfiling's `missing_month_values` (read as "<year>-<month>", the way eProfiling's own dashboard reads it); if it lists none, the months its missing weeks touch (eProfiling's date check then drops months that already have a card). Fortnightly accounts pair missing weeks on the account's fortnight; a half whose other half already has a card goes as a week. A month or fortnight still running is never filled; a first month the apprenticeship starts inside counts from the start date.
- **Hours:** the normal week over every real day of the period (28 to 31-day months, part months), calendar days off by date, the shortfall as Leave/Training. The Hours step shows a month as one row of weekday boxes ("every Monday of this month") with its days off listed under it, a fortnight as two rows of days. A fortnight card gets one more work line, a month two more (demonstrations count once per card).
- **Hours grid layout fix:** fixed columns sized to the popup, compact labels; the Leave column was cut off in v1.4.x (store screenshot, video at about 49 s). Fits for week, fortnight and month layouts (`tools/render-popup.js` `CHECK=1` measures it in Chrome; content check 12 guards the CSS).
- **Self-healing pre-flight:** the built cards' dates are checked against the period rule before eProfiling is asked; cards that break it are rebuilt with the right period instead of blocking (`healPlan`), then eProfiling's date check gets each card's real start and end. A card that still breaks the rule, or a period that cannot be worked out, blocks Send. Review says which period, why, and what is unverified.
- **Hour limits:** a weekly card keeps eProfiling's 70 h flag. A fortnight or month card is flagged (a warning, never a silent change) over the largest card of that period the account already had accepted, or, with none, over 10 h a day of its length, marked unverified.
- **First-card check (canary):** the first card is sent alone. Refused for its dates, period or hours, or stored with other dates than were sent, the send stops there: nothing else is sent or retried, and the Result screen says why. The v1.4.1 stops (monthly refusal, two identical first refusals) stay.
- **Plan options:** "Card period" (automatic, weekly, calendar month) only where the RTO accepts any dates (ANY); elsewhere eProfiling's setting decides and the field says so.
- **Download log:** a `period` line (decision, setting, history counts, fortnight start, hour cap and whether it is verified), a `scan` line and a `preflight_heal` line. Dates and counts only.
- **Verification:** harness 40 checks (35 detection, 36 period dates incl. Adelaide / Santiago / UTC, 37 monthly hours on the real SA 2026 calendar, 38 planning incl. the check 24 no-double-up replay on monthly and fortnightly waiting cards, 39 pre-flight / self-heal / hour cap / canary, 40 weekly byte-identical regression), content 12 checks (check 10 updated: monthly no longer blocks, an unknown period still does; 12: load, scan and the canary end to end). Mutation test: 50 of 50 killed. End-to-end popup smoke test in headless Chrome for weekly, monthly, fortnightly and self-heal accounts (`flow-smoke.js`). Synthetic fixtures `period-monthly.json`, `period-fortnightly.json`.

## Next

- **Verify on a real monthly or fortnightly account** before relying on it: the `missing_month_values` strings, an accepted card's dates and hours, and a first canary send.
- **Trade-agnostic generalisation.** Still two electrician-shaped assumptions (`/non simulated/i` track match; `coreWorkAreas` / `electiveWorkAreas` grouping) and the published formula is wired only for UEE30820 / UEE33020; other trades keep the measured model until their specification is read.

## Navigation

[Documentation Index](README.md) · [Architecture](architecture.md) · [API Reference](api-reference.md) · [Frontend Reference](frontend.md) · [Chrome Store Compliance](chrome-store-compliance.md)

## v1.7.1 - Info screen wording (12/12/2026)

*Manifest 1.7.1. Text only.* The Info and Result screens no longer say the tool is made by a "4th-year sparky", because the developer has finished the apprenticeship. The store listing's last line says the same. No code or behaviour change.

## v1.7.0 - Days-off calendar built in (12/12/2026)

*Manifest 1.7.0. No permission change. Harness 56, content 15.*

**Why:** Smart Batch is going public as source-available code, and the popup carried a DataQuoll key in readable source that every fork would reuse. Smart Batch only fills past weeks (up to last Sunday), so it never needs a live calendar: a bundled one covers every user.

- **`lib/calendar-data.js`** holds public holidays, RDOs and industry shutdowns for all eight states (1,307 days, 132 KB): 2024 to 2027 for every state except WA (2026 to 2027) and ACT (2024 to 2026), the editions DataQuoll holds. `popup.html` loads it before `algorithm.js`; `loadCalendar(state)` returns the state's entry in the same `{ editions, days }` shape the API returned, so `applyCalendar` is unchanged.
- **Removed from `popup.js`:** `fetchCalendar`, the key, the 24 h cache and the 429 hold. The old cache keys `sb-cal` and `sb-cal-hold` are deleted on load.
- **Yearly refresh:** `DATAQUOLL_KEY=... node tools/build-calendar.js` regenerates the file (one row per line, so the update is a readable diff). Run it when DataQuoll publishes the next year's editions (October to December). The key comes from the environment and is never written.
- **Weeks outside every edition** (before 2024, WA before 2026) stay uncovered and Review says so, as before. A state with no calendar now says "Smart Batch has no holiday calendar for {state}" instead of "Couldn't load".
- **Info screen:** the calendar is built in and nothing is sent; the donation text no longer mentions a calendar service.
- **Privacy:** the only hosts contacted are the two eProfiling hosts. The privacy policy and store listing drop the dataquoll.io paragraph (the attribution link on the Info screen stays: it only opens a tab).
- **Harness 56:** every state present and well formed, SA 2026 rows equal the DataQuoll API response, the Christmas week reads the same from the bundle as from the API fixture (32 h shutdown + Christmas Day off), a 2023 week stays uncovered, `popup.js` sends no calendar request and holds no key, `popup.html` loads the bundle first.
- **Checked in the real popup:** the store-asset generator's Hours screen takes the SA RDOs and Labour Day week off exactly as with the API.
- **Key:** v1.6.x and older installs still call DataQuoll with the old key. Keep it working until v1.7.0 is live and old installs have updated; revoking it then only gives those installs flat hours with a warning.

**Store "What's New" (under 500 characters):**

> Public holidays, RDOs and shutdowns for every state are now built into Smart Batch, so it no longer contacts any calendar service. Nothing leaves your browser except your own requests to eProfiling. Days off work the same as before.

## v1.6.1 - Only names the card form offers (24/11/2026)

*Manifest 1.6.1. No new permission, no new request (the card-form catalogue was already read since v1.3.0). Harness 55, content 15, mutation 18 / 18.*

**Why:** on 24/11/2026 two users' v1.6.0 sends were blocked by the pre-flight. Smart Batch had copied work-area and activity names straight from the qualification record, and the record does not always spell them as the card form does: `Test and Connect LV machines` (the form: `...LV Machines`), `Any` written as a work area, `Fault Find / Repair Amplifiers` (not in that user's form), and activity names squashed or split in two (`Select wiring /equipment`, `Report / respond to` + `workplace incident`). The first user said the area IS in the form when he files by hand: it is, with a capital M.

- **Card-form names** (`canonicalNames`, applied once in `content.js` before the waiting cards are folded in): re-cased names take the form's spelling (eProfiling credits those elements with cards in the form's spelling, so it compares names without case); two area names run together become both areas; split activity fragments become the one activity; activity names the form does not list are left out (eProfiling credited 707 cards to elements naming "Access permit with LV isolations", and none carried it).
- **"Any" work areas:** such an element is met by a line in any area, so it rides on the week's other lines or gets a line in the apprentice's usual core area; `Any` is never written. Waiting cards in any area count for it, `;` and Leave/Training cards included, as eProfiling counts them.
- **Areas the form does not offer** are never planned. An element (or points requirement) with no offered area is not planned and its unit is not counted as closing; Review and the unit detail say "eProfiling's card form doesn't offer any work area this requirement allows, so Smart Batch can't plan it". On the maintainer's account every element keeps at least one offered area.
- **Second line of defence:** given the catalogue, the planner itself never writes an area the form lacks. The pre-flight stays as the safety net.
- **Download log:** a `names` line (areas re-cased, joined names split, Any elements, areas not offered, requirements with no offered area, activities mapped and dropped).
- **Unchanged:** an account whose names already match the form plans byte-identically (harness 55 on July, September and the 20/11 account; every v1.6.0 scenario identical, `identity-v160-output.txt`); with no catalogue, everything is exactly v1.6.0.
- **Not verified:** how eProfiling reads the malformed activity names (the credited cards carry the form's names); whether a card in one half of a joined area name counts; whether an area the form does not offer can be added; the equipment range `Any` (looks like "any range"; Smart Batch still lists it as a range name, unchanged).

**Store "What's New" (under 500 characters):**

> Some qualification records spell work areas and activities differently from eProfiling's card form, so Smart Batch could plan a line the form doesn't offer and the checks stopped the send. Smart Batch now uses only the work areas and activities your card form offers. "Any" requirements go on your normal work, and if the form offers no work area for a requirement, Smart Batch tells you instead of blocking the send.

## v1.6.0 - Every record of the qualification (20/11/2026)

*Manifest 1.6.0. No new permission, no new request (the records come in the payload already read). Harness 49, content 14. Independently reviewed in two rounds.*

**Why:** on 20/11/2026 the maintainer's account read 11 of 11 core units complete on "UEE30820 - Non Simulated", so Smart Batch said done. The same payload also holds plain "UEE30820", and it is not a copy: it holds the full unit (UEEEL0008: 28 demonstration elements against 4), and 9 core units were still short on it. The eProfiling dashboard marked its Equipment Range red.

- **Reads every record** (`gapDataFromRecords`, `companionIndices`): the Non Simulated record stays primary, every other record with the same base code is a companion. The CORE gaps of every record are planned. Each gap is tagged with its record and has its own `gapIndex`, so one line that satisfies the same element in both is booked against both. A companion's electives are never planned (the full record lists the whole elective catalogue). A unit is complete only when complete in every record.
- **Connect** lists each record under the hero ("Workplace record: Complete, 11 of 11" and "Full record: 9 core units short"). The hero covers the core units of both records, each at its lower bar. The unit detail says where the unit stands in each record and tags each requirement with its record. A requirement eProfiling gives no name is shown as "Requirement N (no name in eProfiling)".
- **Unit progression requests** go to each record with its own id and unit code (`unitProgressionRequests`).
- **Percentages capped at 100** (the full record reports up to 350 %, which read as a 124 % average).
- **"At least three of the following":** a range list with no `minimum_equipment_range_occurrences` takes `minimum_grouped_equipment_range_occurrences` as its minimum (full record only; eProfiling's own `element_met_cards` agree offline, 7 elements). Before, one range was taken as enough.
- **Download log:** one `records` line with each record's code, core complete / total and open core units (`diagRecordsLine`).
- **Waiting cards are matched with the planner's own activity rule** (round 2, `activitiesSatisfy`): a waiting line without an element's role-specific activity no longer counts toward it. Against eProfiling's own `element_met_cards` the waiting-card over-credits fall from 62 card-element pairs to 2 on the full record (both on an elective) and from 2 to 0 on Non Simulated. This path runs on one-record accounts too: none of the 8 baseline scenarios changed (September's 17 waiting cards list every activity their elements need); the reviewer's synthetic "Nov reopened" account projects 3 UEEEL0039 gaps lower.
- **Only ACTIVE records are companions** (round 2).
- **Opt-in electives** (round 2): Plan options lists the full record's open electives under "Electives on your full record", all unticked, started ones first ("Show all electives" for the rest). A ticked elective is planned after the core units with the same matching rules (`withElectives`), shown on its own row in Review, remembered on the device (`sb-electives`) and named in the Download log (`electives` line). Unticked ones are never planned. Connect and every core figure stay core-only.
- **One-record accounts:** a Non Simulated-style record (no percentages over 100, no grouped minimums) plans byte-identically to v1.5.1 (harness check 41, 8 scenarios hashed before any change). A lone full record plans the same cards, but its progress and unit detail change (percentages capped, grouped minimums read).
- **Not verified:** whether the RTO signs off on the full record or the Non Simulated one, and whether eProfiling matches equipment ranges on the full record exactly as on Non Simulated (the planner treats both the same way). Electives on the full record are planned only when the user ticks them.

**Store "What's New" (under 500 characters):**

> Smart Batch now reads every record of your qualification. Some profiles hold a workplace record (Non Simulated) and the full record, and eProfiling counts each one on its own. Smart Batch now plans the core units of both and shows each record on the first screen. In Plan options you can tick electives from your full record, and they are planned after your core units. Cards waiting for approval are checked more strictly, and unit percentages stop at 100.

## v1.5.1 - "Weekly / fortnightly / monthly submission detected" on Configure (06/11/2026)

*Manifest 1.5.1. Popup-only change; no planner, no API, no new permission, no new data. Harness 40, content 12 unchanged and passing.*

**Why:** the maintainer wanted the user to see what Smart Batch detected, where they pick "All missing weeks / Pick dates", and wanted the Info screen and store text to say how the pre-flight now adapts.

**What changed:**
- **Detected badge** at the top of the Configure weeks card: "Weekly / Fortnightly / Monthly submission detected" with the reason underneath (`det.reason` from `detectCardPeriod`). Green when eProfiling's own setting decided (high confidence); amber when it was worked out from the account's recent cards or a fallback, so the user can check it. Under an ANY RTO, changing Plan options "Card period" updates the badge ("Weekly cards chosen"). Hidden when the period is blocked (those users never reach Configure).
- **Info screen:** "The checks adapt to you" paragraph (detects the period, checks every card against it, rebuilds cards that break it, first card alone) and the "Checks, then sends" line now says "against your own weekly, fortnightly or monthly rule, and fixed if it doesn't fit".
- Accuracy note: the fix happens in the **pre-flight, before anything is sent**. Mid-send the safeguard is the first-card check: a refusal stops the rest. It does not rebuild and retry mid-send.

**What's New (store text):**

> Smart Batch now tells you which card period it detected: weekly, fortnightly or monthly, shown on the Configure screen above your missing weeks or months. The checks adapt to it: before anything is sent every card is checked against your rule and rebuilt if it doesn't fit, and the first card goes alone, so a refusal stops the batch.

