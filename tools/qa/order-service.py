"""Launch a disposable, loopback-only Go + SQLite order test with a real restart."""
import argparse
import base64
from contextlib import closing
import json
import os
from pathlib import Path
import re
import secrets
import socket
import sqlite3
import subprocess
import time
from urllib.request import build_opener, ProxyHandler, Request

ROOT = Path(__file__).resolve().parents[2]
PORT = 18563
BASE = f'http://127.0.0.1:{PORT}'
HTTP = build_opener(ProxyHandler({}))
SKU = 'huakui'
BUYER = 'daylight'
SELLER = 'sales'
ROLE_KEYS = ('CAFE_ADMIN_PASSWORD', 'CAFE_SALES_PASSWORD', 'CAFE_ORDER_PASSWORD')


def write(path, data):
    with path.open('x') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')


def api(route, body=None, token=None):
    req = Request(BASE + route, data=json.dumps(body).encode() if body else None)
    if body:
        req.add_header('Content-Type', 'application/json')
    if token:
        req.add_header('Authorization', 'Bearer ' + token)
    with HTTP.open(req, timeout=4) as res:
        return json.load(res)


def stop(proc):
    if proc and proc.poll() is None:
        proc.terminate()
        proc.wait(10)


def start(work, env, phase):
    with (work/(phase+'.log')).open('xb') as log:
        proc = subprocess.Popen([work/'cafe'], cwd=work, env=env, stdout=log, stderr=log)
    try:
        for _ in range(240):
            if proc.poll() is not None:
                raise RuntimeError('Go startup failed at '+phase)
            try:
                with HTTP.open(BASE+'/api/v1/mini/products',timeout=2) as r:
                    if r.status == 200:
                        return proc
            except OSError:
                pass
            time.sleep(.1)
        raise RuntimeError('Go startup timeout')
    except BaseException:
        stop(proc)
        raise


def wait_for(work, signal, proc):
    deadline = time.monotonic()+1800
    while not (work/signal).is_file():
        if proc.poll() is not None or time.monotonic() >= deadline or (work/'stop').exists():
            raise RuntimeError('Test interrupted or timed out before '+signal)
        time.sleep(.4)


def inspect(work, order_id=''):
    database = work/'showcase-v1.sqlite3'
    with closing(sqlite3.connect(database.as_uri()+'?mode=ro', uri=True)) as connection:
        connection.execute('PRAGMA query_only=ON')
        connection.execute('BEGIN')
        def rows(query,*args):
            return connection.execute(query,args).fetchall()
        assert rows('PRAGMA integrity_check')==[('ok',)]
        assert not rows('PRAGMA foreign_key_check')
        counts = {name: rows('SELECT count(*) FROM '+name)[0][0]
                  for name in ['orders','order_items','inbox']}
        assert rows('SELECT sales_id FROM customers WHERE id=?',BUYER)==[(SELLER,)]
        available,price = rows('SELECT available,price_fen FROM products WHERE id=?',SKU)[0]
        return dict(inode=database.stat().st_ino, counts=counts, available=available,priceFen=price,
                    order=rows('SELECT id,customer_id,sales_id,status,total_fen,paid_at,shipped_at FROM orders WHERE id=?',order_id),
                    lines=rows('SELECT sku_id,quantity,price_fen FROM order_items WHERE order_id=?',order_id),
                    messages=rows('SELECT recipient_id,is_read FROM inbox WHERE order_id=? ORDER BY recipient_id',order_id))


def compare(work,before):
    mini = json.loads((work/'mini-order.json').read_text())
    order_id=mini['orderId']
    assert isinstance(order_id,str) and re.fullmatch(r'[A-Za-z0-9_-]+',order_id)
    expected=dict(orderId=order_id,skuId=SKU,customerId=BUYER,salesId=SELLER,quantity=2,
                  priceFen=16800,totalFen=33600,status='UNPAID')
    assert all(mini[k]==v for k,v in expected.items())
    after=inspect(work,order_id)
    write(work/'submitted.json',after)
    assert after['inode']==before['inode']
    assert after['counts']=={k:before['counts'][k]+n for k,n in [('orders',1),('order_items',1),('inbox',2)]}
    assert after['order']==[(order_id,BUYER,SELLER,'UNPAID',33600,None,None)]
    assert after['lines']==[(SKU,2,16800)] and after['available']==82
    assert after['messages']==[('admin',0),(SELLER,0)]
    return expected,after


def run(work):
    if not (work/'admin/index.html').is_file() or not (work/'cafe').is_file():
        raise RuntimeError('Build cafe and the tunnel-mode web bundle first')
    if work.is_symlink() or work.stat().st_mode & 0o077 or (work/'showcase-v1.sqlite3').exists():
        raise RuntimeError('Use a fresh private run directory')
    with socket.socket() as s:
        s.bind(('127.0.0.1',PORT))
    creds={k:secrets.token_hex(12) for k in ROLE_KEYS}
    buyer=secrets.token_hex(16)
    env={k:os.environ[k] for k in ['PATH','TMPDIR','LANG'] if k in os.environ}
    env.update(creds,CAFE_PORT=str(PORT),CAFE_STATE=str(work/'seed.enc'),CAFE_BUYER_CODE=buyer,
               CAFE_SNAPSHOT_KEY=base64.b64encode(secrets.token_bytes(32)).decode())
    proc=start(work, env, 'seed')
    transient=[]
    try:
        stop(proc)
        env.update(CAFE_RUNTIME='staging',CAFE_SHOWCASE='coffee-showcase-v1')
        proc=start(work,env,'before')
        before=inspect(work)
        write(work/'baseline.json',before)
        assert (before['available'],before['priceFen'])==(84,16800)
        for name,obj in [('mini-config.json',dict(origin=BASE,buyerCode=buyer)),('staff.json',creds)]:
            write(work/name,obj)
            transient.append(work/name)
        print('READY',before['counts'],before['available'],flush=True)
        wait_for(work,'check-db',proc)
        expected,submitted=compare(work,before)
        original_pid=proc.pid
        stop(proc)
        proc=start(work,env,'after')
        assert original_pid!=proc.pid
        login=api('/api/v1/mini/sessions',{'code':buyer})
        detail=api('/api/v1/mini/orders/'+expected['orderId'],token=login['token'])
        assert detail['id']==expected['orderId'] and detail['status']=='UNPAID' and detail['totalFen']==33600
        item,=detail['items']
        assert item['skuId']==SKU and item['quantity']==2 and item['priceFen']==16800
        expected.update(name=item['name'],specName=item.get('specName') or '',weightGrams=item['weightGrams'],
                        customerName=detail['customerName'])
        restored=inspect(work,expected['orderId'])
        write(work/'restored.json',restored)
        assert restored==submitted
        write(work/'expected.json',expected)
        print('RESTART VERIFIED',expected['orderId'],flush=True)
        wait_for(work,'finish',proc)
        final=inspect(work,expected['orderId'])
        write(work/'final.json',final)
        assert final==submitted
        print('FINAL SQLITE VERIFIED',flush=True)
    finally:
        stop(proc)
        for path in transient:
            path.unlink(missing_ok=True)


if __name__=='__main__':
    os.umask(0o077)
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('run',type=str)
    label=parser.parse_args().run
    if not re.fullmatch(r'round-\d{2}',label):
        parser.error('Use round-NN')
    run(ROOT/'.local/qa-order'/label)
