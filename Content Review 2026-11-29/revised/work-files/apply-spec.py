"""apply.py <projCopy> <spec.json> <blueprintsOut>: patch plan.hook, verified-photo captions; write blueprints (spec frames + originals for 'keep')."""
import json,sys,re
proj,spec,out=sys.argv[1:4]
assert '/reel-ai-drama/jobs/' not in proj
sp=json.load(open(spec)); pf=f'{proj}/assets/plan.json'; plan=json.load(open(pf))
if 'hook' in sp: plan['hook']=sp['hook']
json.dump(plan,open(pf,'w'),indent=1)
inf=f'{proj}/assets/inventory.json'; inv=json.load(open(inf))
for a in inv['assets']:
  if a['id'] in sp.get('verify',[]):
    assert 'identity:verified' in a['flags'], a['id']
    a['shows']=re.sub(r'[;,]?\s*(not confirmed|unconfirmed)[^.;]*','',a['shows'])
  for k,v in sp.get('asset_patch',{}).get(a['id'],{}).items(): a[k]=v
json.dump(inv,open(inf,'w'),indent=2)
orig={f['n']:f.get('blueprint') for f in plan['frames']}
bp={str(n):orig[n] for n in sp.get('keep',[])}
for n,b in sp['frames'].items():
  base=dict(orig[int(n)]) if b.get('_merge') else {'labels':[],'speech':[],'marks':[],'arrows':[],'sounds':orig[int(n)].get('sounds',[])}
  base.update({k:v for k,v in b.items() if k!='_merge'}); bp[n]=base
json.dump(bp,open(out,'w'),indent=1); print('ok',sorted(bp,key=int))
