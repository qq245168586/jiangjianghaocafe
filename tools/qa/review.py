"""Summarise fresh suite results. Publish test names and return codes, never raw sessions."""
import json
from pathlib import Path
import re
import sys
from xml.etree import ElementTree

root = Path(__file__).resolve().parents[2]
label = sys.argv[1]
assert re.fullmatch(r'round-\d\d', label)
local = root / '.local/qa-20261220' / label
src = local / 'review'
dest = root / 'docs/qa/2026-12-20' / label
rows = []
evidence = {}
def passed(*checks):
    return all((src/(name+'.status')).read_text().strip() == '0' for name in checks)
def log(name):
    return (src/(name+'.log')).read_text(errors='replace')
def add(number, result, detail, checks):
    rows.append(f'| REV-{number:03d} | {"PASS" if result else "FAIL"} | {detail} | {checks} |')
def load(name):
    p = src / (name+'-results.json')
    return json.loads(p.read_text()) if p.exists() else []
def tests(name):
    return {k:int(v) for k,v in re.findall(r'(?:ℹ|#) (pass|fail|skipped|tests|cancelled) (\d+)',log(name))}
def good(data):
    return data.get('pass',0)>0 and data.get('pass')==data.get('tests') and all(data.get(k)==0 for k in ('fail','skipped','cancelled'))

go = load('go')
evidence['go'] = go
add(1, passed('go') and 'TestTLSConcurrentNotification' in go, f'模块校验、vet 与 race 测试，共 {len(go)} 个通过记录（含子用例）', 'tools/run-go.cjs')
sdk, matrix = load('sdk'), load('http')
evidence['sdk'] = sdk
evidence['http'] = [{k:r[k] for k in ('id','pass','status','expected')} for r in matrix]
registered = json.loads((root/'tools/spec/sdk.json').read_text())
ok = sorted(registered)==sdk and matrix and all(r['pass'] and r['status']==r['expected'] for r in matrix)
add(2, passed('sdk','matrix') and ok, f'SDK {len(sdk)}/{len(registered)} 项，HTTP 异常矩阵 {sum(r["pass"] for r in matrix)}/{len(matrix)} 项', 'check-contract.cjs、http-matrix.cjs')
web = log('web-ui')
evidence['web'] = re.findall(r'^PASS (WEB-\w+) ',web,re.M)
store = tests('web-ui')
evidence['store'] = store
contract = re.search(r'PASS Web contracts (\d+) components (\d+) cases',web)
browser = re.search(r'PASS Web Chrome (\d+) cases',web)
mutations = log('mutation').count('PASS Web rejected simulated')
ok = contract and browser and good(store) and mutations==3 and int(browser[1])==len(evidence['web'])
add(3, passed('build','mutation','web-ui') and ok,
    f'管理网页构建完成，{contract[1]} 个组件、{contract[2]} 个契约场景、{store["pass"]} 条状态与商品测试、{browser[1]} 个浏览器场景、{mutations} 个合约变异检查' if ok else '请查看构建及 UI 检查日志',
    'apps/web · build、test:mutation、test:ui')
suites = [ElementTree.parse(f).getroot() for f in sorted((local/'ios/kmp').glob('TEST-*.xml'))]
names = [case.attrib['classname']+'.'+case.attrib['name'] for suite in suites for case in suite.findall('testcase')]
evidence['jvm'] = names
ok = names and sum(int(s.attrib['tests']) for s in suites)==len(names) and all(int(s.attrib[k])==0 for s in suites for k in ('failures','errors','skipped'))
add(4,ok,f'重读本轮 {len(suites)} 份 JVM 结果，{len(names)} 条测试，含品类、规格与库存', '独立 Go 实例与 :composeApp:jvmTest')
push = passed('alerts') and 'SIMULATOR_ORDER_NOTIFICATION_VERIFIED' in log('alerts')
add(5,push,'模拟下单、注入通知、点击跳到相同订单并回到消息页，服务端验证已读。仅使用模拟器。' if push else '通知或回写验证未完成','test-ios-alerts.cjs')
extra = {k:tests(k) for k in ('tools','mini')}
evidence['extras'] = extra
ok = all(good(v) for v in extra.values()) and '67 passed, 0 failed' in log('mini') and 'PASS 7 native WXML trees' in log('mini')
add(6,passed('standards','freeze','diff','ledger','tools','mini','format') and ok,'源码规范、交互契约、差异空白、用例及历史报告摘要校验，另跑工具和小程序回归','check-standards、freeze、git diff --check、ledger')
with (dest/'review-evidence.json').open('x') as f:
    json.dump(evidence,f,indent=2,ensure_ascii=False)
    f.write('\n')
with (dest/'review.md').open('x') as f:
    print('# 独立全面复查\n\n[检查计划](../cases/integration.md) · [逐项结果及测试名称](review-evidence.json)\n',file=f)
    print('| 用例 | 结果 | 核对内容 | 执行依据 |\n| --- | --- | --- | --- |',file=f)
    print(*rows,sep='\n',file=f)
    print(f'\n额外检查覆盖 {extra["tools"].get("pass",0)} 个工具测试、{extra["mini"].get("pass",0)} 个小程序测试，以及小程序契约与 7 个原生页面的本机联调。未向微信提交版本。',file=f)
print(*rows,sep='\n')
sys.exit(int(any('| FAIL |' in line for line in rows)))
