# 服务端边界补测用例

这三项作为独立补测，单列统计，不调整三端已冻结的用例编号或数量。每个子场景均重新打开隔离的 Go 演示实例，支付与退款使用测试事件，不访问真实支付渠道。

| ID | 前置条件 | 操作 | 预期 | 证据定位 |
| --- | --- | --- | --- | --- |
| BND-001 | 老板已创建带品类与首个规格的商品，发布后版本为 2 | 保留 `categoryId`，修改名称并省略版本（解码值为 0），再读取详情 | 服务端拒绝缺失版本的更新，名称、版本和规格均不变 | `TestBoundaryMissingBeanVersion` |
| BND-002 | 有限规格初始 10 件，客户购买 3 件且已支付，待发货，可售 7 件 | 分别通过调库及规格编辑将可售数调到 1,000,000，再申请整单退款并连续两次提交同一已核验退款事件 | 两个写库存入口均应拒绝占用已付款待发货订单的回补空间。两次通知都成功，售后为 REFUNDED，订单为 CLOSED，库存只回补一次至 10 件，流水只新增一条 | `TestBoundaryFiniteRefundAtCapacity` 的 `adjustment` 和 `spec` |
| BND-003 | 老板拥有商品编辑权限 | 分别新建无限库存规格、将现有 10 件的有限规格改为无限，两次均传入预警值 5。读取老板商品列表 | 写入响应及重读均为无限库存，可售数为 0，预警值归零 | `TestBoundaryUnlimitedThreshold` 的 `create` 和 `switch` |

测试代码位于 `server/internal/commerce/catalog_boundaries_test.go`，在 `server` 目录运行 `go test -count=1 -v ./internal/commerce -run '^TestBoundary'` 即可复测。
