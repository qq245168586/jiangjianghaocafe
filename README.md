# 姜姜好咖啡 · 商品销售系统

**深圳市姜姜好咖啡有限公司**　/　够姜，啱啱好

[四页品牌与三端设计](output/pdf/00-品牌与三端设计.pdf) · [粤语主视觉](output/姜姜好咖啡-粤语主视觉.png) · [可交互设计评审](output/姜姜好咖啡-设计评审.html#brand) · [标志与四款咖啡豆包装](output/品牌素材/)

## 设备会话与团队知识库

[管理 App](apps/staff/README.md#三端登录与原生安全存储) 的 iOS、Android、鸿蒙共用 KMP 会话协议，原生安全存储按设备及 HTTPS 源站隔离。App 30 天、浏览器 7 天，成功续签后重新计时。查看[三端验收](docs/qa/device-session/README.md)与[接口设计](docs/engineering/03-接口设计.md#会话和隐私边界)。

管理网页支持紧凑商品视图和团队知识库。老板可以编辑图文及表格，销售可以按关键词检索正文。查看[知识库验收](docs/qa/knowledge-and-sessions/README.md)和[首屏测量](docs/qa/catalog-density/README.md)。

## 商品管理与三端验收 · 2026 年 12 月 20 日

[本轮报告与全部用例](docs/qa/2026-12-20/README.md) · [商品规则](docs/产品需求文档.md) · [接口契约](docs/engineering/03-接口设计.md)

在获准的测试网络可直接打开 [HTTPS 管理网页](https://cafe-test.infintraining.work/admin/)，iOS 模拟器选择 [CafeStaffHost-Test](apps/staff/iosApp/README.md)。老板可维护品类、编辑商品描述和属性、设定每个规格的价格及库存。库存留空时隐藏数量，填 0 时显示售罄。

### 早期验收结果 · 2026 年 12 月 18 日

**[交互契约与测试验收](output/姜姜好咖啡-交互与测试验收.html)** · [TDD 与隐私保护](docs/engineering/06-TDD与隐私保护.md) · [自动化结果](output/acceptance.json)

**服务端已在本机隔离环境实现并验证 99 项 OpenAPI 操作**，包含健康检查及支付、退款两个签名回调。深圳预发布环境运行 Go 服务，供管理网页和 iOS 共用。两套环境的数据独立，均使用虚构资料，未接入真实收付款。

### 通过 SSH 隧道调试

1. 在配置好 SSH 别名 `cafe` 的 Mac 上进入项目根目录，运行 `npm run tunnel` 并保留终端。若隧道已连接，直接进入下一步。
2. 另开交互终端运行 `npm run accounts`，通过 SSH 查看老板 `admin`、销售 `sales` 和订单管理员 `orders` 的测试口令。请勿转发或写入脚本。
3. 打开 [管理网页](http://127.0.0.1:8000/admin/) 或启动 [iOS 模拟器 Debug 应用](apps/staff/iosApp/README.md)。二者共用测试机数据。老板可查看全团队，销售只看自己负责的业务。

老板和销售可在两端查看业绩、商品目录与订单、管理客户、同步消息。老板还能管理商品与规格、上下架商品和登记发货。网页另支持执照上传、邀请采购人和员工、导出报表。订单管理员可登记已付款订单的物流。请只使用虚构资料。

### 部署与验收

1. 提交改动并确认 Git 工作区干净。在本机项目根目录运行 `npm run deploy:test`，从当前 `HEAD` 构建 Linux 版 Go 程序和管理网页。发布包只含 `cafe`、`REVISION`、systemd 服务配置和 `admin/` 静态资源。部署命令通过 SSH 流式执行。服务器不保留项目 Git 仓库、源码、Python 虚拟环境或验收报告。
2. 保持 SSH 隧道连接，打开[健康检查](http://127.0.0.1:8000/healthz)，在本机运行 `npm run test:management` 验收当前部署。旧版远端验收报告只记录当时的结果。

### 开发和回归

按 [Swagger 启动与测试指南](tools/swagger/README.md) 准备环境，在项目根目录运行以下命令。

| 用途 | 命令 | 验证范围 |
|---|---|---|
| 本机调试 | `npm run swagger` | 在本机 [Swagger UI](http://127.0.0.1:18000/docs) 选择模拟身份。FastAPI 将请求转给本机 Go，可与 SSH 隧道同时运行。 |
| 连接深圳测试机 | `npm run tunnel` | 通过 SSH 别名 `cafe` 连接回环端口 8000，仅提供[管理网页](http://127.0.0.1:8000/admin/)、业务接口和[健康检查](http://127.0.0.1:8000/healthz)。 |
| 全量接口回归 | `npm run test:swagger` | 用独立数据逐项检查 99 个操作。 |
| SDK 联调 | `npm run test:api` | [现有联调清单](tools/spec/sdk.json)中的 53 项，含健康检查。 |
| 综合回归 | `npm run test:all` | 包含服务端测试以及小程序、网页和共享管理 App 的 87 项输入输出契约、169 个用例。 |

客户端尚未覆盖全部服务端功能，实际可操作范围见[联调指南](docs/engineering/05-联调指南.md)。

[研发与设计评审](output/姜姜好咖啡-研发与设计评审.html) 可离线打开。选一张设计稿，在右侧查看对应接口，也可以按角色和实现状态搜索。包含 166 张设计与状态、85 项接口设计。

- [技术选型](docs/engineering/01-技术选型.md) · [代码规范与六项原则](docs/engineering/02-代码规范.md) · [API 设计](docs/engineering/03-接口设计.md) · [接口与页面对照](docs/engineering/04-接口清单.md) · [联调指南](docs/engineering/05-联调指南.md)
- [KMP 三端管理 App](apps/staff/README.md) · [React 管理网页](apps/web/README.md) · [原生微信小程序](apps/mini/README.md) · [Go 后端](server/README.md)
- [已实现的本机 OpenAPI](contracts/openapi.local.json) · [完整 OpenAPI 设计](contracts/openapi.json)

首次在新设备联调客户端时，安装 Node.js 22 或以上版本、Go 1.24 或以上版本，在根目录依次执行 `npm ci`、`npm run setup`。本机开发运行 `npm run dev`。管理账号 admin、sales 和 orders 的临时密码只在交互终端显示，重定向和 CI 日志中不显示。这个开发进程与 Swagger 测试实例的数据各自独立，默认不启用支付和退款通知。微信客户端、设备和真实支付接入限制见联调指南。

使用 `npm run review` 重新生成评审文件，`npm run test:core` 检查接口、网页与小程序。移动端的编译和测试见 KMP 工程。服务端不接受任何管理身份下单或改写收款。

## 发货工作台

- 网页「员工管理」可邀请销售或订单管理员。当前测试机使用预置账号，真实短信激活未接通。
- 订单管理员登录网页或 iOS 后直接看到待发货列表，可按订单状态筛选。打开订单核对实付，填写物流公司和运单号。销售只能查看自己订单的进度。核实收款和更新状态均由服务器完成。
- 订单管理员不参与客户分配，不能进入客户档案、商品、团队业绩或员工管理。更正运单、处理售后和退款的接口仍限老板。参见 [岗位授权清单](server/README.md#订单管理员)。

## 既有原型与产品设计

V1.3 小团队版　2026 年 12 月 18 日

**绑定客户 → 客户在小程序下单 → 销售和老板收到通知。** 老板可以自己负责客户。老板兼任销售时只收到一条提醒。

## 直接体验

- 历史鸿蒙网页模型与单独 ArkTS 样例保留在原工作区，独立于当前管理 App。当前源码交付包只附带 DevEco 环境脚本。
- [三端离线设计评审](output/姜姜好咖啡-设计评审.html) 包含 166 张界面和状态。点「按业务流程演示」下的卡片查看连续步骤。点「试改店名，体验查重」可查看同执照去重效果。

## 常用操作

1. **绑定客户**。员工保存后客户自动归本人。老板默认绑定给自己，也可指定其他销售。公司与个体户均按营业执照的统一社会信用代码查重，保存即生效。
2. **我的客户**。老板可直接选择本人名下客户，也可查看全团队。客户转交后，已有订单和业绩仍归原销售。
3. **小程序下单**。采购人在微信小程序选豆、下单、付款和复购。销售和老板在管理端查看消息和订单。未付款时无法发货。服务器核实全额到账后，订单自动变为「待发货」，老板可以登记发货。

## 设计交付

| 内容 | 入口 |
| --- | --- |
| 产品需求 | [阅读版](output/pdf/01-产品需求文档.pdf) · [可编辑原稿](docs/产品需求文档.md) |
| 角色、数据、业务关系和时序 | [9 张图](output/pdf/02-业务关系与交互时序.pdf) · [SVG 和 Mermaid 源文件](diagrams/) |
| 采购人 | [小程序 43 张界面](output/pdf/03-微信小程序设计稿.pdf) |
| 销售与老板 | [iOS 71 张界面](output/pdf/04-iOS管理端设计稿.pdf) · [Web 52 张界面](output/pdf/05-Web管理系统设计稿.pdf) |
| 逐页查看 | [三端预览](output/三端设计预览.png) · [页面索引](docs/页面索引.md) · [单页图片](output/png/) |

以上设计和示例数据用于评审。静态三端设计可浏览各个状态，历史鸿蒙管理端原型可操作本地 Mock 数据。这些离线原型未连接 Go 服务、真实微信账号、推送、支付或物流。旧版页面编号保留空号，便于查阅历史评审记录。

## 编辑与再导出

查看交付物无需以下步骤。名称、口号和颜色配置见 [品牌资源](brand/identity.json)，标志与应用图标分别在 brand/mark.svg 和 brand/icon.svg。主视觉由 src/campaign.js 输出，商品包装由 src/components.js 生成，移动端在 src/mobile.js 和 src/mobile.css，管理系统在 src/web.js 和 src/web.css，评审导航在 src/viewer.js 和 src/viewer.css。源文件使用 UTF-8。

在有 Node.js 22 或以上版本的环境中安装 package.json 的依赖，运行 npm run build 重新生成离线评审页。PDF 与 PNG 导出使用本机 Chrome，建议使用有苹方的 macOS。依次运行 node src/prd.cjs、node src/print-diagrams.cjs、node src/print-mobile.cjs、node src/print-web.cjs、node src/export-png.cjs 和 node src/print-brand.cjs。页面检验可运行 node src/check.cjs 和 node src/review-test.cjs。图谱的矢量版可用 python3 diagrams/source/redraw.py 重绘，该命令会覆盖 diagrams 中同名 SVG 和 Mermaid 文件。图标授权见 src/LICENSE-lucide.txt。
