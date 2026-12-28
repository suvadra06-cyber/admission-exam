import json,glob,re,collections,sys
qs=[]
for f in sorted(glob.glob('/home/claude/admission-exam/bank/import/*.json')):
    if f.endswith('index.json') or f.endswith('-en.json'): continue
    j=json.load(open(f)); s=j['set']
    if s.get('origin','past')!='past' or s['id'].startswith('jnu-agri'): pass
    for k,q in enumerate(j['questions']):
        if q.get('qtype','mcq')!='mcq': continue
        qs.append(dict(set=s['id'],uni=s.get('uni'),year=s.get('year'),origin=s.get('origin'),n=k+1,s=q.get('subject'),ch=q.get('chapter'),b=q.get('body',''),o=q.get('options') or [],a=q.get('answer')))
print(len(qs), collections.Counter(q['origin'] for q in qs))
def norm(t):
    t=re.sub(r'\\[a-zA-Z]+',' ',t); t=re.sub(r'[০-৯]',lambda m:str('০১২৩৪৫৬৭৮৯'.index(m.group())),t)
    t=re.sub(r'[^\w\u0980-\u09FF]+',' ',t.lower())
    return t.split()
def grams(q):
    w=norm(q['b'])+['|']+sorted(sum((norm(o) for o in q['o']),[]))
    s=' '.join(w); return set(s[i:i+3] for i in range(len(s)-2))
for q in qs: q['g']=grams(q)
by=collections.defaultdict(list)
for i,q in enumerate(qs): by[q['s']].append(i)
pairs=[]
for s,ix in by.items():
    for a in range(len(ix)):
        ga=qs[ix[a]]['g']
        for b in range(a+1,len(ix)):
            qb=qs[ix[b]]
            if qb['set']==qs[ix[a]]['set']: continue
            gb=qb['g']; inter=len(ga&gb)
            if not inter: continue
            j=inter/len(ga|gb)
            if j>=float(sys.argv[1]): pairs.append((j,ix[a],ix[b]))
print(len(pairs))
import random; random.seed(1)
for j,a,b in random.sample(pairs,min(12,len(pairs))):
    print(round(j,2),qs[a]['set'],qs[b]['set'],'\n  ',qs[a]['b'][:110],'|',qs[a]['o'][:4],'\n  ',qs[b]['b'][:110],'|',qs[b]['o'][:4])
json.dump([(j,a,b) for j,a,b in pairs],open('/tmp/rep/pairs.json','w'))
# Next: python3 tools/repeats.py 0.5 writes pairs.json; group them (union-find) and write the
# (set_id, number, seen_n, seen_key) rows into supabase/update-17.sql. Sets starting jnu-agri- are mock tests, not counted.
