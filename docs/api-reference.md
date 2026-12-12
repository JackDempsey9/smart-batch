# API Reference - Smart Batch Backend

**Companion docs:** [Architecture](architecture.md) · [Algorithm](algorithm.md) · [eProfiling Variables](eprofiling-variables.md) · [Frontend Reference](frontend.md)

The complete reference for Smart Batch's "backend": the content-script API bridge (`content/content.js`), the background message router (`background/background.js`), and every eProfiling API endpoint the extension touches. Verified against source at **v1.1.0** (13/09/2026 - the submission build covering v1.0.8-v1.1.0; v1.0.7 is the copy submitted to the Chrome Web Store on 03/07/2026, v1.0.6 the copy live on it).

For the meaning of individual API fields, see [eProfiling Variables](eprofiling-variables.md). For how the extracted data is planned into cards, see [Algorithm](algorithm.md).

## Why the Content Script Does All API Calls

The AWS Cognito JWT lives in the **eProfiling page's `localStorage`**, which only a content script (sharing the page's origin) can read. That is the hard constraint. The popup and background *could* technically fetch the API cross-origin under `host_permissions`, but they have no way to reach the token, so all eProfiling API traffic flows through `content.js`, from the page's own origin (which also sidesteps CORS). The one exception is not an eProfiling call at all: from v1.0.8 the popup fetches the public DataQuoll industry calendar directly (see [External: DataQuoll calendar](api-reference.md#external-dataquoll-calendar) below; full reference in [DataQuoll API](dataquoll-api.md)) - no token, no eProfiling data, no host permission, at most one request per scan.

## Authentication

- `getAuthToken()` scans `localStorage` for keys containing `_auth` and not `refresh`, and prefers a value shaped like a JWT (three dot-separated segments) in case several `_auth` keys exist; otherwise it returns the first match. No decoding, no expiry validation.
- The token is **re-read on every request** (`apiGet`/`apiPost` both call `getAuthToken()`), so page-side Cognito refreshes are picked up automatically. Nothing is ever stored by the extension.
- Headers on every call: `Authorization: Bearer <token>` and `Content-Type: application/json`.
- If no token is found, requests throw `Not authenticated - please log into eProfiling first` (the `NOT_AUTHED` constant). The popup string-matches `'Not authenticated'` to show a "please log in" state.
- Non-2xx responses throw an `Error` whose message is `API error <status>: <body text>` and whose `.status` property carries the HTTP code (used by `SUBMIT_CARDS` to detect a 401/403 mid-batch).

## eProfiling API Endpoints

*This section lists what Smart Batch calls. Every endpoint known (about 30 probed, about 150 more seen in the web app), with schemas: [eProfiling Endpoints](eprofiling-endpoints.md).*

**Base URL:** ``API_BASE = `https://api.${location.hostname}/api/v1` `` (derived from the page host since 26/10/2026; resolves to `https://api.profiling.exemplarservices.com.au/api/v1`) (no trailing slash; all paths below start with `/`).

| Method | Path | Purpose |
|---|---|---|
| GET | `/users/me` | Profile: `id`, names, `email`, `organisation_ids` |
| GET | `/users/{userId}/qualifications` | **Rich progress (~5 MB):** `benchmark_progress`, `experience`, `demonstration`. The source of truth - see [eProfiling Completion Model](eprofiling-model.md) |
| GET | `/users/me/cards/summary` | Authoritative `card_submission.missing_week_dates` + `pending_approval_dates`; v1.4.1 also `card_duration` (`readCardDuration`: MONTHLY stops the batch) |
| GET | `/users/{userId}/cards/work-areas` | **Used from v1.3.0** (`getCatalogue`, non-fatal). The card form's catalogue: work areas (`core_work_area`), equipment types and ranges, and `activities` keyed by category (`Plan`, `Carry out`, `Complete`). The authoritative activity list |
| GET | `/users/{userId}/organisations` | **v1.3.0** (`getOrgRules`, non-fatal): card-rule flags; any organisation requiring a note or location applies |
| POST | `/users/{userId}/cards/validate` | **v1.3.0** (`checkWeeks`, `CHECK_WEEKS`): body `{start_time, end_time}` (dates), returns `{overlapping}`; read-only; two at a time, a 429 stops further checks |
| GET | `/users/{userId}/qualifications/{qid}/units/{unitCode}/progression/work-areas/cards` | **v1.3.0** (`getUnitCards`, `UNIT_CARDS`): on opening a unit; `unitCode` from `gapData.unitCodes` |
| GET | `/users/{userId}/cards/submissions` | *Not used.* `daily_activity`, missing / pending weeks, `cards_by_ages`, `cards_gt70_h` |
| GET | `/users/{userId}/cards?page=N&size=200&status=…` | Card history, **paginated** (loops until `last===true`); APPROVED + SUBMITTED fetched in parallel |
| POST | `/users/{userId}/cards` | Submit one weekly card; response `{ card_id, version, … }` |
| GET | `/organisations/{orgId}` | Employer name and `state` (first org with `type === "EMPLOYER"`); the state pre-selects the holiday calendar (v1.0.8) |
| GET | `/users/{id}/organisations/users?roles=SUPERVISOR` | **Supervisor list (13/09/2026)** - what the eProfiling card form itself calls; returns `organisation_users[]` with `user_id`, names, `user_roles`, `status`. One role per request (a comma list is a 400 "type mismatch"); active members only are offered. Also called with `roles=EMPLOYER_ADMIN` since 29/10/2026 (unreleased): admin accounts, a second dropdown group |
| GET | `/organisations/{orgId}/supervisors` | Old layer 1a, kept as fallback - **403 for apprentices** (verified live 13/09/2026) |
| GET | `/organisations/{orgId}/users` | Old layer 1b, kept as fallback - **405 for apprentices** |
| GET | `/users/{id}` | Supervisor resolution layer 3, name lookup (silent-fail) |

> [!NOTE]
> **v1.0.7 switched the qualification source** from the slim `/users/me/qualifications` to the **id-based `/users/{userId}/qualifications`**, which returns the rich per-unit `experience`/`demonstration` gap data. `extractGapData` (in `lib/algorithm.js`) reduces the ~5 MB payload to a slim `gapData` in the content-script context; the raw payload is **never** forwarded across messaging.

### Response-Shape Tolerance (API Quirks)

The API is inconsistent, and the data layer defensively tolerates:

- **Pagination:** card pages expose `content` + `last`; `getCardsAllPages` loops pages until `last===true` (or a short page), so apprentices with >200 cards of a status are not truncated.
- **Org member lists:** accepted as a raw array, `.content`, `.users`, or `.supervisors`.
- **Field naming:** user objects may use `id`/`user_id`, `first_name`/`firstName`, `last_name`/`lastName` - both forms handled.
- **Qualification selection:** e.g. `"UEE30820 - Non Simulated"`. `selectQualification` picks the entry matching `/non simulated/i`, else the first, and exposes `all[]` for override.
- **Duplicate demonstration elements:** the same `element` text can appear as multiple requirement rows with different equipment ranges - each is a distinct gap. `gapData` keys them by a running `gapIndex`, never by `(unit, element)`.

### Known Ceilings

- **Only APPROVED and SUBMITTED are fetched.** DRAFT/REJECTED cards are invisible to the extension.
- **Approved-only progress.** eProfiling counts only APPROVED cards toward progress; SUBMITTED (pending) cards do not count until a supervisor approves them (see [eProfiling Completion Model](eprofiling-model.md)).

## Card Submission

### Payload (built by `lib/algorithm.js` -> `generateBatch`: `buildEntry` + `leaveEntry` inside `cardEnvelope`; `buildCardPayload` is the single-entry helper the harness still uses)

```json
{
  "status": "SUBMITTED",
  "start_time": "YYYY-MM-DDT00:00:00",
  "end_time": "YYYY-MM-DDT23:59:59.999999999",
  "nominated_supervisor": "<supervisor UUID>",
  "work_areas": [
    {
      "work_area": "Develop and Connect Control Circuits",
      "minutes_worked": 1170,
      "equipment_ranges": [{ "equipment_range": "Domestic / residential" }],
      "activities": [{ "activity": "Hazard / risk assessment" }],
      "supervision_level": "INTERMITTENT",
      "evidences": []
    },
    {
      "work_area": "Select / Arrange LV Wiring and Equipment",
      "minutes_worked": 750,
      "equipment_ranges": [],
      "activities": [{ "activity": "Hazard / risk assessment" }],
      "supervision_level": "INTERMITTENT",
      "evidences": []
    },
    {
      "work_area": "Leave/Training",
      "minutes_worked": 480,
      "equipment_ranges": [{ "equipment_range": "Leave" }],
      "activities": [{ "activity": "Leave/Training" }],
      "supervision_level": "MINIMAL",
      "evidences": [],
      "note": ""
    }
  ]
}
```

(A 40 h week with one public holiday: 32 h of work split across two areas - 19.5 h just enough to tip a near-miss criterion, the remaining 12.5 h to the next unit in the queue - plus an 8 h Leave/Training entry. The leave entry is present only when the week is short of the normal week (a calendar day off, or hours typed short on the Hours step); a fully-off week is a single Leave/Training entry for the whole normal week.)

Key facts:

- **One to three work entries per card (v1.0.9) - each a single, distinct work area, never a `';'`-joined string - plus at most one `Leave/Training` entry (v1.0.8 calendar days off; v1.1.0 any shortfall against the normal week).** Since v1.4.0 the rolling planner fills the week: line 1 gets `hoursToCross(shortfall, rate, crossMargin, safetyHours)` (1 % margin plus one safety hour on a verified formula account, 10 % and no hour otherwise, rounded up to the half hour, min 1 h) to finish the closest unit, the rest becomes lines 2 and 3 for the next units, leftovers become ordinary core work, and lines always add up to `week.hours` ([Algorithm](algorithm.md)). eProfiling credits every `work_areas[]` entry on its own and credits a semicolon entry nowhere (see [eProfiling Completion Model](eprofiling-model.md) Rule 1).
- **`supervision_level` lives INSIDE the `work_areas` entry** (UPPERCASE enum `CONSTANT|INTERMITTENT|MINIMAL|NIL`). There is **no top-level `support_level`**.
- `equipment_ranges`: since 29/10/2026 the planner adds only the **fewest** ranges each element still needs (`rangesToAdd`: the first listed ranges up to `minOccurrences`, the first range of each side of a combination), reusing ranges already on the line, at most 12 per line. `deriveEquipmentRanges` (all listed ranges; both sides of every AND) remains for `buildCardPayload`. `activities` = the standard vocabulary plus any non-`Any` `role_specific`. See [Algorithm](algorithm.md) for the derivation.
- `minutes_worked` (integer) is credited **per entry** to that entry's `work_area`, approved cards only: each work entry carries `round(entry.hours * 60)` and the work entries sum to `week.hours`; the leave entry carries `round(week.offHours * 60)`; so a card's entries always sum to the normal week (`config.hoursPerWeek * 60`, the total of the seven-day `config.dayHours`).

### Submission Semantics (`SUBMIT_CARDS`)

- Cards submit **strictly sequentially** with a **300 ms delay** between cards (none after the last).
- Per-card result is `{index, ok:true, id: data.card_id}` or `{index, ok:false, error}`. (The API returns `card_id`, not `id`.)
- On a **401/403 mid-batch** (token expired) the loop **stops** and returns `{ok:true, results, aborted:true, error:'Auth expired - log in and re-run the remaining cards.'}`; other per-card errors continue the batch.
- After every card, `{type:'SUBMIT_PROGRESS', current, total, lastResult}` is broadcast (reaches the popup directly and via a background re-broadcast; the UI update is idempotent).

## Supervisor Resolution (`resolveSupervisors`)

| Priority | Strategy | Notes |
|---|---|---|
| 0 | `GET /users/{id}/organisations/users?roles=SUPERVISOR` and `?roles=EMPLOYER_ADMIN` (`getActiveSupervisors(userId, role)`, one role per request, in parallel; v1.4.0, 29/10/2026) | Returns `{ supervisors, admins }`: admin accounts pass cards on to a supervisor and are a separate dropdown group; someone with both roles is a supervisor; either role failing keeps the other; the fallback below runs (supervisors only) when the SUPERVISOR call fails or both lists are empty. |
| 0 (before 29/10) | `GET /users/{id}/organisations/users?roles=SUPERVISOR` only | **The whole answer when it works (13/09/2026):** active supervisors, named; nothing from card history is merged in, so people who have left the employer and unnamed ids are never offered. Before this, the maintainer's dropdown showed a departed supervisor by name and the current one as `Supervisor (<id prefix>...)` |
| 1 | Org API: `/organisations/{orgId}/supervisors`, then `/users` | Fallback only; both refused to apprentices (403 / 405); **fails silently** |
| 2 | Card history: `approver_id` + `approver_name` from cards; `nominated_supervisor` IDs added unnamed | Becomes the base map if the org API returns nothing |
| 3 | Individual `GET /users/{id}` per still-unnamed ID | Sequential; **fails silently** (returns null) |
| 4 | Fallback label `Supervisor (xxxxxxxx...)` (first 8 chars of ID) | Always succeeds |

> [!WARNING]
> Supervisor lookup failures produce **no console output** - do not hunt for "Could not fetch supervisor" logs (they do not exist). The only console logs in `content.js` are `Could not fetch qualifications:` and `Could not fetch org:` (the latter is the *employer* loop, not supervisors).

## Missing-Week Detection (`computeMissingWeeks`)

The buggy local `findMissingWeeks` (Monday-alignment + timezone off-by-one) was **deleted in v1.0.7**. The tool now uses eProfiling's own authoritative list:

- `getCardsSummary()` calls `GET /users/me/cards/summary`; `card_submission.missing_week_dates` is an array of `"YYYY-MM-DD - YYYY-MM-DD"` strings (Monday..Sunday), already excluding weeks that have an approved or pending card.
- `computeMissingWeeks(summary, cards, startDate, endDate)` parses each range with `parseWeekRange` (plain string split - no `Date` objects), filters to the user's chosen date range by **string comparison** (safe for `YYYY-MM-DD`; since v1.4.1 a week is kept when it **overlaps** the range, `end >= startDate` and `start <= endDate`, so an apprenticeship that began mid-week keeps its first week), and applies a belt-and-braces exclusion of any week whose `start` matches an approved/submitted card's `start_time.substring(0,10)`.
- `FIND_MISSING_WEEKS` re-runs this filter for the Configure screen's date range; `LOAD_ALL_DATA` returns the unfiltered list as `missingWeeks`.

## External: DataQuoll calendar

> [!IMPORTANT]
> **v1.7.0 (12/12/2026): the calendar is bundled, nothing is fetched.** The table below describes v1.0.8 to v1.6.1. Since v1.7.0 `loadCalendar(state)` reads `CALENDAR_DATA[state]` from `lib/calendar-data.js`; no request, no key, no cache. The extension contacts only the two eProfiling hosts.

New in v1.0.8; the full reference (endpoint contract, response shape, editions, categories, the key and its scope) is [DataQuoll API](dataquoll-api.md). It is the only network call that does **not** go through `content.js` and the only non-eProfiling endpoint the extension contacts. `popup.js` loads days off for the apprentice's state; `applyCalendar` (in `lib/algorithm.js`) turns the rows into per-week hours.

| Item | Value |
|---|---|
| Request | `GET https://dataquoll.io/api/v1/calendars/{state}?from=YYYY-01-01&to=YYYY-12-31&category=public_holiday,rdo,industry_shutdown` (`DATAQUOLL_BASE`, `CAL_CATEGORIES`); state = the lowercase code from `#cfg-state`; the range is the **whole calendar year(s)** the scan touches (~20 KB a year), so the next scan is a cache hit |
| Auth | `Authorization: Bearer DATAQUOLL_CALENDAR_KEY` - a calendar-only key shipped in readable source (server-side it can read only the calendar endpoints, 403 elsewhere; shared by every install). Header only: never logged, never in a URL |
| When | `loadCalendar(state, start, end + 6 days)` runs **in parallel** with `FIND_MISSING_WEEKS` whenever any "Days off" toggle is on; all three off -> no request. At most one request per scan: a cached response (`localStorage` key `sb-cal` - same state, covering range, under 24 h old) is reused without a request |
| Rate limit | A 429 stores its `Retry-After` (default 600 s) as `sb-cal-hold`; no attempt is made until it lapses - never a retry loop |
| Timeout / failure | `AbortSignal.timeout(8000)`; any non-2xx, non-JSON body, network error or timeout returns `null`. The scan never blocks: `applyCalendar(weeks, null, config)` gives flat hours and Review shows an amber warning (`#rev-warn`) |
| What is sent | The chosen state and a date range. Nothing about the user or their eProfiling account - no token, no ids, no card data |
| Permissions | **None.** The endpoint answers the extension origin's preflight with `access-control-allow-origin: *`, so a plain cross-origin `fetch` from the popup works with no `host_permissions` entry; the cache lives in the popup's own `localStorage`, so no `storage` permission either. `manifest.json` changed only its version across v1.0.8-v1.1.0 |
| Disclosure | Named in the privacy policy and in the store listing's permission justifications ([Chrome Store Compliance](chrome-store-compliance.md) rule 10); the Info screen carries DataQuoll's attribution and link |

Only the three requested categories, on a day the normal week has hours, reduce that week; part-day holidays, "optional" annual-leave periods and every other category never do - see `applyCalendar` in [Algorithm](algorithm.md).

## Message Protocol

```text
Popup  --(chrome.runtime.sendMessage)-->  Background  --(chrome.tabs.sendMessage)-->  Content Script
```

Routing rules (`background.js`):

- Popup vs content discrimination is solely `if (sender.tab) return;` - messages *with* `sender.tab` come from content scripts.
- Two envelopes from the popup: **wrapped** `{target:'background', payload:{type:…}}` for data ops (forwarded verbatim to the content script), and **bare** `{type:…}` for tab ops the worker handles itself.
- Tab discovery (`findExemplarTab` in `background.js`): prefers the eProfiling tab the user is actually on. Order: (1) active tab in the focused window (`{url, active:true, lastFocusedWindow:true}`); (2) any active eProfiling tab (`{url, active:true}`); (3) any eProfiling tab, preferring a loaded non-discarded one (`status === 'complete'` and not `discarded`), falling back to `tabs[0]` only if none qualify. This fixes the "not connected" failure when multiple eProfiling tabs are open.
- Background error envelopes (de-branded in v1.0.7): `{ok:false, error:'No eProfiling tab found…'}` / `{ok:false, error:'Could not communicate with the eProfiling page… (err)'}`.
- Universal response convention across all three layers: `{ok:true, data}` | `{ok:false, error}`.

### Message Inventory

| Message | Direction | Payload -> Response |
|---|---|---|
| `FIND_EXEMPLAR_TAB` | popup -> background | `{}` -> `{found, tabId, url}` |
| `OPEN_EXEMPLAR` | popup -> background | `{}` -> opens `/dashboard` tab, `{ok:true}` |
| `LOAD_ALL_DATA` | popup -> bg -> content | `{}` -> `{ok, data}` (bundle below) |
| `FIND_MISSING_WEEKS` | popup -> bg -> content | `{userId, startDate, endDate}` -> `{ok, data: {start,end}[], months: {start,end}[]}` (v1.5.0 `months`: `missing_month_values` overlapping the range, without a card on their 1st) |
| `SUBMIT_CARDS` | popup -> bg -> content | `{userId, cards}` -> `{ok:true, results, aborted?, stopped?}`; each failed result has `status` and `error`. **v1.4.1:** `stopped: {reason, message, notSent}` when `batchStopReason` sees a refusal every card would get: `card_duration` (a 400 matching `monthly card` / `should start 1st`, stops after that card) or `same_refusal` (the first 2 cards refused with an identical 400, nothing sent); 401/403 still abort; other failures go on card by card. **v1.5.0 canary:** the first card goes alone; `stopped.reason` `canary` (a 400 about dates / period / hours, `canaryStopReason`) or `canary_dates` (accepted, but the create's stored `start_time` / `end_time` differ from what was sent; the first result then carries `stored: {start, end}`) stop after that one request. `SUBMIT_PROGRESS` carries `canary: true` for card 1 |
| `SUBMIT_PROGRESS` | content -> popup (+bg re-broadcast) | `{current, total, lastResult}` (broadcast, no response) |

Seven dead handlers (`PING`, `GET_AUTH_STATUS`, `GET_USER`, `DEBUG_API`, `GET_QUALIFICATIONS`, `GET_ALL_CARDS`, `GET_CARD_SUMMARY`) and the inert `CONTENT_READY` signal were removed in the 03/07/2026 cleanup - every message type above is both sent and handled.

### `LOAD_ALL_DATA` Response Bundle (`data`)

```text
{ user: { ...apiUser, _resolvedEmployer, _resolvedState },
  qualifications: { index, all, details },   // slim: the raw record never crosses (v1.3.0)
  catalogue, orgRules, constantRate,         // v1.3.0 pre-flight inputs (null when unavailable)
  cardDuration,          // v1.4.1 readCardDuration: { value, known, supported, missingMonths, missingMonthValues }
  missingMonths,         // v1.5.0: [{ start, end }] from missing_month_values (missingMonthsFrom)
  recentCards,           // v1.5.0: [{ start, end, status, hours }] of the 24 newest APPROVED / SUBMITTED cards (cardSpans): dates and hours only
  orgFlags, summaryFields,  // v1.4.1, Download log only: organisation setting NAMES switched on; the summary's field names
  gapData,               // slim gap model incl. pointsModel, pointsCheck / pointsFactor (guard, 29/10) and pendingPoints
  pointsSample,          // the optional "Download points data" export
  hasRichData,           // did the rich qualification payload parse? gates the wizard
  supervisors,           // id -> name: SUPERVISOR role (or the card-history fallback)
  adminAccounts,         // id -> name: EMPLOYER_ADMIN (v1.4.0, 29/10/2026)
  missingWeeks,          // [{start, end}] authoritative, from cards/summary
  pendingWeeks,          // [{start, end}] weeks with a pending card
  draftWeeks, cardStatusCounts,
  missingWeeksCount,
  totalApproved, totalSubmitted }
```

`_resolvedEmployer` and `_resolvedState` (the org's `state`, lowercased, e.g. `"sa"` - v1.0.8) are synthesized by the content script from the first organisation with `type === 'EMPLOYER'`; the popup keeps the state as `state.employerState` to pre-select the holiday calendar. All progress numbers now live inside `gapData` (produced by `extractGapData`) - there are **no** `approvedPoints`/`submittedPoints` maps any more; those belonged to the deleted local model.

## Manifest & Permissions

| Declaration | Used by | Verdict |
|---|---|---|
| `host_permissions: profiling.exemplarservices.com.au/*` | `tabs.query` URL matching + `tab.url` in responses | Keep |
| `host_permissions: api.profiling.exemplarservices.com.au/*` | `API_BASE` in `content.js` - every API fetch targets this origin | Keep - verified in use (03/07/2026 compliance sweep) |

The unused `activeTab` permission (a Purple Potassium repeat risk) was removed in the 03/07/2026 cleanup - the manifest declares **no** `permissions` at all. Content scripts: `lib/algorithm.js` then `content/content.js` on `https://profiling.exemplarservices.com.au/*` at `run_at: document_idle`. Service worker: classic (non-module).

**v1.0.8, v1.0.9 and v1.1.0 changed only `"version"` (now `1.1.0`).** No new permission of any kind: the DataQuoll calendar fetch from the popup needs no host permission because that endpoint serves CORS `*` (see [External: DataQuoll calendar](api-reference.md#external-dataquoll-calendar)), and adding one on update would disable the extension for every existing user until re-accepted; the remembered settings and the 24 h calendar cache use the popup's own `localStorage` (extension origin), so no `storage` permission (the exact Purple Potassium item of v1.0.5) is needed either. Do not add either - an unused permission is the Purple Potassium pattern. Any endpoint contacted from any context still has to be disclosed in the privacy policy and store listing.

## The Stripe Backend (Removed)

The abandoned paid-model remnants - `backend/worker.js` (Cloudflare Worker) and `extension/lib/api.js` (dead client calling a placeholder URL) - were **deleted in the 03/07/2026 cleanup**. Recoverable from git history if ever needed.

## Navigation

[Documentation Index](README.md) · [Architecture](architecture.md) · [Algorithm](algorithm.md) · [eProfiling Variables](eprofiling-variables.md) · [Frontend Reference](frontend.md)
