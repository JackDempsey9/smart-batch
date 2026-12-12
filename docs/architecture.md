# Architecture - Smart Batch

**Index:** [Documentation Index](README.md)

This is the system-level overview for Smart Batch, the Chrome MV3 extension that auto-fills an apprentice's missing weekly eProfiling cards. It covers the three execution contexts, how they message each other, the end-to-end data flow, and the one architectural decision the whole design turns on: `lib/algorithm.js` as a single pure module loaded in three places.

For depth, follow the sibling docs: [API Reference](api-reference.md) (endpoints, auth, payload shapes), [Algorithm Reference](algorithm.md) (gap extraction, scoring, card planning), [eProfiling Variables](eprofiling-variables.md) (the field dictionary), and [Frontend Reference](frontend.md) (the wizard, per-screen behaviour, design tokens).

Verified against source on **29/10/2026** (`main`: v1.4.0, with the published-formula guard, sign-off groups, rolling multi-line planner and safety hour; see [Changelog](changelog.md)). v1.1.0 is the last copy submitted to the Chrome Web Store (13/09/2026), v1.0.6 the last confirmed live. No build step - vanilla JS, no transpilation, no npm dependencies in the extension itself.

## The Three Execution Contexts

A Manifest V3 extension is not one program. It is three isolated JavaScript worlds that can only talk through Chrome's message passing. Smart Batch uses all three, each with a single job.

| Context | File(s) | Runs in | Job |
|---|---|---|---|
| **Content script** | `content/content.js` (+ `lib/algorithm.js`) | The eProfiling page (`profiling.exemplarservices.com.au/*`) | The API bridge. Reads the auth token, calls the eProfiling API, reduces the rich payload to a slim `gapData`, submits cards. |
| **Background service worker** | `background/background.js` | Extension's own worker context | The message router. Finds the eProfiling tab, relays popup requests to the content script, re-broadcasts progress ticks. |
| **Popup** | `popup/popup.js`, `popup.html`, `popup.css` (+ `lib/algorithm.js`) | The toolbar popup window | The wizard UI. Collects the user's inputs (eleven from v1.1.0), loads the DataQuoll holiday calendar (cached 24 h), lets the user edit each week's hours by day, runs the planner, drives submission, renders progress. |

The manifest wires them up (`manifest.json`): `content_scripts` injects `lib/algorithm.js` then `content/content.js` at `document_idle` on the eProfiling origin; `background.service_worker` registers the router; `action.default_popup` points at the popup. `host_permissions` grant the page origin plus the API origin. Note there are **no** `permissions` declared - `activeTab` was removed in the rewrite, so the manifest requests no optional permissions at all (a Chrome Web Store compliance point - see [API Reference](api-reference.md#manifest--permissions)). v1.0.8-v1.1.0 changed only the version string (now `1.1.0`): the popup's calendar fetch to `dataquoll.io` needs no host permission because that endpoint serves CORS `*`, and its 24 h cache and the remembered settings sit in the popup's own `localStorage`, so no `storage` permission either.

### Content script - why the API bridge lives here

The eProfiling access token is an AWS Cognito JWT stored in the page's `localStorage`. Only code running **in the page origin** can read that storage, and the content script is the only one of the three worlds that does. `getAuthToken()` (`content/content.js`) scans `localStorage` for a key containing `_auth` and not `refresh`, preferring a value shaped like a JWT (three dot-separated segments). Because the token is re-read on every call, page-side Cognito refreshes are picked up automatically.

Every eProfiling call therefore happens here, from the page's own origin, which also sidesteps CORS. In MV3 the popup or background could technically fetch cross-origin under `host_permissions`, but they have no way to reach the token - so all eProfiling `fetch` lives in `content.js`. (The one other network call in the extension, the popup's DataQuoll calendar fetch, carries no eProfiling data and no token.) The content script exposes exactly three inbound message handlers (`LOAD_ALL_DATA`, `FIND_MISSING_WEEKS`, `SUBMIT_CARDS`) and never renders UI.

### Background service worker - a thin router

`background/background.js` is a small, stateless router (roughly 60 lines). It holds no data and makes no API calls. Its whole reason to exist is that the popup cannot talk to the content script directly - a popup message goes to the extension runtime, and the worker is what looks up the eProfiling tab (preferring the active eProfiling tab in the focused window, then any active eProfiling tab, then a loaded non-discarded tab, and only falling back to the first match if none of those apply) and forwards the request into it via `chrome.tabs.sendMessage`. It also answers tab-discovery and open-dashboard requests, and re-broadcasts the per-card `SUBMIT_PROGRESS` ticks the content script emits during a batch so the popup can update its progress bar.

### Popup - the wizard and the planner

`popup/popup.js` drives a five-step wizard (Connect, Configure, Hours, Review, Submit) plus an out-of-band Info screen. It never calls the eProfiling API itself; it asks the content script (through the background) for data, then does its own work on the results: from v1.0.8 it loads the state's industry calendar **directly from `https://dataquoll.io`** (public holidays, RDOs, shutdowns - the only call that bypasses the content script; only the chosen state and a date range are sent; the response is cached in the popup's `localStorage` for 24 h so a rescan makes no request) and runs `applyCalendar()` to set each week's hours by day, shows those hours on the Hours step for editing (v1.1.0) and re-totals them with `applyHours()`, then runs `generateBatch()` from `lib/algorithm.js` to plan the cards, renders the before/after projection, and on confirmation streams the planned cards back to the content script for submission. Screen mechanics, validation rules, and design tokens are documented in [Frontend Reference](frontend.md).

## Message Flow

```text
Popup (popup.js)  <-->  Background (background.js)  <-->  Content (content.js)
      |                        router / tab lookup            eProfiling API
      |                                                              |
      +-- applyCalendar + applyHours + generateBatch (lib/algorithm.js)  extractGapData + projectPendingOccurrences (lib/algorithm.js)
      |
      +-- lib/calendar-data.js   (v1.7.0: days-off calendar bundled, read by loadCalendar; v1.0.8 to v1.6.1 fetched it from dataquoll.io)
```

Two message shapes cross the popup-to-background boundary:

- **Direct-to-background:** `{ type: 'FIND_EXEMPLAR_TAB' }` and `{ type: 'OPEN_EXEMPLAR' }`. The worker handles these itself.
- **Routed-to-content:** an envelope `{ target: 'background', payload }`. The worker unwraps it and forwards `payload` verbatim to the content script with `chrome.tabs.sendMessage`, then relays the content script's response straight back to the popup. The popup helper `sendToBackground(payload)` (`popup.js`) builds this envelope; the matching `if (msg.target === 'background')` branch in `background.js` performs the relay.

The background listener ignores anything where `sender.tab` is set (that is a content-originated message) except for the dedicated `SUBMIT_PROGRESS` re-broadcast handler. Async responses keep the message channel open by returning `true` from the listener, per the Chrome messaging contract.

### Message Inventory

| Message | Path | Purpose | Response |
|---|---|---|---|
| `FIND_EXEMPLAR_TAB` | popup -> background | Is an eProfiling tab open? | `{ found, tabId, url }` |
| `OPEN_EXEMPLAR` | popup -> background | Open the eProfiling dashboard in a new tab | `{ ok: true }` |
| `{ target:'background', payload }` | popup -> background -> content | Envelope: route `payload` to the content script on the eProfiling tab; relay its reply back | content's reply |
| `LOAD_ALL_DATA` (payload) | popup -> ... -> content | One-shot loader: user, `gapData` (with `pointsCheck` and `pendingPoints`), cards, drafts, supervisors and admin accounts, missing weeks | `{ ok, data }` or `{ ok:false, error }` |
| `FIND_MISSING_WEEKS` (payload) | popup -> ... -> content | Re-scan missing weeks for a chosen date range | `{ ok, data: weeks[] }` |
| `SUBMIT_CARDS` (payload) | popup -> ... -> content | Submit the planned cards, one at a time | `{ ok, results, aborted? }` |
| `SUBMIT_PROGRESS` | content -> background -> popup | Per-card progress tick during a batch | none (broadcast) |

`SUBMIT_PROGRESS` is the one message that flows the other way. During `SUBMIT_CARDS` the content script emits one tick after each card via `chrome.runtime.sendMessage`; the background worker's first listener catches it and re-broadcasts it so the popup's temporary progress listener can advance the bar. The final tally comes back as the `SUBMIT_CARDS` response once the loop finishes. Full payload shapes for each of these are in [API Reference](api-reference.md).

## End-to-End Data Flow

One pass through the wizard is a single loop of load, plan, submit.

1. **Login detect.** On open, `initConnect()` sends `FIND_EXEMPLAR_TAB`. No tab means the "not connected" state with an "Open eProfiling" button (`OPEN_EXEMPLAR`). A tab present means proceed.

2. **`LOAD_ALL_DATA` - the one-shot load.** The content script, in the page context, does the heavy lifting in one round trip:
   - `getUser()` for identity and `organisation_ids`.
   - `getRichQualifications(userId)` returns the roughly 5 MB `/users/{id}/qualifications` payload. `selectQualification()` picks the track (prefers the code matching `/non simulated/i`, else the first), and `extractGapData()` reduces it to a slim `gapData` object. **The raw payload is discarded here and never crosses the messaging boundary** - only `gapData` is forwarded.
   - Employer name and `state` from the first organisation of `type === 'EMPLOYER'` (the state, lowercased, returns as `user._resolvedState` and pre-selects the holiday calendar).
   - `getAllCards(userId)` pages through APPROVED and SUBMITTED cards (drafts are read separately, never fatal); the sign-off picker asks `organisations/users` for `SUPERVISOR` and `EMPLOYER_ADMIN` (one request each) and returns `{ supervisors, admins }`, with the old chain (org API, card history, per-user lookup, truncated id) as the fallback.
   - `checkPointsModel()` checks the points formula against the account's own approved points (verified / PWR / calibrated / unchecked) and merges the result into `gapData`; then `projectPendingPoints()` attaches the waiting cards' points as `gapData.pendingPoints`.
   - `projectPendingOccurrences()` folds pending SUBMITTED cards into the demonstration gaps - matching **per `work_areas[]` entry** (v1.0.8), since eProfiling credits each entry on its own - so the planner will not waste a slot on a gap a pending card will already close once approved.
   - `getCardsSummary()` yields eProfiling's own authoritative `missing_week_dates` and `pending_approval_dates`; `computeMissingWeeks()` filters to genuine gaps.

   All of that returns as one `{ ok, data }` object. The popup copies it into `state` and renders the Connect screen from **eProfiling's real numbers**, not any local model. If the rich payload did not come back (`hasRichData` false), the qualification is treated as unsupported and the flow is gated.

3. **Configure and scan.** The user sets the inputs - the original four (supervisor, hours a week, support-level floor, date range) plus, from v1.0.8, a state and three "Days off" toggles (public holidays, RDOs, industry shutdowns; all default on) and, from v1.1.0, a Weekends mode and Sat/Sun hours ("Hours a week" now means Mon-Fri; the seven-day normal week is `config.dayHours`). Eight of these are remembered in the popup's `localStorage`. "Scan" fires `FIND_MISSING_WEEKS`, which re-derives the missing weeks constrained to the chosen range, and **in parallel** - if any toggle is on - `loadCalendar()`: a 24 h cache hit costs nothing, otherwise **one direct `fetch` to `dataquoll.io`** for the whole calendar year(s) the range touches (a 429's `Retry-After` is honoured). `applyCalendar()` then annotates each week with its hours per day, off-days and whether it is fully off; a failed or skipped fetch means flat hours and an amber warning, never a blocked scan. Smart Batch never generates beyond genuine missing weeks; inventing weeks flags supervisor rejection.

4. **Hours by day (v1.1.0).** The Hours step shows every missing week as a row of seven boxes pre-filled from the normal week with calendar days off zeroed; which boxes can be typed into follows the Weekends mode (none / Sat-Sun / all). "Work out the cards" runs `applyHours()`: any shortfall against the normal week becomes Leave/Training hours, and a week worked at 0 h becomes a leave-only week.

5. **Generate - in the popup.** `generateBatch({ gapData, missingWeeks, config })` runs entirely in the popup with no messaging. It plans one card per missing week with the **rolling multi-line planner** (29/10/2026): open units are queued (focus, core, closest to done), line 1 gets the hours to finish the closest unit (`hoursToCross`; v1.4.0: plus one safety hour from the same week on a verified account), the rest of the week becomes lines 2 and 3 for the next units, every element a line satisfies is booked, and each week starts from the state the earlier cards left; weeks with nothing left to target get ordinary cards. A Leave/Training entry carries the week's off hours, or a fully-off week becomes a leave-only card. It returns the card payloads plus an honest before/after projection the Review and Result screens render. Planner internals live in [Algorithm Reference](algorithm.md).

6. **Submit - `SUBMIT_CARDS`.** After a confirmation modal, the popup streams the planned cards to the content script, which POSTs them one at a time (a 300 ms gap between cards), emitting a `SUBMIT_PROGRESS` tick after each. If a `401/403` lands mid-batch the loop aborts cleanly and reports how many got through, rather than failing every remaining card. Since v1.4.1 a refusal every card would get stops the batch; since v1.5.0 the first card is a **canary** (sent alone; a refusal about its dates, period or hours, or a card stored with other dates, stops everything else). The final response drives the Result summary.

**Card periods (v1.5.0).** Cards are weekly, fortnightly or monthly per account: `detectCardPeriod` (pure, in `lib/algorithm.js`) decides from eProfiling's `card_duration` setting and the account's own recent card dates (`recentCards`, sent by `LOAD_ALL_DATA`), `buildPeriods` turns eProfiling's missing weeks or months into the periods the planner fills, and the popup's pre-flight rebuilds cards that break the period rule (`healPlan`) before eProfiling's date check. The planner itself is period-agnostic: a period is a `week`-shaped object (`start`, `end`, `worked`, `hours`, `offHours`) with an optional `kind`. Weekly output is byte-identical to v1.4.1.

## The Key Decision: One Pure Module, Three Contexts

The most important architectural choice in v1.0.7 is that all the data logic lives in **one file, `lib/algorithm.js`, that is loaded into three different runtimes**:

| Loaded into | How | Uses |
|---|---|---|
| Content script | `manifest.json` `content_scripts.js` array, listed **before** `content.js` | `extractGapData`, `projectPendingOccurrences` |
| Popup | `<script>` tag in `popup.html`, before `popup.js` | `applyCalendar`, `applyHours`, `generateBatch`, `LEAVE_AREA`, `pointsPerHour`, `forecastFinish` |
| Node test harness | `require('../lib/algorithm.js')` | everything, via the `module.exports` guard |

The file is deliberately **pure**: no `chrome`, no `window`, no DOM, no `fetch` (the calendar `fetch` lives in `popup.js`; `applyCalendar` only receives the parsed rows). Everything it needs arrives as function arguments and it returns plain objects. That purity is what lets the same source run in a content script, a popup, and Node without change. In the browser contexts the functions attach to the global scope (so `content.js` and `popup.js` can call them directly); the bottom-of-file `if (typeof module !== 'undefined' && module.exports)` block exports them for `require` under Node, and is simply ignored in the browser.

**Why this shape.** The alternative - duplicating the gap math in `content.js` and the planning math in `popup.js` - was exactly the trap the v1.0.7 rewrite escaped. A single source of truth means:

- **One place to be correct.** The eProfiling completion model (per-entry crediting with semicolon entries earning nothing, approved-only counting, the two-track experience-plus-demonstration requirement in both its shapes, the two-level benchmarks) is encoded once. The proof is in [eProfiling Completion Model](eprofiling-model.md) and the field definitions in [eProfiling Variables](eprofiling-variables.md).
- **It is testable in isolation.** Because the module is pure, `lib/algorithm.test.js` runs it under plain Node - **31 checks** over anonymised fixtures in `lib/__fixtures__/` (the July and 11/09/2026 eProfiling snapshots plus the verbatim DataQuoll SA 2026 calendar), including an independent per-entry oracle checked against eProfiling's own `element_met_cards`. Run: `node lib/algorithm.test.js`; the check-by-check table is in [Harness](algorithm-harness.md). No browser, no Chrome APIs, no mocking of `fetch` required - the calendar checks feed `applyCalendar` the saved response directly.
- **The split of responsibilities stays clean.** `extractGapData` naturally belongs where the raw payload is (the content script, so the 5 MB blob never crosses messaging), while `generateBatch` belongs where the user inputs are (the popup). Both being in the same file means they share the exact same helpers - equipment matching, support-rank comparison, unit-code cleaning - with no drift.

## How "Backend" and "Frontend" Connect

There is no server. The "backend" is `content.js` running in the eProfiling page, and the "frontend" is the popup - two isolated worlds bridged only by the background router and Chrome messaging.

The contract between them is small and asymmetric on purpose:

- The backend owns **I/O and reduction**: it is the only side that touches the token, the API, and the raw payload, and it hands the frontend a slim, already-reduced `gapData` plus the missing weeks and supervisor list. The raw qualifications payload is a content-script-only concern and is dropped before any message is sent.
- The frontend owns **decision and presentation**: given `gapData`, the user's inputs (four in v1.0.7, eight in v1.0.8, eleven from v1.1.0), their per-week hours and the public calendar it fetches itself, it plans the batch locally, shows the projection, and only sends finished card payloads back over the wire.

So the same `lib/algorithm.js` sits on both sides of the bridge - `extractGapData` on the backend produces the object that `generateBatch` on the frontend consumes - which is why keeping it one pure module matters. The messaging layer just moves plain JSON between them; all the meaning is in that shared module.

## Where to Go Next

| You want to understand... | Read |
|---|---|
| Endpoints, auth token, card payload, message payload shapes, permission audit | [API Reference](api-reference.md) |
| Gap extraction, the scoring function, card planning, the test oracle | [Algorithm Reference](algorithm.md) |
| Exact eProfiling fields and the completion model with proof | [eProfiling Variables](eprofiling-variables.md) |
| The wizard screens, validation, DOM conventions, design tokens | [Frontend Reference](frontend.md) |

## Navigation

[Documentation Index](README.md) · [API Reference](api-reference.md) · [Algorithm Reference](algorithm.md) · [eProfiling Variables](eprofiling-variables.md) · [Frontend Reference](frontend.md) · [Chrome Store Compliance](chrome-store-compliance.md)
