# Contributing to Smart Batch

Thanks for helping. Smart Batch works only because people report what eProfiling does on their accounts, so a bug report with a Download log is as useful as a pull request.

## Before you start

- Sign the [Contributor License Agreement](CLA.md) on your first pull request.
- Read [docs/README.md](docs/README.md). [docs/eprofiling-model.md](docs/eprofiling-model.md) explains how eProfiling counts progress, and the planner depends on it.

## Run the tests

```bash
cd extension
node lib/algorithm.test.js
node content/content.test.js
```

Both must pass before a pull request is merged. If you change how the planner behaves, add a check that fails without your change.

## Rules

1. **Plan from the whole profile.** The planner must count approved cards, cards waiting for approval and drafts before it plans anything. Supervisors approve slowly, so a planner that reads only approved cards repeats work. Check 24 in `extension/lib/algorithm.test.js` enforces this. Keep it passing.
2. **Write down what you learn about eProfiling.** eProfiling has no public API and changes without notice. If you probe, break or fix anything about how it works, add a dated entry to [docs/eprofiling-changes.md](docs/eprofiling-changes.md) and update the doc that owns the fact. Say what you saw, when, and what is still unverified. If code works because of a quirk, add a comment that points at the doc.
3. **Never commit account data.** No login tokens, no raw API responses from a real account, no names, emails or ids of apprentices, supervisors or organisations. Fixtures must be anonymised. Keep raw pulls in `tools/live/`, which git ignores.
4. **Readable code only.** No minifying or obfuscation. The Chrome Web Store rejects obfuscated code.
5. **Say "eProfiling" in anything a user sees.** Not the vendor's company name.
6. **No new permissions or network calls** without a reason in the pull request. Every host the extension contacts must be in the privacy policy and the store listing.

## Testing on a live account

If you have an eProfiling account, load the extension unpacked (see the README) and check your change on the Review screen before anything is sent. Use **Download log** to capture what happened. The log never contains your login token, but it does contain your organisation's card settings, so check it before you share it.

## Refreshing the calendar

The days-off calendar in `extension/lib/calendar-data.js` is built from DataQuoll once a year, when the next year's calendars come out (October to December):

```bash
DATAQUOLL_KEY=your_key node tools/build-calendar.js
```

Ask the maintainer for a key, or open an issue and the maintainer will run it.
