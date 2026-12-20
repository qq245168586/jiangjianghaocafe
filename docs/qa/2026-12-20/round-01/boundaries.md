# 第一轮服务端边界补测

独立执行 [3 项补充用例](../boundaries.md)，覆盖 5 个场景。0 项通过，3 项失败，0 项阻塞。结果不并入已冻结的三端用例统计。测试仅使用本机演示实例，无真实资金流转。

| ID | 结果 | 实际行为及偏差 | 证据 |
| --- | --- | --- | --- |
| BND-001 | FAIL | 带品类的商品未传版本仍可提交，名称从 Dripper 变为 changed，版本由 2 升为 3。旧编辑内容可能覆盖他人更新。 | `TestBoundaryMissingBeanVersion`，日志 1–4 行 |
| BND-002 | FAIL | 调库和规格编辑都允许将待发货商品的可售数从 7 改为 1,000,000。两条路径下，首次退款通知和重放均返回 INVALID_STATUS。订单仍为 TO_SHIP，售后仍为 REFUNDING，可售数始终为 1,000,000，回补流水为 0 条。 | `TestBoundaryFiniteRefundAtCapacity`，日志 5–18 行 |
| BND-003 | FAIL | 新建无限规格、有限转无限两条路径的写入响应及老板列表重读均为 unlimited=true、available=0、threshold=5。预警值未清零。 | `TestBoundaryUnlimitedThreshold`，日志 19–28 行 |

运行 `go test -v -count=1 ./internal/commerce -run '^TestBoundary'`，退出码 1。原始日志保留于本地 `.local/qa-20261220/round-01/boundaries/go.log`。本轮只新增回归测试，未改业务实现。
