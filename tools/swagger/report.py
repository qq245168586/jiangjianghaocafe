"""Render the successful isolated remote run without request payloads or secrets."""

import json
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ROLE = {
    "admin": "老板",
    "sales": "销售",
    "orders": "订单管理员",
    "buyer": "企业采购人",
    "guest": "未绑定采购人",
    "open": "公开",
    "wechat": "模拟微信支付",
    "monitor": "探针",
    "new": "新增员工",
}


def build(result, spec, version):
    checks = result["checks"]
    stamp = datetime.fromisoformat(result["verifiedAt"]).astimezone(timezone(timedelta(hours=8)))
    routes = {
        op["operationId"]: (path, method.upper(), op)
        for path, group in spec["paths"].items()
        for method, op in group.items()
    }
    assert result["revision"] == version and len(version) == 40
    assert result["operations"] == sorted(routes)
    assert Counter(str(x["status"]) for x in checks) == result["statusCounts"]
    good = [x for x in checks if 200 <= x["status"] < 300]
    assert {x["id"] for x in good} == set(routes)
    groups = defaultdict(list)
    details = []
    for i, row in enumerate(checks, 1):
        path, method, op = routes[row["id"]]
        code = row["status"]
        assert str(code) in op["responses"]
        role = ROLE[row["role"]]
        label = "符合预期" if code < 300 else "按预期拦截"
        details.append(
            f"<tr><td>{i:03d}</td><td>{escape(op['summary'])}</td><td><code>{row['id']}</code></td>"
            f"<td>{role}</td><td>{code} · {label}</td><td>{row['ms']:.2f} ms</td></tr>"
        )
    for name, (path, method, op) in routes.items():
        codes = Counter(x["status"] for x in checks if x["id"] == name)
        counts = "　".join(f"{k} × {n}" for k, n in sorted(codes.items()))
        groups[op["tags"][0]].append(
            f"<tr><td>{escape(op['summary'])}</td><td><code><b>{method}</b> {escape(path)}</code></td>"
            f"<td><code>{escape(name)}</code></td><td>{counts}</td></tr>"
        )

    def table(header, rows):
        cols = "".join(f"<th>{h}</th>" for h in header)
        return f'<div class="wrap"><table><thead><tr>{cols}</tr></thead><tbody>{"".join(rows)}</tbody></table></div>'

    sections = "".join(
        f"<details open><summary>{escape(group)} <small>{len(rows)} 个接口</small></summary>"
        + table(["功能", "请求路径", "操作 ID", "响应码 × 次数"], rows)
        + "</details>"
        for group, rows in groups.items()
    )
    stats = [
        (f"{len(routes)} / {len(routes)}", "接口通过"),
        (len(checks), "契约请求"),
        (len(good), "成功响应"),
        (len(checks) - len(good), "按预期拦截"),
    ]
    cards = "".join(f"<div><strong>{n}</strong>{title}</div>" for n, title in stats)
    return f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>姜姜好咖啡 · 远端接口验收</title>
<style>
*{{box-sizing:border-box}}body{{background:#faf7f0;color:#39251f;font:15px/1.6 system-ui,sans-serif;margin:0 auto;padding:32px 4%;max-width:1320px}}
header{{background:#39251f;color:#fff9ed;padding:30px;border-radius:18px}}svg{{width:42px;vertical-align:middle;margin-right:12px;fill:#f4aa4e}}h1{{font-size:26px;margin:16px 0 8px}}header span{{color:#f4c89e}}small{{font-weight:normal;color:#76594a;margin-left:12px}}
article{{display:grid;grid-template-columns:repeat(4,1fr);gap:15px;margin:22px 0}}article div,details{{background:#fff;padding:18px;border:1px solid #eee6db;border-radius:13px}}strong{{display:block;font-size:28px;color:#226247}}
p{{max-width:84ch}}details{{margin:16px 0;break-inside:auto}}summary{{cursor:pointer;font-weight:bold;font-size:18px}}.wrap{{overflow:auto}}
table{{border-collapse:collapse;width:100%;margin-top:14px}}td,th{{border-bottom:1px solid #eee6db;text-align:left;padding:10px 7px;white-space:nowrap;font-size:14px}}
th{{background:#faf7f0;color:#74584b}}tr:hover{{background:#fffaf0}}code{{font-family:ui-monospace,monospace;font-size:13px}}b{{color:#a54a21}}
@media(max-width:720px){{article{{grid-template-columns:1fr 1fr}}body{{padding:16px}}h1{{font-size:22px}}}}
</style>
<header>{(ROOT / "brand/mark.svg").read_text()} 姜姜好咖啡　<span>深圳测试机 · MOCK</span>
<h1>远端接口验收通过</h1>{stamp:%Y-%m-%d %H:%M:%S} 北京时间　·　Git {escape(version[:12])}</header>
<article>{cards}</article>
<p>使用同一版 Linux 程序，在测试机上启动独立数据集。每个接口至少有一次成功响应，并按 OpenAPI 校验输入、输出和预期状态码。下方可展开每次请求的结果。</p>
<p>采购人下单后，归属销售和老板会收到站内消息。未付款订单不能发货，通过签名校验的模拟支付通知会将其转为待发货。身份、短信、证照识别、支付与退款均使用模拟数据，未产生真实交易。</p>
{sections}
<details><summary>逐次请求记录 <small>共 {len(checks)} 次</small></summary>
{table(["序号", "功能", "操作 ID", "身份", "结果", "用时"], details)}</details>
</html>"""


if __name__ == "__main__":
    spec = json.loads((ROOT / "contracts/openapi.local.json").read_text())
    report = build(
        json.loads(Path(sys.argv[1]).read_text()), spec, (ROOT / "REVISION").read_text().strip()
    )
    Path(sys.argv[2]).write_text(report)
