# 姜姜好咖啡 · 测试机部署与本机接口联调

所有命令都在本机项目根目录执行。两套环境可以同时使用，数据、账号凭据与会话各自独立。请只使用虚构资料。

| 用途 | 启动方式 | 入口 |
|---|---|---|
| 深圳预发布环境，管理网页与 iOS 共用数据 | `npm run tunnel` | [管理网页](http://127.0.0.1:8000/admin/) · [健康检查](http://127.0.0.1:8000/healthz) |
| 本机隔离调试，模拟采购、履约和支付流程 | `npm run swagger` | [Swagger UI](http://127.0.0.1:18000/docs) · [OpenAPI](http://127.0.0.1:18000/openapi.json) |

## 连接深圳预发布环境

1. 在已配置 SSH 别名 `cafe` 的 Mac 上运行 `npm run tunnel`，保持该终端开启。已有连接可直接复用。
2. 另开交互终端运行 `npm run accounts`，通过 SSH 查看老板 `admin`、销售 `sales` 和订单管理员 `orders` 的测试口令。请勿转发、截图或写进代码。
3. 打开[管理网页](http://127.0.0.1:8000/admin/)或在 [iOS 模拟器](../../apps/staff/iosApp/README.md) 中启动 Debug 版本。模拟器默认连接 `http://localhost:8000`。两端管理同一批客户、库存和订单，操作会影响其他使用者。

Go 以 `staging` 模式运行，仅在 `127.0.0.1:8000` 提供 `/admin/`、业务接口和 `/healthz`。网页请求使用同一源站。此环境使用样例业务数据，未接入真实收退款。服务器不提供 Swagger、模拟验证码、身份切换或验收报告。无需向公网开放管理端口。

## 在本机准备构建和测试环境

准备 Node.js 22 或更新版本、Go 1.24 或更新版本、Python 3.11 或 3.12。浏览器验收还需本机 Chrome。以下依赖只安装在本机。脚本优先使用项目内的 Go 和 Python 虚拟环境，也支持用 `CAFE_PYTHON` 指向自备 Python。

```sh
npm ci
npm run setup
python3 -m venv .local/swagger/venv
.local/swagger/venv/bin/python -m pip install -r tools/swagger/requirements.txt
```

## 发布已提交的版本

提交计划发布的改动并确认 `git status --porcelain` 无输出。部署使用已配置的深圳测试机，需要有权管理该 systemd 服务的 SSH 账号。如需使用其他已配置的 SSH 别名，请为部署、隧道、口令查询和验收终端统一设置 `CAFE_TEST_HOST`。

1. 在本机执行 `npm run deploy:test`。脚本检查契约和发布包规则，在本机隔离环境回归全部接口，再从当前 Git `HEAD` 构建 Linux amd64 版 Go 程序和 Vite 网页。网页使用 `tunnel` 模式与 `/admin/` 基路径。
2. 脚本经 SSH 流式传输发布包并执行部署命令。包内只含 `cafe`、`REVISION`、`jiangjianghao-test.service` 和 `admin/` 构建后的静态资源。远端校验 SHA-256。服务器不保留项目 Git 仓库、源码、部署脚本、Python 虚拟环境或验收报告。
3. 保持 SSH 隧道连接，打开[健康检查](http://127.0.0.1:8000/healthz)，确认返回 `{"status":"ok"}`。在本机执行 `npm run test:management`，通过 Chrome 分别登录老板、销售和订单管理员，核对管理页面、订单归属和角色权限，并检查调试入口未开放。截图保存在本机 `.local/launch/web/`。旧版远端验收报告仅供历史追溯。

systemd 以 `cafe-test` 用户运行 `jiangjianghao-test.service`。当前版本目录为 `/opt/jiangjianghao-test/current`。加密业务快照 `/var/lib/cafe-test/test.enc` 和受限环境配置独立于发布包。重启后原会话失效，已有订单和账号口令保留。第一次发布带发货岗位的版本时，服务器自行生成独立的 `CAFE_ORDER_PASSWORD`，后续发布复用。此值只供预置订单管理员登录。

## 在本机使用 Swagger

运行 `npm run swagger`，打开 [Swagger UI](http://127.0.0.1:18000/docs)。FastAPI 提供离线文档和模拟身份入口，将请求转发给本机 18443 端口的 TLS Go 服务。Go 处理业务、鉴权和测试支付验签。下表按初始样例数据演示。

| 试用步骤 | 可以看到什么 |
|---|---|
| 点击「老板」，展开「管理共用」下的 `staffOrders`，点 Try it out → Execute | 初始共 8 笔，含老板名下的南窗咖啡 |
| 切换为「销售」，重新点 Execute | 只返回林晓归属的订单，初始共 6 笔 |
| 切换为「订单管理员」，执行 `staffOrders` 和 `staffPayment` | 查看全部订单和到账结果。可用样例待发货单 YR000086 试 `ship`，未付款新单返回 409，访问客户和员工接口返回 403。 |
| 切换为「企业采购人」，在「客户小程序」里执行 `miniOrders` | 白昼咖啡自己的订单，初始共 5 笔 |
| 用企业采购人执行 `placeOrder` | 示例为花魁两袋、黄波旁一袋，合计 464 元。新订单为未付款 |
| 切换为销售或老板，执行 `messages` | 两个账号各收到一条下单消息，不能手动确认收款 |
| 用采购人查看 `paymentState`，用老板查看 `staffPayment` | YR000086 已收款待发货，YR000089 已发货。未付款订单下单满 30 分钟会自动关闭 |

手工调试员工登录或重置密码时，保留 Swagger 的默认示例，点击 Execute 后在弹窗中填写测试信息。不要将原文写入 JSON 编辑器。网页和本机测试工具会先获取一次性挑战，再发送密文。需要在仓库根目录安装 Node.js 依赖，以复用同一份 Web Crypto 实现。

切换身份后，旧接口的响应仍是上一次查询结果，请重新点 Execute。页面刷新会清除当前登录，并更新自动生成的幂等键。相同幂等键和请求内容会返回原单。动态字段使用先前响应中的编号、版本号和一次性凭证。点击「查看模拟验证码」只会显示测试进程生成的验证码。真实商户、手机号、客户证件和真实支付数据均不可用于这里。

## 在本机自动回归

`npm run test:swagger` 启动独立的 FastAPI 和 Go 实例（18480、18481），生成临时 TLS 证书、模拟商户密钥和身份。程序从 /openapi.json 读取路由，验证请求和响应结构、状态码、角色范围、库存、幂等和签名回调。测试结束后关闭临时进程。结果写入 `.local/tdd/swagger-results.json`，不记录口令、原始请求体或令牌。支付/退款验收使用生成的测试密钥签名，包含错误签名、金额不符及重复通知。可交互页面没有收款按钮。模拟预支付不会扣款。

启动 `npm run swagger` 后，另开终端运行 `node tools/swagger/browser-check.cjs 18000`，可用 Chrome 验证身份切换和查询。该检查依赖初始示例账号与客户归属。综合回归使用 `npm run test:all`。

正式上线还需要真实登录与短信、商户与退款查单、物流、发票和推送通道，以及生产数据库。详细边界见 [Go 服务说明](../../server/README.md)。
