#!/usr/bin/env python3
"""Anonymise a raw eProfiling pull into test fixtures.

    python3 anonymise.py <dir> <tag e.g. 2026-09> [--all-records] [--keep-electives=U1,U2]

<dir> holds the raw pull, under either set of names:
  quals.json or qualifications.json      ({"qualifications": [...]})
  approved.json or cards-APPROVED.json   (a list, or a page {"content": [...]})
  submitted.json or cards-SUBMITTED.json (the same)

Writes, next to this script:
  quals-<tag>.json  - the Non-Simulated qualification object only (same shape as quals.json)
  cards-<tag>.json  - approved + submitted cards, one flat list (same shape as cards.json)
With --all-records (v1.6.0), instead of quals-<tag>.json:
  quals-<tag>-records.json - {"qualifications": [Non Simulated, every other record of the same qualification]}, the
                             payload shape. To keep the file small, companion records lose `elements_satisfied`
                             (Smart Batch never reads it; the full UEE30820 record is about 5 MB with it) and each
                             ELECTIVE unit keeps only its first 3 unmet elements (enough to prove electives are skipped),
                             except the units named in --keep-electives, kept whole (opt-in electives, v1.6.0 round 2).

Keeps card_id (the harness oracle cross-references element_met_cards) and every field the
algorithm reads. Strips everything about people: user/creator/approver ids and names, notes,
comments, evidence files, supervisor ids (replaced by one stable fake id).
"""
import json, os, re, sys

args = [a for a in sys.argv[1:] if not a.startswith('--')]
all_records = '--all-records' in sys.argv
keep_el = set(next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--keep-electives=')), '').split(',')) - {''}
src, tag = args[0], args[1]
here = os.path.dirname(os.path.abspath(__file__))
ANON_USER = 'anon-user-0000'
ANON_SUP = '00000000-0000-4000-8000-000000000001'
DROP_CARD = {'user_id', 'creator_id', 'approver_id', 'approver_name', 'approver_comment',
             'proxied_for_name', 'proxied_for_license_number', 'card_name', 'note'}

def load(*names):
    for n in names:
        p = os.path.join(src, n)
        if os.path.exists(p):
            d = json.load(open(p))
            return d.get('content', d) if isinstance(d, dict) and 'content' in d else d
    raise SystemExit(f'none of {names} in {src}')

quals = load('quals.json', 'qualifications.json')['qualifications']
code = lambda q: (q.get('qualification_details') or {}).get('code', '')
base = lambda c: re.sub(r'\s*-\s*non simulated.*$', '', c, flags=re.I).strip()
ns = next(q for q in quals if re.search(r'non simulated', code(q), re.I))

def scrub(o):
    if isinstance(o, dict):
        return {k: (ANON_USER if k == 'user_id' else scrub(v)) for k, v in o.items()}
    if isinstance(o, list):
        return [scrub(x) for x in o]
    return o

cards = []
for c in load('approved.json', 'cards-APPROVED.json') + load('submitted.json', 'cards-SUBMITTED.json'):
    out = {k: v for k, v in c.items() if k not in DROP_CARD}
    out['nominated_supervisor'] = ANON_SUP
    out['evidences'] = []
    out['work_areas'] = [{**{k: v for k, v in w.items() if k != 'note'}, 'evidences': []} for w in c['work_areas']]
    cards.append(out)

if all_records:
    companions = [q for q in quals if q is not ns and base(code(q)) == base(code(ns))]
    def trim(d):
        d = {k: v for k, v in d.items() if k != 'elements_satisfied'}
        if not d.get('is_core_unit') and base(d.get('unit_code', '')) not in keep_el:
            d['elements_not_satisfied'] = (d.get('elements_not_satisfied') or [])[:3]
        return d
    trimmed = [{**q, 'demonstration': [trim(d) for d in q.get('demonstration') or []]} for q in companions]
    note = ('Anonymised by anonymise.py --all-records. Companion records: elements_satisfied removed, elective units keep '
            'their first 3 unmet elements only, except ' + (', '.join(sorted(keep_el)) or 'none') + ' (whole). Payload shape of GET /users/{id}/qualifications.')
    json.dump(scrub({'_note': note, 'qualifications': [ns] + trimmed}), open(os.path.join(here, f'quals-{tag}-records.json'), 'w'))
    print(f'records {[code(q) for q in [ns] + companions]} -> quals-{tag}-records.json')
else:
    json.dump(scrub(ns), open(os.path.join(here, f'quals-{tag}.json'), 'w'))
    print(f'qualification {code(ns)} -> quals-{tag}.json')
json.dump(cards, open(os.path.join(here, f'cards-{tag}.json'), 'w'))
print(f'{len(cards)} cards -> cards-{tag}.json')
