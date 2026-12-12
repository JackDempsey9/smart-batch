# Chrome Web Store Compliance - Smart Batch

**Store listing:** `store-assets/store-listing.md`

This document records every Chrome Web Store rejection, the specific violation, and what was done to fix it. Any future agent working on this project **must** read this before making a submission.

## Critical Rules

These are hard constraints. Violating any of them results in immediate rejection.

1. **No obfuscated code.** Submit readable source only. Do not use `obfuscate_v2.js` or any obfuscation tool. Chrome Web Store policy: *"Developers must not obfuscate code or conceal functionality."*

2. **No "Exemplar" trademark.** Use "eProfiling" instead, everywhere - UI, store listing, screenshots, description. The extension is an independent tool.

3. **No promotional/status text on store assets.** Words like "Free", "Premium", "#1", "New", "Recommended" on screenshots, marquee, or small promo images violate Content Policies.

4. **manifest.json must be at the zip root.** Not nested inside a subfolder. Chrome Web Store silently rejects packages with nested manifests.

5. **Bump version in manifest.json** before every resubmission.

6. **No unused permissions.** Every permission in `manifest.json` must be actively used in the codebase. Audit before each submission. The manifest declares no `permissions` at all - do not add `storage` (remembered settings and the calendar cache use the popup's own `localStorage`) or a `dataquoll.io` host permission (the endpoint serves CORS `*`).

7. **Third-party disclaimer required** in the store description: *"This extension is an independent tool and is not affiliated with, endorsed by, or connected to the eProfiling platform or its developers."*

8. **Privacy policy must be publicly accessible.** The URL entered in the Chrome Web Store dashboard must return a 200 (not 404/redirect). Canonical URL (set in the dashboard for the v1.0.6 fix): `https://seysolutions.com.au/apps-privacy/`. The older `/projects/exemplar-bulk-uploader/privacy-policy/` path also still resolves. Verified live (both 200) on 03/07/2026. Verify before every submission.

9. **Privacy policy must cover extension-specific data handling.** Must explicitly disclose: what data is accessed (auth tokens, API data), that the extension keeps only the state choice, the days-off toggles, the hours settings (hours a week, weekends mode, Sat/Sun hours) and a day-old copy of the public holiday calendar in its own browser storage (nothing personal), that the only third party contacted is `dataquoll.io` (the holiday/RDO calendar - it receives the chosen state and week range only, nothing personal and nothing from eProfiling), and what each permission is used for. **Verified live 13/09/2026 on both URLs (canonical `/apps-privacy/` and the old `/projects/exemplar-bulk-uploader/privacy-policy/`).** **Re-checked 29/10/2026: not true any more.** `/apps-privacy/` (the dashboard URL) has no Smart Batch section, only the Dataquoll line under Third-Party Services; the old path has a separate Smart Batch page that is out of date (the "Exemplar" name and the old `exemplar.com.au` domain, an `activeTab`-style permission removed in v1.0.7, `chrome.storage.local`, "no third-party services"). Replacement text was prepared with the v1.4.0 submission pack; the page must carry it before an upload.

10. **Any remote endpoint contacted from any extension context - even without a matching permission - must be named in the privacy policy and store listing.** v1.0.8 to v1.6.1 fetched `https://dataquoll.io/api/v1/calendars/{state}` from the popup (no permission, but disclosed). Since v1.7.0 the calendar is bundled and the extension contacts only the two eProfiling hosts. If any new endpoint is ever added, name the domain, what is sent, and why, in both places.

## Rejection History

### Rejection 1 - Branding Violation

- **Date:** Early March 2026
- **Issue:** Extension name and description used "Exemplar" trademark
- **Fix:** Renamed from "Exemplar Smart Batch" to "Smart Batch - eProfiling Card Filler". Replaced all "Exemplar" references with "eProfiling" in UI, description, and screenshots.

### Rejection 2 - Red Nickel (Promotional Text)

- **Date:** ~6 March 2026
- **Violation ID:** Red Nickel
- **Issue:** Store asset images contained promotional/status text (e.g. "Free", ranking/performance indicators)
- **Fix:** Removed all promotional language from screenshots, marquee, and small promo images. Regenerated all store assets.

### Rejection 3 - Red Titanium (Obfuscated Code)

- **Date:** 9 March 2026
- **Violation ID:** Red Titanium
- **Issue:** JavaScript files were obfuscated. Specifically flagged: `lib/qualifications.js`, `lib/algorithm.js`, `lib/api.js`
- **Violating content example:** `const _0x29039d = -parseInt(_0x34ceac(0xe8)) / 0x1 * ...`
- **Fix:** Removed obfuscation entirely. Repackaged v1.0.4 with readable source code. Obfuscation is permanently abandoned.

### Rejection 4 - Purple Potassium (Unused Permission)

- **Date:** 15 March 2026
- **Violation ID:** Purple Potassium
- **Issue:** The `storage` permission was declared in `manifest.json` but never used in the codebase. No JS file references `chrome.storage` or `browser.storage`.
- **Fix:** Removed `storage` from the `permissions` array in `manifest.json`. Bumped version to 1.0.5. Audited all remaining permissions - `host_permissions` are used by content script injection and API calls. (`activeTab` survived this audit but was later found unused and removed in v1.0.7; the manifest now declares no `permissions` array at all.)

### Rejection 5 - Purple Nickel (Privacy Policy Broken)

- **Date:** 24 March 2026
- **Violation ID:** Purple Nickel
- **Violation type:** User Data Privacy
- **Issue:** Privacy policy link is broken or unavailable. The store listing pointed to `https://seysolutions.com.au/privacy-policy` which returned a **404**. The actual privacy policy lives at `https://seysolutions.com.au/projects/exemplar-bulk-uploader/privacy-policy`.
- **Fix:** Updated privacy policy URL across all project references to the correct path (`/apps-privacy/`). Updated the URL in the Chrome Web Store dashboard. Added a dedicated Smart Batch section to the privacy policy page covering extension-specific data handling, permissions, and storage practices. Bumped version to 1.0.6.

## Submission Checklist

Before every Chrome Web Store submission, verify each item. The notes on each item record how it was checked for v1.4.0 (29/10/2026).

- [ ] Version bumped in `manifest.json`
- [ ] `manifest.json` `description` = the store short description (125 characters, updated 29/10/2026); the store shows the manifest's text as the summary
- [ ] No remote code: every script is in the package; the only network calls are the two eProfiling hosts (content script; since v1.7.0 there is no `dataquoll.io` call); confetti is a hand-written canvas in `popup.js`; `innerHTML` is only ever cleared (`= ''`), text goes in with `textContent`
- [ ] No obfuscated code: readable source, no `_0x` names, no minified files (three long lines in `popup.js` are plain readable code)
- [ ] No new permission since v1.1.1: no `permissions` block, only the two eProfiling `host_permissions`; `chrome.tabs.query/create/sendMessage` and `chrome.runtime.*` need none
- [ ] No "Exemplar" trademark user-facing: the popup, listing and every asset image say "eProfiling". Left as they are: the host names (`profiling.exemplarservices.com.au`, unavoidable in the manifest and the permission justification), code identifiers (`findExemplarTab`, `btn-open-exemplar`), and one rare error string in `background.js` that names the site's address (there since v1.0.x, through every accepted submission)
- [ ] Store description includes the third-party disclaimer (second paragraph)
- [ ] No promotional/status text on any store asset image: frame copy and rendered popup text scanned (no free, best, new, #1, premium, recommended, guarantee); the Connect hint "the best way to finish that unit" was reworded to "the quickest way" (29/10/2026) because it shows on the Connect screenshot. Review's "all N weeks are free" (meaning not taken) is not on any shot; keep it off them
- [ ] Screenshots regenerated for v1.4.0 (multi-line Review cards, the reminder, grouped sign-off list); Result shot taken after the confetti has gone (it removes itself); no real data (anonymised fixtures, invented names)
- [ ] Store-listing permission justifications name every contacted domain (the two eProfiling hosts; `dataquoll.io` only up to v1.6.1)
- [ ] **Privacy policy updated** with the Smart Batch section (sign-off names incl. admin accounts, login token, local storage keys, Dataquoll, downloadable files) on `/apps-privacy/`, and the old page fixed or redirected
- [ ] Privacy policy URL live (must not 404): `https://seysolutions.com.au/apps-privacy/`
- [ ] Dashboard privacy tab filled in (single purpose, host permission justification, remote code: none, data categories, three certifications); **Location (region)** ticked at minimum
- [ ] Zip built with the packaging command (manifest at the zip root: the dry-run file list has `./manifest.json` at the top level)
- [ ] Smoke test in a real Chrome against eProfiling before upload
- [ ] Upload at most five screenshots (the store's limit): suggested Connect, Configure, Review cards, Review check, Done

## Submission log

| Version | Date | What happened |
|---|---|---|
| v1.0.3 to v1.0.6 | March 2026 | Four rejections (branding, Red Nickel, Red Titanium, Purple Potassium, Purple Nickel), fixed; v1.0.6 live |
| v1.1.0 | 13/09/2026 | Submitted |
| v1.1.1 to v1.3.0 | 26 to 27/10/2026 | Built, never submitted on their own |
| v1.4.0 | 29/10/2026 | Resubmission pack prepared (listing, What's New, assets, privacy text, compliance check) |

## Packaging Command

```bash
cd extension
find . -type f ! -name '.DS_Store' ! -name '*.test.js' ! -path './lib/__fixtures__/*' | zip ../store-assets/smart-batch-v{VERSION}.zip -@
```

Package directly from the `extension/` source folder. No build step, no obfuscation, no intermediate directory.

## Store Asset Dimensions

| Asset | Dimensions | Location |
|-------|-----------|----------|
| Screenshots (7 made, upload up to 5: connect, configure, hours, review, review_check, result, calc) | 1280 x 800 | `store-assets/Web-App-Media/screenshot_*.png` |
| Marquee | 1400 x 560 | `store-assets/Web-App-Media/marquee_1400x560.png` |
| Small promo | 440 x 280 | `store-assets/Web-App-Media/small_promo_440x280.png` |
| Store icon | 128 x 128 | `store-assets/Web-App-Media/store_icon_128x128.png` |

Assets are generated by running the real popup (popup.html, popup.css, popup.js and `lib/algorithm.js`, since 29/10/2026) in a local headless Chrome, with only the outside world stubbed from the anonymised fixtures, and framing each screen at the real popup size (400 x 600, scaled 1.2). The generator is `store-assets/_gen/gen.py` (run `python3 gen.py`); it replaced the lost Pillow-based `gen_v3.py`. Because it runs the shipping code, the assets stay locked to the shipping UI and the planner's real output.

## Navigation

[Documentation Index](README.md) · [Architecture](architecture.md)
