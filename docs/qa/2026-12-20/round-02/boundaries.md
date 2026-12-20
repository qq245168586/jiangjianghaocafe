# 第二轮服务端边界补测

逐项重跑 [原边界用例](../boundaries.md)，每个场景重新创建本机 Go 演示实例，未复用第一轮数据或测试缓存。3 项通过，0 项失败，0 项阻塞。5 个场景均符合预期。[第一轮](../round-01/boundaries.md) 的 3 项偏差均已修复。

| ID | 结果 | 实际行为 | 证据 |
| --- | --- | --- | --- |
| BND-001 | PASS | 带品类的商品缺失版本返回 INVALID_INPUT。名称仍为 Dripper，版本仍为 2，完整商品详情与写入前一致。 | `TestBoundaryMissingBeanVersion`，go.log 1–3 行 |
| BND-002 | PASS | 调库、规格编辑两条路径均返回 INVALID_INPUT，未抢占待发货订单的回补空间。两次退款通知均成功，订单 CLOSED，售后 REFUNDED。可售数 7 → 10 → 10，仅新增 1 条回补流水。 | `TestBoundaryFiniteRefundAtCapacity`，go.log 4–11 行 |
| BND-003 | PASS | 新建、切换到无限库存两条路径，写入响应和老板列表重读均为 unlimited=true、available=0、threshold=0。 | `TestBoundaryUnlimitedThreshold`，go.log 12–19 行 |

另行复测旧版商品编辑兼容性、旧无限库存预警、退货验收与待发货回补空间冲突、存量超容量退款四个场景，均通过。这些兼容性检查不计入上述三项统计。旧库超量回补后的待盘点处理见[修复记录](../fixes.md)。

原始日志保留于本机 `.local/qa-20261220/round-02/boundaries/`。两条命令分别生成 `go.log`、`compat.log`，退出码均为 0。

```sh
go test -v -count=1 ./internal/commerce -run '^TestBoundary'
go test -v -count=1 ./internal/commerce -run '^Test(ProductVersionCompatibility|UnlimitedLegacyThresholdRead|InspectionProtectsPendingRefundCapacity|RefundAtLegacyOverCapacity)$'
```
