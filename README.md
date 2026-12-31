# Smart Batch

Smart Batch is a Chrome extension that fills in missing eProfiling cards for Australian apprentices. It reads your whole profile first, plans each card around what your units still need, checks every card with eProfiling, and shows you every line before anything is sent.

It is free to use. The source is available here under the [PolyForm Noncommercial License](LICENSE).

> Smart Batch is an independent tool. It is not affiliated with, endorsed by, or connected to the eProfiling platform or its developers.

![Review screen](store-assets/Web-App-Media/screenshot_review_1280x800.png)

## Install

- **Chrome Web Store:** [Smart Batch](https://chromewebstore.google.com/detail/jdiliblpnejkdlnhhimjbmngiicgikgp)
- **From this repo:**
  1. Open `chrome://extensions/` and turn on Developer mode.
  2. Click **Load unpacked** and pick the `extension/` folder.
  3. Log in to eProfiling, then click the Smart Batch icon.

## What it does

- Reads your approved progress exactly as eProfiling counts it, plus the cards waiting for approval, drafts, and the weeks with no card.
- Works out whether your organisation uses weekly, fortnightly or monthly cards.
- Builds one card per missing period, oldest first. Each card has up to three work lines aimed at the units closest to finishing.
- Takes public holidays, RDOs and shutdowns off each week from a calendar built into the extension, and books them as Leave/Training.
- Checks every card against eProfiling's own date check, card form and organisation rules before sending.

Every card still goes to your supervisor, who decides. Only fill in cards for work you did.

## Privacy

Smart Batch runs in your browser. The version in this repo talks only to eProfiling, using the login you already have open. Versions before 1.7.0 also ask dataquoll.io, a calendar service run by the maintainer, for your state's holiday calendar, and send only your state and a date range. There are no accounts, no analytics and no tracking. Read the [full privacy policy](https://seysolutions.com.au/projects/exemplar-bulk-uploader/privacy-policy/).

## Development

No build step and no dependencies. The extension is plain JavaScript (Manifest V3).

```bash
cd extension
node lib/algorithm.test.js     # the planner harness
node content/content.test.js   # the content script and popup checks
```

The tests run on anonymised real eProfiling data in `extension/lib/__fixtures__/`, so you can work on the planner without an eProfiling account.

| Path | What it is |
|---|---|
| `extension/` | The extension. `lib/algorithm.js` is the planner, `content/content.js` talks to eProfiling, `popup/` is the wizard. |
| `docs/` | How eProfiling works (reverse-engineered), the planner, the endpoints and the version history. Start at [docs/README.md](docs/README.md). |
| `tools/` | Scripts for development: render the popup, refresh the calendar, analyse points. |
| `store-assets/` | Chrome Web Store listing and the screenshot generator. |

eProfiling has no public API and it changes without notice. When something breaks, read [docs/eprofiling-changes.md](docs/eprofiling-changes.md) first.

## Contributing

Contributions are welcome, especially from apprentices who can test against a live eProfiling account. The maintainer finished his apprenticeship and no longer has one. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Every contributor signs the [Contributor License Agreement](CLA.md).

## Licence

Smart Batch is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE). In short:

- **Free:** apprentices and trainees using Smart Batch to fill in their own cards, and any other non-commercial use the licence allows. You can read, change and share the code for those uses.
- **Needs a commercial licence:** using Smart Batch, or code from it, in a business. For example, an employer or training company running it for its apprentices, or a product that includes it. See [COMMERCIAL.md](COMMERCIAL.md).

As an additional permission on top of the licence, the licensor permits any apprentice or trainee to use Smart Batch to fill in their own eProfiling cards, whether or not that use counts as commercial.

Copyright (c) 2026 Jack Dempsey, trading as SEY Solutions.
