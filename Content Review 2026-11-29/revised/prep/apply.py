"""Patch a COPIED render project before the free replay. Usage:
  python3 apply.py ceo <projectDir>    # new frame-9 line in SCRIPT.md + STORYBOARD.md, person-first hook in assets/plan.json
  python3 apply.py officiant <projectDir>  # adds the V70 Anna cutout (from V14) to the inventory and media
No network, no model. Refuses a path under reel-ai-drama/jobs (the shipped originals)."""
import json, os, re, shutil, sys
HERE = os.path.dirname(os.path.abspath(__file__))
OLD = "and Wikipedia now calls it the world's most valuable."
NEW = "and today it's one of the world's most valuable."
which, proj = sys.argv[1], os.path.abspath(sys.argv[2])
if re.search(r'reel-ai-drama/jobs/', proj): sys.exit('copy the project first; never patch a job folder')
if which == 'ceo':
    for name in ('SCRIPT.md', 'STORYBOARD.md'):
        p = os.path.join(proj, name); s = open(p).read()
        if OLD not in s: sys.exit(f'{name}: old line not found')
        open(p, 'w').write(s.replace(OLD, NEW))
    p = os.path.join(proj, 'assets', 'plan.json')
    if os.path.exists(p):
        plan = json.load(open(p)); plan['hook'] = json.load(open(os.path.join(HERE, 'ceo-chair', 'hook.json')))
        json.dump(plan, open(p, 'w'), indent=1)
    print('ceo: line + hook patched')
elif which == 'officiant':
    p = next(x for x in (os.path.join(proj, 'assets', 'inventory.json'), os.path.join(proj, 'inventory.json')) if os.path.exists(x))
    inv = json.load(open(p)); ids = {a['id']: a for a in inv['assets']}
    v70 = json.load(open(os.path.join(HERE, 'officiant', 'V70.asset.json')))
    base = os.path.dirname(p) if os.path.exists(os.path.join(os.path.dirname(p), ids['V14']['file'])) else proj
    shutil.copyfile(os.path.join(HERE, 'officiant', 'V70.png'), os.path.join(base, v70['file']))
    v52 = ids.get('V52')
    if v52: v52['anchor_for'] = None; v52['flags'] = [f for f in v52['flags'] if not f.startswith('anchor:')]
    inv['assets'] = [a for a in inv['assets'] if a['id'] != 'V70'] + [v70]
    json.dump(inv, open(p, 'w'), indent=2)
    print('officiant: V70 added at', os.path.join(base, v70['file']))
