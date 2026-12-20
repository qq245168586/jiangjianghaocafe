# 小程序下单后的 iOS 验证 · round-01

**PASS 7　FAIL 0　BLOCKED 0**。2026-12-20 04:53:00 至 04:55:24 UTC，iPhone 17 模拟器，Debug 连接同一台本机 Go 服务。验证订单 `632be6fde7a1277eae7a251dfb004a3e`。XCUITest `testMiniOrderVisibility` 耗时 123.913 秒，另有 11 项运行器测试通过。

[用例](../ios-cases.md)的 SHA-256 为 `5d51293a5817f90b8d5e6ddca03e1baa299ac46d3585e28a3a35d3d64c79612f`。构建产物 SHA-256 为 `b75e0f805e98c1e1e46af37c49e2f01d1720b565d27a1ade713d6176da7c8b0b`。对照[小程序结果](mini.md)、[网页结果](web.md)和[数据库复核](database.md)检查同一订单。仅测试未付款场景和站内消息，不触发付款、发货或系统推送。

| ID | 结果 | 实测 | 证据 |
| --- | --- | --- | --- |
| FLOW-IOS-01 | PASS | Debug 目标和链接产物均通过本机服务源站核验。独立临时账号登录后可见团队经营、员工管理及新订单。 | build.sha256、runner-tests.log、admin-overview |
| FLOW-IOS-02 | PASS | 团队订单首项命中完整单号。点击后客户和销售归属正确，埃塞俄比亚 · 花魁 1 kg × 2 件，应付 ¥336.00，未付款，无发货入口。 | admin-list、admin-detail |
| FLOW-IOS-03 | PASS | 老板消息首项为同客户、同单号、同金额的小程序新单，标记未读。仅查看列表，退出回到空白登录页。 | admin-message、admin-exit |
| FLOW-IOS-04 | PASS | 绑定销售进入我的业务和我的订单，首项命中同一单号。详情客户、销售、花魁 1 kg × 2 件、¥336.00 与老板端一致，未付款，无发货入口。 | sales-overview、sales-list、sales-detail |
| FLOW-IOS-05 | PASS | 绑定销售收到同客户、同单号和 ¥336.00 的小程序新单，显示未读。未打开消息，退出后登录页为空。 | sales-message、sales-exit |
| FLOW-IOS-06 | PASS | 订单管理员进入发货工作台，无经营或消息入口。默认 6 单待发，首屏无此单。切至全部，首项为目标未付款订单。 | orders-desk、orders-list |
| FLOW-IOS-07 | PASS | 等待付款查询完成后，单号、客户、归属和商品行一致，应付 ¥336.00。显示未付款及到账后自动转待发货提示，无实收金额、物流公司、运单号或登记发货按钮。退出回到登录页。 | orders-detail、orders-exit、ui.log、DB-05 |

本机受限目录 `.local/qa-order/round-01/ios/` 保存了 14 张截图及 `screens-index.tsv`、`report.xcresult`、`ui.log`。执行完毕后已重新安装原 Test 包，核对安装产物和 HTTPS 测试域名，恢复登录页。
