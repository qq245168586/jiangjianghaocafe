"""Freeze test plans, reconcile every result and seal each round without overwriting it."""
from pathlib import Path
from hashlib import sha256
from datetime import datetime
import argparse
import json
import re
import subprocess

root = Path(__file__).resolve().parents[2]
groups = {'ios':'IOS', 'web':'WEB', 'api':'API', 'integration':'INT', 'review':'REV'}
statuses = ('PASS','FAIL','BLOCKED','NOT RUN')

def stamp():
    return datetime.now().astimezone().isoformat(timespec='seconds')

def git(*args):
    return subprocess.check_output(['git',*args],cwd=root).decode().strip()

def sha(path):
    return sha256(path.read_bytes()).hexdigest()

def save(path,data):
    with path.open('x',encoding='utf-8') as out:
        json.dump(data,out,ensure_ascii=False,indent=2)
        out.write('\n')

def records(path, prefix, verdict=False):
    result={}
    for line in path.read_text().splitlines():
        if not line.startswith('|'):
            continue
        cells=[col.strip(' *`') for col in line.strip('|').split('|')]
        if not re.fullmatch(prefix+r'-[A-Z0-9.-]+',cells[0]):
            continue
        if cells[0] in result:
            raise ValueError('Duplicate '+cells[0])
        if verdict:
            labels=[cell for cell in cells if cell in statuses]
            if len(labels)!=1:
                raise ValueError('Expected a single status for '+cells[0])
            result[cells[0]]=labels[0]
        else:
            result[cells[0]]=None
    if not result:
        raise ValueError('No cases for '+prefix+' in '+str(path))
    return result

def plan(directory):
    files=sorted((directory/'cases').glob('*.md'))
    ids={key:list(records(directory/'cases'/('integration.md' if key=='review' else key+'.md'),prefix)) for key,prefix in groups.items()}
    return {'ids':ids,'sha256':{str(f.relative_to(directory)):sha(f) for f in files}}

def reconcile(directory, label, complete, expected):
    d=directory/label
    result={}
    suites=dict(groups)
    supplemental={'boundaries':'BND','extras':'EXT'}
    for name,prefix in supplemental.items():
        if (directory/(name+'.md')).is_file() and (name!='extras' or label>='round-03'):
            suites[name]=prefix
    for key,prefix in suites.items():
        if key=='review' and not complete:
            continue
        results=records(d/(key+'.md'),prefix,True)
        planned=records(directory/(key+'.md'),prefix) if key in supplemental else expected['ids'][key]
        delta=set(planned)^set(results)
        if delta:
            raise ValueError(key+' case mismatch '+str(sorted(delta)))
        result[key]={s:list(results.values()).count(s) for s in statuses}
        result[key]['exceptions']=[k for k,v in results.items() if v!='PASS']
    return result

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('action',choices=['freeze','check','seal','verify'])
    cli.add_argument('folder',type=Path)
    cli.add_argument('--round',default='round-01')
    cli.add_argument('--review',action='store_true')
    args=cli.parse_args()
    d=args.folder.resolve()
    if not re.fullmatch(r'round-\d{2}',args.round):
        raise ValueError('Unexpected round')
    base=d/'baseline.json'
    now=plan(d)
    if args.action=='freeze':
        save(base,dict(now,created=stamp(),git_base=git('rev-parse','HEAD'),local_changes=bool(git('status','--porcelain'))))
        print({k:len(v) for k,v in now['ids'].items()})
        return
    previous=json.loads(base.read_text())
    if any(now[k]!=previous[k] for k in now):
        raise ValueError('Frozen case definitions were modified')
    for lock in sorted(d.glob('round-*/results.json')):
        data=json.loads(lock.read_text())
        for name,expected in data['sha256'].items():
            if sha(d/name)!=expected:
                raise ValueError('Report modified after sealing: '+name)
        print('Verified',lock.parent.name)
    if args.action=='verify':
        return
    detail=reconcile(d,args.round,args.review,now)
    print(json.dumps(detail,ensure_ascii=False,indent=2))
    if args.action=='seal':
        dest=d/args.round
        evidence=[p for p in dest.rglob('*') if p.is_file() and p.name!='results.json' and p.name!='.DS_Store']
        extra=[d/(name+'.md') for name in detail if name not in groups]
        save(dest/'results.json',dict(sealed=stamp(),counts=detail,sha256={str(f.relative_to(d)):sha(f) for f in [base]+extra+sorted(evidence)}))
if __name__=='__main__':
    main()
