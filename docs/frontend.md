# Frontend Reference - Smart Batch Popup

**Companion docs:** [Architecture](architecture.md) · [API Reference](api-reference.md) · [Algorithm](algorithm.md)

The deep reference for Smart Batch's popup UI: the wizard state machine, per-screen behaviour, validation, safe DOM conventions, and the light "Daylight" design tokens. Verified against source at **v1.1.0** (13/09/2026 - the submission build covering v1.0.8-v1.1.0). Files: `popup/popup.html`, `popup/popup.js`, `popup/popup.css`.

The popup consumes a slim `gapData` object and a `batchResult` from the content script / planner (see [Algorithm](algorithm.md)); it never calls the eProfiling API directly and never sees the raw ~5 MB payload. Since v1.0.8 it makes at most one external call of its own per scan: the DataQuoll industry calendar (`loadCalendar` / `fetchCalendar`, see Screen 2), which receives only the chosen state and a date range and is cached in the popup's `localStorage` for 24 h.

## Where the popup sits

```text
Popup (popup.js)  <->  Background (background.js)  <->  Content script (content.js)  ->  eProfiling API
Popup (popup.js)  ->  lib/calendar-data.js   (v1.7.0: the days-off calendar is bundled; v1.0.8 to v1.6.1 fetched it from dataquoll.io)
```

`popup.html` loads exactly two scripts, in order: `../lib/algorithm.js` (the pure planning module, exposing `applyCalendar`, `applyHours`, `generateBatch`, `LEAVE_AREA`, `pointsPerHour`, `forecastFinish` and the rate tables as globals) then `popup.js`. No build step, no framework, vanilla DOM. Fonts (DM Sans + JetBrains Mono) are bundled locally as WOFF2.

## The wizard: five steps plus an out-of-band Info screen

Six `.screen` panels; five are wizard steps. Info is reached from the header `?` and does not advance the flow.

| Screen id | Step | Purpose |
|---|---|---|
| `screen-connect` | 1 Connect | Detect the eProfiling tab, load data, show current standing |
| `screen-configure` | 2 Configure | Collect the eleven inputs (range, supervisor, Mon-Fri hours, supervision, weekends mode, Sat hours, Sun hours, state, three days-off toggles), scan for missing weeks, load the holiday calendar |
| `screen-hours` | 3 Hours | One row of seven day boxes per missing week (v1.1.0; a fortnight two rows, a month one row of weekday boxes, v1.5.0); edit, re-total, then plan the cards |
| `screen-review` | 4 Review | Show the planned batch and its core lift, confirm |
| `screen-result` | 5 Submit | Submit cards, report outcome, show projections and the support prompt |
| `screen-info` | (none) | "How it works", opened via the header `?` button |

`STEP_MAP = { connect: 1, configure: 2, hours: 3, review: 4, result: 5 }` drives the step indicator; step 5's node reads **Submit** even though its screen id is `result`. (The header comments in `popup.js` and `popup.html` still say "5-screen flow" and label Result "Screen 4" - stale comments, not behaviour.)

### Screen navigation and step indicator

`showScreen(id)` is the single entry point: it swaps `.active` onto `screen-${id}`, records `previousScreen` when entering `info` (so Info's Back returns you), calls `updateStepIndicator(id)`, and moves keyboard focus to the first interactive element inside a `requestAnimationFrame` with `{ preventScroll: true }`.

`updateStepIndicator(screenId)` reads `STEP_MAP`; for the unmapped Info screen it hides the step row (`.hidden`). Otherwise it marks each `.step-node` `active` (current) or `completed` (earlier), and each `.step-line` `completed`. The step indicator is now a slim row of **dots** (`.step-dot`, 8px) - active dots are steel-blue (`--brand`), completed dots green (`--go`); only the active node shows its label.

## Messaging helpers

| Helper | Sends | Used for |
|---|---|---|
| `sendToBackground(payload)` | `{ target: 'background', payload }` | Data ops: `LOAD_ALL_DATA`, `FIND_MISSING_WEEKS`, `SUBMIT_CARDS` |
| `findExemplarTab()` | `{ type: 'FIND_EXEMPLAR_TAB' }` | Tab discovery on Connect |

Full message shapes live in [API Reference](api-reference.md).

## State shape

A single module-level `state` object, populated by Connect and read by later screens:

| Field | Meaning |
|---|---|
| `user` / `userId` | The eProfiling user record and their id |
| `gapData` | eProfiling's own progress and exact unmet requirements, reduced to a slim object. The single source of truth for every progress number and gap the popup renders |
| `hasRichData` | Gate: did eProfiling return the detailed per-unit data? Everything downstream requires it |
| `qualifications` | `{ selected, index, all }` |
| `supervisors` | Map of supervisor id -> display name (SUPERVISOR role, or the card-history fallback), for the Configure dropdown |
| `adminAccounts` | Map of id -> name for EMPLOYER_ADMIN accounts (v1.4.0, 29/10/2026): cards can be sent to them, they pass them on to a supervisor. Never the default unless they are the only choice |
| `totalApproved` / `totalSubmitted` | Card counts (retained in state but no longer displayed on screen) |
| `employerState` | The employer organisation's `state` (lowercase, e.g. `sa`) from `user._resolvedState`; pre-selects the holiday calendar |
| `missingWeeks` | Authoritative missing weeks from eProfiling's own summary, annotated by `applyCalendar` after a scan and re-totalled by `applyHours` when the Hours step continues (`worked[7]`, `hours`, `offHours`, `offDays`, `offWeek`, `uncovered`) |
| `config` | `{ supervisorId, supportFloor, jurisdiction, skipPublicHolidays, skipRdos, skipShutdowns, hoursMode, dayHours, hoursPerWeek }` - set on scan, passed to the planner. `dayHours` is the seven-day normal week (Mon..Sun: weekdays = Hours a week / 5, weekend from the Sat/Sun boxes, or 0 in `weekend` mode); `hoursPerWeek` is its total; `hoursMode` is `auto` \| `weekend` \| `manual` |
| `calendarAttempted` / `calendarFailed` / `calendarCovers` | Whether the calendar was wanted this scan (any "Days off" toggle on; since v1.7.0 `loadCalendar(state)` reads the bundled `CALENDAR_DATA`), whether it came back `null` (the state has no bundled calendar -> flat hours + amber warning), and the `{ from, to }` span of the editions' `covers` (or `null`), quoted in the uncovered-weeks note |
| `batchResult` | Output of `generateBatch(...)`: `cards`, `plan` (one row per card; `entries[]` lists each work entry with its hours; leave-only weeks carry `leave: true`), `progress` (`approvedNow`, `onceApproved`, `remaining`) and `pointsPerCardEstimate` |

**Remembered settings** live in the popup's own `localStorage` (extension origin; needs no `storage` permission): `sb-state`, `sb-skip-ph`, `sb-skip-rdo`, `sb-skip-shut`, `sb-hours`, `sb-hours-mode`, `sb-sat`, `sb-sun` (the `SETTINGS` map). `restoreSettings()` applies them in `initConfigure()` (state falls back to `employerState`; a select is never set to a value that is not one of its options), and one `change` listener per control (`rememberSetting`) saves them. The same storage holds the calendar cache `sb-cal` (`{ jurisdiction, from, to, at, data }`, 24 h TTL) and the rate-limit hold `sb-cal-hold` (a timestamp from a 429's `Retry-After`). Every read/write is wrapped in `try/catch`.

There is deliberately **no** `qualData` / `approvedPoints`; those belonged to the deleted local model. All figures come from `gapData` (see [eProfiling Completion Model](eprofiling-model.md)).

## Safe DOM building

All dynamic content is built with helpers, never `innerHTML` string interpolation:

- `elWith(tag, className, text)` - creates an element and assigns `text` via **`textContent`**. Every API-derived string (unit codes, work areas, supervisor names, dates) flows through here, so it can never be parsed as markup.
- `progressBar(container, label, current, max, extra)` - a labelled bar used on the Result projections. Fill class by threshold: `fill-green` at 100%+, `fill-orange` at 70%+, else `fill-red`.

`innerHTML` appears only as `= ''` clears and when building the supervisor `<option>` list (program-controlled values). No untrusted string is ever assigned as HTML.

## Screen 1: Connect

`initConnect()` runs on `DOMContentLoaded` and again on **Done**.

1. Show the spinner; hide the not-found and found panels.
2. `findExemplarTab()`. No tab -> **Not logged in** card with an **Open eProfiling** button (`OPEN_EXEMPLAR`, then `window.close()`).
3. `LOAD_ALL_DATA`. On failure, the not-found panel shows; if the error contains `'Not authenticated'` the copy becomes a log-in prompt.
4. Fill the user strip: name (`first_name||firstName ...` fallback to email), qualification description, employer.
5. If `hasRichData` is false, show `#qual-unsupported` and keep **Set up the batch** disabled. Otherwise render the progress overview and enable the button.
6. **Card period gate (v1.4.1; v1.5.0 `refreshPeriod` / `detectCardPeriod`):** `#period-note` (calm `callout info`) says which period was detected and why when it is not a WEEKLY-setting week (monthly, fortnightly, or a low or medium confidence guess). Only a period that cannot be worked out (`state.cardPeriod.blocked`: an unknown setting with no clear history) shows `#duration-unsupported` (eProfiling's value, "Nothing has been sent", the email, a log link), the missing months line, and keeps **Set up the batch** off. `periodOk()` also guards Configure, `scanAndCalculate` and `submitBatch`. The load logs `account` (`diagAccountLine`) and `period` (`diagPeriodLine`) lines; pre-flight logs each distinct problem text.

**The progress overview** (`renderProgressOverview`) is the hero of the screen:

- A **hero** (redefined in v1.0.8 to match what the RTO quotes): the big figure (`.pct`, ~44px, deep-slate ink) is **`corePercent`%** with "core progress" - per core unit `floor(mean(experience %, demonstration %))`, averaged (maintainer's account: 89%, confirmed by the RTO on 11/09/2026); the sub line reads `N of M units done . X core points . benchmark N . A of B areas at the final benchmark` (mono tabular figures; `coreUnitsComplete` / `coreUnitsTotal`; the benchmark number is eProfiling's `current_benchmark` verbatim; the areas count comes from `coreAreaBenchmarks`), and the **benchmark-segmented bar** (`.bar .track/.fill` green) is filled by `corePercent`; its `.ticks` `B1..B4` gain class `hit` only when **every** core area has reached that tier. Total core points can exceed the 6,000 benchmark while units are still incomplete (maintainer's account: 6,147 points, 2 of 11 units), which is why the old "102% of your ticket" was wrong. Every percentage that reaches the DOM is capped at 100 (since v1.6.0 also at the source, `extractGapData`). **Several records (v1.6.0):** the label reads "core progress, both records", the counts and percentage cover every record's core units, and `recordsBlock` lists each record under the bar (`.recs` / `.rec`: "Workplace record ... Complete, 11 of 11", "Full record ... 9 core units short", the code under the label, the open units on hover) with the note that eProfiling counts each record on its own. One record: nothing changes. Fallbacks: no per-area tiers -> the areas phrase and tick rule fall back to total points; no core units -> a capped points percentage labelled "of benchmark points".
- A **"What's left"** section: a `#core-left-count` counter ("N core units") and one `.left-row` per incomplete core unit (a coloured `.left-dot`, the unit code `.left-code`, and the gap summary `.left-gap` from `unitGapSummary`).
- A `#missing-note`: e.g. "You've got N weeks with no card. Set up a batch and Smart Batch aims every one at the gaps above." (or "All your core units are done. Nice work.").

## v1.3.0 refine (supersedes the layout details below where they differ)

- **Parts:** every screen is built from `.card` (+ `.card-h` heading), `.field` / `.field-row`, `.callout` (`error` / `warn` / `ok`), `.btn-primary` / `.btn-secondary`, and a sticky `.actions` bar at the bottom of each screen. Labels are sentence case. The top bar (`.top`, sticky) holds the brand, the version (`#app-version`) and a five-segment step bar (`#step-segs`, `#step-text` "Step n of 5 · Name"; hidden on Info and the calculation page).
- **Configure:** four cards - *Weeks* (segmented `cfg-weeks-auto` / `cfg-weeks-pick`; auto = `training_start_date` to last Sunday, remembered as `sb-weeks-mode`; pick shows the date fields pre-filled with the same span), *Sign-off* (supervisor, supervision, and `#cfg-note` only when an organisation requires a note, remembered as `sb-note`; `#cfg-rules-warn` when a location is required), *Your normal week*, *Days off* (state + chip toggles) - then Plan options. The old "Missing weeks / Avg pts per card" boxes are gone (they were never on screen long enough to read).
- **Hours -> Review:** `continueFromHours` runs the pre-flight (v1.5.0: `healPlan` first rebuilds cards that break the period rule, then `CHECK_WEEKS` with each period's dates, then `checkCards` with `period` and, for a long period, `hourCap`); Review's `#rev-period` gives the period, why, what is unverified, any rebuild and the hour cap; the send says it is checking the first card, and Result explains a `canary` / `canary_dates` stop with the button spinning; taken weeks are dropped and the batch is regenerated; `state.preflight` feeds Review: `#rev-check` is green when every week is free, red with the reasons (and Send disabled) when eProfiling would refuse a card; warnings join `#rev-warn`.
- **Unit detail:** "Already counting in eProfiling" (`loadUnitCards`, `UNIT_CARDS`, one request per unit, cached).
- **Focus:** each screen opens scrolled to the top with focus on the screen itself (no ring on a random control).

## Screen 2: Configure

`initConfigure()` clears the date fields, rebuilds the sign-off dropdown, then calls `restoreSettings()`. **Sign-off dropdown (v1.4.0, 29/10/2026):** one `<optgroup>` per non-empty group, "Supervisors" (`state.supervisors`) then "Admin accounts (they pass cards on to a supervisor)" (`state.adminAccounts`), the way eProfiling's card form lists both roles. Default (`defaultSignOff`): the first supervisor; an admin account only when there is no supervisor. A choice made earlier is kept when Configure is rebuilt. Choosing an admin account shows `#cfg-supervisor-hint` ("An admin account doesn't approve cards..."); `updateSignOffHint` is the select's `onchange`. The confirm dialog names the account through `signOffName` and adds "which passes them on to a supervisor" for an admin account. Fallback text = truncated id; nothing at all -> "No supervisors found". The chosen id goes to `config.supervisorId` -> `nominated_supervisor` as before. Content check 1 drives this code on a DOM stub.

The **eleven inputs**: `cfg-start-date`/`cfg-end-date` (week range), `cfg-supervisor` ("Who's signing off?"), `cfg-hours` ("Hours a week (Mon-Fri)", default **40** - 8-hour paid days are the industry norm; min 1, max 60, step 1), `cfg-support` (Nil / Minimal / Intermittent (default) / Constant - a **floor**; the planner may raise it per card to meet a demonstration's requirement), the v1.1.0 **Weekends** select `cfg-hours-mode` (`auto` "Same every week" (default) / `weekend` "I'll type Sat / Sun each week" / `manual` "I'll type every day each week"), the v1.1.0 **Sat / Sun hours** boxes `cfg-sat` / `cfg-sun` (default 0; 0-24, step 0.5), the v1.0.8 **State** select `cfg-state` (empty "Pick your state" plus sa/nsw/vic/qld/wa/tas/act/nt; pre-filled from the employer org or the remembered value) and the three **Days off** checkboxes `cfg-skip-ph` / `cfg-skip-rdo` / `cfg-skip-shut` (public holidays, RDOs, industry shutdowns; default on; styled by `.check` so the global uppercase-label and full-width-input rules do not apply). Eight of them are remembered (see State shape).

`scanAndCalculate()` validates in order (both dates; a state when any Days-off toggle is on; a supervisor; hours 1-60 and a whole number; Sat / Sun hours 0-24) with one plain-spoken `#cfg-error` line per failure, then builds `config`: `dayHours = [h/5 x5, sat, sun]` where `h` is Hours a week and the weekend boxes are replaced by 0 in `weekend` mode (typed weekend hours are then extra work, not part of the template). With `.btn-loading` on the scan button it runs **two things in parallel** (`Promise.all`): `FIND_MISSING_WEEKS` for the picked range, and - only when at least one toggle is on - `loadCalendar(jurisdiction, startDate, endDate + 6 days)`. `loadCalendar` returns the cached `sb-cal` payload when it is for the same state, covers the range and is under 24 h old; returns `null` without a request while an `sb-cal-hold` is in force; otherwise `fetchCalendar` asks for the **whole calendar year(s)** the range touches (`from=YYYY-01-01&to=YYYY-12-31`, `category=public_holiday,rdo,industry_shutdown`, `Authorization: Bearer DATAQUOLL_CALENDAR_KEY`, 8 s `AbortSignal.timeout`) and caches the parsed `{ days, editions }`. A 429 stores its `Retry-After` (default 600 s) as the hold; any other failure returns `null`. `state.calendarCovers` is derived from `editions[].covers`. Then `state.missingWeeks = applyCalendar(weeks, cal, config)` (per-week `worked` / `hours` / `offHours` / `offDays` / `offWeek` / `uncovered`) and a first `generateBatch` fills the two stats `stat-missing-weeks` and `stat-points-per-card` (`pointsPerCardEstimate`, "Avg pts per card"). Zero missing weeks is a terminal soft error on this screen. Otherwise `initHours()` + `showScreen('hours')`.

## Screen 3: Hours by day (v1.1.0)

`initHours()` sets `#hours-note` from `config.hoursMode` (what can be typed; a month adds how its weekday boxes work) and renders the `#hours-grid` table: a header row (Week, Mon..Sun, Work, Leave), then one row per missing week - the `.wk` label (`formatWeek`), seven `number` inputs (min 0, max 24, step 0.5) pre-filled from `week.worked` (the normal week with calendar days off zeroed), a `.tot` cell "{hours}h" and a `.leave` cell "{offHours}h" or "-". Which boxes are enabled follows the mode: `auto` none, `weekend` Sat/Sun only, `manual` all seven (`hoursInputs[week][day]` keeps the elements). Every `input` event calls `refreshHoursRow(wi)`, which re-runs `applyHours` on that one row (`readHoursGrid` clamps each box to 0-24, blank = 0) and rewrites its Work / Leave cells. **Work out the cards** (`continueFromHours`) reads every box back, sets `state.missingWeeks = applyHours(readHoursGrid(), config)` - any shortfall against the normal week becomes `offHours` (a Leave/Training entry) and a row worked at 0 h becomes `offWeek` (a leave-only card) - re-runs `generateBatch`, then `initReview()` + `showScreen('review')`. Back (`#btn-back-hours`) returns to Configure; Review's Back returns here. `#hours-error` exists in the markup but nothing writes to it. **v1.5.0:** a fortnight is two rows of days (Work and Leave span both), a month one row of weekday boxes spread over its dates by `fillPeriodDays`, with a `.offs` row of its days off; labels are compact ("7 SEP", "JUL 26"); `hoursInputs[i]` is `{ inputs, weekdays, tot, leave }`. **Layout fix (v1.5.0):** `table-layout: fixed` with a `colgroup` (`c-wk` 46 px, `c-tot` 42, `c-lv` 38, days share the rest; inputs `width: 100%`, max 30 px) so the grid fits the 334 px inside the card with no sideways scroll; before, the Leave column was cut off. `tools/render-popup.js hours|hours-fortnight|hours-monthly` with `CHECK=1` measures it.

## Screen 4: Review

Led by the eyebrow "This batch, once approved". `initReview()` builds:

- **Core lift** (`#rev-core-lift`, the `.lift` component - not `progressBar`): a `.row1` of `from -> to` with a `+gain` pill, an `.of2` line "core points, of {coreMax} (estimate - units close per area)", and a two-layer `.track` (grey `.base` up to the current points, green `.gain` up to the projected, both capped at 100%). `before = approvedNow.corePoints`, `after = onceApproved.corePoints` (the projection sums each card's own per-week estimate; leave entries add nothing).
- **Plain summary** (`#rev-note`): e.g. "Finishes N units, moves M more. K core units to go after this." (or "Chips away at your core, ..."). Leave-only cards are skipped when counting units advanced.
- **Calendar notes** (`#rev-warn`, amber `.warn-msg`, hidden when empty): "Couldn't load the holiday calendar - hours not adjusted this time." when the fetch was attempted and failed; "No holiday calendar covers N of these weeks yet (the SA calendar runs {from} to {to}) - not adjusted for those." when some weeks fall outside every edition's coverage (the span is `state.calendarCovers` formatted d/m/yyyy, omitted when null); and one line per leave-only week: "WK 21 DEC: the SA calendar has every day off - booked as Leave/Training 40h. Untick a 'Days off' box if you worked it."
- **Plan** (`#rev-plan-label` = "N cards, what each does"; `#rev-unit-list`): one `.plan-card` per card - a formatted week `.wk` ("WK 22 DEC"), a second `.wk` with the card's work hours ("16h"; the full week for a leave card), an optional pill tag (`.tag.leave` "leave", `.tag.cross` "crosses mark", `.tag.done` "finishes step" or, since 29/10/2026, a plain `.tag` "ordinary" for a card with nothing left to target), the `.area` (the work area, or "Leave/Training"), a plain `.why` line ("Clears the missing week - no core points" / "Tips N units past the points mark" / "Final sign-off for UNIT" / "Progress toward UNIT" / "Ordinary work in one of your usual core areas (nothing left to aim at)"); a multi-line card (`p.entries.length > 1`, most cards since the 29/10/2026 rolling planner) lists each entry as `.area` "21h · Develop and Connect Control Circuits" with its own `.why` (a crossing entry, v1.4.0 `crossWhy`: "Tips UNIT past the points mark, with at least an hour to spare" on a verified account, "... with a safety margin" otherwise, "... with under an hour to spare" when `e.thin`), then, for any line with ranges, a `.why` "Equipment ticked: A, B, C" (v1.4.0, so the ranges can be checked against the work done; single-line cards too), and, when the week carries `offHours`, a second `.why` "Leave 24h on the same card: Labour Day, RDO" (calendar labels de-duplicated; "under your normal week" when the hours were typed short on the Hours step). The `p.leave` branch is checked first: a leave entry has `unit: null`.
- **Still to go** (`#rev-cards-list`): one `.remaining-row` per remaining core unit with its post-batch gap summary.
- **Check-your-lines reminder** (`#rev-honest`, v1.4.0, static in `popup.html`, directly above the Send bar): a calm `.callout.info` (brand-soft background, `--ink-2` text; added to `popup.css`) reading "Before you send, check every line is work you actually did." / "These cards go to your supervisor and onto your training record. Smart Batch picks work areas and hours that finish your units, but it doesn't know what you did each week. Lines marked \"ordinary\" assume your usual core work." / "Where a requirement takes any one of several equipment ranges, the first one listed is ticked. Change it to the one you worked on. You can edit a card in eProfiling until it's approved." No promotional words, no trademark (content check 7).
- **Thin crossings** (v1.4.0): when the safety hour did not fit in a week (`plan[].thin`), `#rev-warn` adds "N cards (WK ...) pass a points mark with under an hour to spare, because the week had no more room. If a line is shortened before approval, that unit stays open until a later card makes it up."

Submit (`#btn-submit`, "Send it") opens the confirmation modal.

### Confirmation modal

`showConfirmDialog()` interpolates the card count and supervisor name (read live from `#cfg-supervisor`), labels the confirm button "Send N cards", opens `#confirm-overlay`, and focuses **Cancel** (the safe default). Dismissed by Cancel, backdrop click, or Escape. The modal icon is a trade-neutral send/up-arrow (no lightning bolt).

## Screen 5: Result

Three mutually exclusive sub-panels:

1. `#result-submitting` - the progress bar driven by `SUBMIT_PROGRESS` ("Sent card N..." / "Card N didn't go, moving on...").
2. `#result-done` - "Sent." plus an honest summary ("N cards sent for sign-off. They count once your supervisor approves them." / partial / aborted-on-auth-expiry), then `renderProjections()` (core points first, then elective if it changed, then per-touched-area before/after; leave-only cards are excluded from the touched areas), a **Done** button, then the **support prompt** (`.donate-prompt`, a highlighted card, v1.1.0): heading "Built by an apprentice, between shifts"; body "Smart Batch is made by a 4th-year sparky, not a company. Coffees cover the holiday-calendar service, the Chrome Web Store fees and the hours spent keeping up with eProfiling changes, so it keeps working for every apprentice who uses it."; small line "Same tool either way. No pressure."; button "Buy me a coffee" (`#btn-donate-result`, opens buymeacoffee.com in a new tab). Deliberately no price or "free" words - this screen is a store screenshot (Red Nickel).
3. `#result-error` - transport failure with **Try again** (returns to Review, reusing `state.batchResult`).

**Confetti (29/10/2026, v1.4.0).** When a send is clean (at least one card sent, none failed, not aborted on login expiry), `submitBatch()` ends with `celebrate(state.batchResult)`: a hand-written canvas burst from the "Sent." tick plus a rain from above the top edge, about 2.6 s with a 0.7 s fade (`CONFETTI_MS`, `CONFETTI_FADE_MS`), colours `CONFETTI_COLOURS` (brand `#1e5488`, go `#16875f`, pending `#b06f12`, plus `#2f73d6`, `#ee8a1b`, `#f2c14e`, `#e0607e`). The canvas (`.confetti` in `popup.css`) is created on the fly, `position: fixed`, z-index 90 (over the sticky top bar and actions, under nothing else that is open then), `pointer-events: none` and `aria-hidden`, so Done and the support card work during the burst. Rules: once per batch (`celebrated` keeps the `batchResult` already celebrated); nothing under `prefers-reduced-motion: reduce`; nothing for a partial, aborted or failed send; it cancels its animation frame and removes the canvas at the end, on a drawing error, or from a safety-net timer if frames stop arriving; a missing 2D context means no confetti, never an error. No library, nothing remote, no permission. Checked with a headless render script (29/10/2026).

**Done** returns to Connect with a full `initConnect()` re-fetch.

The out-of-band **Info screen** gained a "Holidays, RDOs and shutdowns" section in v1.0.8 (DataQuoll's attribution text with a `#btn-dataquoll-link` to dataquoll.io; that days off go on the card as Leave/Training, what is not applied, since v1.7.0 that the calendar is built in and nothing is sent), a "Support the Developer" section whose copy matches the Result prompt, and its "One line per work area" term states that eProfiling credits each work-area line on its own while a `;`-joined line earns nothing. Its "How it Works" step 3 reads "One to three work lines aimed at the units closest to finishing" (29/10/2026). A "Reading your eProfiling report" section (13/09/2026, `.info-term` rows between How it Works and Key Terms) explains units vs work areas (a unit = floor of the mean of its experience and demonstration halves; the report's "Core units complete" table actually lists the 8 core work areas), the two qualification records ("Non Simulated", the workplace record, vs the full qualification, both read and planned since v1.6.0, the full record's electives never) and what each Connect-screen number counts.

## Design tokens (Daylight, light-only)

Defined in `:root` in `popup.css` (header "Smart Batch - Daylight UI (v1.0.7)"). Light theme only - no dark mode.

| Group | Token | Value | Role |
|---|---|---|---|
| Ground | `--paper` | `#f4f6f8` | body |
| | `--surface` | `#ffffff` | cards, header, inputs |
| Text | `--ink` / `--muted` / `--faint` | `#17202b` / `#63707f` / `#93a0ad` | 3 tiers |
| Line | `--line` / `--line-strong` | `#e7eaee` / `#d5dbe2` | hairlines / borders |
| Brand | `--brand` | `#1e5488` | the one accent: CTAs, active step, focus ring, links |
| | `--brand-hover` / `--brand-soft` | `#194768` / `#eaf1f8` | button hover / soft fills + `.tag.cross` |
| Semantic | `--go` / `--go-soft` | `#16875f` / `#e4f3ec` | progress / done |
| | `--pending` | `#b06f12` | pending / mid states (a muted amber) |
| | `--stop` / `--stop-soft` | `#c0442f` / `#fbeae7` | caution / errors |
| Radius | `--r-sm/md/lg` | 8 / 10 / 14px | |
| Shadow | `--shadow` | `0 1px 2px / 0 1px 3px` black at low alpha | flat, barely-there |
| Font | `--sans` / `--mono` | DM Sans / JetBrains Mono | bundled WOFF2 |
| Easing | `--ease` | `cubic-bezier(0.16,1,0.3,1)` | |

Accessibility: `:focus-visible` is a 2px steel-blue (`--brand`) outline; mouse focus suppressed via `:focus:not(:focus-visible)`. Cards are flat white with hairline borders (no glows or heavy shadows). Numbers render in ink, not colour, with `font-variant-numeric: tabular-nums` via `.mono`.

**Trade-neutral iconography**: the header logo is a checkmark and the confirm-modal icon is a send/up-arrow. No electrical (or any trade) imagery; the only trade-specific thing on screen is the user's own unit codes.

> [!NOTE]
> The prior dark "Amber Signal" cockpit theme is gone from the popup. Amber Signal remains the design language of the maintainer's other products; this popup diverged to Daylight in v1.0.7.

## Status view, "How it's calculated" and the Review panel (v1.1.2 / v1.2.0)

- **Home screen (Connect)** is an identity card (`.who`: initial, name, qualification, employer) over three tabs (`#connect-tabs`): *Overview* (core progress card + the missing-weeks note), *Where this gets you* (`#connect-status`: the unit rows, the forecast, draft warnings) and *Units left* (the list, with a count badge). `selectTab` / `initTabs` handle click and Left/Right arrows (`role=tablist`, `aria-selected`); the "Set up the batch" button stays below the tabs. `renderProgressOverview` and `renderConnectStatus` keep their element ids (`core-progress`, `missing-note`, `incomplete-list`, `core-left-count`, `connect-status`); the tab shows an orange dot when a draft warning exists.
- **Hover and click on a unit square (v1.2.0):** every square is a button; its tooltip says which unit, that it is a core unit, what this row's state means (`STATE_LABEL`) and what is still needed in eProfiling now (`unitGapSummary`); clicking opens `renderUnitDetail` under the rows (click again to close), the same detail the Units-left drop-downs show: state, where you stand (points and demonstrations percent), the points table (v1.4.0, 29/10/2026, from `areaPointsGap`, one row per work area of either experience shape: **Have** = eProfiling's approved points, **Waiting** = the waiting cards' estimate shown apart (`+n`, column only when some area has any), **Need**, **Left** = still short once both count, **Extra** = the hours a line at the chosen support level needs to close it, sized as the planner sizes a crossing, with `~` unless `pointsVerified`; `done` at 0; hover a row for the area after this plan; `.dtable.ud-pts` right-aligns the numbers), each demonstration as a block (have of needed, how: support in words, tasks, where to log it), what this plan does for it, **the best way to close it** (cheapest areas, repeats per card, other units the same area also helps, roughly how many hours and weekly cards), and a link to the unit on training.gov.au (the API has no unit titles).
- **Units left** are drop-downs (`renderUnitsLeft`): state dot, code, what is open, a state label, a chevron; filled from the preview plan, so "where you stand" includes waiting cards and the plan.
- **Plan tab extras:** *Milestones* (which week finishes which unit, `renderMilestones`) and *Where your hours do the most* (`renderFocusAreas`: the work areas still short after the plan, ranked by how many units they help).
- **Plan options** (Configure, a collapsed `<details>`): lines per card (`#cfg-lines`, default 3), "Finish these units first" and "Don't put hours in these work areas" tick-lists built from this account's own open units and requirement areas (`initPlanOptions`); lines per card is remembered. **Electives on your full record** (v1.6.0 round 2, `#cfg-electives-box`, shown only when the account has a companion record): the full record's open electives (`gapData.optIn.units`), all unticked, started ones first (experience or demonstration above 0 %), each with its percent and unit name, and a "Show all electives (N not started)" toggle (`#cfg-electives-all`). Ticks are remembered as `sb-electives` (a JSON list of unit codes) and passed as `config.electives`; the scan logs them (`electives` line). Review plans from `planGd()` (`withElectives`), and its unit squares get a "Chosen electives, after this batch" row; Connect plans from the loaded gapData, so it stays core-only. Review warns when an exclusion blocks a requirement.
- **Unit box colours** (`.pip`): green = done, orange = finished by cards waiting for approval, orange-and-green stripes = finished by this plan, blue = moved forward, dark grey = still to go.
- **`renderStatus(container, gd, result, afterLabel)`** is shared by Connect and Review. One box per core unit in up to three rows: *Now (approved in eProfiling)*, *After your waiting cards are approved* (only when waiting cards finish units; estimate) and *afterLabel* (the batch on Review, "Smart Batch fills your N missing weeks" on Connect). Box states: done, finished by waiting cards (`pend`), finished by this plan (`closes`), moved forward, still to go. Data: `gapData.progress.units`, `result.progress.pending.unitsClosed`, `onceApproved.unitsClosed`, `remaining.units`.
- **Connect (`renderConnectStatus`)** runs after the load with a **preview** config from the Configure defaults (`#cfg-hours`, `#cfg-support`, first supervisor) over all of eProfiling's missing weeks, plus `forecastFinish` from today. Always labelled a preview (normal week, no days off); the Review step uses the real settings. Wrapped in try/catch (`logDiag('connect_status_failed')`).
- **Shared lines:** `forecastLine`, `draftNotes` (drafts from `state.draftWeeks` / the summary's DRAFT count, and missing weeks a draft overlaps), `assumedRateNotes` (hours at the assumed CONSTANT rate), `ratesText`. The Connect panel shows only draft warnings; the assumed-rate lines are on Review and the calculation page.
- **Review** `#rev-how` is built in `initReview` from real values (approved now, waiting cards' estimate at each card's own level, uncounted `;` cards, this batch's estimate, missing weeks available, the assumed-rate lines, the forecast). Hero +gain = waiting + batch.
- **Result screen** lists why up to three cards failed (`#result-fails`, the real eProfiling message). v1.4.1 (`renderSubmitResult`): a send content.js stopped (`resp.stopped`) shows `#result-stop` (why in plain words, eProfiling's message, the email, a log link), "N not sent", **Nothing sent.** with no tick, projection or confetti when nothing went in; identical failures are one log line; the log holds 200 lines.
- **`screen-calc`** is out of band like Info (no step bar); `.calc-link` anchors on Info and Review open it and `calcReturn` remembers where to go back. Its text (rates, estimates, the forecast, drafts) must stay true to the algorithm: update both when the planner changes ([Algorithm Reference](algorithm.md)). Section 3 "How each week's card is chosen" was rewritten 29/10/2026 for the rolling planner: queue order, line 1 to the closest unit, the rest to the next units, one line counting for several requirements, no hours lost, ordinary weeks; v1.4.0 adds "Room to spare" (1 % plus one spare hour when the points are checked exact, from the same week; the plain crossing and a Review note when the week has no room; 10 % where the points are an estimate).
- **Points wording follows the guard (v1.4.0, 29/10/2026):** `ptsModel()` / `ptsCheck()` read `gapData.pointsModel` / `pointsCheck.status` (set by `checkPointsModel` in the content script). `pointsModelLine()` gives Review's line: "checked against your approved cards" (verified), the Previous Work Recognition rate (pwr), "scaled down to your own cards ... estimates" (calibrated; ratio above 1: kept, never scaled up), "too little approved work to check ... estimates" (unchecked). `approx()` adds "about" on any formula account that is not verified. `stdRate` uses the account's factor and the activities a points line is written with.
- **Look at a screen without loading the extension:** `[UNIT=UEEEL0039] node tools/render-popup.js <connect|connect-plan|connect-left|connect-detail|connect-left-open|configure|configure-signoff|review|calc|info> out.png [--no-pending]` renders the real popup in headless Chrome against the September fixture, with the points guard run on its approved cards and a sample admin account (`configure-signoff` opens the dropdown as a list with the admin account chosen; `UNIT` picks the Units-left row to open; v1.4.0: `HEIGHT=3700` sets the window height, `ONLY=rev-honest` hides the screen's other parts except the action bar for a close-up).

## Navigation

[Documentation Index](README.md) · [Architecture](architecture.md) · [API Reference](api-reference.md) · [Algorithm](algorithm.md)

### v1.6.0: several records in the unit squares and the unit detail

- **Unit squares** (`renderStatus`, Connect and Review) cover every record's core units (25 on the 20/11 account). A square's hover adds "Short in: Full record" (`shortIn`) when the account has more than one record.
- **Unit detail** (`renderUnitDetail`): with several records, a line per record under the state (`.ud-recs`: "Workplace record Complete", "Full record 11 demonstrations short"), each requirement tagged with its record (`.rec-tag`), and points requirements prefixed with their record. A requirement with no name in eProfiling reads "Requirement N (no name in eProfiling)".
- **Already counting in eProfiling:** one request per record that lists the unit (`loadUnitCards` over `unitProgressionRequests`), each with that record's own id and unit code, labelled with the record.
- **Download log:** a `records` line after `period` (`diagRecordsLine`).

