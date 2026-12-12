# eProfiling Guide - How Cards, Points and Progress Work

*A plain-English guide for a new developer or an apprentice with no background. Read it top to bottom and you should understand how eProfiling turns weekly cards into finished units, how points are worked out, and why Smart Batch plans cards the way it does. First written 27/10/2026 from a browser-agent investigation of the maintainer's own account; **rewritten 29/10/2026** after the points formula was found and checked. Every fact below was checked against the owning reference doc or the code on that date; the links say where each one lives.*

**Account studied:** the maintainer's own apprentice account, Certificate III in Electrotechnology Electrician (UEE30820), Non Simulated track. One account, so anything marked *unverified* has not been seen anywhere else.

## The short version

- **eProfiling** is the website where apprentices log a **card** for each week of work. A supervisor approves or rejects it. Only **approved** cards count for anything.
- A unit of competency is finished when **both** of its tracks are done: **experience** (enough **points** in the right work areas) and **demonstration** (specific tasks, with specific equipment, logged enough times).
- **Points are no longer a mystery.** eProfiling publishes the formula: **points = hours x 1.564 x support level scaling x the average value of the line's activities**. It reproduces every work-area total on the maintainer's account exactly (49 of 49, error 0.0000).
- Equipment ranges and the shape of a card do **not** change points. They matter only for demonstrations.
- Smart Batch reads eProfiling's own record of what each unit still needs, then writes cards that close those gaps. It never invents work: **every line must match work the apprentice really did**, and the apprentice checks every line before sending.

## 1. Glossary

| Term | Meaning |
|---|---|
| **Card** | One week (Monday to Sunday) of logged work. Status: Draft, Submitted, Rejected or Approved |
| **Line** (work entry) | One row on a card: a work area, hours (stored as minutes), a support level, the activities done, the equipment ranges worked on, optional evidence. A card can have several lines |
| **Work area** | A category of work, e.g. "Maintain / Repair LV Circuits and Equipment". Some are **core** work areas |
| **Support level** | How closely you were supervised: CONSTANT (close), INTERMITTENT (some), MINIMAL (little). The web form offers these three; NIL exists in the data but is not offered |
| **Activities** | Tasks ticked on a line, grouped Plan / Carry out / Complete (e.g. Hazard / risk assessment, Measure and mark out, Notify supervisor) |
| **Equipment ranges** | What you worked on or with (e.g. Insulation resistance, Space heating, Domestic / residential) |
| **Unit** | A unit of competency, e.g. UEEEL0008. **Core** units are compulsory; electives are chosen |
| **Non Simulated** | The workplace record: only the on-the-job part of each unit (UEEEL0008: 4 demonstration elements, against 28 on the full record). Not a copy: eProfiling credits each record on its own, so one can be complete while the other is short (20/11/2026). Since v1.6.0 Smart Batch plans the core units of both records, never the full record's electives |
| **Element** | One demonstration requirement inside a unit: a task, in certain work areas, with certain equipment, at a minimum support level, a minimum number of times |
| **Points** | The experience score, kept per work area |
| **Benchmark** | A milestone (1 to 4) expressed in points, used for the dashboard's progress chart |
| **RTO** | Registered training organisation (the apprentice's training provider) |

## 2. How a card becomes progress

1. The apprentice creates a card for a week, adds lines, and submits it, naming a supervisor (**nominated supervisor**).
2. The supervisor approves or rejects it. Until then it counts for nothing.
3. On approval, eProfiling's server recalculates the apprentice's progress. Units carry a `percentage_update_date`; 12 of its 13 distinct dates on the maintainer's account are card approval days, so units appear to be recalculated on approval.
4. The website only displays the server's numbers. It floors each percentage and caps it at 100.

**What counts and what doesn't:**

| Card or line | Counts? |
|---|---|
| Approved card, each line on its own | Yes: each line's minutes go to its own work area and it is checked against demonstrations on its own |
| Submitted (waiting), draft, rejected | No, nothing until approved. A draft can still block its week from getting another card |
| A line whose work area joins names with `;` ("A; B; C") | Never, even when approved. Older versions of Smart Batch (before v1.0.7) wrote these |
| A line with a blank work area, or one outside the qualification | No points |

Hours are typed as decimals (7.5, not 7:30) and stored as minutes. A card can be any length but eProfiling flags cards over 70 hours.

Source: [Completion Model](eprofiling-model.md) Rule 1; [Points System](eprofiling-points-system.md) F1, F5 to F8.

## 3. A unit has two tracks, and both must finish

### 3.1 Experience: points in the right work areas

Each unit sets point targets per work area. The server states every unmet requirement exactly. Two shapes exist:

- **"N criteria required"**: each criterion reads "Minimum of N experience points in AT LEAST ONE (M) of the following work areas" or "... in ALL of the following work areas". For example, one UEEEL unit needs 400 points in **all** of four listed areas.
- **"N work areas required"** (UEEEL0005, 0014, 0039): the unit needs a number of its listed areas to reach their targets. UEEEL0039 on the maintainer's account needed several areas each to reach 600 or 1,000 points.

### 3.2 Demonstration: specific tasks, enough times

Each element says, for example: the task in "Select / Arrange LV Wiring and Equipment", with "(Domestic / residential AND Arrange control and protection)", role "Carry out", at least CONSTANT support, **2** occasions. A line counts toward an element when its work area is one the element allows, its support level is at least the minimum (CONSTANT means any level), it lists the named activity if the element names one, and its equipment ranges satisfy the element's rule ("any of", "at least N of", or AND / OR combinations).

- **One line can count for many elements.** On the maintainer's account a single qualifying line was credited to every element it satisfied (82 of 82 cases checked, up to 85 elements from one line).
- **Counting occasions.** Smart Batch assumes one occasion per card per element. eProfiling's `occurrences_met` fits "one per qualifying line" in 90 % of cases, but that is *unverified*, so Smart Batch does not rely on it.
- 53 elements allow more than one work area; any of them counts.

### 3.3 The percentages on the dashboard

These are display figures; Smart Batch plans from the requirement lists, never from the percentages.

| Figure | How it is worked out | Checked |
|---|---|---|
| Demonstration % | the average over **all** the unit's elements of `min(1, occasions met / occasions needed)`, so 1 of 2 occasions earns half | 98 of 98 units |
| Experience %, "N criteria" units | criteria met / criteria required | 25 of 25 |
| Experience %, "N work areas" units | the sum over listed areas of `min(1, points / target)` / areas required | 41 of 44 (the other 3 use the plain average over every listed area) |
| A unit's bar on the evidence report | `floor(mean(experience %, demonstration %))` | every core unit |
| The core figure the RTO quotes | the average of the core units' bars (maintainer's account: 89 % on 11/09/2026, the figure the RTO quoted) | exact |

A unit is **complete** only when both tracks are fully met. A "1 of 4 areas" unit can show 19 % and still finish with one area, which is why the percentage says little about the work left. Source: [Completion Model](eprofiling-model.md) Rule 3 and "How the two percentages are computed".

### 3.4 Benchmarks

`benchmark_progress` holds two levels: total-points benchmarks (core 880 / 2,460 / 4,500 / 6,000; elective 60 / 160 / 300 / 400) and per-area tiers (e.g. Terminate 70 / 300 / 450 / 600). `current_benchmark` is the first benchmark not yet met by **every** core area, so an apprentice can be past 6,000 core points and still sit at benchmark 3. Neither is completion: the qualification is complete when every core unit is. These targets are the specification's own "Staging" table.

## 4. Points

### 4.1 The formula (found 27/10/2026)

eProfiling publishes it in its help documents: the UEE30820 specification (section 4.1, "Longitudinal Benchmarks") and a one-page "UEE30820 Hours to Points" infographic. For each approved line:

> **points = hours x 1.564 x support scaling x (the sum of the line's activity scalings / the number of distinct activities listed)**

| Part | Value |
|---|---|
| **Multiplication factor** | **1.564** (7,900 gross hours / 5,050 hours of work exposure, allowing for training, leave, holidays and downtime). A Previous Work Recognition variant uses **1.238**; not seen on the maintainer's account |
| **Support scaling** | CONSTANT **0.6**, INTERMITTENT **0.8**, MINIMAL **1.0** |
| **Activity scaling 1.2** | Hazard / risk assessment, Select wiring / equipment, Deal with unplanned events, Report / respond to workplace incident |
| **Activity scaling 1.1** | Dogging / rigging, Update drawings / documentation |
| **Activity scaling 1.0** | every other real activity (Interpret drawings, Obtain tools / materials, Measure and mark out, Notify supervisor, ...) |
| **Activity scaling 0** | Leave, Leave/Training, Training, Unemployed: worth nothing, **but they still count in the average** |

The infographic's own example: 2 hours of Hazard / risk assessment under constant supervision = 2 x 1.2 x 0.6 x 1.564 = **2.25 points**. The Electrical Fitting specification (UEE33020) carries the identical table. Other trades' specifications have not been read, so the factor is not assumed for them.

**How well it fits:** applied to all 169 approved cards on the maintainer's account, it reproduces every work-area total in both qualification records (49 area records) with **RMS 0.0000**, including a long 2020 backdated card that earlier analysis could not explain. Smart Batch's harness reproduces the July and September fixtures to about 1e-13 points.

### 4.2 What it means per hour

Smart Batch's lines list the 12 standard activities (four of them worth 1.2), whose average value is 16/15 = 1.0667:

| Line | Points an hour |
|---|---|
| Standard 12 activities, CONSTANT | 1.564 x 0.6 x 16/15 = **1.001** |
| Standard 12 activities, INTERMITTENT | 1.564 x 0.8 x 16/15 = **1.3346** |
| Standard 12 activities, MINIMAL | 1.564 x 1.0 x 16/15 = **1.6683** |
| The maintainer's usual INTERMITTENT line (12 + Dogging / rigging + Update drawings, 14 activities, average 15/14) | **1.3406** (the "measured" rate from before the formula was found) |
| 12 standard + Leave/Training, MINIMAL | 1.564 x 12.8 / 13 = **1.540** (the Leave-type activity dilutes) |
| A line with no activities, or only Leave-type ones | **0** |

So a 40-hour MINIMAL week of standard lines earns about 66.7 points; an INTERMITTENT week about 53.4.

### 4.3 What does not change points

- **Equipment ranges:** none. Lines with 0 to 50 ranges earn the same rate. They matter only for demonstrations.
- **Card shape and dates:** the number of lines on a card, card length and the week or year make no difference.
- **Submitted cards:** nothing until approved; points are added on approval and are never restated afterwards.

### 4.4 What the formula settled (and what the 27/10 notes got wrong)

The first version of this guide said the hours-to-points conversion was never found, that MINIMAL "has no flat rate", and that more ticks gave the clean rate. All three are superseded:

| Old observation | Explained by the formula |
|---|---|
| INTERMITTENT earns exactly 1.3406 an hour | the 14-activity INTERMITTENT line: 1.564 x 0.8 x 15/14 |
| MINIMAL averages 1.5 to 1.6 an hour by area | areas mix support levels and activity lists; a standard MINIMAL line is exactly 1.6683 |
| Some 2020 hours earned 0 | that line listed no activities |
| "Leave/Training" earns points | it is a real work area; its points come from the real activities listed beside Leave/Training (which itself is worth 0 and dilutes the average) |
| The 2020 card earned about 3 % less | its lines list 7 or 8 activities with a lower average value |
| "More ticks give the clean rate" | equipment does nothing; only the activity average matters |

Evidence and the record of how it was found: [Points System](eprofiling-points-system.md) section 0 (formula), sections 4 to 6 (the measurements it replaced).

### 4.5 Smart Batch's guard

The formula is only trusted when it reproduces an account's **own** approved points. Each time Smart Batch loads, `checkPointsModel` sums the formula over the approved cards and compares it with eProfiling's totals:

| Result | Ratio (eProfiling / formula) | What Smart Batch does |
|---|---|---|
| `verified` | within 0.5 % (maintainer's account: 1.000000000000) | formula as published, numbers called exact, 1 % margin plus a safety hour (section 5.3) |
| `pwr` | about 0.7916 (1.238 / 1.564) | Previous Work Recognition factor, exact, same margins |
| `calibrated` | anything else | factor scaled **down** to the account's own points (never up), numbers shown as estimates, 10 % margin |
| `unchecked` | under 50 formula points approved | formula kept, estimates, 10 % margin |

Other qualifications use rates measured on real cards (INTERMITTENT 1.3406, MINIMAL 1.6683, CONSTANT estimated or measured per account) with a 10 % margin. Source: [Algorithm Reference](algorithm.md) "The points guard"; [Points System](eprofiling-points-system.md) section 8.

## 5. How Smart Batch plans lines, and why

Full detail: [Algorithm Reference](algorithm.md). The ideas, in order:

### 5.1 Plan from the whole profile

Before planning, Smart Batch reads approved progress (eProfiling's own numbers), cards **waiting** for approval (their points and demonstrations are estimated and planned around), drafts (count nothing but may block a week), and the missing weeks. A planner blind to waiting cards repeats work they already cover: on the maintainer's account that was the difference between 43 and 27 more weekly cards (27/10/2026). This is a standing project rule (see [Algorithm Reference](algorithm.md#planning-invariants-standing-rule), "Planning invariants").

### 5.2 The rolling, multi-line card

One card per missing week, oldest first, each starting from what the earlier cards left:

1. **Queue the open units**: units the apprentice chose to finish first, then core units, then the fewest cards and hours to close.
2. **Line 1 finishes the closest unit.** Its open elements join one line in an allowed area (only the equipment ranges still missing are added), and its points needs get the hours to cross their targets.
3. **The rest of the week moves the next units** as lines 2 and 3 (one to three work lines a card; the apprentice can choose fewer).
4. **Every line is booked against every element it satisfies**, the way eProfiling credits one line to many elements, but once per card per element (the conservative reading).
5. **Units needing points in several areas** (like UEEEL0039) climb in all of them together, because crossing one area alone closes nothing.
6. **No hours lost**: every card adds up to the week. Leftover hours become ordinary work in the apprentice's two most-worked core areas, and a week with nothing left to target still gets an **ordinary** card. Days off become a Leave/Training line.
7. **Plausible lines**: a demonstration line is at least a working day and 2 hours a range, with at most 12 ranges (from the maintainer's own 127 approved lines; judgement calls, not eProfiling rules).

On the maintainer's 29/10 snapshot (21 missing weeks, MINIMAL, three lines a card) this closes all six open core units by week 11. The previous one-line planner closed 4 of 6 in 21 weeks.

### 5.3 Margins and the safety hour

A points line is sized to cross its target with room to spare. With the formula verified exact, the old 1 % margin left UEEEL0039 under a point over in three areas, so one supervisor trimming 30 minutes before approving would have left the unit open. **Since v1.4.0**, every line sized to cross a points target gets **one extra hour at its own rate** (MINIMAL: 1.67 points), taken from the **same week** (later lines or ordinary work get less; no card ever grows). From the formula, that hour survives any one of: up to 60 minutes trimmed off the line, its hours rounded down to the hour, or one 1.2-value activity removed (lines up to 88 h). It does **not** cover a supervisor lowering the support level (MINIMAL to INTERMITTENT is 20 % fewer points) or rejecting the card; the next scan starts from eProfiling's own numbers and plans the shortfall. When a week has no room for the hour, the line gets the plain 1 % crossing and Review says so. On the maintainer's snapshot UEEEL0039 now finishes 2.4 points over in each area, with no change to when units close.

### 5.4 The supervisor list and admin accounts

eProfiling's card form lists the people a card can be sent to. Smart Batch asks for the same list in two requests (`GET /users/{id}/organisations/users?roles=SUPERVISOR` and `?roles=EMPLOYER_ADMIN`, one role each; a comma list is refused), active users only:

- **Supervisors** approve cards.
- **Admin accounts** (EMPLOYER_ADMIN, e.g. the maintainer's employer's company account) do not approve cards; per the maintainer, they pass each card on to a supervisor. eProfiling accepts one as the nominated supervisor (6 approved cards in the maintainer's 2024 history, and 14 cards created on 29/10/2026). How other employers use these accounts, and the end-to-end approval through an admin account, are *unverified*.

The popup shows two groups, defaults to the first supervisor, and picks an admin account only when it is the only choice. Source: [Change Log](eprofiling-changes.md) 29/10/2026; [API Reference](api-reference.md).

## 6. The honesty rule

Cards are a record of real work sent to a supervisor and kept on the apprentice's training record. So:

- **Every line must match work the apprentice actually did that week.** Smart Batch chooses work areas and hours that finish units; it does not know what was done. Review shows a reminder above Send, lists each line's ticked equipment ranges, and marks ordinary lines.
- **Never tune activities for points.** The activity values exist for estimating only. The student manual says to tick what you did; Smart Batch writes the standard activities plus any the element names, the same under every points model.
- **"Any of" equipment:** where a requirement accepts any one of several ranges, Smart Batch ticks the first one listed. The apprentice should change it to the one they worked on (a card can be edited in eProfiling until it is approved).
- **Never list fewer activities than were done to run an experiment**; that falsifies the record.

## 7. Where the data lives (for developers)

| Need | Where |
|---|---|
| Hosts, auth, every dated change | [Change Log](eprofiling-changes.md): web `profiling.exemplarservices.com.au`, API `api.profiling.exemplarservices.com.au/api/v1`, a Cognito token in the page's `localStorage` |
| Every endpoint, schemas, value sets | [Endpoints](eprofiling-endpoints.md) |
| Field dictionary | [Variables](eprofiling-variables.md) |
| The big record (`GET /users/{id}/qualifications`, about 5 MB) | `qualifications[]` with `benchmark_progress` (per-area `points` and `minutes_worked`: the best place for totals), `experience.units[]` (the points requirements) and `demonstration[]` (`elements_satisfied` / `elements_not_satisfied`, each with `element_work_areas`, `equipment_range_criteria`, `minimum_occurrences`, `minimum_support`, `occurrences_met`, `element_met_cards`) |
| Cards | `GET /users/{id}/cards?status=...` (page size 100), `POST /users/{id}/cards` (create), `PUT .../cards/{cardId}` (edit; approved cards refuse apprentice edits), `POST .../cards/validate` (date-overlap check only) |
| Summary | `GET /users/me/cards/summary`: status counts, `missing_week_dates`, `activity_category_rate` and `minimum_support_rate` (both decoded exactly: shares of approved minutes) |
| Which cards count for a unit | `GET /users/{id}/qualifications/{qid}/units/{unitCode}/progression/work-areas/cards`, with the record's own unit code (e.g. "UEEEL0003 - Non simulated only"); the bare code returns empty lists, which is why "View Contributing Cards" looked empty in the first investigation |
| What no endpoint exposes | points per card, the formula's factors, unit rules as data |

`minutes_worked` is 0 inside many unit-level work-area details but correct in `benchmark_progress.work_areas`. `GET /users/me/fe/config` (a 503 once in the first investigation) returns the site's colour theme.

## 8. Still open

| Question | Status |
|---|---|
| Does eProfiling count one occasion per qualifying **line** rather than per card? | 90 % fit, unconfirmed; Smart Batch counts per card |
| Capstone Readiness red / green rules (Install LV Appliances showed red at 768 points) | Unexplained; the manuals give no thresholds |
| The factor and tables for trades other than UEE30820 / UEE33020 | Not read; those use measured rates |
| Approval through an admin account, end to end | The 14 cards sent 29/10/2026 will show it once approved |
| Do Smart Batch's multi-line cards get exactly the formula's points? | The same 14 cards are the first live test; compare per area after approval |

## 9. How the facts were found

Own account only: the dashboard text and help documents, the network requests the page makes, the web app's JavaScript bundles, read-only API probes (GET, plus the read-only date check) and snapshots pulled with the apprentice's own token and compared offline (`tools/points-analysis.js`, the harness fixtures). No other user's data, and no changes to cards except the deliberate, recorded sends the maintainer asked for. Every probe is logged in [Change Log](eprofiling-changes.md).

## Navigation

[Documentation Index](README.md) · [Completion Model](eprofiling-model.md) · [Points System](eprofiling-points-system.md) · [Algorithm Reference](algorithm.md) · [Endpoints](eprofiling-endpoints.md)
