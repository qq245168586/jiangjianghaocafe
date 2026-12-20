# round-01 · API 验收

2026-12-20T00:25:46+08:00 至 2026-12-20T00:25:51+08:00。本机 FastAPI → TLS → 临时 Go，使用独立数据。

[冻结用例](../cases/api.md) · [HTTP 序号清单](api-http.json) 共 269 次契约调用，另有追踪请求与边界检查。

PASS 99，FAIL 3

| 编号 | 操作 | 结果 | 实测 | 证据 |
|---|---|---|---|---|
| API-001 | 存活检查 `health` | PASS | 校验响应 200 × 1 | HTTP 1 |
| API-002 | 微信登录 `miniLogin` | PASS | 校验响应 200 × 3 | HTTP 2, 3, 114 |
| API-003 | 在售规格 `products` | PASS | 校验响应 200 × 6 | HTTP 32, 36, 70, 79, 82, 96 |
| API-004 | 当前客户与销售 `customer` | PASS | 校验响应 200 × 6、401 × 3、403 × 1 | HTTP 33, 38, 111, 113, 115, 117, 125, 165, 227, 229 |
| API-005 | 提交订单 `placeOrder` | PASS | 校验响应 200 × 4、403 × 2 | HTTP 13, 14, 27, 31, 34, 39 |
| API-006 | 本企业订单 `miniOrders` | PASS | 校验响应 200 × 1 | HTTP 19 |
| API-007 | 采购订单详情 `miniOrder` | PASS | 校验响应 200 × 1 | HTTP 20 |
| API-008 | 获取一次性登录挑战 `loginChallenge` | PASS | 校验响应 200 × 9 | HTTP 4, 7, 10, 184, 187, 189, 201, 204, 206 |
| API-009 | 管理账号登录 `staffLogin` | PASS | 校验响应 200 × 5、400 × 3 | HTTP 5, 6, 8, 9, 11, 12, 190, 207 |
| API-010 | 可选销售 `sales` | PASS | 校验响应 200 × 4 | HTTP 174, 175, 178, 209 |
| API-011 | 客户与归属 `customers` | PASS | 校验响应 200 × 1、403 × 1 | HTTP 28, 212 |
| API-012 | 建档并绑定 `createCustomer` | PASS | 校验响应 200 × 1、409 × 1 | HTTP 126, 127 |
| API-013 | 转交客户 `transfer` | PASS | 校验响应 200 × 1 | HTTP 134 |
| API-014 | 管理订单列表 `staffOrders` | PASS | 校验响应 200 × 7 | HTTP 21, 22, 23, 24, 25, 210, 211 |
| API-015 | 管理订单详情 `staffOrder` | PASS | 校验响应 200 × 3、404 × 1 | HTTP 16, 18, 26, 29 |
| API-016 | 登记发货 `ship` | PASS | 校验响应 409 × 5、403 × 1、200 × 3 | HTTP 30, 37, 45, 47, 58, 59, 60, 61, 62 |
| API-017 | 更正运单 `correctShipment` | PASS | 校验响应 403 × 1、200 × 1、409 × 1 | HTTP 63, 64, 65 |
| API-018 | 本人消息 `messages` | PASS | 校验响应 200 × 3 | HTTP 15, 17, 223 |
| API-019 | 商品图文与规格 `productDetail` | PASS | 校验响应 404 × 1、200 × 2 | HTTP 154, 162, 168 |
| API-020 | 核对销售码 `resolveSales` | PASS | 校验响应 200 × 1 | HTTP 101 |
| API-021 | 自助登记 `enroll` | PASS | 校验响应 200 × 1 | HTTP 110 |
| API-022 | 接受邀请 `acceptInvite` | PASS | 校验响应 409 × 1、200 × 1 | HTTP 139, 141 |
| API-023 | 门店与地址 `addresses` | PASS | 校验响应 200 × 3 | HTTP 118, 124, 166 |
| API-024 | 新增收货地址 `addAddress` | PASS | 校验响应 200 × 1 | HTTP 119 |
| API-025 | 编辑收货地址 `editAddress` | PASS | 校验响应 200 × 1 | HTTP 120 |
| API-026 | 录入经营资质 `buyerPermit` | PASS | 校验响应 200 × 1 | HTTP 121 |
| API-027 | 核算配送和运费 `quote` | PASS | 校验响应 200 × 1 | HTTP 167 |
| API-028 | 发起微信支付 `preparePay` | PASS | 校验响应 200 × 2 | HTTP 40, 41 |
| API-029 | 获取支付进度 `paymentState` | PASS | 校验响应 200 × 2 | HTTP 44, 50 |
| API-030 | 申请取消 `cancelOrder` | PASS | 校验响应 200 × 1、409 × 1 | HTTP 35, 53 |
| API-031 | 物流轨迹 `miniParcel` | PASS | 校验响应 200 × 1 | HTTP 66 |
| API-032 | 确认收货 `receive` | PASS | 校验响应 200 × 1 | HTTP 69 |
| API-033 | 发起售后 `newCase` | PASS | 校验响应 200 × 3、409 × 1 | HTTP 71, 72, 97, 98 |
| API-034 | 售后进度 `caseDetail` | PASS | 校验响应 200 × 3 | HTTP 73, 91, 95 |
| API-035 | 填写寄回单号 `returnParcel` | PASS | 校验响应 200 × 1 | HTTP 78 |
| API-036 | 申请开票 `invoice` | PASS | 校验响应 200 × 1 | HTTP 56 |
| API-037 | 采购消息 `buyerMessages` | PASS | 校验响应 200 × 1 | HTTP 100 |
| API-038 | 客户详情 `customerDetail` | PASS | 校验响应 200 × 1、404 × 1 | HTTP 128, 135 |
| API-039 | 修改档案 `editCustomer` | PASS | 校验响应 200 × 1、409 × 1 | HTTP 129, 130 |
| API-040 | 变更执照 `replaceLicense` | PASS | 校验响应 200 × 1 | HTTP 131 |
| API-041 | 新增经营场所 `newStore` | PASS | 校验响应 200 × 1 | HTTP 132 |
| API-042 | 更新经营许可 `staffPermit` | PASS | 校验响应 200 × 1、409 × 1 | HTTP 122, 123 |
| API-043 | 邀请采购人 `invite` | PASS | 校验响应 200 × 2 | HTTP 133, 140 |
| API-044 | 撤销采购权限 `revokeBuyer` | PASS | 校验响应 200 × 1 | HTTP 112 |
| API-045 | 写内部跟进 `followup` | PASS | 校验响应 200 × 1 | HTTP 54 |
| API-046 | 只读收款结果 `staffPayment` | PASS | 校验响应 200 × 3 | HTTP 46, 51, 52 |
| API-047 | 查看物流 `staffParcel` | PASS | 校验响应 200 × 2 | HTTP 67, 68 |
| API-048 | 售后队列 `cases` | PASS | 校验响应 200 × 1 | HTTP 75 |
| API-049 | 售后详情 `manageCase` | PASS | 校验响应 200 × 1、403 × 1 | HTTP 74, 76 |
| API-050 | 通知寄回 `requestReturn` | PASS | 校验响应 200 × 1 | HTTP 77 |
| API-051 | 退货验收 `inspect` | PASS | 校验响应 200 × 1、409 × 1 | HTTP 80, 81 |
| API-052 | 发起原路退款 `refund` | PASS | 校验响应 403 × 1、200 × 2 | HTTP 83, 87, 88 |
| API-053 | 关闭售后 `closeCase` | PASS | 校验响应 409 × 1、200 × 1 | HTTP 92, 99 |
| API-054 | 登记开票结果 `issueInvoice` | PASS | 校验响应 200 × 1 | HTTP 57 |
| API-055 | 查询商品 `catalog` | PASS | 校验响应 200 × 2 | HTTP 153, 157 |
| API-056 | 创建商品 `createBean` | PASS | 校验响应 200 × 1 | HTTP 152 |
| API-057 | 编辑商品 `updateBean` | PASS | 校验响应 200 × 1 | HTTP 155 |
| API-058 | 上架与下架 `publish` | PASS | 校验响应 200 × 1 | HTTP 158 |
| API-059 | 保存规格与价格 `editSku` | PASS | 校验响应 200 × 1 | HTTP 156 |
| API-060 | 调整库存 `adjustStock` | PASS | 校验响应 200 × 2 | HTTP 159, 160 |
| API-061 | 库存流水 `movements` | PASS | 校验响应 200 × 1 | HTTP 161 |
| API-062 | 销售统计 `reports` | PASS | 校验响应 200 × 1 | HTTP 169 |
| API-063 | 创建导出任务 `newExport` | PASS | 校验响应 200 × 1 | HTTP 170 |
| API-064 | 获取导出文件 `getExport` | PASS | 校验响应 404 × 1、200 × 1 | HTTP 171, 172 |
| API-065 | 员工与角色 `employees` | PASS | 校验响应 200 × 1、403 × 2 | HTTP 176, 179, 213 |
| API-066 | 邀请员工 `inviteStaff` | PASS | 校验响应 200 × 2 | HTTP 180, 197 |
| API-067 | 冻结或停用 `employeeStatus` | PASS | 校验响应 200 × 2 | HTTP 195, 217 |
| API-068 | 个人资料 `profile` | PASS | 校验响应 200 × 4、401 × 5 | HTTP 173, 177, 191, 196, 208, 218, 231, 233, 235 |
| API-069 | 消息设置 `preference` | PASS | 校验响应 200 × 1 | HTTP 219 |
| API-070 | 标为已读 `markRead` | PASS | 校验响应 200 × 1 | HTTP 224 |
| API-071 | 获取业务设置 `settings` | PASS | 校验响应 200 × 1 | HTTP 163 |
| API-072 | 保存业务设置 `updateSettings` | PASS | 校验响应 200 × 1 | HTTP 164 |
| API-073 | 操作日志 `audit` | PASS | 校验响应 200 × 1 | HTTP 225 |
| API-074 | 客户联打印视图 `printCopy` | PASS | 校验响应 200 × 1 | HTTP 55 |
| API-075 | 绑定推送设备 `registerDevice` | PASS | 校验响应 200 × 1 | HTTP 220 |
| API-076 | 解除推送绑定 `removeDevice` | PASS | 校验响应 404 × 1、200 × 1 | HTTP 221, 222 |
| API-077 | 发送验证挑战 `challenge` | PASS | 校验响应 200 × 7 | HTTP 84, 107, 136, 181, 192, 198, 214 |
| API-078 | 校验验证码 `verify` | PASS | 校验响应 200 × 7、401 × 7 | HTTP 85, 86, 108, 109, 137, 138, 182, 183, 193, 194, 199, 200, 215, 216 |
| API-079 | 激活或重设密码 `resetPassword` | PASS | 校验响应 200 × 2、400 × 2、401 × 2 | HTTP 185, 186, 188, 202, 203, 205 |
| API-080 | 注销会话 `logout` | PASS | 校验响应 200 × 5 | HTTP 226, 228, 230, 232, 234 |
| API-081 | 获取上传凭证 `upload` | PASS | 校验响应 200 × 1 | HTTP 102 |
| API-082 | 授权查看附件 `readFile` | PASS | 校验响应 404 × 3、200 × 1 | HTTP 103, 104, 105, 116 |
| API-083 | 执照识别 `ocr` | PASS | 校验响应 200 × 1 | HTTP 106 |
| API-084 | 微信支付通知 `onPayment` | PASS | 校验响应 400 × 2、204 × 2 | HTTP 42, 43, 48, 49 |
| API-085 | 微信退款通知 `onRefund` | PASS | 校验响应 400 × 2、204 × 2 | HTTP 89, 90, 93, 94 |
| API-086 | schema | PASS | 89 项操作与模式匹配，2 次幂等示例不同，文档和静态文件加载成功 | Run.__init__ |
| API-087 | boundary | PASS | 三个入口校验均返回 403 | Run.__init__ |
| API-088 | ios | FAIL | HTTP [200, 200, 200, 200]，来源 {'unknown': 4}，版本 缺失 | 追踪探针 ios |
| API-089 | web | FAIL | HTTP [200, 200, 200, 200]，来源 {'unknown': 4} | 追踪探针 web |
| API-090 | request_id | FAIL | 响应编号与日志逐项对应 0/8 | 8 次响应与 Go 日志对照 |
| API-091 | identity | PASS | 销售会话独立且归属正确 2/2 | 2 组并存会话 |
| API-092 | privacy | PASS | 检查 282 条记录，唯一编号 282，字段、路由和敏感值校验 True | Go 全量访问日志 |
| API-093 | 读取品类 `categories` | PASS | 校验响应 200 × 2、403 × 1 | HTTP 142, 143, 151 |
| API-094 | 新增品类 `createCategory` | PASS | 校验响应 403 × 1、200 × 1、409 × 1 | HTTP 144, 145, 146 |
| API-095 | 改名 `updateCategory` | PASS | 校验响应 200 × 1、409 × 1 | HTTP 147, 148 |
| API-096 | 删除品类 `deleteCategory` | PASS | 校验响应 200 × 1、409 × 1 | HTTP 149, 150 |
| API-097 | atomic | PASS | 缺首规格、重复标签、重复属性均 400，目录完整比对一致 | HTTP 240–245 |
| API-098 | metadata | PASS | 成功保存 1 个不限库存的首规格，草稿不可见，关联品类删除 409 | HTTP 246–247 |
| API-099 | variants | PASS | 同商品 3 个规格，价格分别 500、2000、1250 分，匿名可见自定义资料，无后台编辑字段 | HTTP 248–252 |
| API-100 | sold | PASS | 3 次均 409，错误码 INSUFFICIENT_STOCK，SKU 前后完全一致 | HTTP 253–257 |
| API-101 | reserve | PASS | 金额 19000 分，规格快照齐全，有限 3→1→3，不限库存保持不变 | HTTP 258–261 |
| API-102 | switch | PASS | 旧库存 409，切换后购 5 件成功，取消后再设 0，购买 1 件被拦截 | HTTP 262–267 |
