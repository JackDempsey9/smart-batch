# Algorithm Reference

**Source of truth:** `extension/lib/algorithm.js` (pure module) and `extension/lib/algorithm.test.js` (validation harness). The v1.0.7 rewrite reads eProfiling's own computed gaps; later versions are in [Changelog](changelog.md). For the external completion rules the code trusts, see [eProfiling Model](eprofiling-model.md); for the endpoints that feed it, see [API Reference](api-reference.md).

`lib/algorithm.js` is ONE pure, deterministic module - no `chrome`, `window`, or DOM access - loaded in three contexts:

- the **content script** (runs `extractGapData` and `projectPendingOccurrences` over the live API payload, in the page context),
- the **popup** (runs `applyCalendar` and `generateBatch` on the slim data returned across messaging), and
- the **Node test harness** (`require`s it directly).

Keeping it pure lets the same code run in all three places and be tested standalone. The old hardcoded `lib/qualifications.js` is deleted.

## The gapData seam contract

`gapData` is the slim, message-safe object that crosses the seam between the content script (page context, has the ~5 MB payload) and the popup (runs the planner). The raw `/users/{id}/qualifications` payload is NEVER forwarded across messaging - `extractGapData` reduces it first. Its exact shape:

```js
{
  pointsModel,           // 'published' (UEE30820 / UEE33020: eProfiling's formula) | 'measured' (everything else), from the qualification code
  progress: {
    coreThresholds,      // number[] core benchmark tiers, e.g. [880, 2460, 4500, 6000]
    electiveThresholds,  // number[] elective tiers, e.g. [60, 160, 300, 400]
    corePoints,          // number - current TOTAL core points (read, not recomputed)
    electivePoints,      // number - current TOTAL elective points
    currentBenchmark,    // number - eProfiling's current_benchmark
    workAreaPoints,      // { [workArea]: points } - per-area points, read directly
    coreAreas,           // string[] - work areas flagged core_work_area
    coreAreaBenchmarks,  // [{ workArea, points, tiers: [{ benchmark, pointsRequired, percent }] }] - per-area tiers, core only (v1.0.8)
    coreUnits,           // string[] - unit codes flagged is_core_unit
    units,               // [{ unit, complete, isCore }] - every unit, sorted
    coreUnitsTotal,      // number - core units in the roster (v1.0.8)
    coreUnitsComplete    // number - core units with no open gap on either track (v1.0.8)
  },
  experienceGaps: [      // Track A: one per unmet criterion, or one per "N work areas required" unit (v1.0.8)
    { unit, isCore, minimumWorkAreas,
      options: [ { workArea, points, pointsRequired, shortfall } ] }
  ],
  demonstrationGaps: [   // one per unmet demonstration element (Track B)
    { gapIndex, unit, isCore, element, workArea, minimumSupport,
      minimumOccurrences, occurrencesMet, roleSpecifics, equipmentCriteria } ]
}
```

The two gap arrays mirror the two completion tracks from [eProfiling Model](eprofiling-model.md): `experienceGaps` = Track A (work-area points criteria), `demonstrationGaps` = Track B (specific elements). Points and thresholds are copied through verbatim - the module never restates approved points from hours: eProfiling computes them server-side. Projections for batches and waiting cards use `gapData.pointsModel` ([Points System](eprofiling-points-system.md)): eProfiling's published formula where it applies, otherwise the measured per-level rates; waiting cards stay estimates until approved.

**Keyed by `gapIndex`** (position across all `elements_not_satisfied` in `demonstration[]` order), never element text: the same text recurs as distinct rows with different ranges. The harness re-flattens the raw payload in the same order.

### Card-form names (v1.6.1, `canonicalNames(gapData, catalogue)`)

The record's own names are not always the card form's ([eProfiling Model](eprofiling-model.md) Rule 3c). `content.js` calls `canonicalNames` once, after the catalogue loads and **before** the points guard and the waiting cards are folded in, so every later step reads catalogue names. Names compare by a key (lower case, letters and digits only):

- **Areas** (`canonicalArea`): an exact name stays; a re-cased one takes the catalogue's spelling; a key made of two or more catalogue keys run together (`splitJoined`, longest part first, Leave-type areas never a part) becomes those areas; `Any` makes the gap `anyArea: true` with no `workAreas`; anything else is `notOffered` and dropped from `workAreas`. A gap left with no area (and not "Any") is `offeredNone: true`. The record's list stays as `rawWorkAreas`.
- **Points options:** re-cased names mapped; any other odd name marked `notOffered` (its held points still count, it is never planned).
- **Activities** (`canonicalActivities`): by key; two neighbouring fragments that join to one catalogue activity become it; anything else is dropped (eProfiling does not require it). The record's list stays as `rawRoleSpecifics`, the dropped ones as `droppedActivities`.
- `progress.workAreaPoints`, `coreAreas` and `coreAreaBenchmarks` are re-cased only. `optIn` (the full record's electives) is mapped the same way.
- A gap whose names all match is returned as the **same object**; no catalogue returns gapData untouched (v1.6.0). `gapData.names` holds the counts for the Download log (`diagNamesLine`).

`projectPendingOccurrences` / `pendingEntrySatisfies`: an `anyArea` gap takes an entry in any non-empty area, `;` and Leave/Training entries included (as eProfiling credits it); every other gap as before.

### dayTemplate, applyCalendar and applyHours (v1.1.0)

`dayTemplate(config)`: the normal week, Mon..Sun (`config.dayHours`, else `hoursPerWeek / 5` on weekdays). `applyCalendar` zeroes enabled days off (below); `applyHours` totals `worked` into `hours`, books the shortfall against the normal week (or month, v1.5.0) as `offHours` (Leave/Training) and flags `offWeek` when nothing was worked. The Hours step edits `worked` and calls `applyHours` again.

## extractGapData(qual)

Reduces one rich qualification object to the `gapData` above. Key steps, in source order:

- **Per-area points, core flags and tiers.** Walks `benchmark_progress.work_areas[]` into `workAreaPoints[area] = points`, pushes `core_work_area` areas into `coreAreas`, and (v1.0.8) copies each core area's `benchmark_progress[]` rows into `coreAreaBenchmarks` as `{ workArea, points, tiers: [{ benchmark, pointsRequired, percent }] }` (from `benchmark`, `points_required`, `apprentice_benchmark_progress_percent`). The popup's B1-B4 ticks and its "N of 8 areas at the final benchmark" line read these.
- **Benchmark thresholds.** From `benchmark_progress.benchmark_points_requirements[]`, matches `grouping === 'coreWorkAreas'` and `'electiveWorkAreas'` to fill `coreThresholds`/`electiveThresholds` (from each `benchmarks[].points_required`) and `corePoints`/`electivePoints` (from the first benchmark's `total_core_work_area_points` / `total_elective_work_area_points`). *This `grouping` string is one of the two remaining electrician-shaped assumptions; other trades may need generalising.*
- **Core unit set.** Unit codes with `is_core_unit` from both `experience.units[]` and `demonstration[]`, deduped. Core units are what complete the qualification.
- **Experience gaps (Track A) - two shapes.** For each `experience.units[]` where `requirements_met` is false: if `criterias_not_met_details[]` is non-empty, each entry becomes a gap: `minimumWorkAreas` (default 1) plus an `options[]` list, each option `{ workArea, points, pointsRequired, shortfall }` where `shortfall = max(0, pointsRequired - points)` - the criterion reads "N points in AT LEAST ONE of these areas". Otherwise (v1.0.8: the "N work areas required" units - UEEEL0005/0014/0039 carry `criterias_not_met_details: null`) one gap is built from `work_areas_not_met_details[]` with `minimumWorkAreas = max(1, (minimum_work_areas || work_areas_met + work_areas_not_met) - work_areas_met)` and the same option shape. `criterionMet` (options at `pointsRequired` >= `minimumWorkAreas`) handles both shapes unchanged.
- **Demonstration gaps (Track B).** For each `demonstration[]` unit, each `elements_not_satisfied[]` becomes a gap keyed by the running `gapIndex`. Captures `element`, `workArea` (first of `element_work_areas`), `minimumSupport`, `minimumOccurrences`, `occurrencesMet`, and `roleSpecifics` (the `role_specific` strings). Equipment is normalised into `equipmentCriteria` (below).
- **Unit roster.** Sorted `units[]`: `complete` if in neither gap array, `isCore`, and `percent` = `floor(mean(experience.percentage_progress, demonstration.percentage))` (eProfiling's per-unit bar); `coreUnitsTotal` / `coreUnitsComplete` and `corePercent` (floor of the mean of core `percent`: the figure the RTO quotes) come from it.

- **Points model (28/10/2026).** `pointsModel = pointsModelFor(qualification_details.code)`: `'published'` when the code starts with UEE30820 or UEE33020 ("UEE30820 - Non Simulated" included), else `'measured'`. Only those two specifications are known to carry the table; the API exposes no factors.

Unit codes are cleaned via `cleanUnitCode` (strips a trailing ` - non simulated...` suffix, case-insensitive) so the same unit reconciles across the experience and demonstration sections, and across records. Unit percentages are capped at 100 (v1.6.0). A range list with no `minimum_equipment_range_occurrences` takes `minimum_grouped_equipment_range_occurrences` as `minOccurrences` when it is above 0 (v1.6.0, the full record's "at least three of the following"), else 1.

### Several records (v1.6.0, `gapDataFromRecords`)

`content.js` passes the primary record (Non Simulated) and its companions (`companionIndices`: same base code) to `gapDataFromRecords`. With no companion it returns `extractGapData`'s own result plus `records`, so a Non Simulated-style one-record account plans byte-identically to v1.5.1 (harness 41; a lone full record plans the same cards but its progress reads capped percentages and grouped minimums). Only ACTIVE records are companions (round 2). With companions:

- The primary's gaps come first with their own `gapIndex`. Each companion's gaps for units core in it (or in the primary) follow, `gapIndex` continuing. Every gap carries `record` (its code). A companion's electives are dropped.
- `progress.units` is the union. A unit is `complete` only when complete in every record, and its percentages are its lowest record's. `coreUnits`, `coreUnitsTotal`, `coreUnitsComplete` and `corePercent` cover every record's core units. Work-area points, core areas and the points model stay the primary's (points are the account's: identical in both records, 20/11/2026).
- `records[]`: `{ code, id, role, label, coreTotal, coreComplete, corePercent, openCore, unitCodes }` for Connect, the unit detail, the Download log (`diagRecordsLine`) and the unit progression endpoint (`unitProgressionRequests`: each record's own id and unit code).
- **Opt-in electives** (round 2): a companion's open elective units and their gaps go to `optIn: { units, experienceGaps, demonstrationGaps }` (tagged `optIn`, units with `name` and `started`), never into the arrays the planner, the counts and the lists read. `withElectives(gapData, chosen)` adds the chosen units' gaps (demonstration `gapIndex` continuing) and the units to `progress.units` as `isCore: false, optIn: true`; the core counts, `coreUnits`, `corePercent` and `records` do not change. No choice returns the same object. `content.js` folds waiting cards into `optIn.demonstrationGaps` too. Being non-core, a chosen elective ranks after every core unit. `diagElectivesLine` writes the Download log line.
- **Waiting-card matching** (round 2): `pendingEntrySatisfies` uses the planner's activity rule (`activitiesSatisfy`, shared with `lineCredits`), so a waiting line must list an element's role-specific activities to count toward it.
- The planner needs no change: gaps are distinct per record, `lineCredits` books a line against every gap it satisfies in any record, and waiting cards fold into every record's gaps through `projectPendingOccurrences`.

### equipmentCriteria normalisation

Each demonstration gap's equipment requirement is folded into one of two shapes:

```js
// simple ranges: need >= minOccurrences of the listed ranges present
{ mode: 'ranges', minOccurrences, ranges: [ 'Range A', 'Range B', ... ] }

// combinations: EVERY combination must hold, each per its AND/OR operator
{ mode: 'combinations', minOccurrences,
  combinations: [ { left: [...], right: [...], operator: 'AND' | 'OR' } ] }
```

`minOccurrences` defaults to 1; a non-empty `equipment_range_combinations` selects `combinations` mode. `equipmentSatisfies(crit, rangeSet)`: `ranges` mode needs at least `minOccurrences` of the listed ranges; `combinations` mode needs **every** combination (`AND`: a hit on both sides, `OR`: either). One matcher for pending projection and generation; the harness oracle re-implements it.

## projectPendingOccurrences(submittedCards, demonstrationGaps)

SUBMITTED (pending) cards count nothing in eProfiling until approved, but planning another card for a gap a pending card already covers is waste. So this function folds pending cards into each gap's `occurrencesMet` (capped at `minimumOccurrences`) for the planner only; eProfiling's own figures are never restated.

Matching is **per entry** (v1.0.8; Rule 1 in [eProfiling Model](eprofiling-model.md) - eProfiling credits every `work_areas[]` entry on its own). `pendingEntrySatisfies(entry, gap)` checks: the entry's `work_area` is non-empty and contains no `;` (a semicolon entry is credited nowhere), is one of the gap's allowed `workAreas` (29/10/2026; before, only the first, so a waiting line in an element's second area was not counted), the entry's `supervision_level` satisfies the gap's `minimumSupport` (via the ladder), and the entry's ranges satisfy `equipmentCriteria` (via `equipmentSatisfies`). A card counts **one occurrence per gap** however many of its entries match (`some`, not a count). *(Conservative: eProfiling may count each qualifying entry, 90 % fit, unconfirmed, finding F4 of the 27/10/2026 API review. Per card never double-books; do not exploit it until confirmed.)* Returns a NEW gap array (no mutation) with adjusted `occurrencesMet`.

## projectPendingPoints(submittedCards, gapData) (v1.1.2)

Estimates the **points** that cards waiting for approval will add. Per entry, `hours x pointsPerHour(level, model, gapData.pointsFactor) x activityFactor(entry, model)`, `model = gapData.pointsModel` (after the guard below). **Published** (28/10/2026): `1.564 x support (CONSTANT 0.6, INTERMITTENT 0.8, MINIMAL 1.0)` x the mean scaling of the distinct listed activities (1.2 / 1.1 / 1.0, Leave-type 0, an unknown real activity 1.0), exact on every fixture area. **Measured** (other qualifications, v1.2.0): INTERMITTENT 1.340571, MINIMAL 1.668267 x the share of the distinct activities that are real work; see [Points System](eprofiling-points-system.md); an entry with no activity, or only Leave-type ones, earns 0; a card with a `;` entry anywhere earns nothing (counted in `skipped`); only areas in `gapData.progress.workAreaPoints` count. Hours at a rate not known (measured path: CONSTANT unless measured on the account, NIL; published path: NIL only) are reported in `unmeasuredHours`. Returns `{ byArea, corePoints, electivePoints, cards, skipped, unmeasuredHours }`, pure. The content script attaches it as `gapData.pendingPoints`; `gapData.progress` stays approved-only.

`generateBatch` starts its working `points` at approved + `pendingPoints.byArea`, so no week is spent on a gap a waiting card will fill. `progress.approvedNow` is untouched (eProfiling's own figure); `progress.pending` = `{ cards, skipped, corePoints, electivePoints, unitsClosed }` (estimates; `unitsClosed` = units already finished by waiting cards, only units with a modelled gap); `onceApproved.corePoints` = approved + waiting + this batch; `onceApproved.unitsClosed` = closed by **this batch only**. A unit listed incomplete with no modelled gap stays in `remaining.units`; a partial `pendingPoints` is normalised to zeros. Waiting cards are matched on area, level and equipment only; the pending figure never replaces eProfiling's own total.

## The points guard: checkPointsModel(approvedCards, gapData) (29/10/2026)

The published formula is trusted only when it reproduces the account's **own** approved points. The content script calls it once on load, before `measureConstantRate` and `projectPendingPoints`, and merges the result into `gapData`. It sums the formula over the approved cards (eProfiling's skip rules: area not on the record, or `;`) and divides eProfiling's total by it: `verified` (within 0.5 %), `pwr` (0.7916: `pointsFactor` 1.238, Previous Work Recognition), `calibrated` (anything else: `pointsModel: 'calibrated'`, factor 1.564 x min(1, ratio), down only), `unchecked` (under 50 formula points). `pointsPerHour(level, model, factor)` takes the factor; `isFormula(model)` covers `published` and `calibrated`. `crossMargin(model, status)` is **1.01 only for verified or pwr**, 1.10 otherwise, and `safetyHours(model, status)` is 1 there, 0 otherwise (the safety top-up, below); `pointsVerified(gapData)` is the popup's "exact" test. Table and numbers: [Points System](eprofiling-points-system.md) section 8. Harness check 29.

## generateBatch({ gapData, missingWeeks, config }) (rolling, multi-line: 29/10/2026)

Plans one card per missing week, oldest first. Each week starts from the state every earlier card left (approved + waiting + this batch), so finished units drop out and the queue rolls on. Returns `{ cards, plan, progress, pointsPerCardEstimate, blocked }` (plus `notOffered` when the card form offers no area for some open element, v1.6.1).

### Setup

- `points` = approved + `pendingPoints.byArea`; `occ` = each gap's `occurrencesMet` (waiting cards already folded in by `projectPendingOccurrences`).
- An element may be logged in any of its `workAreas` (eProfiling's `element_work_areas`) not in `excludeAreas`; none left = `blocked` (reported, never silently dropped).
- v1.6.1: with `config.catalogue`, only areas the card form offers are ever written (element areas, points options, ordinary areas): a second line of defence behind `canonicalNames`. An `anyArea` element joins any line, or opens one in the most-worked core area not yet on the card; `lineCredits` credits it from a line in any area. An `offeredNone` element is never planned and is returned in `result.notOffered` (`{ gapIndex, unit, element, recordAreas, record }`, only when there are any), not in `blocked`; its unit never counts as closing.
- A line's rate is `pointsPerHour(level, model, pointsFactor) x activityFactorOf(deriveActivities(roles))`: the level and activities `buildEntry` writes. `hoursToCross(shortfall, rate, margin, safety)` = `max(1, ceil((shortfall x margin / rate + safety) x 2) / 2)` sizes a crossing: 1.01 plus one safety hour on a verified formula account, 1.10 and none otherwise.
- `pointsNeeds(unit)`: for each unmet criterion, its cheapest `minimumWorkAreas - met` options still short (never an excluded area; a criterion that cannot be met without one is left alone). A "4 of 4 areas" unit such as UEEEL0039 gets a need in every area it lacks.

### The queue

Open units, ranked: focus units, then core, then the fewest **cards** to close (the larger of the most occurrences any element still needs, since a card counts once per element, and points hours / week hours), then the fewest points hours (a standard line at the floor level), then the fewest occurrences, then the unit code. Units the planner cannot move (blocked) are left out.

### Building one card

The queue is walked one unit at a time, so line 1 serves the closest unit and later units get what is left:

1. **Elements.** The unit's open elements that this card does not already credit (most constrained first) join a line in an allowed area: an existing line whose level meets the element's minimum and whose ranges stay within `MAX_RANGES_PER_LINE` (12), else a new line if `maxEntries` (1 to 3, default 3) allows. `rangesToAdd` adds only the ranges still missing, reusing those on the line. A demonstration line gets at least `max(one working day, HOURS_PER_RANGE (2) x ranges)` from the hours still free; if that does not fit, the element waits a week.
2. **Points.** The unit's needs attach to the line in their area (a new line if allowed). If ALL of them fit in the hours left with the safety hour they get it; else, if they fit without it, the plain crossing (flagged `thin`); otherwise they **climb**. Crossing one area of a multi-area unit closes nothing, so a unit's needs finish together or not at all.
3. **Climbing.** After the queue, climbing lines share the hours left evenly (half hours), capped at what they can use. A rate re-check first tops up any finished need whose line changed level or activities (with the safety hour when it fits). A climbing line that passes its mark inside its safety hour takes the rest, in half hours, from climbing lines that cross nothing this week (a donor keeps 1 h, a demonstration line its working day).
4. **Leftover.** Hours are never lost. Lines under 1 h are dropped; with at least a day left and a free line, the rest becomes ordinary core work (the most-worked core areas not on the card, at most `ORDINARY_LINES` = 2), else it joins the biggest line. `targetHours` keeps what the line's targets needed.
5. **Nothing to target.** The week still gets a card: ordinary work on up to two of the most-worked core areas (never an excluded one), flagged `ordinary`. Only with no core area allowed is a week left without a card. Off weeks get `buildLeaveCard`, and a Leave/Training line still rides on any card with `offHours`.

Limits come from the maintainer's 127 approved lines (median 10 ranges, 4.2 h a range). Activities are never tuned for points: the standard list plus the element's named role specifics.

### Booking

Lines are booked in order: points go to the area (every unit sharing it moves), and one occurrence goes to **every** open element the line satisfies (`lineCredits`: allowed area, support, named activities, `equipmentSatisfies`), the way eProfiling credits one line to many elements (82 of 82 single-line cases, 29/10/2026). An element counts once per card however many lines satisfy it: the conservative reading of finding F4 (unconfirmed; nothing depends on per-line counting).

### Safety top-up (29/10/2026, v1.4.0)

On a verified account the 1 % margin is float cushion only, so crossings ended under a point over (UEEEL0039: 600.7, 1000.7, 1000.8). Every line sized to cross a mark now gets `SAFETY_HOURS` (1) more at its own rate (MINIMAL 1.67 points). From the formula that survives any **one** edit to the line: up to 60 minutes trimmed, hours rounded down to the hour, or one 1.2-value activity removed (-1.14 % of a standard line, so up to 88 h). Not covered: a lower support level (MINIMAL to INTERMITTENT is -20 %) or a rejection; the next scan plans the shortfall from eProfiling's own numbers. The hour always comes out of the **same week** (later lines or ordinary work get less; card totals never change). Each entry reports `cushion` (points over the highest mark it passed) and `thin` (under an hour's points to spare), the plan row `thin`; Review flags thin cards. Unverified accounts are unchanged (10 %, no hour). Harness check 32 (mutation-tested).

### Worked example: the maintainer's account, 29/10/2026

21 missing weeks of 48 to 50 h, MINIMAL, 3 lines, six open core units: line 1 of week 1 books 10 elements and closes UEEEL0014; week 2 closes 0008, 0003 and 0018; week 3 closes 0012; UEEEL0039 climbs in its three short areas together and closes in week 11; weeks 12 to 21 are ordinary cards. The old planner closed 4 of 6 in 21 weeks.

### Plan rows and the returned progress

Each `plan[]` row: `week, est, entries, ordinary, thin, closesElement, criteriaCrossedUnits, closesUnits` and line 1's `workArea / unit / element / gapIndex / supervision`. Each entry: `workArea, hours, targetHours, est, pointsPerHour, supervision, unit` (aimed at), `element / gapIndex` (the first element it was aimed at), `ranges`, `credits` (every gapIndex booked), `creditedUnits, crosses, cushion, thin, closesElement, criteriaCrossedUnits, closesUnits, ordinary`. `unitState` / `unitBrief` count an element once per card that credits it, and a line touches a unit through `unit`, `criteriaCrossedUnits` or `creditedUnits`.

`progress.approvedNow` is the untouched `gapData.progress`. `progress.onceApproved` (ESTIMATE): per-area `workAreaPoints`, `corePoints` / `electivePoints` = approved + waiting + every line of this batch (ordinary lines included, leave adds nothing), the threshold arrays, and `unitsClosed` (closed by this batch). `progress.remaining`: `units`, `demonstrationElements` (`need` = occurrences short) and `experienceCriteria`. `pointsPerCardEstimate`: mean of the work cards' estimates, 2 dp.

## forecastFinish({ gapData, missingWeeks, config, from, maxWeeks, period }) (v1.2.0)

How many **more** weekly cards (v1.5.0: or months / fortnights, with `kind`) after the real missing weeks until every core unit is done, and roughly when. Plans the missing weeks, then appends ordinary future weeks (the user's `hoursPerWeek`, no days off), Monday to Sunday, starting on the first Monday on or after `max(day after the last missing week, from)` (`from` is today), up to `maxWeeks` (156). Only weeks that target something count (ordinary weeks do not). Returns `{ weeksAfterBatch, finishDate, finishes, coreLeftAfterBatch, coreLeftAfterForecast }`, or `null` with nothing to anchor the dates. `finishes` is false if the cap is hit, and the UI then says so instead of inventing a date. Pure; shows on the Connect status panel and the Review list, always labelled an estimate.

## Unit brief and plan options (v1.2.0)

`unitState`, `unitBrief` (what the unit detail and Units-left drop-downs render), `areaPointsGap` (points held versus needed per work area, 29/10/2026) and the `maxEntries` / `focusUnits` / `excludeAreas` options are documented in [Unit Brief and Plan Options](algorithm-unit-brief.md). Harness checks 26, 27, 30 and 31.

## Card periods (v1.5.0)

Each account's cards are weekly, fortnightly or monthly (v1.5.0 report, 06/11/2026). **Monthly and fortnightly are untested on a real account.**

- `detectCardPeriod({ cardDuration, recentCards })` -> `{ period, blocked, confidence, decision, setting, history, anchor, reason, notes, message }`. Setting MONTHLY / WEEKLY decide (high). ANY or not given: the 8 most recent APPROVED / SUBMITTED cards (`cardSpans`: dates, status, hours only) vote by `spanKind` (week = Monday + 7 days, fortnight = Monday + 14, month = 1st to last day, else other); the majority wins (medium); a tie, odd cards or none give weekly (low). Fortnight only under ANY and only when every fortnight card is 14-day aligned (`fortnightAnchor`), else weekly. An unknown value: 3+ recent cards all weeks or all months, else `blocked` with the v1.4.1-style message. `overridePeriod` (Plan options) only under ANY, weekly or monthly.
- `buildPeriods(det, { weeks, months, notAfter, trainingStart })`: week = eProfiling's missing weeks, the same array (weekly output byte-identical to v1.4.1, harness 40). Month = `missingMonthsFrom(missing_month_values)` (`parseMonthValue`: "<year>-<month>"), or the months the missing weeks touch (`derived`). Fortnight = missing weeks paired on the anchor; a half whose other half is not missing becomes a `lone` week once its fortnight has ended. Nothing ending after `notAfter` (yesterday); `activeFrom` for a first part month.
- Hours: `periodNormal` (the template by weekday over every date), `calendarPeriod`, `applyHours` (a long period totals its own `normal`), `fillPeriodDays` (the Hours step's weekday boxes for a month). `generateBatch` is unchanged except `entriesFor`: a fortnight one more line, a month two more. `forecastFinish({ ..., period })` appends future months or aligned fortnights.
- Pre-flight: `periodFits` / `cardsMatchPeriod` (the rule per card; a lone week is fine under fortnight), `healPlan` (plan; if the cards break the rule, rebuild from the sources and plan again), `checkCards({ period, hourCap })` (blocking `period` problems; `periodHourCap`: week 70 h, else the account's largest accepted card of that period or 10 h a day, unverified). Send: `canaryStopReason` (content.js, first card only). Log: `diagPeriodLine`.

## Planning invariants (standing rule)

**Plan from the whole profile.** The planner must never see approved cards alone. Supervisors approve slowly, so an apprentice's real state is: approved (eProfiling's own numbers), **submitted and waiting** (estimated points and demonstration coverage), **draft** (counts nothing, may block a week), rejected, and the missing weeks. A planner blind to waiting cards re-targets gaps they already cover and the tool cannot progress the apprentice until a supervisor approves. Standing project rule since 27/10/2026.

| Invariant | Where it is enforced |
|---|---|
| `content.js` `LOAD_ALL_DATA` attaches `pendingPoints` and folds waiting cards into `demonstrationGaps` before the planner runs; drafts are read (never fatal) | content checks 3 and 4 |
| `generateBatch` starts from approved + waiting points; waiting units are reported apart from this batch's | harness 18 to 21 |
| No planned entry targets a points need or an element that approved, waiting or **earlier new** cards already cover (an independent replay; since 29/10/2026 a card takes every element ANY of its lines satisfies, by the oracle); ordinary lines aim at nothing; new cards never rise as more cards wait; waiting + new never exceeds planning from scratch; the replay is proven to catch a plan made while ignoring waiting cards | harness **24** |

Evidence: [Points System](eprofiling-points-system.md) section 7 (ignoring 21 waiting cards: 43 more cards, counting them: 27). v1.5.0: the same replay passes on monthly and fortnightly waiting cards (harness 38).

## applyCalendar(weeks, cal, config)

Annotates the periods with hours from a DataQuoll calendar response (`{ days, editions }`, fetched by the popup, [API Reference](api-reference.md#external-dataquoll-calendar)) and the toggles `skipPublicHolidays`, `skipRdos`, `skipShutdowns`. Each period gains `hours`, `offHours`, `offDays[{ date, label }]`, `offWeek`, `uncovered`. **Coverage:** every day must fall inside some edition's `covers` (v1.4.1, `calendarCovers`); otherwise, or with `cal === null`, the plain template, `uncovered: true`. **Rows:** only `public_holiday`, `rdo` and `industry_shutdown` with their toggle on, on a day the template gives hours; other categories never reduce hours. **Labels:** `RDO` / `Shutdown`, a public holiday keeps its name and wins over a stacked row. A week maps rows by `weekday`; a month or fortnight by date (`calendarPeriod`). Real SA 2026 examples: harness 11 and 37.

## buildCardPayload and the derivations

Every card goes through `cardEnvelope(week, config, entries)` (`buildCardPayload(week, candidate, config)` is the one-line form kept for tools and tests). The payload shape (matched by the harness and by the live submit path):

```js
{
  status: 'SUBMITTED',
  start_time: `${week.start}T00:00:00`,
  end_time:   `${week.end}T23:59:59.999999999`,
  nominated_supervisor: config.supervisorId,
  work_areas: [{                                      // one per line (1 to 3)
    work_area:         line.area,
    minutes_worked:    Math.round(hours * 60),        // this line's hours; lines add up to week.hours
    equipment_ranges:  [ { equipment_range } ... ],
    activities:        [ { activity } ... ],
    supervision_level: 'CONSTANT' | 'INTERMITTENT' | 'MINIMAL' | 'NIL',
    evidences: []
  },
  /* only when week.offHours > 0: */ leaveEntry(week.offHours * 60) ]
}
```

`generateBatch` builds one `buildEntry` per line (one to three, up to five on a month, distinct areas, never `;`-joined). `supervision_level` is inside the entry (UPPERCASE). **Minutes:** each line gets `Math.round(line.hours * 60)`; the lines add up to the calendar-adjusted `week.hours`, and a Leave/Training entry for `offHours * 60` rides on the same card, so every card sums to the normal week (checks 11 and 31). eProfiling credits each entry on its own (Rule 1).

### leaveEntry and buildLeaveCard

`leaveEntry(minutes)` returns the Leave/Training entry copied from the maintainer's own approved and pending leave cards: `{ work_area: 'Leave/Training' (the LEAVE_AREA constant), minutes_worked: Math.round(minutes), equipment_ranges: [{ equipment_range: 'Leave' }], activities: [{ activity: 'Leave/Training' }], supervision_level: 'MINIMAL', evidences: [], note: '' }`. It targets no gap and earns no points. `buildLeaveCard(week, config)` is the same envelope with a single `leaveEntry(hoursPerWeek * 60)` - used by `generateBatch` for `offWeek` weeks.

### deriveEquipmentRanges

`ranges` mode: the deduped `ranges`; `combinations` mode: BOTH `left` and `right` of every combination (assertion 7: dropping one side of an AND fails the element). Since 29/10/2026 `generateBatch` writes only what `rangesToAdd` returns (the fewest ranges each element still needs, the first listed ones); this full list is left to `buildCardPayload`.

### deriveActivities

The twelve `STANDARD_ACTIVITIES` (filtered to eProfiling's catalogue) plus every `roleSpecific` other than `'Any'` (an activity the element demands).

### The support ladder

`CONSTANT (0) < INTERMITTENT (1) < MINIMAL (2) < NIL (3)` (most supervised to fully independent). `supportRank(level)` (unknown = 0), `supportSatisfies(cardLevel, minSupport)` (true iff `rank(card) >= rank(min)`; no requirement is trivially met) and `resolveSupervision(floor, elemMin)` (the more independent of the user's floor and the element's minimum, so the floor is raised per line only when an element needs it).

## The validation harness

`node lib/algorithm.test.js` - 49 checks over anonymised fixtures (31: rolling planner; 32: safety top-up; 33-34, v1.4.1: card period and dates; 35-40, v1.5.0: period detection, dates, monthly hours, planning by period, pre-flight and canary, weekly byte-identical regression; 41-45, v1.6.0: one-record regression, two records, percentage cap, acceptance on the 20/11 account, the no-double-up replay across records; 46-49, round 2: the waiting-card activity rule, the reviewer's merge gaps and ACTIVE companions, opt-in electives kept apart, a chosen elective planned after core), including an independent per-entry oracle checked against eProfiling's own `element_met_cards`. The full assertion table and the oracle description are in [Algorithm Harness](algorithm-harness.md).

## Navigation

[Documentation Index](README.md) · [eProfiling Model](eprofiling-model.md) · [Architecture](architecture.md) · [API Reference](api-reference.md) · [Frontend Reference](frontend.md)
