# 姜姜好咖啡 · 咖啡豆销售系统

**深圳市姜姜好咖啡有限公司**　/　够姜，啱啱好

[四页品牌与三端设计](output/pdf/00-品牌与三端设计.pdf) · [粤语主视觉](output/姜姜好咖啡-粤语主视觉.png) · [可交互设计评审](output/姜姜好咖啡-设计评审.html#brand) · [标志与四款咖啡豆包装](output/品牌素材/)

## 本地开发版 · 2026 年 12 月 18 日

**[交互契约与测试验收](output/姜姜好咖啡-交互与测试验收.html)** · [TDD 与隐私保护](docs/engineering/06-TDD与隐私保护.md) · [自动化结果](output/acceptance.json)

本轮为小程序、网页和共享管理 App 建立 48 项输入输出契约。使用 `npm run test:all` 执行完整回归。运行环境、端口和红灯记录见验收说明。

[研发与设计评审](output/姜姜好咖啡-研发与设计评审.html) 可离线打开。选一张设计稿，在右侧查看对应接口，也可以按角色和实现状态搜索。包含 166 张设计与状态、84 项接口设计，当前 Go 服务实现 17 项（含健康检查）。

- [技术选型](docs/engineering/01-技术选型.md) · [代码规范与六项原则](docs/engineering/02-代码规范.md) · [API 设计](docs/engineering/03-接口设计.md) · [接口与页面对照](docs/engineering/04-接口清单.md) · [联调指南](docs/engineering/05-联调指南.md)
- [KMP 三端管理 App](apps/staff/README.md) · [React 管理网页](apps/web/README.md) · [原生微信小程序](apps/mini/README.md) · [Go 后端](server/README.md)
- [已实现的本机 OpenAPI](contracts/openapi.local.json) · [完整 OpenAPI 设计](contracts/openapi.json)

首次在新设备使用时，安装 Node.js 与 Go，在根目录依次执行 `npm ci`、`npm run setup`。本机开发运行 `npm run dev`。管理账号 admin 和 sales 的临时密码只在交互终端显示，重定向和 CI 日志中不显示。临时数据仅供本机使用。微信客户端、设备和真实支付接入限制见联调指南。

使用 `npm run review` 重新生成评审文件，`npm run test:core` 检查接口、网页与小程序。移动端的编译和测试见 KMP 工程。服务端不接受任何管理身份下单或改写收款。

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

以上设计和示例数据用于评审。静态三端设计可浏览各个状态，鸿蒙管理端可操作本地 Mock 数据。未接入真实微信小程序、服务器、推送、支付或物流。旧版页面编号保留空号，便于查阅历史评审记录。

## 编辑与再导出

查看交付物无需以下步骤。名称、口号和颜色配置见 [品牌资源](brand/identity.json)，标志与应用图标分别在 brand/mark.svg 和 brand/icon.svg。主视觉由 src/campaign.js 输出，商品包装由 src/components.js 生成，移动端在 src/mobile.js 和 src/mobile.css，管理系统在 src/web.js 和 src/web.css，评审导航在 src/viewer.js 和 src/viewer.css。源文件使用 UTF-8。

在有 Node.js 22 或以上版本的环境中安装 package.json 的依赖，运行 npm run build 重新生成离线评审页。PDF 与 PNG 导出使用本机 Chrome，建议使用有苹方的 macOS。依次运行 node src/prd.cjs、node src/print-diagrams.cjs、node src/print-mobile.cjs、node src/print-web.cjs、node src/export-png.cjs 和 node src/print-brand.cjs。页面检验可运行 node src/check.cjs 和 node src/review-test.cjs。图谱的矢量版可用 python3 diagrams/source/redraw.py 重绘，该命令会覆盖 diagrams 中同名 SVG 和 Mermaid 文件。图标授权见 src/LICENSE-lucide.txt。
