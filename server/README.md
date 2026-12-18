# 姜姜好咖啡 Go 服务 · 本机联调

服务只监听本机回环地址。当前实现覆盖客户建档、归属转交、小程序采购、站内新单消息，以及老板为待发货订单登记物流。请只使用虚构数据。

## 启动

联调网页和小程序时，先在项目根目录与 `apps/web`、`apps/mini` 各执行一次 `npm ci`，然后从项目根目录运行下列命令。启动器会生成本次使用的随机管理密码和采购凭据，退出后失效。

```sh
node tools/local.cjs
```

打开 [React 管理网页](http://127.0.0.1:5173)。原生微信小程序开发包位于 `apps/mini/dist/dev/mp-weixin`，请通过微信开发者工具导入。管理 App 使用 Kotlin Multiplatform（KMP）方案，共用管理网页的 `/api/v1/staff` 接口。设备回环地址通常指向设备自身，真机联调需另外准备可访问的测试服务。

单独开发服务时，进入 `server` 目录，使用 Go 1.23 以上工具链。项目内已安装工具链时，第一行会优先使用它。以下命令适用于 macOS 的 zsh 或 bash。

```sh
export PATH="$PWD/../.tools/go/bin:$PATH"
export GOCACHE="$PWD/.local/build"
export CAFE_ADMIN_PASSWORD="$(openssl rand -hex 16)"
export CAFE_SALES_PASSWORD="$(openssl rand -hex 16)"
export CAFE_BUYER_CODE="$(openssl rand -hex 16)"
go run ./cmd/cafe
```

另一个终端执行 `curl -fsS http://127.0.0.1:8080/healthz`，正常返回 `{"status":"ok"}`。用 Ctrl+C 停止。独立运行时，在 `apps/mini` 运行 `npm run build:dev`，使用同一次启动的 `CAFE_BUYER_CODE` 和指向本地 Go 服务的 `CAFE_API_BASE_URL`。真实微信登录未接入，请勿把这些变量用于发版。

| 环境变量 | 用途 |
| --- | --- |
| `CAFE_ADMIN_PASSWORD` | 管理账号 `admin` 的临时密码，陈屿可查看全团队和本人业务 |
| `CAFE_SALES_PASSWORD` | 销售账号 `sales` 的临时密码，林晓只看本人客户和本人历史订单 |
| `CAFE_BUYER_CODE` | 本地采购凭据，对应白昼咖啡的苏晴 |
| `CAFE_PORT` | 可选，默认 8080。本机浏览器跨域仅允许管理网页 5173 |
| `CAFE_STATE` | 可选，例如 `.local/state.enc`。未设置时进程退出即清空业务数据。指定后只允许单个服务进程使用该文件 |
| `CAFE_SNAPSHOT_KEY` | 磁盘模式必填。独立随机 32 字节密钥的标准 Base64 编码，由受控环境注入。禁止与支付密钥、账号口令共用 |

管理密码和采购凭据缺失时，服务拒绝启动。会话只保存在内存中，有效期 8 小时。快照每次写入采用新的随机 nonce 和 AES-256-GCM 认证加密，文件权限 0600，包含虚构的客户和订单，不含密码和会话。启动器使用内存模式，每次重新运行都能回到初始数据。

## 首次联调

1. 采购人在小程序选择花魁 6 袋和黄波旁 4 袋。服务端按 SKU 价格核算应付 ¥1,520，订单显示未付款。销售和老板各收到一条站内消息。
2. 管理端同时使用 `sales` 和 `admin` 登录。老板把白昼咖啡转给自己后，旧单仍归林晓。使用旧客户版本提交时会返回 `CUSTOMER_CHANGED`。刷新客户资料再下单，新单仅通知陈屿一次。
3. 用既有样例单 `YR000086` 体验老板登记发货。新采购单无法人工改成已收款。当前没有微信支付通道，新单将保持未付款，预留库存满 30 分钟后由每分钟运行的本地任务释放。
4. 测试建档时，可用虚构代码 `91330106MA0YU0002P`、模拟附件编号和虚构联系方式。改店名、全角输入或更换销售再次登记，服务仍会返回 `DUPLICATE_CUSTOMER`。个体户必须填写经营者姓名。

[本地 OpenAPI 契约](../contracts/openapi.local.json) 与服务的 17 项操作（含存活探针）对应。完整规划另见 [OpenAPI 设计](../contracts/openapi.json)。业务接口成功返回裸 JSON，失败返回 `{code}`。无权读取的订单和不存在的订单都返回 404。

磁盘模式仅限隔离开发。恢复同一文件需要同一把密钥。错误密钥、明文旧版与篡改内容都会被拒绝，不会重新初始化或覆盖旧文件。请保留原备份，改用新文件验证。请勿把密钥写进项目或前端环境。临时凭据摘要不适用于生产密码库。

## 代码定位

| 要修改的规则 | 实现 |
| --- | --- |
| 请求路径、身份分区与错误映射 | [routes.go](internal/httpapi/routes.go) · [auth.go](internal/httpapi/auth.go) · [http.go](internal/httpapi/http.go) |
| 类型、状态与错误枚举 | [model.go](internal/commerce/model.go) |
| 客户唯一、销售归属与版本 | [credit.go](internal/commerce/credit.go) · [customers.go](internal/commerce/customers.go) |
| 计价、库存、订单快照、消息去重与发货 | [orders.go](internal/commerce/orders.go) |
| 第三方查单边界和自动到账判断 | [payment.go](internal/commerce/payment.go) |
| 写事务与可选本地快照 | [store.go](internal/commerce/store.go) |
| 本地开发样例 | [demo.json](internal/commerce/demo.json) |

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

[通知处理器](internal/wechatpay/handler.go) 使用官方 SDK 和指定的平台公钥。仅在独立 TLS 测试中装配，不注册到开发服务。测试无需商户凭据。运行仓库根目录的 `npm run test:go` 可检查模块完整性、竞态、临时 TLS 端口上的并发通知及状态防回退。见 [TDD 与隐私保护](../docs/engineering/06-TDD与隐私保护.md)。

## 上线前边界

- 当前只有已绑定的本地采购身份。正式环境须接入微信服务端登录、采购人邀请绑定、管理密码安全存储、分布式会话撤销和登录防滥用。`licenseRef` 当前仅为模拟编号，正式使用须绑定有权访问的执照文件。
- 付款判断仅存在于服务内部。生产查单适配器须先验证渠道响应，核实订单、商户及全额到账，才可交给 `Reconcile`。任何客户端都没有改写收款状态的入口。正式支付超时须先查单、关闭渠道订单，结果未知时继续核实。`ExpireDemo` 只适用于完全没有发起渠道支付能力的本机环境。
- 生产环境需使用数据库事务与唯一索引、独立的账面库存和锁定流水、可重试的通知任务及异常支付对账。当前站内消息在客户端请求时可见，外部推送、售后和退款仍待接入。
