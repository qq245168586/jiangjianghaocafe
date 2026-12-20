# iOS 第四轮回归验收

[冻结用例](../cases/ios.md)共 38 项，**38 通过，0 失败，0 阻塞**。这 38 项未发现与预期不符的行为。另见[独立补测](extras.md)中的 EXT-002。对重新编译的 Test 产物检查，4 个库存流水原因码及对应中文词条均已编入，见本轮 strings.json。此项核对资源，未在远端触发真实退款或改库存。

- 2026-12-20 00:48:22 至 00:50:25（北京时间），Xcode 26.4，iPhone 17 模拟器 iOS 26.4，CafeStaffHost-Test 0.1.0 (1)，https://cafe-test.infintraining.work。
- Test 共享代码链接产物 SHA-256 为 `0492b656e557a6f7e1cbf3bde3f0d9363a106eb6b1b04720304124cebdf06fd5`。3 项配置检查和包内测试口令扫描通过。
- `testAllStaffRoles` 通过，用时 115.701 秒。核对 22 张截图和[服务端记录](trace.json)，[联调报告](integration.md)列出会话及来源核验结果。远端只读业务数据，退出后恢复 Test 登录页。
- IOS-034 至 IOS-038 使用本机 KMP/JVM 与隔离的 Go 服务验证写入和边界，KMP 全套 67 项通过，未跳过。模拟器未实发货、未测试真机 APNs 投递。
- 原始证据私存于 `.local/qa-20261220/round-04/ios/`。表中截图名对应同名 PNG，索引见 `screens-index.tsv`。XCTest 记录见 `report.xcresult` 和 `ui.log`，KMP 用例见 `kmp/TEST-cafe.CatalogOptionsTest.xml`。

| ID | 结果 | 实测 | 证据 |
| --- | --- | --- | --- |
| IOS-001 | PASS | Test 运行和测试、Release 归档，源站及链接代码均为目标 HTTPS，无明文例外或测试口令 | config.log、build-info、build-sha256 |
| IOS-002 | PASS | 首屏为姜姜好咖啡与空白员工账号、登录密码、登录按钮，无快捷入口、测试文案和业务数据 | sign-in |
| IOS-003 | PASS | 三名角色的空表单、仅账号两种状态均未启用登录 | ui.log、staff-submit |
| IOS-004 | PASS | 进入团队经营，可见金额和退出，无发货专岗工作台 | admin-overview |
| IOS-005 | PASS | 全部销售及两名销售可选，有员工管理。近 30 天 ¥19,724，18 单、7 家次、114.5 kg | admin-overview |
| IOS-006 | PASS | 六次订单与概览往返后金额均可定位，全程未中断 | ui.log、overview-sales |
| IOS-007 | PASS | 团队订单有销售范围、搜索、状态及订单卡，未见开单、确认收款或打印客户联 | admin-Orders |
| IOS-008 | PASS | 可绑定客户、选择销售，客户显示归属及脱敏联系人，未见审核步骤 | admin-Customers |
| IOS-009 | PASS | 商品管理有搜索及新增入口，首项黄波旁含图片、1 kg、中深烘焙、¥128 和在售标识 | admin-Catalog |
| IOS-010 | PASS | 未读 22，显示仅看未读、应用运行时提醒和 ¥196 新订单，未自动跳转 | admin-Messages、staff-notifications |
| IOS-011 | PASS | 退出后恢复空登录表单，无经营金额及发货工作台 | admin-exit、ui.log |
| IOS-012 | PASS | 我的业务显示个人近 30 天 ¥11,284、11 单、4 家、62.5 kg，无跨销售选择、员工管理或专岗工作台 | sales-overview |
| IOS-013 | PASS | 我的订单首屏均为当前销售，无跨销售选择、开单、确认收款或打印入口 | sales-Orders |
| IOS-014 | PASS | 有绑定和搜索，四家客户均归当前销售，无其他销售切换入口 | sales-Customers |
| IOS-015 | PASS | 在售商品有包装图、名称、规格与价格，无新增入口 | sales-Catalog |
| IOS-016 | PASS | 未读 15，显示仅看未读、应用运行时提醒、客户及订单金额 | sales-Messages、staff-notifications |
| IOS-017 | PASS | 退出后登录表单重现，经营及发货区均不可见 | sales-exit、ui.log |
| IOS-018 | PASS | 直接进入发货工作台，无经营金额和五项业务导航 | orders-desk、dispatch-desk |
| IOS-019 | PASS | 默认选中待发货，6 单待发、51 件待配。首笔为已收款且待发货，显示客户及 12 件海港拼配 | orders-desk |
| IOS-020 | PASS | 首笔订单号及客户与列表一致，12 件商品应付、实收均 ¥1,776，到账 12-19 13:58，无人工收款入口 | orders-desk、orders-paid |
| IOS-021 | PASS | 物流公司、运单号均为空，登记发货置灰，无打印按钮 | orders-paid |
| IOS-022 | PASS | 返回后全部筛选选中，显示已关闭与待发货订单，可点首条 | orders-orders、dispatch-all |
| IOS-023 | PASS | 首笔订单号与列表相同，¥196、已关闭，详情无发货入口。已收款且待发货的对照单有登记入口 | orders-orders、orders-detail、orders-paid |
| IOS-024 | PASS | 返回后退出，空登录页无发货及经营数据 | orders-exit、ui.log |
| IOS-025 | PASS | iOS 版本与构建一致，三角色登录、读取及退出成功，61 次请求均为 200 | trace.json → ios、build-info |
| IOS-026 | PASS | 请求编号唯一，三个登录独立，角色、账号、登录和退出归属一致 | trace.json → unique、ios.attributed、roles |
| IOS-027 | PASS | 订单岗 8 次请求，只读订单、明细及付款，老板 21 次、销售 9 次，均读取订单、客户、目录和消息 | trace.json → ios.roles.*.paths |
| IOS-028 | PASS | 20 次图片请求成功，除登录和退出无写入，未上报推送令牌 | trace.json → ios.images、only_reads、admin-Catalog、sales-Catalog |
| IOS-029 | PASS | 品类管理显示咖啡豆及产地、烘焙度、风味，有编辑及新增入口 | admin-categories |
| IOS-030 | PASS | 名称、描述、常用属性、标签可填，取消并完成后回到商品页，未写入 | admin-category-form、ui.log、trace.json |
| IOS-031 | PASS | 可填名称、品类、首规格、售价、选填库存，无预警线和必填图片限制 | admin-product-form |
| IOS-032 | PASS | 保存空草稿提示「请填写商品名称并选择品类」，表单仍在，取消后返回，无商品写入 | admin-product-required、ui.log、trace.json |
| IOS-033 | PASS | 销售可筛选全部品类或咖啡豆，未见管理或新增按钮 | sales-Catalog、ui.log |
| IOS-034 | PASS | 缺规格拦截，补齐后编码自动生成，描述、属性、标签保留。库存 0 显示预警栏，清空后隐藏且不传数量 | KMP · categoryAndProductEditorCaptureOptionalFields |
| IOS-035 | PASS | 销售创建被拒，空品类可改名和删除，已用品类不可删。首规格随商品创建，第二规格库存从 0 改为无限 | KMP · categoriesAndNamedSpecificationsOnGo |
| IOS-036 | PASS | 有限和无限规格均可见，仅有限规格显示数量 0 和调整入口，无限规格未请求流水 | KMP · mixedSkuDetailsHideUnlimitedAndBlockLedger |
| IOS-037 | PASS | 区分空值、0，拒绝负数、小数及超限库存，旧规格改价保留库存，更新时携带原值 | KMP · optionalStockZeroAndVersionedStockAreDistinct、productDraftRequiresCategoryAndFirstSpecWithUniqueAttributes |
| IOS-038 | PASS | 重复标签、缺品类、缺规格、描述超限均拦截，各检索项命中，订单优先显示自定义规格，旧细类及属性保留 | KMP · productDraftRequiresCategoryAndFirstSpecWithUniqueAttributes |
