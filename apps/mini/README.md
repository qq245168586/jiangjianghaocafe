# 姜姜好咖啡采购 · 原生微信小程序

本工程使用微信原生 Page、Component、WXML、WXSS 与 TypeScript。选豆、商品详情、购物袋、确认订单、订单列表、订单详情和我的共七页。客户可以直接购买一种豆，也可多款合单。结算显示客户、地址、联系人与归属销售。订单状态由服务端返回，复购会把现售规格放回购物袋。

## 运行与验证

[交互契约与 TDD 记录](TDD.md) 提供 62 个交互用例、1 项资源检查和真实 Go 联调的覆盖说明。页面输入、输出与组件事件见 [contracts.json](contracts.json)。

在项目根目录和小程序目录安装各自依赖。推荐使用 Node.js 22 或更新版本，保留 [共享客户端](../../packages/client/index.ts) 与 [Go 工程](../../server/README.md) 的相对位置。小程序没有第三方运行时依赖。

```sh
cd apps/mini
npm ci
npm run format:check
npm test
```

`npm test` 先用 TypeScript 严格检查，再通过微信的 WCC 和 WCSC 离线编译 WXML 与 WXSS。测试需要本机 Go 1.23 或更新版本。首次运行会在 `dist/checks` 编译独立的临时服务，只监听 127.0.0.1 的 18082 端口，运行结束时自动退出。微信编译工具的 macOS 二进制文件为 x86_64，本机已通过编译。安装时的 glob 和 inflight 弃用提示来自开发工具 miniprogram-compiler 的传递依赖，编译产物不包含这些包。

测试以 Node 模拟微信存储、网络适配和页面生命周期，执行七个原生页面及编译后的 WXML 渲染函数。订单经由真实 Go 接口创建。覆盖分类、搜索、未见过的 SKU、建单双击、首个成功响应丢失、重开结算后重试、仅生成一笔未付款订单、复购和直接下单互不影响。未用微信开发者工具或真机验证触控和视觉布局。

## 本地开发包

使用 Node.js 22 或以上版本。可在本目录新建 Git 忽略的 `.env.local`，仅填写一行 `MINI_APP_ID=<你的小程序 AppID>`。开发包会读取此项，未配置时使用游客标识。直接运行构建脚本时，进程中的 `MINI_APP_ID` 优先。自动化检查和正式构建均不读取此文件。请勿在小程序内配置 AppSecret、商户密钥或真实客户凭据。

推荐先在仓库根目录、`apps/web` 和 `apps/mini` 分别执行一次 `npm ci`，然后从根目录运行 `node tools/local.cjs`。它会启动本机 Go 服务、生成临时账号并自动构建微信开发包。微信开发者工具导入 `apps/mini/dist/dev/mp-weixin` 后，就可以一边在小程序下单，一边查看管理网页的订单与站内消息。

单独开发时，在同一个已设置临时 `CAFE_BUYER_CODE` 的 shell 环境中，按 [服务端说明](../../server/README.md) 启动本机 Go 服务，再在本目录执行以下命令。环境变量名称见 `.env.example`，服务地址和临时采购码只读取进程环境。

```sh
export CAFE_API_BASE_URL="http://127.0.0.1:${CAFE_PORT:-8080}"
npm run build:dev
```

用微信开发者工具导入 `dist/dev/mp-weixin`。开发包仅接受回环地址，允许模拟器访问临时本机 HTTP 接口。凭据为本次联调的一次性环境配置，不可放入正式包或提交。更换服务端临时码后重新构建。真机上的回环地址指向手机自身。

## 模拟器连接远端测试数据

在仓库根目录运行 `npm run tunnel`，再另开终端运行 `npm run mini:linked`。启动器自动读取本机 AppID、生成临时访问码并构建联调包。用微信开发者工具导入 `apps/mini/dist/linked/mp-weixin`。两小时后重跑联调命令并重新编译。仅限电脑模拟器，勿上传或提交。参见[远端数据与验收](../../tools/showcase/README.md)。

豆单、购物袋、结算和订单明细都通过同一代理读取 `/media/products/{artworkKey}.png`。只接受 [图片清单](scripts/artwork.cjs) 里的键，未知键显示品牌标志。包内只保留界面资源，断开代理后请求失败会提示重试。联调包的购物袋和待重试订单与本地开发包分开保存。

## 手机离线预览

在小程序目录执行 `npm run build:phone`。这会从 `.env.local` 读取 AppID，为 `dist/phone/mp-weixin` 单独生成可扫码预览的七页样例。脚本检查请求、登录、支付、凭据和重复下单，成功后才替换上一次预览目录。请把自己的 IDE 设置放在构建目录以外。

此包内置四款样品和虚构客户。订单留在手机本地，管理端不会收到消息，无法收款或发货。仅供内部预览，禁止提交此包审核或发布。头像图稿见[微信头像](../../brand/wechat/README.md)。

## 正式构建边界

`npm run build` 输出 `dist/build/mp-weixin`。构建忽略临时采购码，登录走 `wx.login`。未配置 `MINI_APP_ID` 时以本地工具游客标识完成编译，未配置 HTTPS 服务地址时禁止网络调用。该阶段暂不连接正式域名、真实微信身份或支付，不能直接上架。接入时须配置 AppID、HTTPS 请求域名以及服务端微信登录凭证交换、采购绑定、支付和通知。

### 客户登录与自动续签

正式 HTTPS 构建在首次访问客户数据时调用 `wx.login`，以 `X-Session-Mode` 的 `mini` 模式取得响应头中的访问令牌和续签令牌。两者只保留在运行内存中。冷启动后重新静默登录。开发包和本机联调包继续使用临时采购码，便于在本地测试。

已登录请求收到 401 时，小程序向 `POST /api/v1/common/sessions/refresh` 发送续签令牌和会话模式。同一批并发请求只续签一次。核对买家身份后，原请求最多重试一次，下单沿用原提交标识。身份变化、凭据缺失或续签被拒绝时停止请求，等待重新登录。商品列表公开读取，不附带凭据。

在小程序目录运行 `node --test tests/session.test.cjs`，可独立验证并发续签、响应延迟、下单防重、账号隔离和冷启动。

## 代码导航

| 文件 | 职责 |
| --- | --- |
| `src/app.json`、`pages/*.json` | 注册七个页面、原生导航与标签栏。 |
| `src/zh-CN.json`、`src/resources.ts`、`src/app.wxss` | 文案、图标、视觉变量。推荐、分类、处理法、价格和名称由服务端提供。插画使用 artworkKey，未知值回退品牌图。 |
| `src/components/` | 收货地址、订单明细、数量步进及重试反馈。 |
| `src/service.ts` | 把 wx.request 注入 createMiniClient，保持会话只在内存中。 |
| `src/cart.ts`、`src/presentation.ts` | 购物袋、复购、金额与重量格式、库存校验、提交标识持久化。 |
| `src/pages/checkout.ts` | 下单只传客户版本、规格、数量、预期单价。结果不明时按采购人找回原请求，避免重复扣货。 |

需要重新生成插图时，在仓库根目录安装设计工具依赖后，从本目录执行 `node scripts/assets.cjs`。标志和主色取自 [品牌资源](../../brand/identity.json)，四款包装和山脊插画复用 [设计稿组件](../../src/components.js)。商城首页显示品牌简称，「我的」页将运营公司全称和采购客户信息分开显示。变更品牌后需同步更新文案资源与导航颜色，并运行 `npm test` 复核。图标见 [Lucide 许可](LICENSE-lucide.txt)。
