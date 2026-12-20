# iOS 管理 App 测试用例 · V1.1

首轮执行前根据新增商品需求修订。品类与商品表单在 iOS 运行，新增、改价、库存模式和余额变更使用本机隔离的 Go 服务及 KMP 测试。

**执行环境**　iPhone 17 模拟器、iOS 26.4、`CafeStaffHost-Test` 方案、Test 配置。对接 HTTPS 测试站 `https://cafe-test.infintraining.work` 的模拟数据。老板、销售、订单管理员使用各自的固定测试账号，测试运行器从受限的本地文件加载凭据。运行时需存在不同销售的客户、待发货订单、在售商品和收件箱消息。

**执行边界**　远端只登录、读取和退出。不新增或修改业务记录，不点开未读消息，不触发付款、打印、实际发货或推送注册。发货门槛检查到控件状态，真实写入及越权由隔离 API 用例覆盖。通知场景检查应用内入口及状态，真机 APNs 投递、真机签名和商店发布不在本表内。模拟器通知点击可单独测试。

**证据约定**　自动指 XCUITest 断言或脚本校验，目检指复核同轮附件的实际画面，日志指服务端按本轮时段筛选的脱敏统计。每轮保留构建信息、结果包和截图索引。未达到前提或无证据记 BLOCKED，偏离预期记 FAIL。截图名称按 XCUITest 附件名标记，不附真实密码。

| ID | 场景及前提 | 操作 | 预期行为 | 证据来源 |
| --- | --- | --- | --- | --- |
| IOS-001 | 环境隔离，已构建 Test | 核对 Test 方案、归档、应用 Info.plist 及实际链接的共享代码 | 运行和测试选 Test，归档选 Release。Test 源站为指定 HTTPS 根地址，未打开明文传输例外，未包含运行器口令 | 自动 · check-ios-config.py、构建检查 |
| IOS-002 | 未登录，冷启动 | 打开 App，检查首屏 | 显示品牌、员工账号、密码和登录按钮，无角色快捷登录、测试说明或业务数据 | 目检 · sign-in |
| IOS-003 | 登录页无输入 | 观察提交按钮，再只填账号 | 空表单和密码为空时均无法提交 | 自动 · staff-submit |
| IOS-004 | 老板账号可用 | 补齐密码并正常登录 | 进入团队经营，出现汇总金额和退出按钮，无订单管理员专属工作台 | 自动＋目检 · admin-overview |
| IOS-005 | 老板概览有跨销售数据 | 观察范围和汇总卡 | 可选择全部销售和不同销售，显示金额、支付订单、客户及净销量，提供员工管理入口 | 目检 · admin-overview |
| IOS-006 | 老板概览已加载 | 连续六次在订单和概览间往返 | 每次返回都有经营金额，无崩溃、跳回登录或空白 | 自动 · overview-sales 及导航记录 |
| IOS-007 | 老板账号有订单 | 进入订单，检查首屏 | 标题为团队订单，展示销售范围、搜索、状态和订单卡片。无员工开单、确认收款、打印客户联入口 | 目检 · admin-Orders |
| IOS-008 | 老板账号有客户 | 进入客户 | 显示客户档案、绑定客户、可选销售范围及客户归属销售，未出现客户审核步骤 | 目检 · admin-Customers |
| IOS-009 | 老板账号，已有在售商品 | 进入商品 | 展示商品管理、查询、新增商品入口，首屏商品有图片、名称、规格、价格和销售状态 | 目检 · admin-Catalog |
| IOS-010 | 老板收件箱有消息 | 进入消息但不点消息卡片 | 出现通知状态区、未读筛选和订单消息，未被自动带入订单详情 | 自动＋目检 · staff-notifications、admin-Messages |
| IOS-011 | 老板停留在消息 | 点退出 | 回到账号输入页，经营数据和发货工作台均不可见 | 自动 · staff-account、overview-sales、dispatch-desk |
| IOS-012 | 接续上一位退出 | 用销售账号登录 | 进入我的业务，显示个人经营指标，不出现全部销售选择、员工管理或专属发货工作台 | 自动＋目检 · sales-overview |
| IOS-013 | 销售账号有订单 | 进入订单 | 标题为我的订单，首屏显示个人订单，无跨销售范围控件、开单、确认收款或打印客户联入口 | 目检 · sales-Orders |
| IOS-014 | 销售账号有已归属客户 | 进入客户 | 可见绑定客户和搜索，首屏客户显示当前销售的归属，无切换其他销售入口 | 目检 · sales-Customers |
| IOS-015 | 销售已登录 | 进入商品，与老板页面对照 | 显示在售商品、图片、名称、规格、价格，无新增商品按钮 | 目检 · sales-Catalog |
| IOS-016 | 销售收件箱有消息 | 进入消息 | 可见新订单通知状态和未读筛选，显示客户及订单金额 | 自动＋目检 · staff-notifications、sales-Messages |
| IOS-017 | 销售停留在消息 | 点退出 | 恢复登录表单，经营区和发货工作台均消失 | 自动 · staff-account、overview-sales、dispatch-desk |
| IOS-018 | 前一账号已退出 | 用订单管理员登录 | 直接进入发货工作台，无经营金额、概览、订单、客户、商品、消息五项业务导航 | 自动＋目检 · dispatch-desk 及 orders-desk |
| IOS-019 | 工作台至少一笔待发货单 | 检查默认筛选、汇总及订单 | 待发货筛选选中，有待发数及件数，首条显示已收款和待发货，能区分客户与商品数量 | 目检 · orders-desk |
| IOS-020 | 待发货队列已加载 | 点击首个可见待发货单，等付款查询结束 | 详情与所选客户及订单一致，有订单号、商品、应付、实收和到账时间，实收等于应付，未提供人工确认收款 | 自动＋目检 · dispatch-loaded、orders-desk 与 orders-paid |
| IOS-021 | 已收款、待发货的详情 | 检查空白物流信息，不提交 | 有物流公司、运单号和登记发货按钮，两项为空时按钮不可用，无客户联打印 | 目检 · orders-paid |
| IOS-022 | 发货详情已加载 | 返回并选全部 | 返回工作台，全部筛选选中，有可点击订单，不停留在待发货详情 | 自动＋目检 · dispatch-all、dispatch-order、orders-orders |
| IOS-023 | 全部订单列表非空 | 进入第一笔可见订单，检查付款结果及发货权限 | 订单号对应列表，状态与明细一致。仅已收款且仍待发货时展示物流登记，其他状态不允许发货 | 自动＋目检 · dispatch-loaded、orders-orders 与 orders-detail |
| IOS-024 | 订单管理员处于详情 | 返回并退出 | 还原登录页，不再显示发货工作台或经营数据 | 自动 · dispatch-back、staff-account、dispatch-desk |
| IOS-025 | 完成三角色登录及退出 | 核对测试时间内 App 请求及版本标识 | 三个角色均有成功登录、读取、退出。来源均识别为 iOS，版本与构建相同，无意外 HTTP 错误 | 日志 · 本轮 iOS 请求汇总及构建版本 |
| IOS-026 | 三个独立会话 | 关联每组已认证请求的请求编号、登录编号与账号 | 请求编号无重复。每组业务请求和退出关联本次登录，同一会话角色与账号固定，三组会话独立 | 日志 · 本轮去标识会话汇总 |
| IOS-027 | 同轮三个账号成功执行 | 比对发货岗、老板及销售的请求范围 | 发货岗仅访问订单相关业务接口，不请求员工、客户、经营报表或商品管理。老板和销售有订单、客户、商品及消息读取 | 日志 · 分角色路由统计 |
| IOS-028 | 全程只读浏览 | 核对本轮 App 的 HTTP 方法与商品图片 | 商品图片请求成功，除登录和退出无业务写入，未上报模拟器 APNs 设备令牌 | 日志 · 路由及方法统计，结合两角色商品截图 |
| IOS-029 | 老板进入商品 | 打开品类管理 | 显示咖啡豆等现有品类、编辑入口和新增品类按钮 | 自动＋目检 · admin-categories |
| IOS-030 | 老板停留在品类管理 | 新增品类后查看表单，点取消及完成 | 名称、描述、常用属性和标签可配置，取消后返回商品列表，无品类写入 | 自动＋目检 · admin-category-form，日志 |
| IOS-031 | 老板进入商品 | 点击新增商品，观察首屏空白表单 | 商品名称、品类、首个规格名称、价格及选填库存可见，库存空时没有预警线。无图片也可开始填写 | 自动＋目检 · admin-product-form |
| IOS-032 | 新增商品表单全空 | 点保存草稿，检查后点取消 | 本地提示补充必要信息，停留在表单，未发起商品写入。取消后回到商品列表 | 自动＋目检 · admin-product-required，日志 |
| IOS-033 | 销售进入商品 | 核对顶部及品类筛选 | 可看商品和品类选项，无品类管理和新增商品按钮 | 自动＋目检 · sales-Catalog |
| IOS-034 | 本机独立 KMP UI | 添加品类、选该品类预设属性和标签，不填图片或编码，先漏填后补足首规格；库存填 0 再清空 | 缺规格不保存，填写后编码自动生成，描述、属性与标签保留。有限库存才显示预警，清空后提交不带库存量 | 自动 · CatalogOptionsTest.categoryAndProductEditorCaptureOptionalFields |
| IOS-035 | 本机独立 Go + KMP | 老板创建、改名、删除空品类，新建商品和两个规格，修改库存模式。销售尝试新增品类 | 销售被拒绝，未使用品类可删，已有关联商品的品类不可删。创建首规格及商品成功，第二规格库存为 0，清空后改为无限 | 自动 · CatalogOptionsTest.categoriesAndNamedSpecificationsOnGo |
| IOS-036 | 本机 KMP，一件商品同时含有限和无限规格 | 查看详情并尝试打开无限规格的库存流水 | 两个规格均可见，仅有限规格显示可售数量和库存调整，0 明确显示，未请求无限规格流水 | 自动 · CatalogOptionsTest.mixedSkuDetailsHideUnlimitedAndBlockLedger |
| IOS-037 | 本机 KMP，原有库存和旧商品 | 分别构造空库存、0、负数、小数和过大库存，编辑旧规格只改价格 | 空值不发库存，0 保留，无效库存被拦截。改价不丢原库存，有限库存更新携带上次库存值 | 自动 · CatalogOptionsTest.optionalStockZeroAndVersionedStockAreDistinct、productDraftRequiresCategoryAndFirstSpecWithUniqueAttributes |
| IOS-038 | 本机 KMP，属性与检索 | 验证重复标签、缺品类、缺规格、超限描述，按属性、规格名、描述、标签检索，并读取订单行规格 | 非法草稿不可提交。合法检索命中相应商品，订单行优先显示自定义规格名，旧商品保留原细类和属性 | 自动 · CatalogOptionsTest.productDraftRequiresCategoryAndFirstSpecWithUniqueAttributes |

### 复测方法

从仓库根目录，按 [iOS 联调指南](../../../../apps/staff/iosApp/README.md) 用 Test 方案构建，执行以下命令。每次测试需独立保存日志和当次 `.xcresult`，不得把上轮截图作为本轮证据。

```sh
python3 -B apps/staff/scripts/check-ios-config.py --app .local/ios/Build/Products/Test-iphonesimulator/CafeStaffHost.app
python3 -B apps/staff/scripts/test-ios.py "$UDID" --configuration Test
npm run test:kmp
```

自动化入口为 [WorkspaceTests.swift](../../../../apps/staff/iosApp/UITests/WorkspaceTests.swift) 的 `testAllStaffRoles`。UI 节点默认等候 18 秒，控件就绪最长 20 秒。截图检查关注当前可见范围，收入金额、订单数量、消息条数随模拟数据变化，以当轮内容为准。
