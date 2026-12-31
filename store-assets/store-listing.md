# Chrome Web Store Listing

Compliance rules: [docs/chrome-store-compliance.md](../docs/chrome-store-compliance.md). The listing text must match what the code does. Check it against the code before every store submission.

## Name

Smart Batch - eProfiling Card Filler

## Short Description (132 chars max)

Fill your missing eProfiling cards from your real progress, waiting cards included. Check every line, then send for sign-off.

*125 characters.*

## Detailed Description

Smart Batch fills your missing eProfiling cards with the work that moves your units forward. It works out whether your organisation uses weekly, fortnightly or monthly cards, reads your whole profile first, plans each card around what you still need, checks everything with eProfiling, and shows you every line before anything is sent.

This extension is an independent tool and is not affiliated with, endorsed by, or connected to the eProfiling platform or its developers.

It helps you fill in cards for work you actually did. It doesn't make up work and it doesn't approve anything. Every card still goes to your supervisor, who decides.

WHAT IT READS FIRST
- Your approved progress, exactly as eProfiling counts it: points per work area and what each unit still needs
- Every active record of your qualification. eProfiling can hold a workplace record and a full record and credit them separately, so Smart Batch plans for both
- Cards waiting for approval, so it never plans work they already cover
- Draft cards (it warns you when one may be blocking a period) and the weeks or months eProfiling says have no card
- Your organisation's card rule: weekly, fortnightly or monthly

HOW IT PLANS EACH CARD
- One card per missing week, fortnight or month (whichever your organisation uses), oldest first, each one starting from what the earlier cards cover
- Core units come first. If your profile has a full record with open electives, you can tick the ones you want under Plan options
- Up to three work lines a card. Line 1 finishes the unit closest to done and the rest of the period moves the next ones, so one card can push several units forward. You can choose one or two lines instead
- For the electrical certificates (UEE30820 and UEE33020) points follow eProfiling's own published formula, checked against your approved cards every time it loads. Anything that doesn't match is shown as an estimate. Other qualifications use rates measured on real cards, labelled as estimates
- A line that takes a work area past a points mark gets a spare hour from the same period when there is room, so trimming an hour before approval doesn't leave the unit open
- Public holidays, RDOs and shutdowns come off the period and go on the same card as Leave/Training. The calendars are built in and start from 2024 (WA from 2026). Review tells you if a card falls outside them
- Set your normal week, add weekend hours, or type the hours for every day

BEFORE ANYTHING IS SENT
- Smart Batch shows which card period it detected on the Configure screen, then checks every card against that rule and rebuilds any that don't fit
- Every period goes through eProfiling's own date check, and every line is checked against eProfiling's current work areas and activities and your organisation's card rules
- The first card is sent on its own. If eProfiling refuses it, the batch stops, so one problem never turns into dozens
- Review shows what each card does, the equipment ticked on each line, and where every core unit ends up. Open any unit for the points it holds, what is waiting, what it needs and the hours left
- A reminder to check every line matches the work you actually did. You can still edit a card in eProfiling until it's approved
- Send to a supervisor, or to an admin account that passes cards on to one, picked from the same list eProfiling's card form uses

HOW IT WORKS
1. Open eProfiling and log in like normal
2. Click the Smart Batch icon to see your progress
3. Choose your cards, who signs off, your supervision level, your normal week and your state's days off
4. Check the hours for each card
5. Review every card and line, then send. A clean send gets a small celebration

WHO IT IS FOR
Australian apprentices who log their cards in eProfiling, weekly, fortnightly or monthly. It reads your own qualification from eProfiling, so it is not locked to one trade. It has been built and checked on the electrical certificate. Weekly cards are well tested. Monthly and fortnightly cards are new, so check them on Review and email the log if anything looks wrong.

PRIVACY
- Your eProfiling data stays between your browser and eProfiling. No other service is contacted
- Only your settings are kept, on your own device
- No accounts, no analytics, no tracking, no ads

THE CODE IS PUBLIC
You can read exactly what Smart Batch does at https://github.com/JackDempsey9/smart-batch
Apprentices use it free. Anyone can read, change and share the code for non-commercial use. A business that wants to use it needs a commercial licence: jack@seysolutions.com.au
If something breaks, a bug report helps keep it working for everyone.

Smart Batch costs apprentices nothing. If it saves you a few hours, there is an optional Buy Me a Coffee link. The tool is the same either way.

Built by an electrician who got sick of filling in cards one at a time during an apprenticeship.

What's new in 1.7.1: Public holidays, RDOs and shutdowns are now built in, so Smart Batch only talks to eProfiling. Days off work the same as before. The code is now public on GitHub.

For troubleshooting please watch: https://youtu.be/l_R-zhNcehk

## Single Purpose Description (Privacy tab)

Smart Batch helps apprentices fill in their missing eProfiling cards, weekly, fortnightly or monthly to match the user's organisation. It reads the user's own progress, cards and card period from eProfiling, works out which weeks, fortnights or months have no card and what each unit still needs, builds one card per missing period with work lines aimed at those needs (days off from a built-in calendar booked as Leave/Training), checks them with eProfiling, shows them to the user for review, and submits them for the nominated supervisor to approve.

## Permission Justifications (Privacy tab)

**Host permissions** (`https://profiling.exemplarservices.com.au/*` and `https://api.profiling.exemplarservices.com.au/*`):

profiling.exemplarservices.com.au is the eProfiling web app the user logs into. The content script runs there to read the user's existing login token so the extension can act for the user, and the extension looks for the user's open eProfiling tab to talk to it. api.profiling.exemplarservices.com.au is the eProfiling API: the extension reads the user's profile, progress, cards, card period (weekly, fortnightly or monthly), the card form's work areas, organisation rules and sign-off list, runs eProfiling's date check, and creates the cards the user confirms on the Review screen. No other host permission is requested and no other site is contacted. The holiday calendar is built into the extension.

*(No `permissions` are declared: no `storage`, `tabs`, `activeTab` or optional permissions, only the two host permissions above.)*

**Remote code:** none. All JavaScript ships in the package, unminified and readable; nothing is loaded or evaluated from the network.

## Category

Productivity (subcategory: Workflow & Planning; Education also fits)

## Language

English (Australia)

## Search terms

The store has no tag field. These words already appear naturally in the description, which is all the store indexes; do not add a keyword list to the description (keyword stuffing is a policy violation): eProfiling, apprentice, weekly cards, supervisor sign-off, electrical, trades.
