# Chrome Web Store Listing

Compliance rules: [docs/chrome-store-compliance.md](../docs/chrome-store-compliance.md). The listing text must match what the code does. Check it against the code before every store submission.

## Name

Smart Batch - eProfiling Card Filler

## Short Description (132 chars max)

Fill your missing eProfiling cards from your real progress, waiting cards included. Check every line, then send for sign-off.

*125 characters.*

## Detailed Description

Smart Batch fills your missing weekly eProfiling cards with the work that moves your units forward. It reads your whole profile first, plans each card around what you still need, checks everything with eProfiling, and shows you every line before anything is sent.

This extension is an independent tool and is not affiliated with, endorsed by, or connected to the eProfiling platform or its developers.

It helps you fill in cards for work you actually did. It doesn't make up work and it doesn't approve anything: every card still goes to your supervisor, who decides.

WHAT IT READS FIRST
- Your approved progress, exactly as eProfiling counts it: points per work area and what each unit still needs
- Cards waiting for approval, so it never plans work they already cover
- Draft cards (it warns you when one may be blocking a week) and the weeks eProfiling says have no card

HOW IT PLANS EACH CARD
- One card per missing week, oldest first, each one starting from what the earlier cards cover
- Up to three work lines a card: line 1 finishes the unit closest to done, the rest of the week moves the next ones, so one card can push several units forward (you can choose one or two lines instead)
- For the electrical certificates (UEE30820 and UEE33020) points follow eProfiling's own published formula, checked against your approved cards every time it loads; anything that doesn't match is shown as an estimate. Other qualifications use rates measured on real cards, labelled as estimates
- A line that takes a work area past a points mark gets a spare hour from the same week, so trimming an hour before approval doesn't leave the unit open
- Public holidays, RDOs and shutdowns from your state's industry calendar come off the week and go on the same card as Leave/Training. Set your normal week, add weekend hours, or type the hours for every day

BEFORE ANYTHING IS SENT
- Every week goes through eProfiling's own date check, and every line is checked against eProfiling's current work areas and activities and your organisation's card rules
- Review shows what each card does, the equipment ticked on each line, and where every core unit ends up. Open any unit for the points it holds, what is waiting, what it needs and the hours left
- A reminder to check every line matches the work you actually did that week. You can still edit a card in eProfiling until it's approved
- Send to a supervisor, or to an admin account that passes cards on to one, picked from the same list eProfiling's card form uses

HOW IT WORKS
1. Open eProfiling and log in like normal
2. Click the Smart Batch icon to see your progress
3. Choose your weeks, who signs off, your supervision level, your normal week and your state's days off
4. Check the hours for each week
5. Review every card and line, then send. A clean send gets a small celebration

WHO IT IS FOR
Australian apprentices who log their weekly cards in eProfiling. It reads your own qualification from eProfiling, so it is not locked to one trade; it has been built and checked on the electrical certificate.

PRIVACY
- Your eProfiling data stays between your browser and eProfiling. Nothing about your account is stored or sent anywhere else
- Public holidays, RDOs and shutdowns for every state are built into the extension, so no calendar service is contacted
- No accounts, no analytics, no tracking, no ads

Smart Batch costs nothing to use. If it saves you a few hours, there is an optional Buy Me a Coffee link; the tool is the same either way.

Built by an electrician who got sick of filling in cards one at a time during an apprenticeship.

## Single Purpose Description (Privacy tab)

Smart Batch helps apprentices fill in their missing weekly eProfiling cards. It reads the user's own progress and cards from eProfiling, works out which weeks have no card and what each unit still needs, builds one card per missing week with work lines aimed at those needs (days off from the user's state industry calendar booked as Leave/Training), checks them with eProfiling, shows them to the user for review, and submits them for the nominated supervisor to approve.

## Permission Justifications (Privacy tab)

**Host permissions** (`https://profiling.exemplarservices.com.au/*` and `https://api.profiling.exemplarservices.com.au/*`):

These are the only hosts the extension has permission for. The first is the eProfiling web app the user logs into: the content script runs there and reads the user's existing login token from that page so it can act for the user, and the extension looks for the user's open eProfiling tab to talk to it. The second is the eProfiling API, where the extension reads the user's profile, qualification progress, cards, the card form's work-area list, organisation card rules and the people the card form lists for sign-off (supervisors and admin accounts), runs eProfiling's own date check, and creates the cards the user approves on the Review screen.

*(No `permissions` are declared: no `storage`, `tabs`, `activeTab` or optional permissions, only the two host permissions above.)*

**Remote code:** none. All JavaScript ships in the package, unminified and readable; nothing is loaded or evaluated from the network.

## Category

Productivity (subcategory: Workflow & Planning; Education also fits)

## Language

English (Australia)

## Search terms

The store has no tag field. These words already appear naturally in the description, which is all the store indexes; do not add a keyword list to the description (keyword stuffing is a policy violation): eProfiling, apprentice, weekly cards, supervisor sign-off, electrical, trades.
