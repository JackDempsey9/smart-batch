# Changelog Archive - Smart Batch v1.0.0 to v1.0.6

Split out of [Changelog](changelog.md) on 13/09/2026 to keep each doc under 30,000 characters. These are the six pre-rewrite versions (March 2026): five Chrome Web Store rejections and the v1.0.6 approval. Dates are Adelaide local; the two earliest version numbers are reconstructed, not recorded. For the rejection detail see [Chrome Store Compliance](chrome-store-compliance.md).

## v1.0.0 - Initial Submission

- **Date:** Early March 2026
- **What it was:** First Chrome Web Store submission of the extension, then named "Exemplar Smart Batch". A Manifest V3 extension that auto-filled weekly eProfiling cards for Australian electrical apprentices, using a greedy algorithm and a hardcoded UEE30820 (Cert III Electrotechnology) unit model in `lib/qualifications.js`.
- **Store outcome:** **Rejected - Branding violation.** The name and description used the "Exemplar" trademark. See [Compliance - Rejection 1](chrome-store-compliance.md#rejection-1---branding-violation).

## v1.0.1 - De-brand Rename

- **Date:** Approximately early-mid March 2026
- **Changed:** Renamed from "Exemplar Smart Batch" to "Smart Batch - eProfiling Card Filler". Replaced every "Exemplar" reference with "eProfiling" across the UI, description, and screenshots. The extension is positioned as an independent third-party tool.
- **Store outcome:** **Rejected - Red Nickel (promotional text).** Store asset images carried promotional / status wording (e.g. "Free" and ranking-style indicators), which violates the Content Policies. See [Compliance - Rejection 2](chrome-store-compliance.md#rejection-2---red-nickel-promotional-text).

## v1.0.2 - Clean Store Assets

- **Date:** Approximately 6 March 2026
- **Changed:** Removed all promotional and status language from screenshots, marquee, and small promo images. Regenerated the full store-asset set (still via the Python/Pillow generator).
- **Store outcome:** Resubmitted. Superseded shortly after by the v1.0.3 asset redesign.

## v1.0.3 - Store Asset Redesign & UI Refresh

- **Date:** 7 March 2026
- **Changed:**
  - Rewrote the store-asset generator: fixed the store icon, corrected panel sizing, tightened typography.
  - Refreshed the popup UI with a new SVG bolt mark.
  - Bumped `manifest.json` to 1.0.3, then obfuscated and repackaged the JavaScript.
- **Store outcome:** **Rejected - Red Titanium (obfuscated code).** The obfuscated JS was flagged, specifically `lib/qualifications.js`, `lib/algorithm.js`, and `lib/api.js` (content like `const _0x29039d = -parseInt(...)`). Chrome Web Store policy prohibits obfuscation outright. See [Compliance - Rejection 3](chrome-store-compliance.md#rejection-3---red-titanium-obfuscated-code).

## v1.0.4 - Obfuscation Removed

- **Date:** 10 March 2026
- **Changed:**
  - Removed obfuscation entirely and repackaged with readable source. Obfuscation is permanently abandoned as a strategy - the store rejects it every time.
  - Bumped `manifest.json` to 1.0.4.
- **Store outcome:** **Rejected - Purple Potassium (unused permission).** The `storage` permission was declared in `manifest.json` but never used anywhere in the codebase. See [Compliance - Rejection 4](chrome-store-compliance.md#rejection-4---purple-potassium-unused-permission).

## v1.0.5 - Permission Cleanup, UX v3.0 & Supervisor Overhaul

- **Date:** 17 March 2026 - a busy day across several sessions
- **Changed:**
  - **Purple Potassium fix:** removed the unused `storage` permission from the `permissions` array and audited the rest. Bumped to 1.0.5.
  - **Project cleanup:** archived old files, created the `docs/` reference folder, restructured the project notes, fixed trademark issues in the store listing.
  - **UX v3.0:** an 11-point UX audit - step indicator, confirmation modal, SVG icons replacing emojis, loading states, focus management, consistent CSS-variable usage, and jargon fixes.
  - **Functional fixes:** supervisor resolution reworked into the multi-layer strategy (organisation API, card history, individual user lookup, fallback ID), date-range pre-fill removed, an hours decimal bug fixed, and a new extension icon (document + bolt).
- **Store outcome:** **Rejected - Purple Nickel (privacy policy broken).** The listing pointed at `https://seysolutions.com.au/privacy-policy`, which returned a 404. See [Compliance - Rejection 5](chrome-store-compliance.md#rejection-5---purple-nickel-privacy-policy-broken).

## v1.0.6 - Privacy Policy Fix (Current Live Version)

- **Date:** 25 March 2026
- **Changed:**
  - Pointed the privacy-policy URL at the correct live path instead of the 404, and updated it in the Chrome Web Store dashboard.
  - Added a dedicated Smart Batch section to the privacy policy covering extension-specific data handling, the permissions in use, and the fact that no data is stored or sent to third parties.
  - Bumped `manifest.json` to 1.0.6.
- **Store outcome:** **Approved - live on the Chrome Web Store** (extension ID `jdiliblpnejkdlnhhimjbmngiicgikgp`). This is the version users are running today. Its source was later recovered byte-identical from the Chrome-installed copy during the 3 Jul 2026 move to a new machine, confirming it is genuinely the live build.

## v1.0.7 - The Core Rewrite (Reads eProfiling's Own Data)

- **Date:** 3 July 2026
- **Status:** Rewrite complete and validated; **packaged and submitted for review (3 Jul 2026)**. This is the largest change in the project's history - it inverts the core design.

### The discovery: multi-area cards earn zero credit

While auditing v1.0.6 against the maintainer's live eProfiling account (167 cards, read-only session), a fundamental modelling error surfaced. eProfiling credits a work area's hours **only from cards where that area is the sole work area on the card**. A multi-area card (`work_area` = `"A; B; C"`) earns **zero** hours toward *any* of its areas. *(Refined in v1.0.8: it is that semicolon-joined entry which earns nothing; eProfiling credits every separate `work_areas[]` entry on its own - see below.)*

This was proven, not assumed: summing solo-card minutes per area reproduced all 8 core Work Area Hours figures from eProfiling's own evidence report **exactly**. The full-credit and split-credit models both fail; the solo-only model is exact.

The consequence was that v1.0.6 was not merely inaccurate but actively harmful:
- **History over-counted.** It credited every `; `-separated area the full card hours, inflating the baseline 2-4x, which is why the Review screen claimed units were nearly done when eProfiling showed 48-83%.
- **Generated cards earned nothing.** It packed up to 3 work areas per card (`MAX_WORK_AREAS_PER_CARD = 3`) to look efficient, so every batch card it submitted advanced the apprentice not at all.

### The fix: stop re-modelling eProfiling, read it instead

Rather than patch the hardcoded model, the rewrite deletes it and reads eProfiling's own progress data as the source of truth.

- **Deleted `lib/qualifications.js`** - the entire hardcoded UEE30820 model (unit-to-work-area mappings, benchmark tiers, track thresholds) is gone. Nothing is hand-maintained any more; unit requirements, benchmarks, and track thresholds all come live from the API per the selected qualification.
- **New single `lib/algorithm.js`** - one pure module (no `chrome`, no DOM) loaded in three contexts: the content script (via the manifest `content_scripts` js array, before `content.js`), the popup (script tag), and the Node test harness (`require`). It exposes `extractGapData`, `projectPendingOccurrences`, `generateBatch`, and `buildCardPayload`.
- **New `content.js` data layer** - runs in the eProfiling page context, reads the Cognito JWT from `localStorage`, calls the API, and runs `extractGapData()` to reduce the ~5 MB `/users/{id}/qualifications` payload down to a slim `gapData` object. The raw payload is never forwarded across extension messaging; only the slim object crosses to the popup via the background service worker.
- **Honest popup** - the popup runs `generateBatch({gapData, missingWeeks, config})` and reports real progress instead of inflated projections.

Completion is now understood as two required tracks, both read directly from the API: **experience** (points-in-work-areas criteria) and **demonstration** (specific elements needing a work area + equipment range + support level + minimum occurrences). Points are read straight from `benchmark_progress.work_areas[].points` rather than recomputed. Only **approved** cards count - submitted-but-pending cards do not advance progress until a supervisor approves them, and the planner folds pending cards in via `projectPendingOccurrences` so it does not double-submit.

### Two user-reported bugs fixed

Both were reported by users (donors) and both trace back to the same modelling error:

1. **Multi-area cards earning nothing** - fixed by making every generated card **single-area**. Each missing week now gets exactly one card for the single most-needed area. The card payload carries exactly one `work_areas` entry; `minutes_worked = hoursPerWeek * 60`; the POST response returns a `card_id`.
2. **Support level ignored / always sent as CONSTANT** - fixed. The `supervision_level` now lives **inside** the `work_areas` entry as an uppercase enum (`CONSTANT` | `INTERMITTENT` | `MINIMAL` | `NIL`), with no top-level `support_level` field. The user's chosen support level is treated as a **floor**: it is raised per-card when a demonstration element requires more independence than the floor provides.

### Core focus and before/after UX

- **Core-focus scoring.** Both the UI and the scoring now prioritise **core** units, because core is what actually completes the qualification (electives are usually already met). `generateBatch` weights core gaps far above elective gaps.
- **Honest before/after Review.** The old `calculateUnitCompletions` / `wasIncomplete` path is gone. Review now shows a real core-points lift (before -> after, +gain) and a plain-language summary derived from actual before/after gap counts, not projections off an inflated baseline.
- **Authoritative missing weeks.** Missing weeks come from eProfiling's own `/users/me/cards/summary` -> `card_submission.missing_week_dates`, which already excludes approved and pending weeks. The tool never generates beyond genuine missing weeks - doing so would flag supervisor rejection. The buggy local `findMissingWeeks` was removed. Week handling is now pure `YYYY-MM-DD` string comparison, with no `Date`/`toISOString` in the week path (fixes the "wrong week keys abroad" bug).
- **Pagination fixed.** `getCardsAllPages` now follows pagination until `last === true` for both card statuses, so long histories plan correctly.
- **Graceful degradation.** Qualification selection guards on `/non simulated/i` over a defaulted string, and `extractGapData` guards every path with `|| []`.

The four user inputs are unchanged in v1.0.7: supervisor, hours per week, support level (now a floor), and date range. *(v1.0.8 adds four more: state, and three "Days off" toggles.)*

### The Daylight redesign (shipped in v1.0.7)

The popup was reskinned and rewritten in copy, not just re-plumbed:

- **Dark to light.** `popup.css` was fully rewritten from the dark "Amber Signal" cockpit theme to a light **Daylight** theme (off-white paper `#f4f6f8`, white cards, deep-slate ink `#17202b`, one steel-blue brand `#1e5488`, semantic green `#16875f` / amber `#b06f12` / red `#c0442f`). The popup is now light-only. Amber Signal remains the shared design language for other SEYSolutions products.
- **Trade-neutral iconography.** The lightning-bolt header logo and confirm-modal bolt were replaced with a checkmark and a send/up-arrow. No electrical imagery remains, reinforcing the multi-trade direction; the only trade-specific thing on screen is the user's own unit codes.
- **New progress-first UI.** Connect leads with a hero (big core %, "of your ticket", a benchmark-segmented bar with `B1..B4` ticks) and a compact "what's left" list; the three old Connect stat boxes were removed. Review leads with a core-lift block (from -> to with a `+gain` pill over the top benchmark) plus per-card plan cards with cross/done tags.
- **Plain tradie voice.** All UI copy was rewritten: "Set up the batch", "Scan my weeks", "Send it", "Sent.", "You're 54% through your core", "Still to go after this".
- **Multi-tab fix.** `background.js` `findExemplarTab` now prefers the active eProfiling tab in the focused window, then any active tab, then a loaded (non-discarded) tab, instead of always taking `tabs[0]`. Fixes the "not connected" failure when several eProfiling tabs are open.

### Validation and live verification

- **Test harness:** `lib/algorithm.test.js` - a standalone Node script (`node lib/algorithm.test.js`), 10 assertions, anonymized fixtures in `lib/__fixtures__/`. It includes an **independent solo-matcher oracle** checked against eProfiling's own `element_met_cards`, giving zero false positives on element satisfaction.
- **End-to-end check:** a full run on real cached data reproduced the maintainer's dashboard exactly - core 3236/6000, benchmark 2, 5 missing weeks.
- **Live verification:** cards submitted through the rewritten path were confirmed on eProfiling as single-area with the correct supervision level applied.

### Compliance items folded in

- Removed the unused `activeTab` permission (the exact Purple Potassium pattern that got v1.0.4 rejected); `manifest.json` now declares no `permissions`.
- Removed "Exemplar" from all user-facing strings (auth and background error messages, file header comments). Internal message-type identifiers like `FIND_EXEMPLAR_TAB` are code-only and never shown to users.


## Navigation

[Documentation Index](README.md) · [Changelog](changelog.md) · [Chrome Store Compliance](chrome-store-compliance.md)
