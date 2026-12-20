# 第一轮后的服务端修复验证

本页记录提交第二轮前的针对性复测。[第一轮边界报告](round-01/boundaries.md) 保持原样，第二轮仍需独立执行相同用例。

| ID | 结果 | 修改及实际行为 | 证据 |
| --- | --- | --- | --- |
| BND-001 | PASS | 新品类商品缺失版本返回 INVALID_INPUT，名称仍为 Dripper，版本仍为 2。删去 categoryId 也不能绕过具名规格的版本校验。旧版普通咖啡商品仍能接收原格式，过期版本仍被拒绝。 | `TestBoundaryMissingBeanVersion`、`TestProductVersionCompatibility` |
| BND-002 | PASS | 调库及规格编辑均拒绝占用未付款、已付款待发货的预留空间。两次退款通知均成功，订单 CLOSED，售后 REFUNDED，库存 7 → 10 → 10，新增 1 条回补流水。验收入库越界时可在预留释放后重试。 | `TestBoundaryFiniteRefundAtCapacity`、`TestInspectionProtectsPendingRefundCapacity` |
| BND-003 | PASS | 新建和切换无限库存后，写入响应及列表重读的预警值均为 0。旧数据中无限规格残留的预警值不再对外展示。 | `TestBoundaryUnlimitedThreshold`、`TestUnlimitedLegacyThresholdRead` |

对升级前已经超量调库的旧数据，退款完成后可售量最多为 1,000,000。实测仅余 1 件空间时退回 3 件，库存流水记录回补 +3、转待盘点 −2（`OVERFLOW_PENDING_COUNT`）。超出的 2 件需要人工盘点后再入库。重复回调不重复记账，见 `TestRefundAtLegacyOverCapacity`。

本机测试日志保存在 `.local/qa-20261220/fixes/`。补充兼容性测试初跑时两个订单用了同一模拟支付流水号，修正为独立流水号后再确认红灯。确认阶段 `red-confirmed.log` 的 7 个测试全部失败，改动后 `green.log` 全部通过。运行 `go test -v -count=1 ./internal/commerce ./internal/httpapi`，两个包的 90 个顶层测试均通过，详见 `commerce-http.log`。

另启用 Go 竞态检测器，运行上述 7 项和并发改库存与下单、并发处理发货前退款 2 项，共 9 项通过，详见 `race.log`。

## 转发与网页脚本

- API-088 至 090。FastAPI 调试网关转交 User-Agent，回传 Go 生成的 X-Request-ID。不采信客户端自填的请求编号，身份仍由会话校验。
- WEB-025。先核对缺少必填字段的参数错误 400，再核对无有效证明的权限错误 403，最后以二次验证获得的证明冻结测试用户。保留校验失败时原会话仍有效的断言。
- WEB-036。编辑表单按文本框角色与无障碍名称定位，先检查原值再修改。此次调整未修改员工管理和商品详情的网页业务逻辑。
