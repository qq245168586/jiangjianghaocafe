# 独立全面复查

[检查计划](../cases/integration.md) · [逐项结果及测试名称](review-evidence.json)

| 用例 | 结果 | 核对内容 | 执行依据 |
| --- | --- | --- | --- |
| REV-001 | PASS | 模块校验、vet 与 race 测试，共 148 个通过记录（含子用例） | tools/run-go.cjs |
| REV-002 | PASS | SDK 44/44 项，HTTP 异常矩阵 1085/1085 项 | check-contract.cjs、http-matrix.cjs |
| REV-003 | PASS | 管理网页构建完成，35 个组件、61 个契约场景、35 条状态与商品测试、31 个浏览器场景、3 个合约变异检查 | apps/web · build、test:mutation、test:ui |
| REV-004 | PASS | 重读本轮 12 份 JVM 结果，67 条测试，含品类、规格与库存 | 独立 Go 实例与 :composeApp:jvmTest |
| REV-005 | PASS | 模拟下单、注入通知、点击跳到相同订单并回到消息页，服务端验证已读。仅使用模拟器。 | test-ios-alerts.cjs |
| REV-006 | PASS | 源码规范、交互契约、差异空白、用例及历史报告摘要校验，另跑工具和小程序回归 | check-standards、freeze、git diff --check、ledger |

额外检查覆盖 53 个工具测试、6 个小程序测试，以及小程序契约与 7 个原生页面的本机联调。未向微信提交版本。
