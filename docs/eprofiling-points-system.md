# eProfiling Points System - What We Know and How Well

*How eProfiling turns a card into points: what is established, what is a model, what is a guess, and what the evidence is for each. Living document: update it every time a new snapshot is analysed. Last analysis: **27/10/2026 (night, plus a deep dive into the card categories the same evening, section 5b)**; one account (the maintainer's, UEE30820 Non Simulated), 169 approved + 21 waiting cards, three snapshots in time. An independent adversarial review the same night **cut back several of this document's earlier claims**; section 5 records what was withdrawn and why.*

Related: [Completion Model](eprofiling-model.md) (what completes a unit), [Change Log](eprofiling-changes.md) (dated probes), [Algorithm Reference](algorithm.md) (`projectPendingPoints`, `activityFactor`, `pointsPerHour`).

## 0. SOLVED (27/10/2026, late night): eProfiling publishes the formula

**Everything below this section that says "unknown", "estimate", "guess" or "not established" about the rates is superseded.** eProfiling's own help documentation, served from the public web app, contains the specification for UEE30820 (`uee30820-spec.pdf`, "EPR 2.0 - UEE30820", August 2022, section 4.1). Its "Longitudinal Benchmarks" page holds the factors:

> **points for one entry = hours x 1.564 x support scaling x (sum of its activities' scalings / number of activities listed)**

| Part | Value |
|---|---|
| **Multiplication Factor** | **1.564** = 7,900 gross hours / 5,050 hours of work exposure (the spec's own working: 4 years x 38 h, less off-job training, public holidays, leave and sick leave, less 12.5 % downtime). The Previous Work Recognition variant is 1.238 (7,900 / 6,380); not seen on this account |
| **Support scaling** | Constant / Lots **0.6**, Intermittent / Some **0.8**, Minimal / None **1.0** |
| **Activity scaling** | 1.2: Hazard / risk assessment, Select wiring / equipment, Deal with unplanned events, Report / respond to workplace incident. 1.1: Dogging, Update drawings / documentation. **1.0**: Work clearance / permit procedures, Access permit with LV isolations, Access permit with HV isolations, Interpret drawings / documentation, Obtain tools / materials, Solder / de-solder, Measure and mark out, Follow safe work procedures, Environmental / sustainable practices, Clean up / store materials, Notify supervisor. Not in the table, so **0**: Leave, Leave/Training, Training, Unemployed |

**Verification (same night):** a 12-line script applied the formula to all 169 approved cards (entries with a blank or `;` work area skipped) and compared it with `benchmark_progress.work_areas[].points` in both qualification records, 49 area-records: **RMS 0.0000, worst error 0.000 %**. That includes the 2020 backfill card, whose "3 % shortfall" was never age or length: its entries list 7 or 8 activities with a different mean scaling (249/256 and 219/224 of the standard set's, which are 8.3 and 7.3 over 8 and 7 activities in tenths). The exact fractions behind our measured rates: MINIMAL 1.564 x 16/15 = 1.668267 (the 12 standard activities have mean scaling 16/15, four at 1.2); INTERMITTENT 1.564 x 0.8 x 15/14 = 1.340571 (the account's usual INTERMITTENT line: the 12 standard activities plus Dogging / rigging and Update drawings / documentation, 14 activities, mean 15/14; 89 such entries in the September fixture, checked 28/10/2026). **Smart Batch's own INTERMITTENT line lists the 12 standard activities, so it earns 1.564 x 0.8 x 16/15 = 1.334613**, 0.45 % less than the measured figure. The "0.8036" ratio is the activity mix, not a different support scale; the "0.6 / 0.8 / 1.0" idea the adversarial review called numerology was in fact the published table.

**What this settles**
- **Confirmed again 20/11/2026:** the 14 planner cards approved that day (40 MINIMAL lines over 6 core areas) matched the formula to 0.00 points in every area (post-approval check).
- **CONSTANT is 0.6, no longer a guess.** With the 12 standard activities it is 1.564 x 0.6 x 16/15 = **1.0010 an hour**, exactly the figure Smart Batch already assumed. Still not observed on a qualification area of this account, so the first approved CONSTANT card is a confirmation, not a measurement.
- **Activities do differ in value** (1.0, 1.1 or 1.2), and the points of an entry use the **mean** of its listed activities, so a longer list of low-value activities dilutes it. Smart Batch's own entries list the 12 standard activities (mean 16/15 = 1.067), so its rates are right. **Do not tune activity lists to chase points:** the student manual says to tick everything you did, and an entry must describe the work actually done (a point already made in section 9). The table is for estimating, not for choosing what to claim.
- Equipment ranges, card shape and dates do nothing (consistent with F11); `activity_category_rate` is a display statistic.
- The benchmark point targets (core 880 / 2,460 / 4,500 / 6,000) are the spec's own "Staging" table (stages 1B / 2B / 3 / 4), per work area, e.g. Terminate 70 / 300 / 450 / 600.

**Second source, read the same night:** the student help list's "UEE30820 Hours to Points" is a one-page infographic stating the same rule, **Hours x Activity Scaling x Supervision Scaling x Multiplication Factor = Points Earned**, with the factor 1.564 described as "accounting for time like training, leave, and holidays" and a worked example: 2 h of Hazard / risk assessment under Constant supervision = 2 x 1.2 x 0.6 x 1.564 = **2.25 points**. That is eProfiling stating CONSTANT = 0.6 outright. It shows one activity, so the averaging across several listed activities is established only by our account data (49 / 49 areas exact), not by the document. **The Electrical Fitting specification (UEE33020, Cert III in Electrical Fitting) carries the identical table: factor 1.564, the same activity and support scalings.** Two qualifications is a small sample; other trades' specifications were not read.

**Caveats:** one account's data (UEE30820). Do not hard-code 1.564 for other qualifications: read each one's specification. The Capstone Readiness section of the supervisor and RTO manuals says only that red bars show unmet work area experience and equipment range requirements, with **no thresholds**, so the 768-points-red observation stays unexplained. The older sections below are kept as the record of how the rule was found.

## 1. The short version

eProfiling computes points on its server and publishes no formula (section 3). From one account we can say, with the evidence level shown:

> **points for one entry ≈ hours × a rate for the support level × the share of its listed activities that are real work**

added to the entry's work area **when the card is approved**.

| Part of a card | What it does to points | Evidence level |
|---|---|---|
| **Status** | Only **APPROVED** cards earn points. eProfiling's own `minimum_support_rate` is computed on approved cards' minutes alone, reproduced to 15 digits. Submitted, draft and rejected earn nothing. | Exact |
| **Minutes** | Linear. Our per-area minutes equal eProfiling's `minutes_worked` exactly in every area of all three snapshots (69 area-snapshots). | Exact |
| **Support level** | Sets the rate: INTERMITTENT **1.3406** and MINIMAL **1.6683** points an hour (ratio 0.8036 = 45/56), measured on entries listing the 12 standard activities. **CONSTANT has never been observed** on a qualification area: it could be anywhere from 0 to above MINIMAL, and Smart Batch **guesses** 0.6 × MINIMAL (about 1.00 an hour), always labelled an estimate. NIL is not offered by the web app. | INTERMITTENT, MINIMAL exact; **CONSTANT unknown** |
| **Activities** | An entry that lists **no activities, or only Leave-type ones** (Leave, Leave/Training, Training, Unemployed) earns **0**. Leave-type activities count in the average but are worth 0, so real work plus Leave-type activities is **diluted** by the share of real ones (15 real of 17 = 15/17). Whether real activities differ in value is **not established**, but every real set measured so far (12 standard, all 15) earns the same per real activity (F15). | Zero case and dilution **exact** (F15) |
| **Work area** | Points go to the entry's work area only if it is one of the qualification's areas. Blank names, `;`-joined names and areas outside the qualification earn nothing. **"Leave/Training" is a real work area**; what earns nothing is the *activity*. | Exact |
| **Equipment ranges** | **No effect**: a regression with a range-count term gives zero, over entries with 0 to 50 ranges. They matter only for demonstration elements. | Strong |
| **Card shape, dates** | No effect seen for entries per card (1 to 3), card length (40 to 70 h), week or year, **but** this is tested mainly on one entry type; one 274-day card from 2020 earned about 3 % less than the rule and its age, length and unusual activity lists cannot be separated. Points are never restated. | Largely untested beyond one entry type |

**How good is the simple rule?** With **no fitted parameters**, on the **July state** of the account (the 142 cards approved by 5 July, before the odd 2020 card was approved on 21 August) it predicts all 23 work areas to within **1.5 %** (every area but Leave/Training within 0.7 %), RMS **1.83 points** against **4.84** if dilution is ignored. On the **live state**, which includes the 2020 card, the same rule has RMS **7.56** (plain rule 9.29) and the core pool is +1.15 % off. So the rule is good for ordinary recent cards and visibly wrong on that one old card.

**The categories inside a card (section 5b):** eProfiling files every activity under **Plan, Carry out or Complete** (its own catalogue, `GET /users/{id}/cards/work-areas`; Leave-type activities sit under Plan). Its dashboard figure `activity_category_rate` is now **decoded exactly** (F13): approved minutes split evenly over each entry's activities, summed by category. It is a display statistic; the category does **not** measurably change points (a Plan / Carry out / Complete value model is unstable between snapshots and loses to equal values out of sample).

**What is still unknown:** the CONSTANT rate (**unmeasurable on this account**: all 1,069 approved CONSTANT hours are on blank-area or `;` entries, which never earn, F14); whether individual activities differ in value by less than the data can see; what the 2020 card's 3 % shortfall is caused by (eProfiling itself flags that card in `cards_gt70_h`); and everything on a second account (the optional research export, section 9).

## 2. Why it matters

Smart Batch shows "points after approval" and decides how many weeks a unit needs from points per hour. The flat 1.4 used until v1.2.0 is **4 % too high for INTERMITTENT** and **16 % too low for MINIMAL**. For waiting cards it matters more (section 7).

## 3. Where we looked, and what is there

| Source | Result |
|---|---|
| `GET /users/{id}/qualifications` | The only place points appear: per work area `minutes_worked` and `points` (floating-point noise, e.g. 62.559999999999995). Core and elective pools are in `benchmark_points_requirements`. |
| `GET /users/{id}/cards/{cardId}` (200) | Same fields as the list: no points. Not in the official docs but it works. `/cards/{id}`, `/points`, `/evidences`, `/users/{id}/points`, `/work-areas` return 404; `/users/me/cards/{id}` is 403. |
| `GET /users/me/cards/summary` | `activity_category_rate` (Plan 39.5 %, Carry out 32.0 %, Complete 28.5 %), `minimum_support_rate`, monthly counts. No points. Both rates decoded exactly (F10, F13). |
| `GET /users/{id}/cards/work-areas` (200, found 27/10 in the web bundle) | The **card form's catalogue**: 38 work areas (8 core) with equipment types and ranges, and `activities` grouped as **Plan** (Hazard / risk assessment, Interpret drawings / documentation, Obtain tools / materials, Select wiring / equipment, Work clearance / permit procedures, **and Leave, Leave/Training, Training, Unemployed**), **Carry out** (Deal with unplanned events, Dogging / rigging, Environmental / sustainable practices, Follow safe work procedures, Measure and mark out, Solder / de-solder) and **Complete** (Clean up / store materials, Notify supervisor, Report / respond to workplace incident, Update drawings / documentation). No weights, no points. |
| `GET /users/{id}/cards/submissions` (200) | `daily_activity` (hours a day per card), missing and pending weeks, `card_duration` (`WEEKLY`), `cards_avg_age`, `cards_by_ages`, and **`cards_gt70_h`**, which lists exactly one card: the 2020 backfill card. No points. |
| `GET /users/{id}/qualifications/{qid}/units/{unitCode}/progression/work-areas/cards` (200, 27/10 late) | Per unit: `experience_cards[]` (work area, then each card's `work_area_minutes`) and `demonstration_cards[]` (satisfied elements only: element, role, minimum support, the cards that met it). **No points.** `unitCode` must be the record's own code, e.g. `UEEEL0003 - Non simulated only` (URL-encoded); the bare code returns empty lists on that record. |
| `GET /users/{id}/cards/{cardId}?userDetails=true` | Adds the apprentice's names and email, `is_dummy`, `evidences`; no points. |
| Benchmarks (design hint only) | Total points required ÷ `expected_hours`: 940 / 1,595 = 0.59, 2,620 / 3,190 = 0.82, **4,800 / 4,785 and 6,400 / 6,380 = 1.003**. The scale looks designed around about **1 point an hour** at the end, which would put CONSTANT near 1.0 if a closely supervised apprentice is meant to reach benchmark 4 on time. A design reading, not a measurement. |
| `GET /users/{id}/cards/approved/summary/report` | 403 "Access Denied" for an apprentice (the web app downloads it as `approved-cards-report.pdf`, supervisor/RTO side). `GET /users/{id}/dummy-cards` is POST-only (405). Drafts are not listed by any `status` filter (the summary still counts one). |
| Official docs (`exemplarservices.com.au/wp-content/uploads/2026/10/profiling-api-docs.html`, `lighthouse-api-docs.html`) | Shapes only ("Point values carry floating-point noise. Round them for display"). **No formula.** Profiling is the RTO-side guide; Lighthouse is a separate RTO system, not relevant to points. |
| Organisation and qualification definitions | `GET /organisations/{rtoId}` (and the employer's) has `card_rules` = `{ "applies_chisholm": false }` only; `GET /qualifications` lists **34** qualifications (id, code, description; the official guide says no such endpoint exists); `GET /qualifications/{id}`, `/benchmarks`, `/work-areas`, `/organisations/{id}/settings` are 404. **No rate table anywhere.** Benchmark objects carry `points_required` and `expected_hours` (1,595 / 3,190 / 4,785 / 6,380 h) but they do not divide into our rates. |
| Evidence report PDF (kept privately) | Built in the browser by jsPDF from chart images: no text, no per-card data. |
| Web app bundle (`main-es2015.*.js`, 5 MB Angular, plus its 13 lazy chunks, re-read 27/10 evening) | No points arithmetic anywhere: the dashboard only displays server values (`total_core_work_area_points` etc.), and `activity_category_rate` / `minimum_support_rate` are shown as a plain "Card Activity and Support Summary" table (key, value %). The card form offers **`["MINIMAL","INTERMITTENT","CONSTANT"]`** (NIL is not offered; some accounts get only MINIMAL and CONSTANT, labelled "Minimal Supervision" and "Close Supervision"). |

**Method.** Our per-area minutes (sum of approved entries, `;` entries excluded) equal eProfiling's `minutes_worked` exactly, so only the points side is unknown. Points are linear within a level, so single-card areas and **before/after snapshots** give exact rates. `tools/points-analysis.js` does the checks on a snapshot folder (`tools/live/`, git-ignored account data).

## 4. Established facts

| # | Fact | Evidence |
|---|---|---|
| F1 | Credited minutes per area = Σ approved entries (excluding `;` entries) | All 23 areas equal to the minute, three snapshots |
| F2 | INTERMITTENT entries earn **1.340571 points/hour** | 12 areas, hours 46.7 / 93.3 / 103.3 / 140 (1, 2, 3 and more cards): 62.56 = 2,800 min, 125.12 = 5,600, 187.68 = 8,400, 138.5257 = 6,200. Exactly linear |
| F3 | MINIMAL entries (12 standard activities, 2026) earn **1.668267 points/hour** | 6 cards approved 14/09 to 27/09/2026: Maintain / Repair LV 196 h = +326.9803, Develop and Connect 22 h = +36.7019, both 1.668267 |
| F4 | MINIMAL / INTERMITTENT = 56/45 = 1.2444 (INTERMITTENT / MINIMAL = 0.8036) | Arithmetic on F2, F3. **No claim that the true ratio is a round 0.8**: that was a regularisation artefact (section 5) |
| F5 | An entry with **no activities, or only Leave-type activities**, earns **0** | 2020-01-27 Telecom entry (0 activities, 4 h): 0 points. Card 2024-12-30 (one activity "Leave/Training", 40 h MINIMAL): 0. The 3 leave lines of the 2026 cards: 0 |
| F6 | `;`-joined entries and entries on areas outside the qualification (blank names, "Leave", "Training", "Unemployed" as areas) earn nothing | Exact on every affected area |
| F7 | Points are never restated: an area with no new minutes keeps its points | Snapshot diff: 0 areas changed without new minutes |
| F8 | Points appear on approval, not submission | New cards counted once `approval_time` is set; waiting cards earn nothing yet |
| F9 | Core pool = Σ core areas' points | 6,146.60 (Sept) + 36.70 + 326.98 = 6,510.28 (27/10), to the cent |
| F10 | The summary's `minimum_support_rate` is the share of **approved** cards' minutes by level, over every entry | 11.8078 / 52.2496 / 35.9426 reproduced exactly from the 169 approved cards |
| F11 | **Equipment ranges change nothing** | Entries with 0, 1, 6, 10, 14 and 50 ranges earn the same rate; a range-count regression term is zero (independent review) |
| F12 | Leave-type activities dilute: real work plus Leave/Training earns less | Fit-free prediction of the July state: the Leave/Training area (445.90 actual) 439.3 predicted with dilution against 467.1 without; July RMS 1.83 against 4.84 |
| F13 | `activity_category_rate[c]` = 100 × Σ over **approved** entries of minutes × (activities of the entry in category c ÷ activities listed on the entry) ÷ Σ approved minutes, using the `cards/work-areas` catalogue | Reproduced to 1e-13 (float summation order): 39.5055220103 / 31.9564019804 / 28.4938933877. The three add to 99.956, not 100, because the one approved entry with no activities (240 min) counts in the denominator only. The official guide's example fits the same rule (support shares in 51ths, activity shares in 3,060ths = 51 × 60). eProfiling does compute a per-activity minute share server-side, the same shape as the dilution in F12 |
| F14 | The CONSTANT rate **cannot be measured on this account yet** | Approved CONSTANT minutes: 649 h on blank-area cards and 420 h on `;` entries, 0 h on a qualification area, in **both** qualification records: eProfiling has never computed a CONSTANT points value for this account, so no endpoint can show one. **The way in:** 14 waiting cards (18 Aug to 17 Nov 2025) carry **560 h of CONSTANT on real areas, every line with the 12 standard activities**; the first one approved gives the exact rate from a before/after snapshot (`points-analysis.js --since`). If they are corrected to MINIMAL first, that route closes |
| F15 | **Dilution is exact**, and the full real set earns the same as the 12 standard | The plain UEE30820 record (26 areas, 10,480 more minutes than Non Simulated) also credits the Leave, Training and Unemployed **work areas**: Training 40 h MINIMAL, 17 activities with 15 real = 58.88 = 40 × 1.668267 × 15/17; Leave 56 h MINIMAL, 19 activities with 15 real = 73.7549 = 56 × 1.668267 × 15/19; Unemployed 46.7 h INTERMITTENT, 42 real = 62.56 at the plain rate. Exact to the cent |

## 5. What we tried, what was withdrawn, and why

**Tried (27/10/2026).** (a) Treat every distinct (support level, activity list) as an unknown multiplier over three snapshots: the 69 equations have rank 14 for 24 unknowns, so only 7 groups are pinned individually (4 trivially: the two reference sets and the zero groups) and 3 non-trivial multipliers are exact: INTERMITTENT with 13 activities 0.9979 of the 14-activity set; MINIMAL with 8 activities 0.9727 and with 7 activities 0.9777 of the standard set. (b) Fit one value per activity and take the **mean** over the entry's activities: in-sample RMS 0.3 over 69 equations; leave-one-area-out error 2.1 against 9.3 for the plain rule. (c) Fit the INTERMITTENT/MINIMAL ratio with that model: the minimum sat at exactly 0.8000, suggesting evenly spaced levels 0.6 / 0.8 / 1.0 and CONSTANT = 0.6 × MINIMAL.

**Withdrawn after an independent review (same night).** The reviewer rebuilt the design from raw data and found:
1. **Effective sample size about 10** against 12 to 15 fitted values; the mean design has rank 12 (about 2 degrees of freedom actually test the structure). Unridged, the model fits all 69 equations to 1e-13 (vacuous); **random activity memberships of the same sizes also fit exactly 99.9 % of the time**. The "RMS 0.3" was a ridge effect.
2. **The held-out test did not discriminate.** Leave-one-area-out RMS: real memberships 1.33 against a random-membership median of 1.9 (only 13 % of random draws did as well, not significant); per-group free multipliers 1.39; Leave dilution plus level scales plus one backfill factor 2.36. The 15-value mean model was not distinguishable from these. 12 of the 23 areas are one entry type and trivially predicted; the "plain 9.3" baseline had no dilution (dilution alone: 7.6).
3. **The snapshots are not independent.** The September-to-live increment is 2 areas (6 cards, +363.7 points, all the reference set). The July-to-September increment is dominated by **one 2020 card** (274 days, 1,359 h, 9 entries, approved 21 August); fitting on July and predicting it has no skill over the plain rule (RMS 10.3 against 10.8).
4. **The "a subset earns more than its superset" clue rests on that one card** (MINIMAL 7 and 8 activities), where card age, length and activity set are confounded; a single backfill factor of 0.9657 explains the same shortfall. "No additive-weight model can do that" was false: a negative weight does it.
5. **The 0.8000 ratio is a ridge artefact.** Unridged the data fit for any scale from 0.97 to 1.05; boxed to ±10 % on activity values the ratio is feasible over 0.794 to 0.804. The measured 0.8036 sits inside it. Two levels cannot establish equal spacing (that needs three), so "0.6 / 0.8 / 1.0" was **numerology**.

**What stands:** F1 to F12 (linear in minutes, levels set the rate, approved only, equipment none, Leave-type zero and dilution), with the independent reviewer's confidences of **about 90 %** for "points = Σ hours × a rate set by (level, activity set), added on approval, linear, ignoring ranges" and **about 80 %** for Leave-type dilution. **About 40 %** that "the mean of 15 per-activity values" is the true form: **not used**. The fitted values (which the code briefly shipped) were removed; the exploratory tool `tools/fit-points-model.js` remains, marked exploratory.

## 5b. The categories inside a card (27/10/2026 evening)

**Question:** do Plan, Carry out and Complete activities earn different points? **Test:** the per-area points are linear in three category values (`v_Plan`, `v_Carry`, `v_Complete`, each entry's hours × level rate split evenly over its activities, Leave-type worth 0), so ordinary least squares, leave-one-area-out, and a null of 300 random groupings of the same sizes.

| State | Equal values (no fit) RMS | Category fit | Leave-one-area-out RMS | Random groupings did as well |
|---|---|---|---|---|
| July (142 cards) | 1.83 | 0.97 / 0.94 / 1.12 | 0.80 | 9 % (not significant) |
| Live (169 cards) | 7.56 | 0.85 / 1.11 / 1.04 | 5.57 | 94 % (worse than random) |
| Live minus the 9 areas the 2020 card touched (14 areas) | **1.76** | 0.79 / 1.03 / 1.23 | 11.2 | 42 % |

**Verdict: no category effect.** A simulation shows that if the values were real, the July data would pin each one to about ±0.015, and the live state (which contains every July card) would repeat them. Instead they move by up to 0.17 and the fit loses to plain equal values out of sample. Activity mixes barely vary (most entries are about 5 Plan / 4 to 5 Carry out / 3 to 4 Complete), so a small effect (under about 5 %) cannot be excluded, but nothing in the data asks for one. The category catalogue is still useful: it is the one eProfiling uses for its dashboard, and it is the right list to build cards from (Smart Batch hardcodes the same activities in `lib/algorithm.js`).

**The 2020 card:** eProfiling's own `cards_gt70_h` flags it (one card longer than 70 h). Its entries list 7 to 8 activities (3 Plan / 2 Carry out / 3 Complete), unlike any recent card, so its 3 % shortfall still cannot be pinned on age, length or activity set.

## 6. The simple rule against the account

`node tools/points-analysis.js tools/live/snapshot-2026-10-27` (hours × level rate × share of real activities; `;`, blank and non-qualification areas earn nothing). Fit-free, so the July state is a fair out-of-sample test:

**July state** (142 cards approved by 5 July): RMS **1.83** (ignoring dilution **4.84**); worst area 1.48 % (Leave/Training, 6.6 of 445.9 points); the rest within 0.7 %:

| Work area | Actual | Rule | Diff |
|---|---|---|---|
| Leave/Training | 445.90 | 439.31 | +6.59 |
| Install / Fabricate LV Wiring Systems and Supports | 725.04 | 729.42 | -4.38 |
| Maintain / Repair LV Circuits and Equipment | 398.38 | 400.98 | -2.60 |
| Test / Verify LV Circuits and Equipment | 374.56 | 377.00 | -2.44 |
| Select / Arrange LV Wiring and Equipment | 295.49 | 294.33 | +1.16 |
| Terminate LV Cables and Conductors | 258.83 | 259.18 | -0.34 |
| Install LV Appliances and Accessories | 392.86 | 393.12 | -0.26 |
| Develop and Connect Control Circuits, Maintain / Fault Find (Hazardous) | | | under 0.1 |

The small negative differences sit on entries that list fewer than 12 activities (under 1 %), unexplained.

**Live state** (169 cards, includes the 2020 card): RMS **7.56**; core pool actual 6,510.3, rule 6,584.8 (+1.15 %); elective 1,625.5 vs 1,619.0 (-0.40 %). The flat 1.4 was -8.21 % on the core pool, the plain per-level rule +1.27 %. The remaining error is dominated by the one 2020 card (it earned about 3.4 % less than the rule). Harness check 25 pins both: July-state RMS under 2.5 and worst area under 1.6 %, **and** the September-state limitation (RMS over 5), so neither can be forgotten.

## 7. What is already submitted: the 21 waiting cards

Simple rule, CONSTANT at the guessed 1.0010 an hour; 810 core earning hours, 560 of them CONSTANT:

| Core work area | Hours by level | Estimate | Old flat 1.4 |
|---|---|---|---|
| Select / Arrange LV Wiring and Equipment | 88 I, 48 M, 38.5 C | 236.6 | 244.3 |
| Test / Verify LV Circuits and Equipment | 90 M, 84.5 C | 234.7 | 244.3 |
| Install LV Appliances and Accessories | 152 C | 152.1 | 212.8 |
| Terminate LV Cables and Conductors | 97 C | 97.1 | 135.8 |
| Install / Fabricate LV Wiring Systems and Supports | 24 I, 53 C | 85.2 | 107.8 |
| Maintain / Repair LV Circuits and Equipment | 61.5 C | 61.6 | 86.1 |
| Develop and Connect Control Circuits | 49.5 C | 49.5 | 69.3 |
| Test and Connect LV Machines | 24 C | 24.0 | 33.6 |
| **Total** | **560 C of 810 h** | **940.9** | **1,134.0** |

- Core points **now 6,510.3**; after approval about **7,451** with the CONSTANT guess. **CONSTANT sensitivity** (core points the waiting cards add): CONSTANT pays 0 → **380**; the guess → **941**; the INTERMITTENT rate → **1,131**; the MINIMAL rate → **1,315**. The flat 1.4 estimate (1,134) was right only if CONSTANT paid the INTERMITTENT rate.
- No waiting card contains a `;` entry. The only waiting hours that earn 0 are 56 h of Leave/Training.
- Also seen: 1 DRAFT card (summary), 6 more approved cards than the September fixture.
- **The CONSTANT levels are probably a data error (maintainer, 27/10):** the maintainer says all 21 should be MINIMAL. The 16 older cards carry CONSTANT because the original cards did and the 13/09 re-lining (`tools/fix-cards.js`) preserved each level; the v1.0.6 default was Intermittent. **If they are corrected to MINIMAL, the CONSTANT question stops mattering for this account.**

**What Smart Batch concludes** (planner on the 27/10 snapshot, one missing week left, 40 h weeks at MINIMAL):

| Waiting cards treated as... | Add (core pts) | More weekly cards after this week | Finishes around |
|---|---|---|---|
| ignored (v1.1.1 for points) | 0 | 43 | Aug 2027 |
| as they are now (CONSTANT guessed) | 941 | 20 | Mar 2027 |
| all MINIMAL (as the maintainer says they should be) | 1,351 | 19 | Mar 2027 |

Ignoring the waiting cards overstated the remaining work by 23 weekly cards; the CONSTANT-versus-MINIMAL question changes the plan by one week. A heuristic audit (oldest first, work entries only) found 212 of the 810 earning hours aimed at gaps already covered, all on the 16 older cards; the 5 newest had none. Indicative only.

## 8. What Smart Batch does with this (published formula, 28/10/2026, v1.4.0)

1. **Two models, chosen per qualification** (`lib/algorithm.js`): `extractGapData` sets `gapData.pointsModel` from the qualification code. **`'published'`** for codes starting UEE30820 or UEE33020 (section 0): an entry's points = hours x `pointsPerHour(level, 'published')` (1.564 x 0.6 / 0.8 / 1.0) x `activityFactorOf(activities, 'published')` (mean scaling of the distinct listed activities; a real activity not in the table counts 1.0). **`'measured'`** for every other qualification, exactly as v1.3.0: INTERMITTENT 1.3406 and MINIMAL 1.6683 measured, CONSTANT assumed at 0.6 x MINIMAL (about 1.00) or measured on the account (`measureConstantRate`), NIL at the MINIMAL rate, x the share of real activities. 1.564 is never applied to a qualification whose specification has not been read.
2. **Every entry is estimated from its actual activity list** under either model: waiting cards (`projectPendingPoints`), the planner's own lines (`rateFor`, from the activities `deriveActivities` writes) and the unit brief (`unitBrief`, a standard line). A standard line on the published path: CONSTANT 1.001, INTERMITTENT 1.3346, MINIMAL 1.6683 an hour.
3. **CONSTANT is no longer a guess on the published path**: not flagged in `unmeasuredHours`, no "about" on Review, and the content script does not try to measure it. NIL (not offered by the web app) is still flagged.
4. **Crossing margin:** `hoursToCross` uses 1 % on the published path (the formula is exact; harness check 25 sweeps 108,000 sized entries and finds none short, while no margin leaves 3 a hair short from floating point alone) and keeps 10 % on the measured path.
5. **Activity values are for estimating only.** `STANDARD_ACTIVITIES` and `deriveActivities` are unchanged: an entry lists the work actually done, never a list chosen for points (section 0, section 9).
6. **Wording:** the "How Smart Batch calculates" Points section states the published formula for UEE30820 / UEE33020 and the measured rates for other qualifications; Review says it uses the published formula; waiting cards are still described as what they add *once approved*. The optional "Download points data" export stays, now asking mainly for other qualifications.
7. **Open:** a supervisor can change a line before approving; other trades' specifications have not been read.
8. **The guard (29/10/2026, review MAJOR 1).** The formula is applied to an account only after checking it against that account's own approved points: `checkPointsModel(approved, gapData)` (`lib/algorithm.js`, called once by the content script before `measureConstantRate` and `projectPendingPoints`) sums the formula over the approved cards with eProfiling's skip rules (area not on the record, or `;`) and divides eProfiling's own total by it.

| Status | Ratio (eProfiling / formula) | Effect |
|---|---|---|
| `verified` | within 0.5 % of 1 (the maintainer's July and September states: 1.000000000000) | formula as is, 1 % crossing margin, "exact" wording |
| `pwr` | within 0.5 % of 1.238 / 1.564 = 0.7916 | `pointsFactor` 1.238 (Previous Work Recognition, spec section 4.1; the record has no field that shows it), 1 % margin, exact |
| `calibrated` | anything else | `pointsModel: 'calibrated'`, `pointsFactor` = 1.564 x min(1, ratio): scaled **down** only, so an incomplete card pull cannot inflate it; 10 % margin; "about" |
| `unchecked` | under 50 formula points approved | formula kept, 10 % margin, "about" |

Without the guard a PWR account's waiting cards came out 26 % high (2,785 true points shown as 3,519 on 20 replayed cards) and every sized crossing fell short. Harness check 29 replays those scenarios (PWR, x 0.9, half the cards missing, nothing approved, other qualification) against an independent oracle; content check 4 runs a PWR account through the real load.

9. **First live test of the 1 % margin (29/10/2026).** The 14 cards sent by hand (weeks of 18 Aug to 17 Nov 2025, MINIMAL, the guard `verified` at ratio 0.9999999999999994) were sized by the rolling planner at the 1 % margin. If approved as sent, the oracle puts Terminate at 600.7 / 600, Install LV Appliances at 1000.7 / 1000 and Test / Verify at 1000.8 / 1000, closing UEEEL0039 with well under a point to spare in each area. After approval, compare eProfiling's per-area points with these figures: an exact match confirms the formula on multi-line cards written by Smart Batch; any shortfall means a line was changed on approval or the margin is too thin.

10. **Safety hour (29/10/2026, v1.4.0).** Because a verified account's crossings came out under a point over, every line sized to cross a mark now gets one extra hour at its own rate, taken from the same week (`SAFETY_HOURS`, `safetyHours`; [Algorithm Reference](algorithm.md) "Safety top-up"). From the formula, an hour at the line's rate survives one of: 60 minutes trimmed, the hours rounded down to the hour, or one 1.2-value activity removed from a standard line (-1.14 %, so up to 88 h). A drop from MINIMAL to INTERMITTENT (-20 %) is not covered. On the 29/10 snapshot UEEEL0039 now ends 2.4 points over in each area instead of 0.7, with no change to when units close. The 14 cards already sent keep the 1 % sizing.

## 9. How to reproduce and extend this

1. Take a snapshot (read-only): qualifications, `cards?status=APPROVED`, `cards?status=SUBMITTED`, summary, into `tools/live/snapshot-YYYY-MM-DD/` (git-ignored). The probe procedure is in [the change log](eprofiling-changes.md); a bearer token is needed (DevTools, about 6 hours).
2. `node tools/points-analysis.js <snapshotDir>` for the rule against the account and the waiting-card estimate with the CONSTANT sensitivity.
3. After more cards are approved: `node tools/points-analysis.js <newDir> --since <oldDir>`; for every area with a single level, `dPts/h` is that level's exact rate. **When the supervisor approves the 21 waiting cards, snapshot again: any CONSTANT card that is approved on a qualification area fixes CONSTANT exactly.**
4. `node tools/fit-points-model.js ...` is **exploratory**: any use needs a null (shuffled activity memberships) and a holdout that is not a leave-one-area-out of the same cards. An approved card whose activity list honestly differs from the standard set is natural data; do **not** list fewer activities than were actually done to run an experiment, because that falsifies the record.
5. **Research export (v1.2.0):** Info screen, "Download points data (optional)" saves `smart-batch-points-data.json` (hours by support level and activity list next to eProfiling's own minutes and points per work area; no names, dates, ids or supervisors, asserted by content check 3). Apprentices can email it to the support address; several accounts, especially one with approved CONSTANT cards, are the single most valuable new data.

## 10. Raw facts log

- 27/10/2026: snapshot taken, 169 approved / 21 submitted / 1 draft; core 6,510.28, elective 1,625.5. The July state was rebuilt from the September cards' `approval_time` (142 cards approved before 5 July) and the July qualification payload (`quals.json`); the July fixture's own cards (`cards.json`, 4 approved) are a partial sample and are not used.
- 13/09/2026 to 27/10/2026: 6 cards approved by the supervisor (14/09 x5, 27/09 x1): the exact MINIMAL measurement.
- 21/08/2026: the 274-day 2020 backfill card was approved.
- Fixtures under `extension/lib/__fixtures__/` are anonymised; `tools/live/` is not committed.

Navigation: [Documentation Index](README.md) · [Completion Model](eprofiling-model.md)
