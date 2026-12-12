# eProfiling Endpoints - The Full Catalogue

*Every eProfiling API endpoint we know of: what it returns, whether an apprentice may call it, the response shapes, and what eProfiling computes on the server that we have reproduced. Built 27/10/2026 from live read-only probes with an apprentice's own token, the web app's JavaScript (static reading, 178 calls), and the official guide. No tokens, names, emails or IDs are recorded here. Living document: add a dated row whenever an endpoint is probed or changes.*

Related: [API Reference](api-reference.md) (what Smart Batch calls and how), [Variables](eprofiling-variables.md) (field-by-field meaning of the qualification payload), [Points System](eprofiling-points-system.md) (how points are earned), [Change Log](eprofiling-changes.md) (dated probes, breakages).

## 1. Basics

| Item | Value |
|---|---|
| **Web app** | `https://profiling.exemplarservices.com.au` (Angular, moved from `exemplarsystems` on 26/10/2026) |
| **API base** | `https://api.profiling.exemplarservices.com.au/api/v1` (the old `api.profiling.exemplarsystems.com.au` still answers) |
| **Auth** | `Authorization: Bearer <Cognito access JWT>`, read from the web app's `localStorage` (key containing `_auth`, not `refresh`). Lifetime about 6 h. Logging out revokes it |
| **Paging** | Spring pages: `content[]`, `pageable{page_number, page_size, offset, sort}`, `last`, `first`, `total_pages`, `total_elements`, `size`, `number`, `number_of_elements`, `empty`. Card lists take `page`, `size` (300 works) |
| **Errors** | 400 `{"message":"Method argument type mismatch"}` (bad enum, e.g. lowercase `status`), 403 `{"message":"Access Denied"}` (role), 404 Spring `{timestamp, status, error, path}` (no such route), 405 `{"message":"Request method 'GET' not supported"}` (route exists for another method) |
| **Numbers** | Points and percentages are unrounded floats with noise (`62.559999999999995`). Round for display only |
| **Rate limits** | Unconfirmed (the official guide mentions 100 and 300 a minute). Back off on 429 |

**Reading the status column:** what an **apprentice** token got on the date shown. A 405 on GET means the route exists for POST/PUT/DELETE. Supervisor, RTO and admin roles see more.

## 2. Verified live (apprentice token, GET unless stated)

### Profile and qualifications

| Method + path | Status | Returns | Smart Batch |
|---|---|---|---|
| `GET /users/me` | 200 (26/10) | Profile: id, names, email, `organisation_ids`, `training_start_date` | Yes |
| `GET /users/{id}` | 200 | Another user's public name (supervisor lookup) | Fallback |
| `GET /users/{id}/qualifications` | 200 (27/10), ~5.3 MB | **The rich progress payload**: per qualification record `qualification_details`, `benchmark_progress` (work areas with `minutes_worked`, `points`; core / elective benchmark totals), `experience.units[]`, `demonstration[]`. Field meanings: [Variables](eprofiling-variables.md) | Yes (the source of truth) |
| `GET /users/me/qualifications` | 200 (27/10), ~5.3 MB | Now the **same rich payload** as the id route (before v1.0.7 it was a slim shape) | No |
| `GET /users/{id}/qualifications/ids` | 200 (27/10) | `qualification_ids[].qualification_id` (an apprentice can hold two records, e.g. `UEE30820` and `UEE30820 - Non Simulated`) | No |
| `GET /users/{id}/qualifications/{qid}` | 200 (27/10) | **Not short** (883 KB, 27/10 night): the server's stored `calculation` record: `demonstration_progression{unit_demonstration_statuses[11], update_time}` (each with `elements_satisfied_json` stored), `user_experience_progression.results[23]` (per work area: `minutes_worked`, `points`, `percentage_achieved`, `core_work_area`), `minimum_experience_progression.units[11]` (the same unit rows as the rich payload, each with `percentage_update_date`) and `benchmark_progress` with **`expected_progress_percent`** (4.398 on 27/10 while `current_benchmark` is 3; meaning not decoded). Same data as the 5 MB payload, stored rather than recomputed | No |
| `GET /users/{id}/qualifications/{qid}/units/{unitCode}/progression/work-areas/cards` | 200 (27/10), used from v1.3.0 | **Which cards count towards one unit**: `experience_cards[]` (per work area, each card's `work_area_minutes`) and `demonstration_cards[]` (**only elements already satisfied**, equal to the payload's `elements_satisfied[]`; it can never show a gap). `experience_cards` rows are **per entry** and are **not unit-specific**: every approved entry on each of the unit's work areas (216 / 216 unit-areas equal the account's global approved minutes). No points. (27/10/2026 API review.) `unitCode` must be the record's own code, URL-encoded, e.g. `UEEEL0003%20-%20Non%20simulated%20only`; the bare code returns empty lists on that record (schema 3.4) | No |
| `GET /qualifications` | 200 (27/10) | 34 qualifications (`id`, `code`, `description`) | No |
| `GET /public/qualifications` | 200 (27/10) | Same 34, paged | No |
| `GET /qualifications/{qid}/units` | 200 (27/10) | `unit_rules[].unit_code` (the record's unit codes with their suffix) | No |
| `GET /qualifications/{qid}` | 404 (27/10) | The web app calls it, but not for this role or path | - |

### Cards

| Method + path | Status | Returns | Smart Batch |
|---|---|---|---|
| `GET /users/{id}/cards?page&size&status` | 200 | Card list. `status` = `APPROVED`, `SUBMITTED`, `REJECTED`, `DRAFT`, or a **comma list** (`DRAFT,SUBMITTED` works). Lowercase is 400. No `status` returns every listed card (approved + submitted). **Drafts: never listed on 27/10; on 29/10 evening `status=DRAFT` listed 2 drafts while the summary counted 3**, so the listing can miss a draft (29/10/2026 manual send). The web app also passes `startTimeFrom`, `endTimeTo` (format `YYYY-MM-DDTHH:mm:ss`; date-only is a 400; `status=DRAFT` windowed over the whole apprenticeship still returns 0, 27/10 night) | Yes |
| `GET /users/{id}/cards/{cardId}` | 200 | One card (schema 3.5), **byte-identical to the list item** (5 shapes checked 27/10 night, no points, no credit flags). `?userDetails=true` adds the apprentice's names and email | No |
| `GET /users/me/cards/{cardId}` | 403 | - | - |
| `POST /users/{id}/cards` | 200 | Create (submit) a card; response `{card_id, version, ...}` (the full card as stored, status SUBMITTED). Accepts an **EMPLOYER_ADMIN** account as `nominated_supervisor` (29/10/2026: 14 creates, multi-line cards with empty or 2 to 10 ranges per line, all stored exactly as sent) | Yes |
| `PUT /users/{id}/cards/{cardId}` | 200 / 400 | Edit a card, including `nominated_supervisor`; send the current `version`. **Approved cards refuse apprentice edits (400)** (13/09/2026) | Tools only |
| `PUT /users/{id}/cards/{cardId}/status` | 403 | Approve / reject: approver only | - |
| `DELETE /users/{id}/cards` (body `{card_ids[]}`) | not probed | Delete cards (web app) | - |
| `POST /users/{id}/cards/validate` (body `{start_time, end_time}`, dates) | 200 (27/10) | `{"overlapping": true}` for any week that already has a card (approved, waiting, or a draft), `false` for a free week. **Read-only** (card counts unchanged after four calls; again after 21 calls, 29/10). Back-dated free weeks (to Aug 2025) return `false`; weeks holding a draft return `true` (29/10). Checks dates only, never card content. The web form calls it whenever dates change | Yes (v1.3.0 pre-flight) |
| `GET /users/cards/mandatory-licenced-supervisor-satisfied?supervisorId&studentId` | 403 (27/10) | `{satisfied}` for supervisors; refused to apprentices | - |
| `GET /users/{id}/cards/work-areas` | 200 (27/10) | **The card form's catalogue**: 38 work areas (`work_area`, `core_work_area`, `equipment_types[].equipment_type`, `.equipment_ranges[].equipment_range`) and `activities` grouped by category (section 4). **The equipment lists are not exhaustive:** approved cards carry ranges it does not list for their area (`Socket outlet`, `Conduit / trunking`, `Leave`, `Training`), credited normally, so never reject a range for missing from it | Yes (v1.3.0: areas and activities only) |
| `GET /users/me/cards/summary` | 200 | Card statistics (schema 3.1): status counts, `activity_category_rate`, `minimum_support_rate`, `card_submission{...}`, monthly counts | Yes (`missing_week_dates`, `pending_approval_dates`, `card_status_counts`; v1.4.1: `card_duration`, `missing_months`, `missing_month_values`, field names for the log) |
| `GET /users/{id}/cards/submissions`, `/users/me/cards/submissions` | 200 (27/10) | The `card_submission` block on its own (schema 3.2) | No |
| `GET /users/{id}/cards/approved/summary/report` | 403 (27/10) | Approved-cards PDF (supervisor / RTO side) | - |
| `GET /users/{id}/dummy-cards` | 405 (27/10) | Dummy cards are POST / PUT / DELETE only | - |
| `GET /users/{id}/cards/{cardId}/points`, `/evidences`, `/users/{id}/points`, `/cards/{id}`, `/work-areas`, `/qualifications/{id}/benchmarks` | 404 | **No points endpoint exists** for a card | - |

### Organisations and people

| Method + path | Status | Returns | Smart Batch |
|---|---|---|---|
| `GET /users/{id}/organisations/users?roles=SUPERVISOR` | 200 | `organisation_users[]` (`user_id`, names, `user_roles`, `status`): the card form's supervisor list. One role per request (a comma list is 400); **`roles=EMPLOYER_ADMIN` is also valid** and lists delegating employer accounts (29/10/2026: 1 user, the employer's company account, absent from the SUPERVISOR list; `roles=EMPLOYER` is 400) | Yes |
| `GET /users/{id}/organisations` | 200 (27/10) | `user_organisations[]`: the organisation's **card rules as flags** (schema 3.6). The web form enforces `mandatory_work_area_note` per line ("You should add evidance or note") and refuses a line with more minutes than 24 h x the card's days | Yes (v1.3.0) |
| `GET /organisations/{orgId}` | 200 | Organisation: name, `type`, `state`, `card_rules` (`applies_chisholm`) | Yes (state) |
| `GET /organisations/{orgId}/supervisors` | 403 | - | Fallback |
| `GET /organisations/{orgId}/users` | 405 | - | Fallback |
| `GET /users/{id}/organisations/teachers` | 403 (27/10) | - | - |
| `GET /users/me/organisations/locations` | 403 (27/10) | - | - |
| `GET /users/{id}/organisations/payment-required` | 200 (27/10) | `payment_requirements[]` (empty) | No |
| `GET /users/{id}/payments` | 200 (27/10) | `payments[]` (empty) | No |
| `GET /users/{id}/correspondences` | 200 (27/10) | Paged log of emails eProfiling sent the user: `to`, `subject`, `correspondence_type` (`EMAIL`), `trigger_condition` (seen: `studentCardRejection`), `created_at`, `recipient_id` | No |
| `GET /users/me/fe/config` | 200 (27/10) | `theme{background_color, secondary_background_color, text_color, secondary_color}` | No |
| `GET /trading-licence/types` | 200 (27/10) | 17 licence types (`id`, `name`) | No |
| `GET /users/{id}/pwr` | 403 (27/10) | - | - |
| `GET /users/me/files`, `GET /users/{id}/units` | 405 (27/10) | Write-only routes | - |

## 3. Response shapes

### 3.1 `GET /users/me/cards/summary`

```text
card_status_counts[]          {status: DRAFT|SUBMITTED|APPROVED|REJECTED, count}   statuses with none are left out
activity_category_rate        {"Plan", "Carry out", "Complete": percent}           decoded, section 5
minimum_support_rate          {"Constant", "Intermittent", "Minimal": percent}     decoded, section 5
card_submission               the block in 3.2
first_card_timestamp, last_card_timestamp   ISO strings
evidence_days                 integer, days with card activity
monthly_submissions, monthly_approvals      {"YYYY-MM": count}, months with none left out
```

### 3.2 `card_submission` / `GET /users/{id}/cards/submissions`

```text
daily_activity                {"YYYY-MM-DD": hours}      decoded, section 5
missing_days, missing_weeks, missing_months             integers
missing_week_dates[]          "YYYY-MM-DD - YYYY-MM-DD" (Monday to Sunday)   the authoritative list Smart Batch fills
missing_month_values[]        "YYYY-MM"
pending_approval_dates[]      weeks with a submitted, unapproved card
card_duration                 "WEEKLY" (seen); "ANY" | "WEEKLY" | "MONTHLY" = the RTO's "Allowed Card Duration" (RTO manual, web app; 05/11/2026). v1.4.1 stops on anything but WEEKLY / ANY; v1.5.0 builds monthly cards for MONTHLY, reads ANY / not given from the account's own cards
cards_gt70_h[]                periods of cards over 70 h (here: the one 2020 backfill card)
cards_avg_age                 integer (days)
cards_by_ages[]               {age, period}   (age not decoded)
```

### 3.3 `GET /users/{id}/cards/work-areas` (catalogue)

```text
work_areas[]   {work_area, core_work_area, equipment_types[]{equipment_type, equipment_ranges[]{equipment_range}}}   38 areas, 8 core
activities     {"Plan": [...], "Carry out": [...], "Complete": [...]}   the full list is in section 4
```

### 3.4 `.../units/{unitCode}/progression/work-areas/cards`

```text
experience_cards[]     {work_area, work_area_cards[]{card_id, start_time, work_area_minutes}}
demonstration_cards[]  {element, role, role_specifics[]{role_specific},
                        equipment_range_criteria{minimum_demonstration_text, minimum_equipment_range_occurrences,
                          minimum_grouped_equipment_range_occurrences, equipment_ranges[]{equipment_range}},
                        element_met_cards[]{card_id, start_time}, minimum_occurrences, minimum_support,
                        requirements_met, occurrences_met, element_work_areas[]{work_area}}
```

### 3.5 A card (`GET /users/{id}/cards/{cardId}`, also each item of the card list)

```text
card_id, user_id, creator_id, status, version, is_dummy
start_time, end_time                        "YYYY-MM-DDT00:00:00"
submission_time, approval_time               ISO, approval_time empty until approved
nominated_supervisor, approver_id, approver_name, approver_comment
evidences[]
work_areas[]  {work_area, minutes_worked, supervision_level: MINIMAL|INTERMITTENT|CONSTANT,
               activities[]{activity}, equipment_ranges[]{equipment_range}, evidences[]}
(+ user_email, user_first_name, user_last_name with ?userDetails=true)
```

### 3.6 `GET /users/{id}/organisations` (card rules per organisation)

`organisation_id`, `status`, `host_employer` and these booleans: `card_submission_nomination_mandatory`, `card_submission_location_mandatory`, `mandatory_work_area_note`, `supervisor_bulk_approval`, `disable_teacher_card_approval`, `card_assignment_to_parent_org`, `hide_radar_charts`, `multiple_roles_allowed`, `multiple_organisations_allowed`, `host_employer_change_only`, `disable_student_profile_update`, `disable_student_qualification_control`, `disable_student_employer_control`, `disable_student_rtocontrol`, `disable_employer_student_disassociate_control`. **Worth reading before submitting:** an organisation that sets `mandatory_work_area_note` or `card_submission_location_mandatory` may refuse a card without a note or location.

## 4. Value sets

| Set | Values |
|---|---|
| Card status | `DRAFT`, `SUBMITTED`, `REJECTED`, `APPROVED` |
| Support level (`supervision_level`) | `MINIMAL`, `INTERMITTENT`, `CONSTANT`; some organisations offer only MINIMAL and CONSTANT, labelled "Minimal Supervision" / "Close Supervision" |
| Activities, **Plan** | Hazard / risk assessment; Interpret drawings / documentation; Obtain tools / materials; Select wiring / equipment; Work clearance / permit procedures; **Leave; Leave/Training; Training; Unemployed** |
| Activities, **Carry out** | Deal with unplanned events; Dogging / rigging; Environmental / sustainable practices; Follow safe work procedures; Measure and mark out; Solder / de-solder |
| Activities, **Complete** | Clean up / store materials; Notify supervisor; Report / respond to workplace incident; Update drawings / documentation |
| Element `role` | `Plan`, `Carry out` / `Carry Out`, `Complete` (spelling varies in the data) |
| Element `minimum_support` | `CONSTANT` (any level counts), `INTERMITTENT`, `MINIMAL` |
| `card_duration` | `WEEKLY` (seen on the maintainer's account), `ANY`, `MONTHLY` (the RTO setting `allowed_card_duration`, values from the web app's organisation form and RTO manual, read offline 05/11/2026). WEEKLY: card starts Monday, ends Sunday; MONTHLY: the 1st to the month's last day, refused otherwise with 400 `Monthly card should start 1st of Month and end on the last day of the month.` (user log 05/11/2026); ANY: any dates |
| `missing_month_values` | **Unverified on a real monthly account.** `"YYYY-MM"` per eProfiling's public API docs; the dashboard splits each on `-` (year, 1-based month), which v1.5.0 `parseMonthValue` copies (anything else is ignored and the months are derived from `missing_week_dates`). Whether the current month is listed is unknown: v1.5.0 never fills a month that has not ended. `missing_days` is the dashboard's count on ANY accounts |
| Correspondence | type `EMAIL`; trigger `studentCardRejection` (seen) |

## 5. What the server computes, reproduced exactly

| Value | Formula | Check |
|---|---|---|
| Work area `minutes_worked` | Σ minutes of **approved** entries on that area (`;`-joined and blank areas excluded) | Exact, every area, three snapshots |
| Work area `points` | Σ over approved entries: hours × level rate × (real activities ÷ listed activities). INTERMITTENT 1.340571, MINIMAL 1.668267 an hour; Leave-type activities count in the list but are worth 0; CONSTANT not yet measured | Exact on single-type areas and the Leave / Training / Unemployed areas; full detail and limits in [Points System](eprofiling-points-system.md) |
| `total_core_work_area_points` | Σ core areas' points | Exact to the cent |
| `minimum_support_rate[level]` | 100 × approved minutes at that level ÷ all approved minutes | Exact (to the last digit) |
| `activity_category_rate[category]` | 100 × Σ approved entries of minutes × (entry's activities in that category ÷ entry's activities) ÷ all approved minutes; an entry with no activities counts in the denominator only, so the three can add to less than 100 | To 1e-13 (float summation order) |
| `daily_activity[day]` | Σ over **approved and submitted** cards covering that day of card hours ÷ days the card spans | Exact on all 2,464 days |
| Benchmarks | `points_required` per benchmark (core 880 / 2,460 / 4,500 / 6,000; elective 60 / 160 / 300 / 400 for UEE30820); `expected_hours` 1,595 × benchmark number | Read, not computed |

`tools/points-analysis.js <snapshotDir>` re-checks the points, both rates and the waiting-card estimate on a saved snapshot.

## 6. Seen in the web app, not probed

Static reading of the web app (27/10/2026). **Not called**: most change data or belong to supervisor, RTO, staff (`/sta/...`) or admin roles, or list other people. Listed so a future breakage can be traced.

| Area | Calls |
|---|---|
| Cards (write) | `PUT /users/cards/status` (bulk approve), `PUT /users/{id}/cards/{cardId}/rto-note`, `POST/PUT/DELETE /users/{id}/dummy-cards[/{cardId}]`, `GET /users/cards/mandatory-licenced-supervisor-satisfied?supervisorId&studentId` |
| Qualifications (write) | `PUT/DELETE /users/{id}/qualifications`, `PUT /users/{id}/qualifications/{qid}` (status; returns the full progress record), `PUT /users/{id}/training-start-date`, `PUT /users/{id}/units` |
| Profile | `PUT /users/me`, `PUT /users/me/avatar`, `PUT /users/{id}/email`, `PUT /users/{id}/supervisor` (default supervisor), `PUT/DELETE /users/{id}/files`, `PUT /users/{id}/files/permissions`, `PUT /users/{id}/pwr`, MFA (`/users/mfa/totp/setup`, `/confirmation`, `/disable`), `PUT /users/password/reset`, `POST /users/registration` |
| Organisations | `GET /organisations/{id}/related`, `/sub-organisations`, `/students`, `/eadmins`, `/theme`; `PUT /organisations/{id}`, tags, payment config, templates (`/tp/...`), `PUT /users/{id}/organisations/{orgId}/start-end-dates`, `/note` |
| Staff / RTO | `/sta/users[/...]` (mirror of the user routes for staff), `/users/tags/reports/card-summary`, `/users/tags/reports/unit-progress[/download]`, `/users/progression/bulk-report[/regenerate]`, `/users/{id}/students/progression/report/download`, `/organisations/users/cards/summary/report`, `/users/transitions/...` (bulk uploads), `/users/{id}/authorities` |
| Probed 27/10 night (all as an apprentice, GET): `/users/tags/reports/card-summary` and `/unit-progress` **400** (`tagIds` required), `/users/progression/bulk-report`, `/users/{id}/students/progression/report/download`, `/users/{id}/organisations/cards/summary`, `/users/{id}/tags/related`, `/event-logs/pid/{id}` **403**, `/tp/units/available`, `/tp/organisations/{id}/template`, `/organisations/{id}/users/progression/report/download` **404**, `/users/{id}/cards/summary` 200 (byte-identical to `/users/me/cards/summary`), `/qualifications/{qid}/units` 200 (`unit_rules[].unit_code` only). **No rules or report endpoint is open to an apprentice.** The public RTO API documentation (Postman, linked from the help centre's REST APIs note) lists only 11 RTO administration requests (users, organisations, qualifications, summary, unit progression): nothing new. |
| Other | `POST /payments/init`, `/payments/{id}/invoice`, `/event-logs/pid/{id}`, `/cities`, `/recommendation`, `/moderation` |

## 7. Re-probing

1. Read-only GETs only, with the user's own token, on their own data; never call write routes to "see what happens".
2. Save raw responses under the git-ignored `tools/live/<snapshot>/` (they hold personal data).
3. To refresh section 6, read the web app's `runtime-es2015.*.js` for the chunk list (`{2:"common"}[e]||e` + `-es2015.` + hash + `.js`), download `main-es2015.*.js` and the chunks, and look for `this.http.get|post|put|delete|request(` with each service's `this.baseUrl`.
4. Record the result here (status and date) and in the [Change Log](eprofiling-changes.md).
