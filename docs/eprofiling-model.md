# eProfiling Completion Model - Ground Truth

**Source:** live API analysis of the maintainer's own account - 03/07/2026 (167 cards, cross-checked against the account's evidence-report PDF) and a second read-only pull on 11/09/2026 (163 approved + 17 submitted cards, both organisations). Every figure below was reproduced exactly from eProfiling's own API. This is the factual foundation for the algorithm.

> [!IMPORTANT]
> **Corrected 11/09/2026.** The July analysis got two rules half right. Rule 1 said only solo cards earn credit - in fact every separate `work_areas[]` entry is credited on its own; it is the *semicolon* entry (`work_area: "A; B; C"`) that earns nothing. Rule 2 said per-area benchmark tiers were wrong - the old hardcoded tiers were wrong, but eProfiling keeps real per-area tiers alongside the total-points benchmarks, and `current_benchmark` follows the per-area tiers. Both rules are rewritten below; the evidence is in the dated Phase 0 section.

## The one endpoint that matters

`GET /users/{id}/qualifications` (~5 MB) returns eProfiling's **own computed** progress. Top structure per qualification:

```
qualifications[] → { qualification_details, benchmark_progress, experience, demonstration, units_details, status }
```

The maintainer's account has two entries: `UEE30820 - Non Simulated` (the apprentice's track) and `UEE30820`. **20/11/2026:** they are not copies: the Non Simulated record holds only the workplace-only subset of each unit's demonstration elements (UEEEL0008: 4), the plain record the full unit (28). With Non Simulated at 100 %, the plain record still had 9 core units short on demonstrations, and the dashboard's Capstone Readiness marked its Equipment Range red. The plain record's `percentage_progress` can exceed 100 (seen up to 350); the dashboard caps it (post-approval check, 20/11/2026). `units_details` is empty; the live data lives in `benchmark_progress`, `experience`, and `demonstration`.

## Rule 1 - Every `work_areas[]` entry is credited on its own; semicolon entries and pending cards earn nothing

A card carries one or more `work_areas[]` entries. eProfiling credits **each entry separately**: the entry's `minutes_worked` accrue to that entry's `work_area`, and the entry's equipment ranges, activities and supervision level are matched against demonstration elements on their own. Proven 11/09/2026 across the maintainer's full history: for all 23 work areas, eProfiling's per-area `minutes_worked` equals **Σ solo cards + Σ every entry of multi-entry cards, APPROVED only** - exact to the minute. `element_met_cards` likewise references 862 solo and 838 multi-entry cards.

Two kinds of entry earn **nothing**:

- **A semicolon entry** - one entry whose `work_area` joins several names with `;` (`"A; B; C"`). It is credited to no area and never appears in `element_met_cards` of an element tied to work areas. (Exception found 24/11/2026: an element whose only area is `Any` takes any card, `;` cards included: Rule 3c.) This is what the pre-v1.0.7 extension produced (`MAX_WORK_AREAS_PER_CARD = 3` packed three names into one string), and it is why the July analysis read as "multi-area cards earn zero".
- **Any entry on a SUBMITTED card** - nothing counts until a supervisor approves the card.

The 03/07/2026 figures below matched a solo-only sum; the 11/09/2026 reconciliation over the whole history shows the general rule is per entry (a solo card is simply the one-entry case):

| Core Work Area | eProfiling min (03/07/2026) | = hrs | PDF hrs |
|---|---|---|---|
| Install LV Appliances and Accessories | 16820 | 280.3 | 280.3 |
| Terminate LV Cables and Conductors | 10500 | 175.0 | 175.0 |
| Develop and Connect Control Circuits | 4600 | 76.7 | 76.7 |
| Maintain / Repair LV Circuits and Equipment | 15600 | 260.0 | 260.0 |
| Install / Fabricate LV Wiring Systems and Supports | 30660 | 511.0 | 511.0 |
| Test and Connect LV Machines | 30800 | 513.3 | 513.3 |
| Test / Verify LV Circuits and Equipment | 15000 | 250.0 | 250.0 |
| Select / Arrange LV Wiring and Equipment | 12000 | 200.0 | 200.0 |

**Consequences for the tool:** v1.0.7's single-area cards were right to drop the semicolon string, but one entry per card is not the only crediting shape. v1.0.8 puts a second, Leave/Training entry on the same card for days off (each entry credited on its own), `projectPendingOccurrences` and the harness oracle now match pending and historical cards **per entry** (an entry containing `;` never matches), and v1.0.9's split-hours cards (several work entries on one card) rest on this same rule.

## Rule 2 - Benchmarks exist at two levels: total points AND per-area tiers

Both live in `benchmark_progress` and are read live (the hardcoded `qualifications.js` tiers were wrong, and that file is gone):

- **Total-points benchmarks** - `benchmark_points_requirements[]`: the core pool's total against `[880, 2460, 4500, 6000]` and the elective pool's against `[60, 160, 300, 400]` (benchmarks 1-4). This is the PDF's *Benchmark Total Points* table. Maintainer's account 11/09/2026: core **6,146.6 / 6,000** (past the last total benchmark); on 03/07/2026 core 3236 / 6000, elective 1626 / 400.
- **Per-area tiers** - `work_areas[].benchmark_progress[]`: one row per benchmark with `benchmark`, `points_required` and `apprentice_benchmark_progress_percent`. This is the PDF's *WorkArea Progression* chart. Maintainer's account 11/09/2026: core areas at 100 % of B1 / B2 / B3 / B4 = **8 / 8 / 7 / 3 of 8**.
- **`current_benchmark` follows the per-area tiers** - it is the first benchmark not yet met by every core area. Maintainer's account: `current_benchmark: 3` on 11/09/2026 even though its core total exceeds the B4 total (and 2 on 03/07/2026).

Neither level is "completion". The qualification completes when every core unit is complete (Rule 3); total core points can pass 6,000 while units and individual areas are still short. That is why the popup's hero now counts core units (maintainer's account: **2 of 11**) and lights a benchmark tick only when every core area has hit that tier.

**Update 27/10/2026 (measured, supersedes the 1.4 estimate below):** points = hours x level rate x the share of the entry's activities that are real work (INTERMITTENT 1.340571, MINIMAL 1.668267 pts/h; Leave-type activities worth 0; CONSTANT unobserved, guessed at 0.6 x MINIMAL). Full evidence: [eProfiling Points System](eprofiling-points-system.md). Earlier analysis: Points ≈ hours × 1.4 but not exactly: lifetime per-area rates run 1.36-1.60 pts/h, and a least-squares fit by supervision level gives INTERMITTENT ≈ 1.41 and MINIMAL ≈ 1.54 pts/h (core residuals within ~5 %). The API exposes no per-card points. `POINTS_PER_HOUR = 1.4` is a safe, slightly low estimate for projection only. **Never recompute approved points locally; read `benchmark_progress.work_areas[].points`.** The only local points arithmetic is the labelled projection for batches and waiting cards (v1.1.2, `projectPendingPoints`), kept separate from the approved figure.

## Rule 3b - One qualification, several records, each credited on its own (20/11/2026)

`GET /users/{id}/qualifications` can return more than one record of the same qualification: `UEE30820 - Non Simulated` and plain `UEE30820` on the maintainer's account. Observed 20/11/2026:

- The Non Simulated record holds only the workplace subset of each unit's demonstration elements (UEEEL0008: 4), the plain record the full unit (UEEEL0008: 28). Unit codes differ (`UEEEL0008 - Non simulated only` vs `UEEEL0008`), and so do the record ids.
- Each record is credited on its own: Non Simulated was 11 of 11 core complete while the plain record had 9 core units short on demonstrations.
- The plain record marks 25 units core (it adds the UEECD, UEECO and UEERE units) and lists the whole elective catalogue. Some elements there have no name (`" "`, `"-"`).
- Work-area points were identical in both records in every shared area (the plain record adds `Leave`, `Training`, `Unemployed`).
- The plain record's `percentage_progress` goes over 100 (up to 350); the dashboard caps it.
- The plain record has range lists with no `minimum_equipment_range_occurrences` but `minimum_grouped_equipment_range_occurrences` 2 to 4 ("AT LEAST THREE OF THE FOLLOWING"). eProfiling's `element_met_cards` agree with the grouped figure as the minimum (7 elements checked offline); v1.6.0 reads it so.

Since v1.6.0 Smart Batch plans the core gaps of every record (`gapDataFromRecords`) and counts a unit complete only when it is complete in every record. **Unverified:** which record the RTO signs off, and whether equipment-range matching on the plain record behaves as on Non Simulated (only Non Simulated has been checked against `element_met_cards`).

## Rule 3c - Record names are not always the card form's names (24/11/2026)

A qualification record names each element's work areas (`element_work_areas[].work_area`), its activities (`role_specifics[].role_specific`) and its points options in its own spelling. The card form offers the catalogue of `GET /users/{id}/cards/work-areas` (`{ work_areas: [...], activities: { Plan, "Carry out", Complete } }`), and the two do not always match. Two users' v1.6.0 sends were blocked by the pre-flight on 24/11/2026 because Smart Batch wrote record names verbatim. What a raw 20/11/2026 pull of the maintainer's account shows (checked offline):

| Record name | What eProfiling does with it | Status |
|---|---|---|
| **Re-cased / spaced:** `Test and Connect LV machines` (7 elements Non Simulated, 39 full record), `Overhaul / Repair Electrical Machines ` (trailing space); the form says `...LV Machines` | Credits those elements with cards logged under the **form's** spelling (UEEEL0024: 11 of 11 credited cards say `Test and Connect LV Machines`). **eProfiling compares area names without case.** | Observed |
| **`Any`** as an element's only area (28 elements of the full record, 12 core) | **Any card counts, in any area**: the 156 approved cards credited to some "Any" element are exactly the cards that carry an equipment range, Leave/Training-only (10) and `;` cards (56) included; the other 28 have no range at all. Support, activities and equipment ranges still apply: per entry, the rule reproduces `element_met_cards` on 19 of 28 elements; the other 9 card-element pairs are one card whose activity is on one entry and its range on another (eProfiling seems to combine entries there; not relied on). | Observed |
| **Not in the form at all:** `Fault Find / Repair Amplifiers`, `Install / Maintain Underground Cables`, `Inspect / Verify Overhead Installations` and others (about 47 names on the full record) | The apprentice cannot pick them, so no card can be in them. On this account every element that lists one also lists an area the form does offer. | Observed (per account: the catalogue is the user's) |
| **Two names run together:** `Test and Connect LV Machines Overhaul / Repair Switchgear and Controlgear`, `Maintain / Fault Find Circuits and Equipment in Hazardous Areas Overhaul / Repair Explosion-Protected Electrical Equipment` | Every credited card also had another allowed area, so whether a card in one part counts is **not known**. Smart Batch treats the name as either part. | Assumed |
| **Activity names the form lacks:** `Access permit with LV isolations` / `...HV isolations` (14 satisfied elements each), `Dogging ` | **Not required:** 707 card-element credits went to elements naming the access permits, and none of those cards carried the name; `Dogging ` 0 of 48. | Observed |
| **Squashed / split activity names:** `Select wiring /equipment`, ` Reportrespond to workplace incident`, `Report / respond to workplace incident ` (trailing space), and `Report / respond to` + `workplace incident` as two entries | The credited cards carry the form's `Select wiring / equipment` / `Report / respond to workplace incident` (11 of 11 on the split case). Consistent with matching by the form's name; how eProfiling really reads them is **not known**. | Observed on credited cards; rule unverified |

Since v1.6.1 `canonicalNames` (`lib/algorithm.js`) maps every record name onto the catalogue's spelling once, where gapData is built: re-cased names by their letters and digits, joined names into their parts, split activity fragments into one, unknown activities dropped, "Any" elements satisfied by a line in any area (and by waiting cards in any area, `;` and Leave/Training cards included), and elements whose areas the form does not offer reported and never planned. Without a catalogue nothing changes.

The equipment range `Any` (52 elements on Non Simulated, 700 on the full record) looks the same: the "Any" elements whose range list is `["Any"]` were credited with every card that carries **some** range. Smart Batch still treats `Any` as a range name a line must list (it has never written one on the maintainer's account); unchanged in v1.6.1.

## Rule 3 - Unit completion has TWO tracks, and the API states each gap exactly

A unit is complete only when **both** tracks are satisfied. The API names precisely what is missing - no modelling required.

### Track A - `experience` (work-area points criteria)

`experience.units[]`: `{ unit_code, is_core_unit, percentage_progress, requirements_met, minimum_work_areas, work_areas_met, work_areas_not_met, work_areas_not_met_details, criterias_met_details, criterias_not_met_details }`. An unmet unit takes one of **two shapes**:

**Shape 1 - "N criteria required".** `criterias_not_met_details[]` lists each unmet criterion. Example - UEEEL0003: *"2 criterias are required. 1 criterias satisfy requirements."* → 50%. An unmet criterion reads:

> "Minimum of 400 experience points in AT LEAST ONE of: Install LV Appliances (392.9 / 400, 98.2%), Maintain / Repair (398.4 / 400, 99.6%), …"

So each criterion is *N points in at least one of a set of work areas*; the API gives the current points, the shortfall, and the %.

**Shape 2 - "N work areas required"** (UEEEL0005, UEEEL0014, UEEEL0039). `criterias_not_met_details` is `null`; the gap lives in `minimum_work_areas`, `work_areas_met`, `work_areas_not_met` and `work_areas_not_met_details[]` (each `{ work_area, points, points_required }`). The unit needs `minimum_work_areas - work_areas_met` more of the not-met areas to reach `points_required`. Live example 11/09/2026 - UEEEL0005 at 97.8 %: 1 more area needed, Develop and Connect Control Circuits at 373.6 / 400 (26.4 points short). Until v1.0.8 the tool read only Shape 1, so these gaps were invisible and UEEEL0005 was counted as complete (3 of 11 core units instead of eProfiling's 2 of 11).

### Track B - `demonstration` (specific elements)

`demonstration[]`: `{ unit_code, is_core_unit, percentage, elements_satisfied[], elements_not_satisfied[] }`. Each element:

```
{ element,                       // e.g. "PE2 - arranging the control and protection..."
  role,                          // "Plan" | "Carry Out" | "Complete"
  role_specifics[],              // e.g. "Interpret drawings / documentation" or "Any"
  equipment_range_criteria: {    // what equipment must appear
    minimum_demonstration_text,
    minimum_equipment_range_occurrences,
    equipment_ranges[] OR equipment_range_combinations[] // combos with AND/OR operators
  },
  minimum_occurrences,           // e.g. 2 cards needed
  minimum_support,               // e.g. "CONSTANT" - the entry's supervision_level must meet this
  element_work_areas[],          // which work area(s) the element sits in - 53 elements list several
  element_met_cards[],           // card_ids already satisfying it (solo AND multi-entry cards)
  occurrences_met, requirements_met }
```

Example unmet element - UEEEL0003 / PE2: needs **2** occurrences (has 1) of *(Domestic / residential AND Arrange control and protection)*, role "Carry Out", in "Select / Arrange LV Wiring and Equipment", at **CONSTANT** support. So one more card entry with that exact work area + those equipment ranges + that support level closes it.

**This is the crux:** to close a unit, a card entry must demonstrate the right **element** (via role + role_specifics + equipment ranges), in one of the element's **work areas**, at ≥ the required **support level**, enough **times** (`minimum_occurrences`; one occurrence per card was our assumption: eProfiling's `occurrences_met` appears to count **qualifying entries**, 1,045 of 1,166 elements fit that, 90 %, unconfirmed prospectively, finding F4 of the 27/10/2026 API review). Generic equipment/activity dumps (what the pre-v1.0.7 extension did) did not reliably satisfy this - `deriveEquipmentRanges`/`deriveActivities`/`resolveSupervision` target each element's exact criteria.

Two matching details learned on 11/09/2026:

- **eProfiling's matching is looser than ours.** Checked against `element_met_cards`, the tool's strict per-entry rule (every listed range present; both sides of every AND) accepts most but not all of the cards eProfiling lists as meeting an element (500+ of the 838 multi-entry and 450+ of the 862 solo references in the September fixture) and never accepts a semicolon card. The strict rule is therefore a **safe subset**: a card the tool builds to pass it is credited (confirmed by v1.0.7's live cards), but a historical card that fails it may still have been credited, so the oracle cannot prove a card was *not* credited.
- **Several `element_work_areas`.** 53 elements list more than one work area. Since 29/10/2026 the planner may use any allowed area (it took the first) and waiting cards are credited in any of them, as the oracle always did.
- **One entry, many elements.** A single qualifying entry is credited to every element it satisfies: on the maintainer's account 82 of 82 single-line cases, up to 85 elements from one line (offline over the 29/10 snapshot). The rolling planner (29/10/2026) books each line against every element it satisfies, once per card; whether one card with two qualifying lines counts twice (F4) is still unconfirmed and not relied on.

### How the two percentages are computed (verified offline 27/10/2026)

Display only: the planner reads `requirements_met` and the gap lists, never these percentages. The web app floors each value and caps it at 100. Checked against the 27/10 snapshot (`tools/live/snapshot-2026-10-27/qualifications.json`, both qualification records), following a browser-agent investigation of the dashboard the same day.

| Value | Formula | Fit |
|---|---|---|
| `demonstration.percentage` | mean over **all** elements of `min(1, occurrences_met / minimum_occurrences)` x 100, so 1 of 2 occasions earns half | 98 / 98 units (a plain met / total count fits only 55) |
| `percentage_progress`, Shape 1 | criteria met ÷ criteria required x 100 | 25 / 25 |
| `percentage_progress`, Shape 2, incomplete unit | Σ over listed areas of `min(1, points / points_required)` ÷ `minimum_work_areas` x 100 | 41 of 44 |

**Open:** the 3 Shape 2 misses are units needing 1 area with none met (UEEHA0003, UEEHA0004, UEEIC0047); there the server uses the plain mean over every listed area (UEEHA0003: 303.8 ÷ (4 x 400) = 18.99 %). Complete Shape 2 units return values over 100 (up to 350) that neither form reproduces; harmless, the app caps them. **So a "1 of 4 areas" unit shown at 19 % can finish with one area:** the shown percentage says little about the work left, which is why the planner never uses it.

## Leave/Training - the days-off mechanism

Days off are recorded on cards as a `Leave/Training` entry, shaped like the maintainer's own approved and pending leave cards: `{ work_area: 'Leave/Training', minutes_worked, equipment_ranges: [{ equipment_range: 'Leave' }], activities: [{ activity: 'Leave/Training' }], supervision_level: 'MINIMAL', evidences: [], note: '' }`. It earns nothing toward the qualification (the area sits outside it) but keeps the week's hours whole. The maintainer's history holds 10 approved solo Leave/Training cards (2400 min) and a hand-built pending Christmas 2025 card with `Leave/Training 960 min` + `Install / Fabricate 1440 min` - proof that a leave entry and a work entry coexist on one card. Duplicate-area entries on one approved card are also accepted (2024-12-16). v1.0.8's `leaveEntry()` copies this shape exactly; `buildCardPayload` adds it to the week's card for calendar off-days and `buildLeaveCard` emits a leave-only card for a fully-off week.

## What this means for the tool

eProfiling hands us an exact, per-gap shopping list: for every incomplete unit, which work areas need points (and how many), and which elements need which equipment ranges, how many more times, at what support level. `lib/algorithm.js` reads these unmet requirements (both Track A shapes) and generates cards whose entries fill precisely those gaps - one work entry per week in v1.0.8 plus a Leave/Training entry for days off, several work entries per card from v1.0.9. No local benchmark model, no points reverse-engineering, no guessing.

## Phase 0 verification (11/09/2026)

Read-only pull of the maintainer's live account on 11/09/2026 (`/users/me`, `/users/{id}/qualifications`, `/users/me/cards/summary`, all 163 approved + 17 submitted cards, both organisations). Every gate below drove a v1.0.8 design decision.

| Gate | Result | Consequence |
|---|---|---|
| **G1 credit rule** | Per-area `minutes_worked` = **Σ solo cards + Σ every entry of multi-entry cards, APPROVED only** - exact to the minute for all 23 work areas. Semicolon entries earn nothing; SUBMITTED cards earn nothing until approved. | Rule 1 rewritten. Splitting one card across entries is a real, credited mechanism. |
| **G2 elements** | `element_met_cards` references 862 solo + **838 multi-entry** cards; never a semicolon card. | Elements are satisfied per entry. The July oracle and `projectPendingOccurrences` wrongly rejected multi-entry cards - both are per entry now. |
| **G3 two cards/week** | 0 weeks with more than one card. | Not needed; splitting happens inside one card. |
| **G4 points rate** | Lifetime per-area 1.36-1.60 pts/h; least squares by supervision INTERMITTENT ≈ 1.41, MINIMAL ≈ 1.54 pts/h (core residuals within ~5 %). No per-card points exposed by the API. | `POINTS_PER_HOUR = 1.4` stays as a safe, slightly low estimate; v1.0.9 will use each area's lifetime rate with a margin. |
| **G5 leave card** | 10 approved solo Leave/Training cards (2400 min, `equipment_range: 'Training'`, standard activities + `Leave/Training`, `MINIMAL`) and the hand-built pending Christmas 2025 card (`Leave/Training 960 min`, `equipment_range: 'Leave'`, activity `Leave/Training`, `MINIMAL` + `Install / Fabricate 1440 min`). Duplicate-area entries on one approved card accepted (2024-12-16). | Exact template for `leaveEntry()`. |
| **G6 hero** | Core units complete **2 of 11** (UEEEL0023, 0024); core areas at 100 % of B1/B2/B3/B4 = **8/8/7/3 of 8**; `current_benchmark` **3**; total core **6,146.6 / 6,000**. The v1.0.7 popup showed "102 % of your ticket" and 3 of 11 units. | Hero redefined around core units; Shape 2 gaps extracted. |
| **G7 hours jump** | One backdated multi-entry card 27 Jan → 25 Oct 2020 (1,461 h, 9 entries, `MINIMAL`, created by someone else, approved 21/08/2026) explains the +1,782 h between July and September. 64 cards have `version > 1`. | No rule changed. |
| **Bonus** | The EMPLOYER organisation carries `state: "SA"`; the user carries `training_start_date`; org rules: `mandatory_work_area_note: false`, nomination not mandatory, `allowed_card_duration` ANY/WEEKLY. **649 h of approved entries have an empty `work_area` (`''`)**, plus `Training` 72 h, `Leave` 40 h and `Unemployed` 47 h outside the qualification - none earn anything. | The state pre-fills the calendar. The empty-area hours are a finding for the account holder (recoverable only by editing those cards in eProfiling; out of scope). |

## Other confirmed facts

- **Authoritative missing weeks:** `GET /users/me/cards/summary` → `card_submission.missing_week_dates` returned the maintainer's 5 missing weeks exactly on 03/07/2026 (PDF "WEEKS MISSING 5"). `computeMissingWeeks` filters exactly these authoritative dates (the old local `findMissingWeeks` scanner is gone).
- Maintainer's account: **Non-Simulated track**; 167 cards and `current_benchmark: 2` on 03/07/2026; 163 approved + 17 submitted cards and `current_benchmark: 3` on 11/09/2026.
- **The percentage the RTO quotes.** eProfiling's evidence-report bar for a unit is `floor(mean(experience.percentage_progress, demonstration.percentage))` - reproduced exactly for every core unit (UEEEL0003 84, 0005 98, 0012 50, ...). The overall core figure is the average of the eleven core-unit bars: **89 %** on 11/09/2026, which is the number the RTO quoted the same day. `extractGapData` exposes it as `progress.corePercent` (per unit as `units[].percent`) and the popup hero shows it as the headline, with "2 of 11 units done" and the points in the sub-line. Total core points (6,147 / 6,000) are not a completion measure.
- The old `qualifications.js`'s unit list was also incomplete/divergent vs eProfiling's actual UEE30820 unit set (the PDF showed units absent from the file, e.g. UEECD0007/0019/0020/0044/0046, UEEEL0023/0024). That was the motivation to read live data; v1.0.7 deleted the static model and now builds the unit list from `experience.units` + `demonstration`.

## Navigation

[Documentation Index](README.md) · [API Reference](api-reference.md) · [Architecture](architecture.md)
