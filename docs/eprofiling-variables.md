# eProfiling Variables - Data Dictionary

**Companion docs:** [API Reference](api-reference.md) · [eProfiling Completion Model](eprofiling-model.md) · [Algorithm Reference](algorithm.md)

This is a field-level reference for every eProfiling API variable Smart Batch reads or writes. It answers "what is this field, and where does the tool touch it" - it is not a how-to. For the request/response flow see [API Reference](api-reference.md); for how gaps are scored into cards see [Algorithm Reference](algorithm.md); for why the completion model works the way it does see [eProfiling Completion Model](eprofiling-model.md).

Everything below is verified against `content/content.js` and `lib/algorithm.js` (v1.1.0, 13/09/2026). "Where used" cites the function that reads or writes the field. Fields the eProfiling API returns but the tool never reads are marked *present; not read* so a future developer knows they exist.

## Type legend

`string` plain text · `uuid` a string UUID · `datetime` ISO string like `YYYY-MM-DDT00:00:00` · `int` / `number` numeric · `bool` boolean · `enum` a fixed value set · `array` / `object` nested. eProfiling frequently omits fields; the tool defaults them (noted per row).

## 1. Profile - `GET /users/me`

Fetched by `getUser()` (`content.js`). The whole object is spread into the `LOAD_ALL_DATA` bundle (`{ ...user, _resolvedEmployer, _resolvedState }`) for the popup to display.

| Field | Type | Meaning | Where used |
|---|---|---|---|
| `id` | uuid | The apprentice's own user id | Becomes `userId` for every id-based endpoint: qualifications, cards, card submission |
| `first_name` / `firstName` | string | Given name | Forwarded to popup. The `_snake_` vs `camelCase` variant is tolerated on user objects (see Quirks) |
| `last_name` / `lastName` | string | Family name | Forwarded to popup; same variant handling |
| `email` | string | Account email | Forwarded in the bundle for display |
| `organisation_ids` | uuid[] | Orgs the user belongs to | Employer loop (first org with `type === "EMPLOYER"` - name and `state`) and supervisor resolution (org member endpoints) |
| `training_start_date` | datetime | Apprenticeship start | Present; not read (a candidate for auto-picking the scan range) |

### 1b. Organisation - `GET /organisations/{orgId}`

Fetched per `organisation_ids` entry in the `LOAD_ALL_DATA` employer loop; the first org with `type === "EMPLOYER"` wins.

| Field | Type | Meaning | Where used |
|---|---|---|---|
| `type` | enum, e.g. `EMPLOYER` | Organisation role | Selects the employer org |
| `name` | string | Organisation name | `user._resolvedEmployer` (Connect screen "Employer") |
| `state` | string, e.g. `"SA"` | The org's Australian state | Lowercased into `user._resolvedState` -> `state.employerState`; pre-selects `#cfg-state` (the DataQuoll jurisdiction) when nothing is remembered in `localStorage` (v1.0.8) |

## 2. The Card object - `GET /users/{userId}/cards`, `POST .../cards`

Cards are fetched paginated per status by `getCardsAllPages` (only `APPROVED` and `SUBMITTED` are ever requested) and created by `submitCard`. Only a few fields are read; the rest are documented because they appear on the object.

| Field | Type | Meaning | Where used |
|---|---|---|---|
| `card_id` | uuid | Server id of the card | Read from the POST response as `data.card_id` (the per-card result `id`). Present on GET cards |
| `user_id` | uuid | Card owner | Present; the tool uses the path `userId`, not this field |
| `status` | enum `APPROVED` \| `SUBMITTED` \| `DRAFT` \| `REJECTED` | Approval state | GET query param (only `APPROVED` + `SUBMITTED` pulled); new cards are written `SUBMITTED`. `DRAFT`/`REJECTED` are invisible to the tool |
| `start_time` | datetime | Week start | `substring(0,10)` gives the covered-week date in `computeMissingWeeks`; written as `${week.start}T00:00:00` |
| `end_time` | datetime | Week end | Written as `${week.end}T23:59:59.999999999`; not read back |
| `version` | int | Optimistic-concurrency version | Present in the POST response; not read |
| `nominated_supervisor` | uuid | Supervisor the apprentice nominated | Read in `extractSupervisorsFromCards`; written from `config.supervisorId` |
| `approver_id` | uuid | User who approved the card | Read - paired with `approver_name` to seed the supervisor map |
| `approver_name` | string | Approver's display name | Read - the only place card history yields a real supervisor name |
| `approval_time` | datetime | When it was approved | Present; not read |
| `submission_time` | datetime | When it was submitted | Present; not read |
| `is_dummy` | bool | Placeholder / system card flag | Present; not read |
| `creator_id` | uuid | Who created the card | Present; not read |
| `work_areas` | array | Work-area entries (see section 3), each credited on its own | Every entry of a pending card is read in `projectPendingOccurrences`; new cards are written with one to three work entries (distinct areas, v1.0.9) plus, when the week is short of the normal week, one `Leave/Training` entry (or a single `Leave/Training` entry for a fully-off week) |

### Approved-only counting

`getAllCards` returns `{ approved, submitted }`. A `SUBMITTED` card does not count toward completion until a supervisor approves it, so points and demonstration progress are read from the qualifications payload (which reflects approved reality), and pending `SUBMITTED` cards are only *projected* forward - per entry - by `projectPendingOccurrences` so the planner does not double-book a gap a pending card will already close.

## 3. The `work_areas[]` entry

One entry per work area. eProfiling credits **every entry on its own** - the entry's minutes go to its `work_area` and its ranges/activities/supervision are matched against elements independently (proven 11/09/2026, Rule 1 in [eProfiling Completion Model](eprofiling-model.md)). The only non-crediting entry is one whose `work_area` joins several names with `;`. The tool writes one to three work entries per card, each a distinct single area (plus at most one `Leave/Training` entry for days off or hours short of the normal week), and treats semicolon history entries as non-crediting.

| Field | Type | Meaning | Where used |
|---|---|---|---|
| `work_area` | string | The work-area name. Old history entries may carry a joined `"A; B; C"` string, which eProfiling credits nowhere; `Leave/Training` is the days-off area | Read per entry: an empty or `;`-containing value never matches (`pendingEntrySatisfies`). Written as a single name, never joined |
| `minutes_worked` | int | Minutes worked in this entry, credited to this entry's `work_area` (approved cards only; a semicolon entry's minutes go nowhere) | Written as `round(entry.hours * 60)` per work entry (work entries sum to `week.hours`) and `round(week.offHours * 60)` on the leave entry - a card totals the normal week, `config.hoursPerWeek * 60`. On GET, per-area minutes = Σ solo cards + Σ every entry of multi-entry cards, APPROVED only - exact for all 23 areas on 11/09/2026 |
| `supervision_level` | enum `CONSTANT` \| `INTERMITTENT` \| `MINIMAL` \| `NIL` | Independence level for this area. Lives *inside* the entry (no top-level `support_level`) | Read for the support check; written via `resolveSupervision` (the more-independent of the user floor and the element's `minimum_support`); always `MINIMAL` on the leave entry |
| `equipment_ranges[].equipment_range` | string | An equipment range demonstrated | Read into a `rangeSet` for criteria matching; written from the targeted element's criteria (`deriveEquipmentRanges`); `Leave` on the leave entry |
| `activities[].activity` | string | An activity performed | Written from the standard activity vocabulary plus any non-`"Any"` `role_specific`; `Leave/Training` on the leave entry; not read back |
| `evidences` | array | Attached evidence references | Always written as `[]`; not read |
| `note` | string | Free-text note on the entry | Written as `''` on the leave entry only (copied from real leave cards); not read |

The support enum ranks `CONSTANT` (0, most supervised, lowest bar) through `NIL` (3, fully independent, highest bar); see `SUPPORT_RANK` in [Algorithm Reference](algorithm.md).

## 4. The qualifications payload - `GET /users/{userId}/qualifications`

The rich (~5 MB) source of truth. `getRichQualifications` fetches it in the page context; `selectQualification` picks the track; `extractGapData` (`lib/algorithm.js`) reduces it to the slim `gapData` (section 6) and the raw payload is *never* forwarded across messaging. Response shape: `{ qualifications: [ { qualification_details, benchmark_progress, experience, demonstration, units_details, status } ] }`.

### 4a. `qualification_details`

| Field | Type | Meaning | Where used |
|---|---|---|---|
| `code` | string | Qual code, e.g. `"UEE30820 - Non Simulated"` | `selectQualification` matches `/non simulated/i` to pick the working track; `cleanUnitCode` strips the ` - non simulated` suffix |
| `id` | string | Qualification id | Exposed in `all[]` for a manual override picker |
| `description` | string | Human title | Exposed in `all[]` |

### 4b. `benchmark_progress`

Benchmarks live at two levels: TOTAL points across a pool (core vs elective, `benchmark_points_requirements`) and per-area tiers (`work_areas[].benchmark_progress[]`); `current_benchmark` follows the per-area tiers. Points are read verbatim - never recomputed locally.

| Field | Type | Meaning | Where used |
|---|---|---|---|
| `current_benchmark` | int (1-4) | The first benchmark not yet met by every core area (follows the per-area tiers, not the total - maintainer's account: 3 with 6,146.6 / 6,000 core points) | `gapData.progress.currentBenchmark`; shown verbatim in the Connect hero |
| `qualification_points_required` | number | Total points the qual needs | Present; extract does not read it (thresholds come from `benchmark_points_requirements`) |
| `work_areas[].work_area` | string | Work-area name | Key of the `workAreaPoints` map |
| `work_areas[].points` | number | eProfiling's computed points for the area | Read verbatim into `workAreaPoints`. NOT recomputed for approved points (the rule is measured in [Points System](eprofiling-points-system.md): about 1.34 an hour at INTERMITTENT, 1.67 at MINIMAL, 0 for entries with no real activity) |
| `work_areas[].minutes_worked` | int | Area minutes | Present; not read by extract |
| `work_areas[].percentage_achieved` | number | Area progress toward its benchmark | Present; not read |
| `work_areas[].core_work_area` | bool | Is this a core area | `true` pushes the area into `coreAreas` and its tiers into `coreAreaBenchmarks` |
| `work_areas[].benchmark_progress[].benchmark` | int (1-4) | Tier index for this area | `coreAreaBenchmarks[].tiers[].benchmark` (core areas only, v1.0.8) |
| `work_areas[].benchmark_progress[].points_required` | number | Points this area needs for that tier | `tiers[].pointsRequired` |
| `work_areas[].benchmark_progress[].apprentice_benchmark_progress_percent` | number | This area's progress toward that tier (can exceed 100) | `tiers[].percent`; the popup's B1-B4 ticks light when every core area is >= 100 for the tier, and "N of 8 areas at the final benchmark" counts it |
| `benchmark_points_requirements[].grouping` | enum `coreWorkAreas` \| `electiveWorkAreas` | Which pool this row describes | Routes thresholds and points into core vs elective (an electrician-shaped assumption - see Quirks) |
| `benchmark_points_requirements[].experience_points` | number | Pool experience points | Present; not read |
| `benchmark_points_requirements[].benchmarks[].benchmark` | int | Tier index 1-4 | Present; array order is used, the field is not read |
| `benchmark_points_requirements[].benchmarks[].points_required` | number | Points to reach that tier | Mapped in order into `coreThresholds` / `electiveThresholds` |
| `benchmark_points_requirements[].benchmarks[0].total_core_work_area_points` | number | Current total core points | Read from the first benchmark entry into `corePoints` |
| `benchmark_points_requirements[].benchmarks[0].total_elective_work_area_points` | number | Current total elective points | Read from the first benchmark entry into `electivePoints` |

### 4c. `experience` - work-area points criteria (Track A)

`experience.units[]`. A unit's experience track is met when its criteria are met; the API lists exactly what is short, in one of two shapes: "N criteria required" (`criterias_not_met_details[]`) or "N work areas required" (`criterias_not_met_details: null`, gap in `work_areas_not_met_details[]` - UEEEL0005/0014/0039).

| Field | Type | Meaning | Where used |
|---|---|---|---|
| `units[].unit_code` | string | Unit code (may carry the ` - non simulated` suffix) | `cleanUnitCode` -> `gap.unit` and the unit list |
| `units[].is_core_unit` | bool | Core unit flag (core units complete the qual) | Feeds `coreUnitSet`; sets `gap.isCore` |
| `units[].percentage_progress` | number | Experience-track progress % | Read: `units[].percent` = floor(mean(experience %, demonstration %)) and the hero's `corePercent` (v1.0.8) |
| `units[].requirements_met` | bool | Experience track already satisfied | `true` skips the unit (no gap emitted) |
| `units[].minimum_work_areas` | int | Shape 2: how many work areas must reach `points_required` | `minimumWorkAreas = max(1, minimum_work_areas - work_areas_met)` (falls back to `work_areas_met + work_areas_not_met` when absent) - v1.0.8 |
| `units[].work_areas_met` | int | Shape 2: areas already at their points | Subtracted from `minimum_work_areas` |
| `units[].work_areas_not_met` | int | Shape 2: areas still short | Fallback only (see above) |
| `units[].work_areas_not_met_details[].work_area` / `.points` / `.points_required` | string / number / number | Shape 2: each area still short | Mapped to `option.workArea` / `option.points` / `option.pointsRequired` (`shortfall = max(0, required - current)`) - read only when `criterias_not_met_details` is empty/null (v1.0.8) |
| `units[].criterias_not_met_details[].minimum_experience_text` | string | Human description of the criterion | Present; text only, not read |
| `criterias_not_met_details[].minimum_work_areas` | int | How many option areas must reach their points | `gap.minimumWorkAreas` (defaults to 1) |
| `criterias_not_met_details[].work_areas[].work_area` | string | One option area for the criterion | `option.workArea` |
| `criterias_not_met_details[].work_areas[].points` | number | Current points in that area | `option.points` |
| `criterias_not_met_details[].work_areas[].points_required` | number | Points needed in that area | `option.pointsRequired`; `shortfall = max(0, required - current)` |

### 4d. `demonstration` - specific elements (Track B)

`demonstration[]` per unit; each `elements_not_satisfied[]` row is one concrete gap. This is the crux of generation: a card must demonstrate the right element (via equipment ranges and support level) in the right work area, enough times.

| Field | Type | Meaning | Where used |
|---|---|---|---|
| `unit_code` | string | Unit code | `cleanUnitCode` -> `gap.unit` |
| `is_core_unit` | bool | Core flag | `coreUnitSet`; `gap.isCore` |
| `percentage` | number | Demonstration track % | Read - paired with `experience.units[].percentage_progress` for `units[].percent` / `corePercent` (v1.0.8) |
| `elements_satisfied[]` | array | Elements already met | Present; not read |
| `elements_not_satisfied[].element` | string | Element text, e.g. `"PE2 - arranging the control..."` | `gap.element`. NOTE: the same text can recur as several rows with different equipment ranges - each is a distinct gap (see Quirks) |
| `elements_not_satisfied[].role` | string, e.g. `"Carry Out"` (also typo'd `"Plant"`, `"Complet"`) | Role band | NOT read - ignored entirely (see Quirks) |
| `elements_not_satisfied[].role_specifics[].role_specific` | string | A specific activity, or `"Any"` | `gap.roleSpecifics`; a non-`"Any"` value is unioned into the card's activities |
| `equipment_range_criteria.minimum_equipment_range_occurrences` | int | How many ranges must appear | `equipmentCriteria.minOccurrences` (defaults to 1) |
| `equipment_range_criteria.equipment_ranges[].equipment_range` | string | An allowed range (mode `ranges`) | `equipmentCriteria.ranges`. Mutually exclusive with `equipment_range_combinations` |
| `equipment_range_criteria.equipment_range_combinations[]` | array | Combination rule (mode `combinations`) | Present only when `equipment_ranges` is absent (see Quirks) |
| `equipment_range_combinations[].combination1[].equipment_range` | string | Left side of a combination | `combinations[].left` |
| `equipment_range_combinations[].combination2[].equipment_range` | string | Right side of a combination | `combinations[].right` |
| `equipment_range_combinations[].operator` | enum `AND` \| `OR` | How the two sides combine | `combinations[].operator` (defaults to `AND`) |
| `elements_not_satisfied[].minimum_occurrences` | int | Cards needed to satisfy this element | `gap.minimumOccurrences` |
| `elements_not_satisfied[].minimum_support` | enum `CONSTANT`.. `NIL` | Minimum independence level required | `gap.minimumSupport`; drives `resolveSupervision` for the card |
| `elements_not_satisfied[].element_work_areas[].work_area` | string | Work area(s) the element sits in - 53 elements list more than one | `gap.workArea = element_work_areas[0].work_area` (the generator targets the first; the harness oracle accepts an entry in any of them) |
| `elements_not_satisfied[].element_met_cards[]` | uuid[] (card ids) | Cards already satisfying the element - solo and multi-entry cards alike (862 + 838 references on 11/09/2026), never a semicolon card | Used by the test oracle in `lib/algorithm.test.js` (checks 1 and 14 - see [Harness](algorithm-harness.md)); NOT read by `extractGapData` |
| `elements_not_satisfied[].occurrences_met` | int | How many occurrences already count | `gap.occurrencesMet` |
| `elements_not_satisfied[].requirements_met` | bool | Element satisfied | Present; by definition `false` for rows in `elements_not_satisfied` |

`units_details` is empty in practice and unused. `status` is present but not read.

## 5. Card summary - `GET /users/me/cards/summary`

Fetched by `getCardsSummary`. The only field group used is `card_submission`. These are eProfiling's own authoritative counts and already exclude approved and pending weeks - the tool must never generate cards beyond genuine missing weeks (that flags supervisor rejection).

| Field | Type | Meaning | Where used |
|---|---|---|---|
| `card_submission.missing_week_dates` | string[] | Weeks with no card, each `"YYYY-MM-DD - YYYY-MM-DD"` | `computeMissingWeeks` parses and filters these into `missingWeeks` (the authoritative generation set) |
| `card_submission.pending_approval_dates` | string[] | Weeks whose card is submitted but not yet approved | Parsed into `pendingWeeks` |
| `card_submission.missing_weeks` | int | Count of missing weeks | `missingWeeksCount` (falls back to the array length) |
| `card_submission.missing_days` | int | Count of missing days | Present; not read |
| `card_submission.card_duration` | string | The RTO's card period: `ANY` (any dates), `WEEKLY` (Monday to Sunday), `MONTHLY` (1st to last day) | v1.4.1 `readCardDuration` reads it; v1.5.0 `detectCardPeriod` decides: MONTHLY = calendar-month cards, WEEKLY = weekly, ANY or missing = the account's own recent cards (weekly / monthly / fortnightly), an unknown value blocks unless 3+ recent cards agree. In the Download log (`period` line) |
| `card_submission.missing_months`, `missing_month_values` | int, string[] (`"YYYY-MM"`) | Months with no card (meaningful on a MONTHLY account) | v1.5.0: `parseMonthValue` / `missingMonthsFrom` turn them into the months a MONTHLY account's cards are built for (format unverified on a real account) |
| `minimum_support_rate` | object | Percent of **approved** minutes at each level (`Constant`, `Intermittent`, `Minimal`), exact (decoded 27/10/2026) | Not read |
| `activity_category_rate` | object | Percent of approved minutes by activity category (`Plan`, `Carry out`, `Complete`): each entry's minutes split evenly over its activities, categories from `GET /users/{id}/cards/work-areas`; entries with no activities count in the denominator only (decoded exactly 27/10/2026, [Points System](eprofiling-points-system.md) F13) | Not read |
| `card_status_counts` | array | `{status, count}`; counts a DRAFT that no card list returns | `cardStatusCounts` (draft warning) |

### Week-range string format

Every week entry is the string `"YYYY-MM-DD - YYYY-MM-DD"` (start, a literal ` - ` separator, end). `parseWeekRange` splits on `' - '` and trims into `{ start, end }`; no `Date` parsing, so plain string comparison on `YYYY-MM-DD` is safe for the range filter in `computeMissingWeeks`.

## 6. Internal slim `gapData` (produced by the tool)

`extractGapData` collapses the whole qualifications payload into this compact object, which is the only shape forwarded to the popup and consumed by `generateBatch`. Full field-by-field semantics and how each drives scoring live in [Algorithm Reference](algorithm.md); the summary shape is:

```text
gapData = {
  pointsModel,          // 'published' (UEE30820 / UEE33020) | 'measured'; 'calibrated' after the guard scales it down
  pointsCheck, pointsFactor,  // added by the content script: checkPointsModel's status / ratio and the factor (1.564, PWR 1.238, or lower) - 29/10/2026
  pendingPoints,        // added by the content script: projectPendingPoints over the waiting cards (estimates, kept apart)
  progress: {
    coreThresholds[], electiveThresholds[],   // from benchmark_points_requirements
    corePoints, electivePoints,               // current pool totals
    currentBenchmark, workAreaPoints{},        // area -> points (read verbatim)
    coreAreas[], coreAreaBenchmarks[],         // core areas; per-area tiers {workArea, points, tiers[]{benchmark, pointsRequired, percent}}
    coreUnits[], units[],                      // {unit, complete, isCore, percent}
    coreUnitsTotal, coreUnitsComplete,         // the hero's "2 of 11" (v1.0.8)
    corePercent, coreAreasAtBenchmark[]        // the RTO's 89 %; core areas at 100 % per tier (the B1-B4 ticks)
  },
  experienceGaps[],     // {unit, isCore, minimumWorkAreas, options[]{workArea, points, pointsRequired, shortfall}} - both Track A shapes
  demonstrationGaps[]   // {gapIndex, unit, isCore, element, workArea, workAreas[], minimumSupport,
                        //  minimumOccurrences, occurrencesMet, occurrencesApproved, roleSpecifics[], equipmentCriteria}
}
```

`demonstrationGaps[].equipmentCriteria` is normalised to one of two shapes: `{ mode: 'ranges', minOccurrences, ranges[] }` or `{ mode: 'combinations', minOccurrences, combinations[]{left[], right[], operator} }`. `projectPendingOccurrences` later bumps each gap's `occurrencesMet` for pending cards with a satisfying entry (any entry; one occurrence per card by our count; eProfiling's `occurrences_met` appears to count qualifying entries, unconfirmed, finding F4 of the 27/10/2026 API review), capped at `minimumOccurrences`.

## 7. Quirks and gotchas

- **Field-name variants.** User objects (org member lists, single-user lookups) arrive with either `id` or `user_id`, and either `first_name`/`last_name` or `firstName`/`lastName`. `getOrgSupervisors` and `lookupUserName` read both forms.
- **Container-shape variants.** Org member lists come back as a bare array, or under `.content`, `.users`, or `.supervisors`. Card pages come back as an array or under `.content` with a `.last` flag.
- **Repeating element text.** The same `element` string appears as multiple `elements_not_satisfied` rows when it demands different equipment ranges. Each row is a separate requirement; gaps are keyed by a running `gapIndex`, never by `(unit, element)`.
- **`role` is not used.** The demonstration `role` field carries inconsistent, typo'd values (`"Plant"`, `"Complet"` alongside `"Carry Out"`), so the tool ignores it and instead targets elements by `role_specifics` + equipment ranges + `minimum_support`.
- **Two mutually-exclusive equipment shapes.** An element's `equipment_range_criteria` carries either `equipment_ranges[]` (a flat list, "at least N of these") OR `equipment_range_combinations[]` (paired `combination1`/`combination2` joined by an `AND`/`OR` operator) - never both. `extractGapData` branches on which is present (`hasCombos`).
- **Electrician-shaped assumptions.** Track selection keys off `/non simulated/i` (degrades to the first qualification), and pool routing keys off `grouping === 'coreWorkAreas'` / `'electiveWorkAreas'`. Generalising to other trades needs sample payloads to confirm these strings.
- **Two experience-requirement shapes.** Most units list unmet criteria in `criterias_not_met_details[]`; "N work areas required" units (UEEEL0005/0014/0039) carry `criterias_not_met_details: null` and put the gap in `minimum_work_areas` / `work_areas_met` / `work_areas_not_met_details[]`. `extractGapData` reads both (v1.0.8).
- **Several `element_work_areas`.** 53 elements list more than one work area. The generator targets the first; eProfiling credits an entry in any of them.
- **Empty work areas in history.** 649 h of the maintainer's approved entries carry `work_area: ''` (plus `Training`, `Leave` and `Unemployed` entries outside the qualification) and earn nothing; the tool never writes an empty area.

## Navigation

[Documentation Index](README.md) · [API Reference](api-reference.md) · [Algorithm Reference](algorithm.md) · [eProfiling Completion Model](eprofiling-model.md) · [Frontend Reference](frontend.md) · [Architecture](architecture.md)
