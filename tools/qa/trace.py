"""Summarise a bounded service-journal window. Only counts and pass/fail flags leave the host."""
from collections import Counter
import json
import subprocess
import sys

start, end, version = sys.argv[1:]
assert start.isdigit() and end.isdigit() and 0 < int(end) - int(start) <= 3600
params = ['journalctl', '-u', 'jjh-ip-api', '-q', '--since', '@'+start, '--until', '@'+end, '--no-pager', '-o', 'cat']
events = [json.loads(line) for line in subprocess.check_output(params).splitlines() if line.startswith(b'{')]
allowed = set('time request_id login_id user_id role client client_version method route status duration_ms'.split())
roles = {'ADMIN': 'admin', 'SALES': 'sales', 'ORDER_MANAGER': 'orders'}
staff = '/api/v1/staff/'
login = staff + 'sessions'
logout = '/api/v1/common/sessions/current'
order = staff+'orders'
images = '/media/products/{id}.png'
catalog = staff+'catalog'
challenge = staff+'login-challenge'
keys = [r['request_id'] for r in events]
known = {login, logout, challenge, order, images, order+'/{id}', order+'/{id}/payment', order+'/{id}/parcel', staff+'categories',
         staff+'messages', staff+'customers', staff+'sales', catalog, staff+'employees', staff+'reports/sales', staff+'profile'}
result = dict(total=len(keys), unique=len(set(keys))==len(keys) and all(keys),
              fields=all(set(r)<=allowed for r in events),
              media_anonymous=all(not r.get('user_id') and not r.get('login_id') for r in events if r['route']==images),
              profile_denied=any(r['route']==staff+'profile' and r['status']==401 and not r.get('user_id') for r in events))
for client in ['ios', 'web']:
    rows = [r for r in events if r['client']==client]
    success = [r for r in rows if r['route']==login and r['status']==200 and r['method']=='POST']
    ids = {r['request_id'] for r in success}
    report = dict(total=len(rows), statuses=Counter(r['status'] for r in rows), roles={},
                  images=sum(r['route']==images and r['status']==200 for r in rows),
                  only_reads=all(r['method']=='GET' or (r['route'],r['method']) in [(login,'POST'),(logout,'DELETE')] for r in rows),
                  attributed=all(r.get('login_id') in ids for r in rows if r['status']==200 and r['route'] not in {images,challenge}),
                  three_logins=len(success)==3 and set(r.get('role') for r in success)==set(roles))
    if client=='ios':
        report['version_matches']=bool(rows) and all(r.get('client_version')==version for r in rows)
    for first in success:
        role = first.get('role')
        if role not in roles:
            continue
        calls = [r for r in rows if r.get('login_id')==first['request_id']]
        paths = Counter(r['route'] if r['route'] in known else 'other' for r in calls)
        report['roles'][role] = dict(
            calls=len(calls), paths=paths, statuses=Counter(r['status'] for r in calls),
            identity=bool(calls) and calls[0]==first and all(r.get('role')==role and r.get('user_id')==roles[role] for r in calls),
            exited=bool(calls) and calls[-1]['route']==logout and calls[-1]['status']==200,
            access=order in paths and (set(paths)<={login,logout,order,order+'/{id}',order+'/{id}/payment',order+'/{id}/parcel'}
                    if role=='ORDER_MANAGER' else {catalog, staff+'messages',staff+'customers'}<=set(paths)))
    result[client]=report
print(json.dumps(result,ensure_ascii=False,indent=2,sort_keys=True))
