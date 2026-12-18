# 姜姜好咖啡 · 接口联调

## 直接试深圳测试机

在已配置 SSH 别名 `cafe` 的电脑上，从项目根目录运行 `npm run tunnel` 并保留该终端。已有隧道时直接打开 [Swagger UI](http://127.0.0.1:8000/docs)、[远端验收报告](http://127.0.0.1:8000/checks) 或 [OpenAPI](http://127.0.0.1:8000/openapi.json)。页面顶端会显示 Git 提交号。本机启动的服务显示 local，两者都使用本机 8000 端口，同一时间只能选一个。

| 试用步骤 | 可以看到什么 |
|---|---|
| 点击「老板」，展开「管理共用」下的 `staffOrders`，点 Try it out → Execute | 初始共 8 笔，含老板名下的南窗咖啡 |
| 切换为「销售」，重新点 Execute | 只返回林晓归属的订单，初始共 6 笔 |
| 切换为「企业采购人」，在「客户小程序」里执行 `miniOrders` | 白昼咖啡自己的订单，初始共 5 笔 |
| 用企业采购人执行 `placeOrder` | 示例为花魁两袋、黄波旁一袋，合计 464 元。新订单为未付款 |
| 切换为销售或老板，执行 `messages` | 两个账号各收到一条下单消息，不能手动确认收款 |
| 用采购人查看 `paymentState`，用老板查看 `staffPayment` | YR000086 已收款待发货，YR000089 已发货。未付款订单下单满 30 分钟会自动关闭 |

切换身份后，旧接口的响应仍是上一次查询结果，请重新点 Execute。页面刷新会清除当前登录，并更新自动生成的幂等键。相同幂等键和请求内容会返回原单。动态字段使用先前响应中的编号、版本号和一次性凭证。点击「查看模拟验证码」只会显示测试进程生成的验证码。真实商户、手机号、客户证件和真实支付数据均不可用于这里。

Go 处理业务、鉴权和支付验签。FastAPI 托管离线 Swagger 资源，按冻结契约转发原始请求。四个身份按钮只属于联调工具。测试机只在回环地址监听，入口通过 SSH 隧道访问。测试状态在服务器以加密快照保留，重启后登录失效，已有测试订单保留。8 笔示例只在首次建库时写入。

## 管理网页与 iOS

隧道建立后访问 [管理网页](http://127.0.0.1:8000/admin/)，或从 iPhone 模拟器打开姜姜好咖啡。在项目根目录使用交互终端运行 `npm run accounts` 查看两套测试登录信息。仅显示测试老板和销售的凭据。请勿转发密码或将其写入前端配置。服务重启后密码保持不变，会话令牌失效。

远端网页由已提交源码以 Vite tunnel 模式构建，挂载在 /admin/ 下，API 使用同一回环源站。正式构建仍要求 HTTPS。无须把测试机的管理端口对公网开放。

## 本机复跑

需 Python 3.11 或 3.12、Go 1.24 及以上。优先使用项目内的 Go 和虚拟环境，也支持用 `CAFE_PYTHON` 指向自备 Python。

```sh
python3 -m venv .local/swagger/venv
.local/swagger/venv/bin/python -m pip install -r tools/swagger/requirements.txt
npm run test:swagger
npm run swagger
```

`npm run test:swagger` 启动独立的 FastAPI 和 Go 实例（18480、18481），生成临时 TLS 证书、模拟商户密钥和身份。程序从 /openapi.json 读取路由，验证请求和响应结构、状态码、角色范围、库存、幂等和签名回调。测试结束后关闭临时进程。结果写入 `.local/tdd/swagger-results.json`，不记录口令、原始请求体或令牌。支付/退款验收使用生成的测试密钥签名，包含错误签名、金额不符及重复通知。可交互页面没有收款按钮。模拟预支付不会扣款。

`npm run swagger` 启动本机交互服务（8000、18443）。另开一个终端运行 `node tools/swagger/browser-check.cjs` 可用 Chrome 实际点选身份和查询数据。这个检查要求保留示例账号和客户归属。综合回归使用 `npm run test:all`。

## 部署已提交的版本

`npm run deploy:test` 针对已配置的深圳测试机。可用 `CAFE_TEST_HOST` 指定另一个配置相同的 SSH 别名。脚本从当前 Git HEAD 提取代码，有未提交的服务端改动会终止。它从已提交的代码构建 React 网页和 Linux amd64 二进制包，上传并校验 SHA-256，然后以受限用户在服务器上用临时数据运行完整接口验收。通过后切换版本，重启并检查健康状态、页面版本和验收报告。启动检查失败且之前有可用版本时恢复原服务链接。不会自动回退数据结构。验收结果复制到本机 output 目录。

- 服务名为 `jiangjianghao-test.service`，使用系统用户 `cafe-test`。当前版本在 `/opt/jiangjianghao-test/current`，数据文件为 `/var/lib/cafe-test/test.enc`。密钥在受限的系统环境文件中独立保存。
- 远端需预置 `/opt/jiangjianghao-test/venv` 及同目录的 requirements.txt，与本目录锁定版本一致。依赖变更时先准备匹配的环境。部署需要有权管理该 systemd 服务的 SSH 账号。
- 无需切换版本即可复跑远端验收。以下命令在隔离端口和临时数据上执行，不会覆盖部署报告或试用数据。

```sh
ssh cafe 'cd /opt/jiangjianghao-test/current && runuser -u cafe-test -- /opt/jiangjianghao-test/venv/bin/python -B tools/swagger/main.py verify --binary ./cafe --report /var/lib/cafe-test/check.json'
```

正式上线还需要真实登录与短信、商户与退款查单、物流、发票和推送通道，以及生产数据库。详细边界见 [Go 服务说明](../../server/README.md)。
