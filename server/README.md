# 姜姜好咖啡 Go 服务 · 本机与测试机联调

Go 服务只监听回环地址。隔离测试环境已实现 [99 项 OpenAPI 操作](../contracts/openapi.local.json)，含客户与门店、商品库存、采购与履约、售后退款、报表导出、员工权限和审计。本机 FastAPI 提供 Swagger UI 并转发请求，业务规则由 Go 执行。请只使用虚构数据。

员工登录和重置密码仅接收一次性 JWE，见[接口设计](../docs/engineering/03-接口设计.md#管理端登录激活与密码重置)。预置测试口令继续由服务器受限配置提供，服务内使用各自的随机盐和 PBKDF2 校验。

## 请求追踪

Go 的 `cmd/cafe` 在标准输出写入逐行 JSON。每次请求由服务端生成 `request_id`，并通过响应头 `X-Request-ID` 返回，业务响应体保持原样。可用浏览器网络面板里的这个响应头查找一次调用。

| 字段 | 含义 |
| --- | --- |
| `time`、`method`、`route`、`status`、`duration_ms` | 时间、HTTP 方法、路由模板、状态码、耗时。模板中的订单号、签名链接等动态部分不写入日志 |
| `client`、`client_version` | 应用使用 `CafeStaff-iOS/<版本>`、`CafeStaff-Android/<版本>`、`CafeStaff-HarmonyOS/<版本>`，分别记为 ios、android、harmony，浏览器保留自身的 User-Agent。无法识别的请求记为 `unknown`。来源标识由客户端提供，只用于统计 |
| `user_id`、`role` | 服务端验证通过的内部用户 ID 和角色。已登录但权限不足的请求仍保留身份 |
| `login_id` | 登录成功时的请求编号。随后同一次登录发起的已认证请求以及退出请求均携带此编号，同一账号再次登录会获得新编号 |

登录前的挑战、登录失败、过期令牌、公开图片及仅凭签名链接访问的文件没有经过账号验证，日志中省略账号和登录编号。多人共用账号只能追踪到账号与单次登录。禁止通过请求头自报用户或角色，禁止记录原始 User-Agent、口令、令牌、请求正文、查询参数及完整路径。

在 [HTTPS 测试环境](../tools/https-preview/README.md) 中，可以用下面的命令查看最近十分钟的登录记录。用某次登录的 `login_id` 搜索同一服务日志即可串联该次操作。日志限有权限的运维人员访问。

```sh
journalctl -u jjh-ip-api --since '10 minutes ago' -o cat --no-pager | grep -F '"route":"/api/v1/staff/sessions"'
```

## 在本机 Swagger 中测试全部接口

按 [Swagger 指南](../tools/swagger/README.md) 准备 Python 等依赖。在项目根目录运行 `npm run swagger`，打开 [Swagger UI](http://127.0.0.1:18000/docs)。该服务使用独立数据，可以和 SSH 隧道同时运行。

运行 `npm run test:swagger` 会单独启动 FastAPI 和临时 TLS Go 服务，按 99 项契约发送 HTTP 请求，核验成功响应和预期拒绝。启动器注入模拟身份、验证码与临时验签材料，不连接微信商户。这个流程与日常网页开发各用独立数据。

## 网页、iOS 与小程序模拟器共用深圳预发布环境

测试服务使用[独立样例库](../tools/showcase/README.md)。首次从原加密快照导入，后续读写 SQLite。运行 `npm run test:showcase` 可核对远端表和商品图。

在本机的干净 Git 工作区运行 `npm run deploy:test`，构建当前 `HEAD`。发布包只含 Go 可执行文件、`REVISION`、systemd 服务配置和 `admin/` 静态资源。部署命令通过 SSH 流式执行。远端 Go 以 `CAFE_RUNTIME=staging` 启动，仅在 `127.0.0.1:8000` 提供管理网页、业务接口和[健康检查](http://127.0.0.1:8000/healthz)。该环境保留样例数据，不启用模拟验证码和支付回调，未接入真实收付款。

运行 `npm run tunnel` 后访问[管理网页](http://127.0.0.1:8000/admin/)。另开本机交互终端执行 `npm run accounts`，通过 SSH 查看已配置的测试账号口令。iOS 模拟器 Debug 构建默认访问 `http://localhost:8000`，通过同一条隧道读写测试数据。客户端只用标准登录表单，模拟身份切换仅在本机 Swagger 中提供。保持隧道连接，在本机运行 `npm run test:management` 验收当前版本。

## 本机启动网页与小程序联调

先在项目根目录与 `apps/web`、`apps/mini` 各执行一次 `npm ci`，然后从项目根目录运行下列命令。启动器会生成本次使用的随机管理密码和采购凭据，退出后失效。

```sh
npm run dev
```

打开 [React 管理网页](http://127.0.0.1:5173)。原生微信小程序开发包位于 `apps/mini/dist/dev/mp-weixin`，请通过微信开发者工具导入。管理 App 使用 Kotlin Multiplatform（KMP）方案，共用管理网页的 `/api/v1/staff` 接口。本机 Go 默认端口为 8080。若要让模拟器改连此实例，构建时将 `CAFE_API_BASE_URL` 设为 `http://localhost:8080`。设备回环地址通常指向设备自身，真机联调需另外准备可访问的测试服务。

## 单独启动 Go 服务

进入 `server` 目录，使用 Go 1.24 或以上工具链。项目内已安装工具链时，第一行会优先使用它。以下命令适用于 macOS 的 zsh 或 bash。

```sh
export PATH="$PWD/../.tools/go/bin:$PATH"
export GOCACHE="$PWD/.local/build"
export CAFE_ADMIN_PASSWORD="$(openssl rand -hex 16)"
export CAFE_SALES_PASSWORD="$(openssl rand -hex 16)"
export CAFE_ORDER_PASSWORD="$(openssl rand -hex 16)"
export CAFE_BUYER_CODE="$(openssl rand -hex 16)"
go run ./cmd/cafe
```

另一个终端执行 `curl -fsS http://127.0.0.1:8080/healthz`，正常返回 `{"status":"ok"}`。用 Ctrl+C 停止。独立运行时，在 `apps/mini` 运行 `npm run build:dev`，使用同一次启动的 `CAFE_BUYER_CODE` 和指向本地 Go 服务的 `CAFE_API_BASE_URL`。真实微信登录未接入，请勿把这些变量用于发版。

| 环境变量 | 用途 |
| --- | --- |
| `CAFE_ADMIN_PASSWORD` | 管理账号 `admin` 的临时密码，陈屿可查看全团队和本人业务 |
| `CAFE_SALES_PASSWORD` | 销售账号 `sales` 的临时密码，林晓只看本人客户和本人历史订单 |
| `CAFE_ORDER_PASSWORD` | 可选，订单管理员 `orders` 的临时密码。周宁可查看全部订单并登记发货。未设置时该内置账号无法登录 |
| `CAFE_BUYER_CODE` | 本地采购凭据，对应白昼咖啡的苏晴 |
| `CAFE_GUEST_CODE` | 可选，与现有采购凭据不同。对应尚未绑定客户的程青，可测试自助登记或接受邀请 |
| `CAFE_MOCK_OTP` | 可选，本进程的测试验证码。未设置时无法发起验证挑战，不发送真实短信 |
| `CAFE_TLS_CERT`、`CAFE_TLS_KEY` | 可选，成对指定回环 HTTPS 的证书与私钥文件。Swagger 启动器自动生成 |
| `CAFE_MOCK_BASE` | 可选，生成文件、邀请与导出链接的回环地址。Swagger 启动器指向 FastAPI |
| `CAFE_PORT` | 可选，开发模式默认 8080，浏览器跨域仅允许管理网页 5173。预发布模式默认 8000，仅允许同源网页 |
| `CAFE_STATE` | 可选，例如 `.local/state.enc`。未设置时进程退出即清空业务数据。指定后只允许单个服务进程使用该文件 |
| `CAFE_SNAPSHOT_KEY` | 磁盘模式必填。独立随机 32 字节密钥的标准 Base64 编码，由受控环境注入。禁止与支付密钥、账号口令共用 |

启动时需要老板、销售和已绑定采购人的凭据。新版会话使用 15 分钟加密 JWT。网页续签期 7 天，移动端 30 天，详见[会话协议](../docs/engineering/03-接口设计.md#会话和隐私边界)。配置 CAFE_STATE 时，服务将刷新凭据的摘要、会话标识、账号及有效期等元数据写入同路径加 `.sessions` 后缀的独立文件，权限 0600。重启会更换访问密钥，仍有效的登录可续签恢复。旧客户端的 8 小时会话只保存在内存中。快照每次写入采用新的随机 nonce 和 AES-256-GCM 认证加密，文件权限 0600。快照包含虚构客户、订单、附件及已激活或重设密码的员工口令派生值，不保存明文密码、登录令牌和验证码。`npm run dev` 使用内存模式，每次重新运行都能回到初始数据。

## 订单管理员

老板可邀请角色为 `ORDER_MANAGER` 的员工。受邀员工通过现有验证和激活流程设置自己的密码。内置账号 `orders` 没有绑定手机号，使用环境变量提供的密码。加载旧快照时会补齐此账号，保留原订单、客户归属和已有员工状态。

通过 `POST /api/v1/staff/sessions` 登录后，订单管理员可按通用会话协议续签，只能使用访问令牌调用以下受保护接口。表中路径均以 `/api/v1` 开头。

| 操作 | 接口 |
| --- | --- |
| 查看本人资料 | `GET /staff/profile` |
| 查询全部订单和详情 | `GET /staff/orders`、`GET /staff/orders/{id}` |
| 查看收款状态和物流 | `GET /staff/orders/{id}/payment`、`GET /staff/orders/{id}/parcel` |
| 登记发货 | `POST /staff/orders/{id}/shipment` |
| 退出当前会话 | `DELETE /common/sessions/current` |

仅限服务端已确认全额到账、状态为 `TO_SHIP` 且没有待处理售后的订单发货。首次发货会通知采购人并记录操作人。已发货后重交相同快递公司和运单号不会重复通知，修改运单仍仅限老板。订单管理员不参与客户分配或销售统计，不能开单、收款、操作售后、打印客户联、访问客户档案、商品、消息、报表或管理其他员工。

## 首次联调

1. 采购人在小程序选择花魁 6 袋和黄波旁 4 袋。服务端按 SKU 价格核算应付 ¥1,520，订单显示未付款。销售和老板各收到一条站内消息。
2. 管理端同时使用 `sales` 和 `admin` 登录。老板把白昼咖啡转给自己后，旧单仍归林晓。使用旧客户版本提交时会返回 `CUSTOMER_CHANGED`。刷新客户资料再下单，新单仅通知陈屿一次。
3. 用既有样例单 `YR000086` 体验老板或订单管理员登记发货。新采购单无法人工改成已收款。模拟预支付只生成测试参数。普通开发模式未配置回调，新单保持未付款，取消或超时关闭后释放库存。定时任务每分钟检查满 30 分钟的未付款订单和符合自动收货条件的订单。
4. 测试建档时，可用虚构代码 `91330106MA0YU0002P`、模拟附件编号 `mock-license` 和虚构联系方式。改店名、全角输入或更换销售再次登记，服务仍会返回 `DUPLICATE_CUSTOMER`。个体户必须填写经营者姓名。
5. 在 Swagger 实例中用未绑定采购人核对销售码 `LX0821`（林晓）或 `CY1001`（陈屿）。自助登记或接受邀请都需要与手机号匹配的 `BIND` 凭证。邀请 URL 只指向测试文档，绑定请用 `acceptInvite` 提交邀请编号和凭证。

[本地契约](../contracts/openapi.local.json) 和 [完整契约](../contracts/openapi.json) 均包含 99 项操作，含健康检查和两个回调。现有 [SDK 联调清单](../tools/spec/sdk.json) 为 53 项，含健康检查。库存流水的成功响应头 `X-Stock-Version` 提供下一次手工调整所需版本，预占及释放库存不会推进这一版本。普通业务接口成功返回裸 JSON，失败返回 `{code}`。无权读取的订单和不存在的订单都返回 404。验签并处理成功的回调返回 204。

磁盘模式仅限隔离开发。恢复同一文件需要同一把密钥。错误密钥、明文旧版与篡改内容都会被拒绝，不会重新初始化或覆盖旧文件。请保留原备份，改用新文件验证。请勿把密钥写进项目或前端环境。临时凭据摘要不适用于生产密码库。

## 代码定位

| 要修改的规则 | 实现 |
| --- | --- |
| 请求路径、身份分区与错误映射 | [routes.go](internal/httpapi/routes.go) · [auth.go](internal/httpapi/auth.go) · [http.go](internal/httpapi/http.go) |
| 类型、状态与错误枚举 | [model.go](internal/commerce/model.go) |
| 客户唯一、销售归属与版本 | [credit.go](internal/commerce/credit.go) · [customers.go](internal/commerce/customers.go) |
| 邀请与撤权、门店与证照、附件 | [client.go](internal/commerce/client.go) · [client_store.go](internal/commerce/client_store.go) · [client_file.go](internal/commerce/client_file.go) |
| 商品、库存、配送、报表和导出 | [catalog.go](internal/commerce/catalog.go) · [catalog_inventory.go](internal/commerce/catalog_inventory.go) · [catalog_freight.go](internal/commerce/catalog_freight.go) · [catalog_reports.go](internal/commerce/catalog_reports.go) · [catalog_export.go](internal/commerce/catalog_export.go) |
| 员工、验证码、设备、消息偏好与审计 | [team.go](internal/commerce/team.go) |
| 计价、库存、订单快照、消息去重与发货 | [orders.go](internal/commerce/orders.go) |
| 支付进度、收货、开票、售后与退款 | [fulfill_orders.go](internal/commerce/fulfill_orders.go) · [fulfill_cases.go](internal/commerce/fulfill_cases.go) |
| 第三方查单边界和自动到账判断 | [payment.go](internal/commerce/payment.go) |
| 写事务与可选本地快照 | [store.go](internal/commerce/store.go) |
| 本地开发样例 | [账号与种子数据](internal/commerce/demo.json) · [客户与执照样例](internal/commerce/client_fixtures.json) · [Swagger 请求](../tools/swagger/fixtures.json) |

同一采购账号和 `Idempotency-Key` 重试，相同内容返回原单，内容变化返回 `IDEMPOTENCY_CONFLICT`。一次写事务内完成建单、预留可售量、保存销售快照及写入消息。个别商品不足或快照写入失败时，整次事务回滚。此实现对小型联调数据使用互斥锁和写时复制，每次写入成本随数据量增加。

## 验证

在 `server` 目录运行。`-race` 需要支持竞态检测的平台、CGO 和本机 C 编译器。

```sh
gofmt -l cmd internal
go vet ./...
go test -cover ./...
go test -race ./...
```

订单、库存和客户并发测试见 [orders_test.go](internal/commerce/orders_test.go)。[payment_test.go](internal/commerce/payment_test.go) 通过测试专用查单实现验证金额、币种、商户、订单号、交易号、迟到款和重复入账。[http_test.go](internal/httpapi/http_test.go) 检查角色隔离、非法字段、跨域限制及跨端业务链。

[通知处理器](internal/wechatpay/handler.go) 使用官方 SDK 和测试平台公钥。普通 `npm run dev` 不注册支付、退款回调。Swagger 测试实例配置完整的临时验签材料后启用两个回调，配置不完整时服务拒绝启动。测试无需商户凭据。运行仓库根目录的 `npm run test:go` 可检查模块完整性、竞态、临时 TLS 端口上的并发通知及状态防回退。`npm run test:api` 另验 TypeScript SDK 的 53 项操作，覆盖商品、库存、报表、员工、消息、附件、采购、发货及权限边界。见 [TDD 与隐私保护](../docs/engineering/06-TDD与隐私保护.md)。

## 上线前边界

- 正式环境须接入微信服务端登录、小程序邀请跳转、短信、正式身份管理、分布式会话撤销和登录防滥用。单机上传可验证 PNG/JPEG 内容、摘要和访问范围。模拟编号没有文件内容，OCR 只匹配预置样本。生产须停用模拟编号并接入私有文件服务。
- 付款判断仅存在于服务内部。生产查单适配器须先验证渠道响应，核实订单、商户及全额到账，才可交给 `Reconcile`。任何客户端都没有改写收款状态的入口。正式支付超时须先查单、关闭渠道订单，结果未知时继续核实。`ExpireDemo` 只适用于未向实际渠道发起扣款的测试环境。
- 生产环境需使用数据库事务与唯一索引、独立的账面库存和锁定流水、可重试的通知任务及异常支付对账。站内消息、售后处理、退款状态和开票结果可联调。[管理 App 新订单推送](PUSH.md) 已提供可选的 APNs 发送器和本地模拟验证，默认关闭外发。真实收退款、物流轨迹、电子发票和其他平台的外部推送通道尚未接入。
