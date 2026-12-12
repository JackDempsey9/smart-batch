# tools/

Development scripts. None of them ship in the extension.

| Script | What it does |
|---|---|
| `render-popup.js` | Renders popup screens in headless Chrome from the anonymised fixtures, so you can see a UI change without an eProfiling account. |
| `build-calendar.js` | Rebuilds `extension/lib/calendar-data.js` from DataQuoll. Run it once a year with `DATAQUOLL_KEY` set. The key is read from the environment and never written. |
| `points-analysis.js` | Compares the planner's points model with eProfiling's real points for one account snapshot. Read-only, no network. |

Put raw account pulls in `tools/live/`. Git ignores that folder. Never commit account data.
