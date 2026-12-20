# 第三轮服务端边界复查

按[原边界用例](../boundaries.md)逐项重新执行，每个场景使用全新的内存实例和模拟业务数据，禁用 Go 测试结果缓存，全程未接入线上数据库或支付渠道。原用例 3 项通过，0 项失败，0 项阻塞。5 个场景与[第二轮](../round-02/boundaries.md)结果一致。

| ID | 结果 | 实际行为 | 证据 |
| --- | --- | --- | --- |
| BND-001 | PASS | 省略商品版本后收到 INVALID_INPUT。名称保持 Dripper，版本保持 2，详情、规格均未发生变化。 | `TestBoundaryMissingBeanVersion`，go.log 第 1–3 行 |
| BND-002 | PASS | 调库与规格编辑都拒绝将可售 7 件改成 1,000,000 件，返回 INVALID_INPUT。首次退款和重放均成功，订单 CLOSED，售后 REFUNDED。库存 7 → 10 → 10，仅有一条新流水，回补 3 件。 | `TestBoundaryFiniteRefundAtCapacity`，go.log 第 4–11 行 |
| BND-003 | PASS | 初始无限库存和有限转无限两种场景下，写入结果与重新读取结果一致。unlimited=true、available=0、threshold=0。 | `TestBoundaryUnlimitedThreshold`，go.log 第 12–19 行 |

兼容性另行复查了旧格式编辑与版本保护、旧数据无限库存预警、退货验收与预留空间、超量存量数据退款。4 项全部通过，独立于上述 3 项统计。旧库存超限后需要人工盘点的处理方式见[修复记录](../fixes.md)。

在 `server` 目录运行下列命令，退出码均为 0。原始日志分别保存于本机 `.local/qa-20261220/round-03/boundaries/go.log` 和同目录下的 `compat.log`。

```sh
go test -v -count=1 ./internal/commerce -run '^TestBoundary'
go test -v -count=1 ./internal/commerce -run '^Test(ProductVersionCompatibility|UnlimitedLegacyThresholdRead|InspectionProtectsPendingRefundCapacity|RefundAtLegacyOverCapacity)$'
```
