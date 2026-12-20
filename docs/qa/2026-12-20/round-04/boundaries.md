# 第四轮服务端边界复查

对照[原用例](../boundaries.md)复查 3 项边界行为，共 5 个场景。3 项通过，0 项失败，0 项阻塞。结果与[第三轮](../round-03/boundaries.md)一致。每个场景重新创建独立的 Go 内存实例和模拟数据，未连接线上数据库或支付渠道。

| ID | 结果 | 实际行为 | 证据 |
| --- | --- | --- | --- |
| BND-001 | PASS | 新模式商品更新时不传版本，服务端返回 INVALID_INPUT。名称保持 Dripper，版本保持 2，商品详情和规格均未改变。 | `TestBoundaryMissingBeanVersion`，go.log 第 1–3 行 |
| BND-002 | PASS | 调库和规格编辑都拒绝把待发货商品的可售数调到 1,000,000，返回 INVALID_INPUT。首次退款通知及重放均成功，订单 CLOSED，售后 REFUNDED。可售数 7 → 10 → 10，回补 3 件，新增 1 条流水。 | `TestBoundaryFiniteRefundAtCapacity`，go.log 第 4–11 行 |
| BND-003 | PASS | 新建无限库存、有限转无限两条路径，写入响应及老板列表重读均为 unlimited=true、available=0、threshold=0。 | `TestBoundaryUnlimitedThreshold`，go.log 第 12–19 行 |

另有 4 项兼容性复查全部通过，独立于上述统计。旧版普通商品仍可编辑，具名规格商品仍需版本。旧无限库存的预警值归零。退货验收不会占用待发货商品的回补空间。旧库超量时退款能完成，超限部分计入[待盘点流水](../fixes.md)。

在 `server` 目录执行以下两条命令，未复用测试结果缓存，退出码均为 0。原始日志分别为本机 `.local/qa-20261220/round-04/boundaries/go.log` 和同目录下的 `compat.log`。

```sh
go test -v -count=1 ./internal/commerce -run '^TestBoundary'
go test -v -count=1 ./internal/commerce -run '^Test(ProductVersionCompatibility|UnlimitedLegacyThresholdRead|InspectionProtectsPendingRefundCapacity|RefundAtLegacyOverCapacity)$'
```
