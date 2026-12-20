"""Execute the API plan against fresh local FastAPI and Go instances; never write live data."""
import json
import os
import re
import sys
import threading
import time
import traceback
from collections import Counter
from datetime import datetime
from pathlib import Path
from uuid import uuid4

import httpx
import uvicorn

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools/swagger"))
from check import Run, login_body
from gateway import application
from runtime import LOOPBACK, backend, build

BASE = ROOT / "docs/qa/2026-12-20"
CASES = BASE / "cases/api.md"
PUBLIC = 18480
INTERNAL = 18481
SUCCESS = "PASS"


def write(path, text):
    with path.open("x", encoding="utf8") as file:
        file.write(text)


def stamp():
    return datetime.now().astimezone().isoformat(timespec="seconds")


class RecordingRun(Run):
    current = None

    def call(self, op, *args, **kwargs):
        self.current = op
        value = super().call(op, *args, **kwargs)
        self.current = None
        return value


def variants(run, record):
    call = run.call
    cursor = len(run.results)

    def done(index, result):
        nonlocal cursor
        record(index, True, result, f"HTTP {cursor + 1}–{len(run.results)}")
        cursor = len(run.results)

    group = call("createCategory", body=dict(name="滤纸", attributeNames=["材质"], tags=["轻便"]))
    target = {"id": group["id"]}
    spec = dict(code="filter50", specName="50 张装", weightGrams=0, priceFen=1250, threshold=0)
    item = dict(categoryId=group["id"], category=group["name"], name="锥形滤纸",
                origin="", roast="", flavor="", mainImage="", description="双层压边",
                attributes=[dict(name="材质",value="竹纤维"),dict(name="适配杯型",value="锥形")], tags=["便携"])
    before = call("catalog")
    call("createBean", body=item, expect=400)
    draft = dict(item,initialSpec=spec)
    call("createBean",body=dict(draft,tags=["可用","可用"]),expect=400)
    call("createBean",body=dict(draft,attributes=item["attributes"]*2),expect=400)
    assert call("catalog")==before
    done(97,"缺首规格、重复标签、重复属性均 400，目录完整比对一致")
    g = call("createBean",body=draft)
    assert not g["visible"] and len(g["skus"])==1 and g["skus"][0]["unlimited"]
    assert "initialSpec" not in g["bean"] and g["bean"]["attributes"]==item["attributes"]
    call("deleteCategory",args=target,expect=409)
    done(98,"成功保存 1 个不限库存的首规格，草稿不可见，关联品类删除 409")
    pid = {"id":g["id"]}
    zero=dict(spec, code="filter10", specName="10 张装", priceFen=500, stock=0)
    limited=dict(spec,code="filter100",specName="100 张装",priceFen=2000,stock=3)
    def edit(data, expect=None):
        return call("editSku",args=dict(pid,skuId=data["code"]),body=data,expect=expect)
    edit(zero)
    edit(limited)
    current = next(r for r in call("catalog") if r["id"]==g["id"])
    call("publish",args=pid,body=dict(version=current["bean"]["version"],visible=True))
    def sku_map():
        return {s["id"]:s for s in call("productDetail",None,args=pid)["skus"]}
    skus=sku_map()
    assert len(skus)==3
    for s in [zero,limited,spec]:
        row=skus[s["code"]]
        assert row["productId"]==g["id"] and row["priceFen"]==s["priceFen"]
        assert all(item[k]==row[k] for k in ("tags","attributes","description","categoryId"))
        assert not {"specVersion","specCode","threshold"}.intersection(row)
    assert not skus[zero["code"]].get("unlimited") and skus[zero["code"]]["available"]==0
    done(99,"同商品 3 个规格，价格分别 500、2000、1250 分，匿名可见自定义资料，无后台编辑字段")
    buyer="buyer"
    version=call("customer",buyer)["version"]
    def submit(pairs, expect=None):
        lines=[dict(skuId=s["code"],quantity=q,expectedPriceFen=s["priceFen"]) for s,q in pairs]
        return call("placeOrder",buyer,body=dict(customerVersion=version,items=lines),expect=expect)
    for pairs in [[(zero,1)],[(limited,4)],[(limited,2),(limited,2)]]:
        result=submit(pairs,409)
        assert result["code"]=="INSUFFICIENT_STOCK"
    assert sku_map()==skus
    done(100,"3 次均 409，错误码 INSUFFICIENT_STOCK，SKU 前后完全一致")
    order=submit([(spec,12),(limited,2)])
    assert order["totalFen"]==19000 and {l["specName"] for l in order["items"]}=={spec["specName"],limited["specName"]}
    held=sku_map()
    assert held[limited["code"]]["available"]==1 and held[spec["code"]]["unlimited"]
    call("cancelOrder",buyer,args={"id":order["id"]})
    assert sku_map()==skus
    done(101,"金额 19000 分，规格快照齐全，有限 3→1→3，不限库存保持不变")
    change=dict(limited,version=1,previousStock=2)
    del change["stock"]
    edit(change,409)
    change["previousStock"]=3
    assert edit(change)["unlimited"]
    extra=submit([(limited,5)])
    call("cancelOrder",buyer,args={"id":extra["id"]})
    fixed=edit(dict(limited,version=2,stock=0))
    assert fixed["available"]==0 and not fixed.get("unlimited")
    submit([(limited,1)],409)
    done(102,"旧库存 409，切换后购 5 件成功，取消后再设 0，购买 1 件被拦截")


def tracing(client, env, access, record):
    groups={}
    events=[]
    marker=uuid4().hex
    prefix="/api/v1/staff/"
    def step(key,method,path,**args):
        headers=dict(groups[key]["headers"])
        if "token" in groups[key]:
            headers["Authorization"]="Bearer "+groups[key]["token"]
        res=client.request(method,path,headers=headers,**args)
        replies=res.headers.get_list("x-request-id")
        groups[key]["codes"].append(res.status_code)
        groups[key]["ids"].append(replies)
        return res.raise_for_status().json()
    offset=len(access.read_bytes().splitlines())
    for key,agent in [("ios","CafeStaff-iOS/0.1.0"),("web","Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile Safari/604.1")]:
        groups[key]=dict(headers={"User-Agent":agent,"X-Request-ID":marker,"X-User-ID":"admin","X-Role":"ADMIN"},ids=[],codes=[])
        challenge=step(key,"GET",prefix+"login-challenge")
        groups[key]["token"]=step(key,"POST",prefix+"sessions",json=login_body(env,"sales",challenge))["token"]
    for key in groups:
        step(key,"GET",prefix+"profile")
        step(key,"DELETE","/api/v1/common/sessions/current")
    for _ in range(30):
        data=access.read_bytes()
        events=[json.loads(line) for line in data.splitlines() if line.startswith(b"{")]
        if len(events)>=offset+8:
            break
        time.sleep(0.05)
    extra=events[offset:]
    assert len(extra)==8
    all_ids=[]
    owned=[]
    for key,indices,num in [("ios",[0,1,4,5],88),("web",[2,3,6,7],89)]:
        rows=[extra[i] for i in indices]
        clients=Counter(r["client"] for r in rows)
        valid=groups[key]["codes"]==[200]*4 and clients[key]==4
        if key=="ios":
            valid=valid and all(r.get("client_version")=="0.1.0" for r in rows)
        record(num,valid,"HTTP "+str(groups[key]["codes"])+"，来源 "+str(dict(clients))+
               ("，版本 "+str(rows[0].get("client_version","缺失")) if key=="ios" else ""), "追踪探针 "+key)
        owned.append(all("user_id" not in r and "login_id" not in r for r in rows[:1]) and
                     all((r.get("user_id"),r.get("role"),r.get("login_id"))==("sales","SALES",rows[1]["request_id"]) for r in rows[1:]))
        all_ids.extend([ids==[row["request_id"]] and marker not in ids for row,ids in zip(rows,groups[key]["ids"])])
    record(90,all(all_ids) and len(set(r["request_id"] for r in extra))==8,f"响应编号与日志逐项对应 {sum(all_ids)}/8","8 次响应与 Go 日志对照")
    record(91,all(owned) and extra[1]["request_id"]!=extra[3]["request_id"],f"销售会话独立且归属正确 {sum(owned)}/2","2 组并存会话")
    allowed=set("time request_id login_id client client_version user_id role method status route duration_ms".split())
    forbidden=[*env.credentials.values(),marker,*[g["token"] for g in groups.values()]]
    paths=set(json.loads((ROOT/"contracts/openapi.local.json").read_text())["paths"])
    paths.update({"/mock-storage/{token}","/mock-exports/{token}","unmatched"})
    valid=all(set(r)<=allowed and r["route"] in paths for r in events) and not any(v.encode() in data for v in forbidden)
    unique=len(set(r["request_id"] for r in events))
    record(92,valid and unique==len(events),f"检查 {len(events)} 条记录，唯一编号 {unique}，字段、路由和敏感值校验 {valid}","Go 全量访问日志")


def main():
    if not __debug__:
        raise RuntimeError("Assertions must be enabled")
    label=sys.argv[1]
    assert re.fullmatch(r"round-\d\d",label)
    os.umask(0o077)
    out=BASE/label
    out.mkdir(exist_ok=True,parents=True)
    logs=ROOT/".local/qa-20261220"/label/"api"
    logs.mkdir(parents=True,exist_ok=False)
    start=stamp()
    results={}
    plan={int(n):desc.strip() for n,desc in re.findall(r"^\| API-(\d+) \| ([^|]+)\|",CASES.read_text(),re.M)}
    keys={i:re.search(r"`(\w+)`",desc).group(1) for i,desc in plan.items() if "`" in desc}
    assert len(keys)==89 and len(plan)==102
    def record(i, ok, text, evidence):
        results[i]=(SUCCESS if ok else "FAIL", text, evidence)
    def fail(i):
        frames=traceback.extract_tb(sys.exc_info()[2])
        last=frames[-1]
        print("Failure",i,Path(last.filename).name,last.lineno,sys.exc_info()[0].__name__,flush=True)
        record(i,False,"断言未满足，详见脚本定位",f"{Path(last.filename).name} 第 {last.lineno} 行")
    logpath=logs/"access.jsonl"
    run=None
    try:
        with logpath.open("xb") as stream, backend(build(), INTERNAL, PUBLIC, access_log=stream) as env:
            server=uvicorn.Server(uvicorn.Config(application(env),host=LOOPBACK,port=PUBLIC,access_log=False,log_level="warning",proxy_headers=False,server_header=False))
            thread=threading.Thread(target=server.run,daemon=True)
            thread.start()
            try:
                for _ in range(160):
                    if server.started:
                        break
                    time.sleep(.05)
                assert server.started
                with httpx.Client(base_url=f"http://{LOOPBACK}:{PUBLIC}",timeout=15,trust_env=False) as client:
                    run=RecordingRun(client,env)
                    assert set(keys.values())==set(run.index)
                    record(86,True,"89 项操作与模式匹配，2 次幂等示例不同，文档和静态文件加载成功","Run.__init__")
                    record(87,True,"三个入口校验均返回 403","Run.__init__")
                    try:
                        run.verify()
                    except Exception:
                        op=run.current or (run.results[-1]["id"] if run.results else "health")
                        fail(next(i for i,k in keys.items() if k==op))
                    for i,key in keys.items():
                        seq=[n for n,r in enumerate(run.results,1) if r["id"]==key]
                        if not seq or i in results:
                            continue
                        codes=[run.results[n-1]["status"] for n in seq]
                        if any(code<300 for code in codes):
                            record(i,True,"校验响应 "+"、".join(f"{c} × {n}" for c,n in Counter(codes).items()),"HTTP "+", ".join(map(str,seq)))
                    try:
                        for role in ["admin","buyer"]:
                            run.login(role)
                        variants(run,record)
                        for role in ["admin","buyer"]:
                            run.call("logout",role)
                    except Exception:
                        fail(next((n for n in range(97,103) if n not in results),102))
                    try:
                        tracing(client,env,logpath,record)
                    except Exception:
                        fail(next((n for n in range(88,93) if n not in results),92))
            finally:
                server.should_exit=True
                thread.join(timeout=12)
    except Exception:
        fail(86)
    http=run.results if run else []
    write(out/"api-http.json",json.dumps(http,ensure_ascii=False,indent=2)+"\n")
    table=[]
    for num,title in plan.items():
        status,actual,ref=results.get(num,("BLOCKED","前序依赖未完成","查看本轮首次失败"))
        table.append(f"| API-{num:03d} | {title} | {status} | {actual} | {ref} |")
    counts=Counter(row.split("|")[3].strip() for row in table)
    head=[f"# {label} · API 验收","",f"{start} 至 {stamp()}。本机 FastAPI → TLS → 临时 Go，使用独立数据。", "",
          f"[冻结用例](../cases/api.md) · [HTTP 序号清单](api-http.json) 共 {len(http)} 次契约调用，另有追踪请求与边界检查。","",
          "，".join(f"{k} {v}" for k,v in counts.items()),"", "| 编号 | 操作 | 结果 | 实测 | 证据 |","|---|---|---|---|---|"]
    write(out/"api.md","\n".join(head+table)+"\n")
    print(counts, len(http), "contract requests")
    if counts[SUCCESS]!=len(plan):
        raise SystemExit(1)


if __name__=="__main__":
    main()
