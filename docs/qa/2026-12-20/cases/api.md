# 服务端 API 测试用例 · v1

执行范围为 89 项 OpenAPI 操作和 13 项跨接口验证。项目根目录执行 `.local/swagger/venv/bin/python tools/qa/api.py round-01`，新一轮使用新的目录名。每一轮新建内存数据与临时测试身份。仅请求回环地址，FastAPI 监听 18480 并经 TLS 请求 18481 的 Go 实例。支付和退款通知来自本机模拟商户，测试短信、OCR 和设备令牌均为合成数据，不触发实际扣款或发送。

使用 [接口契约](../../../../contracts/openapi.local.json) 与 [Swagger 驱动](../../../../tools/swagger/check.py) 的固定场景及夹具。下表按契约编号，实际按登录、订单、支付与售后、客户、商品、员工、退出顺序构造前置状态。每条常规用例都校验请求字段、响应码和响应结构，状态码前缀对应成功路径，同一行列出的异常场景也必须满足。报告中的 HTTP 序号可追溯到该轮脱敏请求清单。公开清单不保存请求或响应正文。

## 业务接口

| ID | 操作与证据键 | 方法与路径 | 前提及步骤 | 预期结果 |
|---|---|---|---|---|
| API-001 | 存活检查 `health` | `GET /healthz` | 冷启动，匿名；读取服务状态 | 200，返回 ok |
| API-002 | 微信登录 `miniLogin` | `POST /api/v1/mini/sessions` | 采购人及待绑定访客；用各自临时代码登录 | 200，分别返回匹配账号及会话 |
| API-003 | 在售规格 `products` | `GET /api/v1/mini/products` | 匿名；读取在售列表并在取消、出库、退货后复查花魁库存 | 200，取消恢复库存，购 3 袋扣 3，退 1 袋只回补 1 |
| API-004 | 当前客户与销售 `customer` | `GET /api/v1/mini/customer` | 采购人、访客；登记、撤权和重新登录后查主体 | 200，登记后立即绑定；撤权旧令牌 401，重新登录未绑定 403 |
| API-005 | 提交订单 `placeOrder` | `POST /api/v1/mini/orders` | 采购人；花魁 2 袋加波旁 1 袋同键发两次，老板及订单管理员再试 | 200，同一订单，UNPAID，46400 分；员工代下单 403 |
| API-006 | 本企业订单 `miniOrders` | `GET /api/v1/mini/orders` | 采购人完成下单；查企业订单 | 200，列表含完整的新订单 |
| API-007 | 采购订单详情 `miniOrder` | `GET /api/v1/mini/orders/{id}` | 采购人；按新订单号查询 | 200，与提交结果一致 |
| API-008 | 获取一次性登录挑战 `loginChallenge` | `GET /api/v1/staff/login-challenge` | 管理人员；登录和重置前各取一次挑战 | 200，响应符合挑战结构且能用于对应的一次性密文 |
| API-009 | 管理账号登录 `staffLogin` | `POST /api/v1/staff/sessions` | 三种员工；分别递交各自登录密文，再次提交相同密文 | 200，关联正确员工；每个旧密文重放 400 |
| API-010 | 可选销售 `sales` | `GET /api/v1/staff/sales` | 老板及销售；读取可选人员 | 200，老板本人可选，销售仅本人，排除订单管理员 |
| API-011 | 客户与归属 `customers` | `GET /api/v1/staff/customers` | 销售；读取客户列表 | 200，所有记录的归属均为当前销售 |
| API-012 | 建档并绑定 `createCustomer` | `POST /api/v1/staff/customers` | 销售登记企业；老板改名并用小写相同信用代码重复登记 | 200，第一次直接可用；第二次 409 且 DUPLICATE_CUSTOMER |
| API-013 | 转交客户 `transfer` | `PUT /api/v1/staff/customers/{id}/sales` | 老板；用新版本转交销售客户给自己 | 200，返回新版本，原销售看详情 404，旧邀请失效 |
| API-014 | 管理订单列表 `staffOrders` | `GET /api/v1/staff/orders` | 老板、销售和订单管理员分别读取 | 200，销售只见本人，老板范围更大，订单管理员与老板一致 |
| API-015 | 管理订单详情 `staffOrder` | `GET /api/v1/staff/orders/{id}` | 三种员工查刚下的单，销售再查另一人的样例单 | 200，本人范围内详情与提交结果一致；不在范围返回 404 |
| API-016 | 登记发货 `ship` | `POST /api/v1/staff/orders/{id}/shipment` | 已付订单；管理员提交运单、同单重试并改号，再让销售、未付单和已取消单尝试 | 200，成功进入 SHIPPED，同运单幂等；改号、未付、已取消 409，销售 403 |
| API-017 | 更正运单 `correctShipment` | `PUT /api/v1/staff/orders/{id}/shipment` | 已发货；订单管理员、老板分别更正，老板重放旧版本 | 200，订单管理员 403；老板成功后物流更新，旧版本 409 |
| API-018 | 本人消息 `messages` | `GET /api/v1/staff/messages` | 下单后；老板与归属销售各读收件箱 | 200，两人针对同一新单各收到一条 |
| API-019 | 商品图文与规格 `productDetail` | `GET /api/v1/mini/products/{id}` | 匿名查草稿，再按新 SKU 查已上架商品 | 200，草稿 404；上架后返回对应商品，库存 12 |
| API-020 | 核对销售码 `resolveSales` | `GET /api/v1/mini/sales/{code}` | 访客；使用样例销售码 | 200，返回绑定的销售 |
| API-021 | 自助登记 `enroll` | `POST /api/v1/mini/customers` | 访客；提交执照引用、绑定证明与销售码 | 200，直接登记，销售归属与销售码一致 |
| API-022 | 接受邀请 `acceptInvite` | `POST /api/v1/mini/invitations/accept` | 访客；用转交前后发出的邀请各绑定一次 | 200，过期邀请 409，当前邀请绑定同一客户及新销售 |
| API-023 | 门店与地址 `addresses` | `GET /api/v1/mini/addresses` | 采购人；修改非默认门店前后查地址 | 200，默认地址唯一且未变化 |
| API-024 | 新增收货地址 `addAddress` | `POST /api/v1/mini/addresses` | 采购人；添加第二个收货地址 | 200，返回可编辑的新地址 ID |
| API-025 | 编辑收货地址 `editAddress` | `PUT /api/v1/mini/addresses/{id}` | 采购人；修改新增地址的详情 | 200，保存值与输入一致，默认结算资料不变 |
| API-026 | 录入经营资质 `buyerPermit` | `POST /api/v1/mini/stores/{id}/permits` | 采购人；为新门店提交经营许可 | 200，返回可供销售更新的许可版本 |
| API-027 | 核算配送和运费 `quote` | `POST /api/v1/mini/quotes` | 采购人；用默认门店对 2 袋 7500 分规格询价 | 200，商品额 15000 分，总额加基础运费，库存不变 |
| API-028 | 发起微信支付 `preparePay` | `POST /api/v1/mini/orders/{id}/payment` | 已有未付款单；同幂等键发起两次支付 | 200，返回相同 MOCK 支付参数 |
| API-029 | 获取支付进度 `paymentState` | `GET /api/v1/mini/orders/{id}/payment` | 采购人；在异常与有效支付回调后查询 | 200，异常时 UNPAID 且实付 0；有效后 TO_SHIP 且实付等于应付 |
| API-030 | 申请取消 `cancelOrder` | `POST /api/v1/mini/orders/{id}/cancel` | 采购人；先取消未付单、再取消已付单 | 200，未付关闭且释放库存；已付 409 |
| API-031 | 物流轨迹 `miniParcel` | `GET /api/v1/mini/orders/{id}/parcel` | 采购人；老板更正运单后读取物流 | 200，显示最新运单 |
| API-032 | 确认收货 `receive` | `POST /api/v1/mini/orders/{id}/received` | 采购人；确认已发货订单收货 | 200，订单进入 COMPLETED |
| API-033 | 发起售后 `newCase` | `POST /api/v1/mini/orders/{id}/cases` | 采购人；完成订单退一袋，同键重试，退款后再超量申请 | 200，首次 PENDING 且金额为单价；同键同结果，超量 409 |
| API-034 | 售后进度 `caseDetail` | `GET /api/v1/mini/cases/{id}` | 采购人；依次查询申请、退款中、到账后状态 | 200，初次与申请一致，REFUNDING 转为 REFUNDED，版本仅增一 |
| API-035 | 填写寄回单号 `returnParcel` | `PUT /api/v1/mini/cases/{id}/parcel` | 采购人；按通知提交寄回物流 | 200，进入 INSPECT |
| API-036 | 申请开票 `invoice` | `PUT /api/v1/mini/orders/{id}/invoice` | 采购人；支付后申请发票 | 200，返回可用于开票的申请 ID |
| API-037 | 采购消息 `buyerMessages` | `GET /api/v1/mini/messages` | 采购人；售后完成后读消息 | 200，能定位对应订单的消息 |
| API-038 | 客户详情 `customerDetail` | `GET /api/v1/staff/customers/{id}` | 归属销售；查新建档案，再于转交后查询 | 200，联系方式及地址脱敏；转交后 404 |
| API-039 | 修改档案 `editCustomer` | `PATCH /api/v1/staff/customers/{id}` | 归属销售；用相同版本提交两次修改 | 200，首次更新，旧版本 409 |
| API-040 | 变更执照 `replaceLicense` | `POST /api/v1/staff/customers/{id}/licenses` | 归属销售；持新版号、执照引用和变更原因提交 | 200，返回档案更新版本，可用于新邀请 |
| API-041 | 新增经营场所 `newStore` | `POST /api/v1/staff/customers/{id}/stores` | 销售；选新客户并提交经营地址 | 200，返回合约规定的门店响应 |
| API-042 | 更新经营许可 `staffPermit` | `PUT /api/v1/staff/stores/{id}/permit` | 归属销售；使用当前版本更新许可后重试旧版本 | 200，版本加一，重试 409 |
| API-043 | 邀请采购人 `invite` | `POST /api/v1/staff/customers/{id}/invitations` | 原销售与接手人；转交前后各邀请一位采购人 | 200，生成邀请编号，唯有转交后的邀请可用 |
| API-044 | 撤销采购权限 `revokeBuyer` | `DELETE /api/v1/staff/customers/{id}/buyers/{buyerId}` | 销售；撤销刚登记的采购人 | 200，该采购人旧会话失效，重新登录不可再看原主体 |
| API-045 | 写内部跟进 `followup` | `POST /api/v1/staff/orders/{id}/notes` | 老板；在已付单写内部跟进 | 200，返回合约规定的跟进响应 |
| API-046 | 只读收款结果 `staffPayment` | `GET /api/v1/staff/orders/{id}/payment` | 老板与订单管理员；查询付款前后状态 | 200，与采购人状态一致，支付成功后有到账时间 |
| API-047 | 查看物流 `staffParcel` | `GET /api/v1/staff/orders/{id}/parcel` | 老板和订单管理员；查询更正后物流 | 200，与采购人查询结果一致 |
| API-048 | 售后队列 `cases` | `GET /api/v1/staff/cases` | 老板；退货提交后读取售后列表 | 200，列表可见新申请 |
| API-049 | 售后详情 `manageCase` | `GET /api/v1/staff/cases/{id}` | 老板和销售；分别查售后单详情 | 200，老板看到与采购人一致的申请；销售 403 |
| API-050 | 通知寄回 `requestReturn` | `POST /api/v1/staff/cases/{id}/return` | 老板；对待处理退货通知寄回 | 200，接受通知，采购人可填寄回单号 |
| API-051 | 退货验收 `inspect` | `POST /api/v1/staff/cases/{id}/inspection` | 老板；验收一袋并重复原版本 | 200，库存仅增一，重复验收 409 |
| API-052 | 发起原路退款 `refund` | `POST /api/v1/staff/cases/{id}/refund` | 老板；无有效凭证、合法凭证和同键重复退款 | 200，无效 403；合法 REFUNDING，重复同结果 |
| API-053 | 关闭售后 `closeCase` | `POST /api/v1/staff/cases/{id}/close` | 老板；先尝试关闭退款中申请，再关闭独立待处理申请 | 200，退款中 409；独立申请进入 CLOSED |
| API-054 | 登记开票结果 `issueInvoice` | `PUT /api/v1/staff/invoices/{id}` | 老板；对已提交发票填写开票结果 | 200，按合约返回登记响应 |
| API-055 | 查询商品 `catalog` | `GET /api/v1/staff/catalog` | 销售及老板；查询含新草稿的商品目录 | 200，销售看不到草稿，老板可读其最新规格 |
| API-056 | 创建商品 `createBean` | `POST /api/v1/staff/catalog` | 老板；用历史版本接口创建 SOE 草稿 | 200，旧草稿仍可暂存，未上架且未配置规格。新品须见 API-097 |
| API-057 | 编辑商品 `updateBean` | `PUT /api/v1/staff/catalog/{id}` | 老板；用草稿版本修改名称 | 200，名称等于提交值 |
| API-058 | 上架与下架 `publish` | `PUT /api/v1/staff/catalog/{id}/visibility` | 老板；规格保存后按最新版本上架 | 200，返回相同商品 ID，按 SKU 可查 |
| API-059 | 保存规格与价格 `editSku` | `PUT /api/v1/staff/catalog/{id}/skus/{skuId}` | 老板；创建唯一编码的 250g 规格 | 200，编码一致，初始可用数为 0 |
| API-060 | 调整库存 `adjustStock` | `POST /api/v1/staff/skus/{id}/movements` | 老板；同键入库 12 袋两次 | 200，响应一致，只入库 12 袋 |
| API-061 | 库存流水 `movements` | `GET /api/v1/staff/skus/{id}/movements` | 老板；查询新规格的库存流水 | 200，仅一条入库记录，X-Stock-Version 为 2 |
| API-062 | 销售统计 `reports` | `GET /api/v1/staff/reports/sales` | 销售；读取跨年时间段内的报表 | 200，仅有本人的一条汇总 |
| API-063 | 创建导出任务 `newExport` | `POST /api/v1/staff/exports` | 销售；按报表同一时间段申请导出 | 200，返回可供下载查询的任务 ID |
| API-064 | 获取导出文件 `getExport` | `GET /api/v1/staff/exports/{id}` | 老板及任务所有者；分别获取导出 | 200，非所有者 404；销售 CSV 仅一行，销售与净额同报表 |
| API-065 | 员工与角色 `employees` | `GET /api/v1/staff/employees` | 老板及销售；分别读取员工列表 | 200，老板可见三种角色；销售 403 |
| API-066 | 邀请员工 `inviteStaff` | `POST /api/v1/staff/employees` | 老板；分别邀请新销售与订单管理员 | 200，产生独立 ID，两人均可激活 |
| API-067 | 冻结或停用 `employeeStatus` | `PUT /api/v1/staff/employees/{id}/status` | 老板；用二次验证和当前版本冻结两名新员工 | 200，两人原会话读资料均 401 |
| API-068 | 个人资料 `profile` | `GET /api/v1/staff/profile` | 既有老板、订单管理员及两名新员工；查看身份 | 200，账号与角色匹配；冻结或退出后 401 |
| API-069 | 消息设置 `preference` | `PUT /api/v1/staff/preferences` | 销售；提交关闭提醒的偏好 | 200，响应符合消息设置合约 |
| API-070 | 标为已读 `markRead` | `PUT /api/v1/staff/messages/{id}/read` | 销售；将本人收件箱首条消息置已读 | 200，响应符合已读回执合约 |
| API-071 | 获取业务设置 `settings` | `GET /api/v1/staff/settings` | 老板；读取历史业务配置接口 | 200，取得费率和版本，仅测试后端兼容性 |
| API-072 | 保存业务设置 `updateSettings` | `PUT /api/v1/staff/settings` | 老板；将当前配置原样提交 | 200，版本加一，仅测试后端兼容性 |
| API-073 | 操作日志 `audit` | `GET /api/v1/staff/audit` | 老板；在员工激活与冻结后查询日志 | 200，包含员工状态事件，无测试口令、手机、凭证或登录密文 |
| API-074 | 客户联打印视图 `printCopy` | `GET /api/v1/web/orders/{id}/print` | 老板；请求已支付订单的历史打印数据接口 | 200，返回原订单 ID，仅测试后端兼容性 |
| API-075 | 绑定推送设备 `registerDevice` | `PUT /api/v1/app/devices/{id}` | 销售；提交样例设备与通知令牌 | 200，返回设备登记响应，未发真实推送 |
| API-076 | 解除推送绑定 `removeDevice` | `DELETE /api/v1/app/devices/{id}` | 老板及销售；先跨账号再本人移除同一设备 | 200，跨账号 404，本人成功 |
| API-077 | 发送验证挑战 `challenge` | `POST /api/v1/common/challenges` | 访客及老板；发起绑定、激活和二次验证挑战 | 200，返回可用挑战 ID |
| API-078 | 校验验证码 `verify` | `POST /api/v1/common/verifications` | 持有效测试挑战；验证后再次提交相同输入 | 200，首次返回证明，重放 401 |
| API-079 | 激活或重设密码 `resetPassword` | `POST /api/v1/staff/password` | 两名受邀员工；激活，重放密文，再以新密文复用旧证明 | 200，首次可登录，重复密文 400，旧证明 401 |
| API-080 | 注销会话 `logout` | `DELETE /api/v1/common/sessions/current` | 五个预置身份；注销后重用原令牌 | 200，注销回执有效，后续读取 401 |
| API-081 | 获取上传凭证 `upload` | `POST /api/v1/common/files` | 访客；申请上传凭证，再传测试 PNG | 200，取得引用，上传 204 |
| API-082 | 授权查看附件 `readFile` | `GET /api/v1/common/files/{id}/link` | 访客及他人；上传前、上传后取附件并重复下载 | 200，上传前与跨账号 404；本人下载字节一致，链接重用 404 |
| API-083 | 执照识别 `ocr` | `POST /api/v1/common/files/{id}/ocr` | 访客；对已上传测试执照申请识别 | 200，返回样例主体的统一信用代码 |
| API-084 | 微信支付通知 `onPayment` | `POST /api/v1/hooks/wechat/transactions` | 隔离商户；依次发送金额不符、无效签名、有效与重复支付通知 | 204，两次异常 400 且未付；有效与重复均 204，自动转待发货 |
| API-085 | 微信退款通知 `onRefund` | `POST /api/v1/hooks/wechat/refunds` | 隔离商户；依次发送金额不符、无效签名、有效与重复退款通知 | 204，两次异常 400，保持退款中；有效与重复均 204，只完成一次 |

## 跨接口及追踪

| ID | 证据键 | 前提及步骤 | 预期结果 |
|---|---|---|---|
| API-086 | schema | 连续取两次 OpenAPI，核对操作、认证、模型和示例；加载 Swagger 资源 | 89 项操作与冻结版一致，幂等示例刷新，页面和本地脚本样式均成功 |
| API-087 | boundary | 省略实验授权头、使用外站来源、无效主机分别访问本机工具 | 三次均返回 403 |
| API-088 | ios | 经 FastAPI 用 iOS 标识取挑战、登录、读取个人资料、退出 | 业务均 200，对应 Go 日志来源 ios，版本 0.1.0 |
| API-089 | web | 经 FastAPI 用 iPhone 浏览器标识完成相同四步 | 业务均 200，对应 Go 日志来源 web，未冒认为 App |
| API-090 | request_id | 对照两组响应头与 Go 日志并发送客户端自填请求号 | 全部 8 次响应各有一个服务端 X-Request-ID，逐项一致且唯一，未采用自填值 |
| API-091 | identity | 同一销售两端登录，读取资料并退出，附带非本人角色头 | 两组登录编号互异，各自与登录响应的服务端记录关联；挑战匿名，已认证记录归属实际销售 |
| API-092 | privacy | 检查整轮 Go 访问记录的字段、动态路径、合成敏感数据及会话 | 每条请求号唯一，日志无凭据、原始请求头、查询串和签名链接，动态路径采用模板 |

## 多品类商品与规格

| ID | 操作与证据键 | 方法与路径 | 前提及步骤 | 预期结果 |
|---|---|---|---|---|
| API-093 | 读取品类 `categories` | `GET /api/v1/staff/categories` | 销售查默认模板，发货岗尝试访问 | 200 有咖啡豆，发货岗 403 |
| API-094 | 新增品类 `createCategory` | `POST /api/v1/staff/categories` | 销售和老板提交属性名与标签，再次创建同名 | 销售 403，老板 200、版本 1，重复 409 |
| API-095 | 改名 `updateCategory` | `PUT /api/v1/staff/categories/{id}` | 管理员改名，再提交旧版本 | 首次 200 版本递增，再次 409 |
| API-096 | 删除品类 `deleteCategory` | `DELETE /api/v1/staff/categories/{id}` | 尝试删除未使用品类及内置品类 | 未使用品类 200，重读不存在，内置 409 |

| ID | 证据键 | 前提及步骤 | 预期结果 |
|---|---|---|---|
| API-097 | atomic | 建立器具品类，提交缺少首规格、重复标签和重复属性的商品 | 三次均为 400，不留下残余商品 |
| API-098 | metadata | 新增滤纸，上传描述、模板外属性、标签与无重量的第一规格，尝试删除关联品类 | 一次保存成草稿，首规格已存在，无限库存。品类被引用返回 409 |
| API-099 | variants | 再加零库存 SKU 和有限库存 SKU，发布后按商品 ID 查询 | 同一商品有三个规格，价格独立，描述、标签、属性、所属 ID 一致，匿名不含修改版本 |
| API-100 | sold | 零库存、超量、重复规格组合超量各下单一次 | 409 拒绝，库存不变 |
| API-101 | reserve | 同时购买 12 件不限库存与 2 件限量商品，检查订单后取消 | 金额为两规格之和，名称快照正确，无限仍无限，有限 3→1→3 |
| API-102 | switch | 使用旧库存值改规格，随后正确切换有限、无限和零库存 | 过期写入返回 409，切为无限后可购，显式零库存恢复限量且售罄 |
