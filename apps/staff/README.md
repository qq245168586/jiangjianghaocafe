# 姜姜好咖啡管理 App

Kotlin Multiplatform 与 Compose Multiplatform 共用 [业务模块与 UI](composeApp/src/commonMain/kotlin/cafe)。Android、iOS 使用上游 Kotlin 2.2.21 和 Compose 1.9.2。鸿蒙使用配套的 CPF Kotlin 2.2.21-1.3.0、Compose 1.9.2-1.3.0 与同版本 OHPM 渲染库。鸿蒙 Gradle 工程放在 `ark/`，直接引用同一份 commonMain。独立构建目录用于隔离插件、目标平台与依赖仓库。

[iOS 调试版](iosApp/README.md) 启动时可选择 HTTPS 测试站。模拟器另有开发环境，可在仓库根目录运行 `npm run tunnel` 保持连接，用另一个终端运行 `npm run accounts` 查看隧道测试账号。

## 老板和销售

概览、订单、客户、商品、消息共用同一套页面。权限由登录会话决定，Go 服务按角色和客户归属再次校验。只有客户在小程序提交订单，收款结果由服务端核验。

| 入口 | 老板 | 销售 |
| --- | --- | --- |
| 概览 → 报表 | 按销售查看团队，导出销售、订单和发票 | 查看本人业绩，导出本人销售和订单 |
| 概览 → 员工管理 | 邀请销售和订单管理员，按归属查看客户 | 无入口 |
| 订单 | 全部订单，已全额到账的待发货单可登记物流 | 仅查看本人订单、付款与物流 |
| 客户 | 建档查重、上传执照、识别后修正、转交、邀请采购人 | 建档、上传执照、识别后修正、管理及邀请本人客户 |
| 商品 | 上传图片、新建和编辑豆款及规格、上架、下架、库存预警、批次与库存流水 | 只读在售商品 |
| 消息 → 开启通知 | 所有新订单，自己绑定的客户只提醒一次 | 本人绑定客户的新订单 |

概览支持查看近 7、14、30 天已付款订单趋势。报表按查询周期显示扣除退款后的净销售。导出使用各平台文件选择器。

### 新单通知

首次同步收件箱只建立基线，后续新增未读消息才提醒。点击系统通知后先核对当前收件人，再查看订单。退出时清理本机提醒及会话。iOS 真机需要配置 [APNs 和签名](../../server/PUSH.md)。未配置时，以及 Android 和鸿蒙当前版本，依靠应用运行时的同步和系统本地通知。消息页会显示可用的提醒方式。

订单管理员登录后直接进入[发货工作台](composeApp/src/commonMain/kotlin/cafe/Dispatch.kt)。默认展示已收款待发货订单，可按状态、订单号、客户、销售、商品或运单查询全部订单。此身份只加载本人资料与履约所需订单、收款及物流信息，不访问客户、豆单、消息和经营数据。订单详情由服务器确认全额收款、状态为待发货时，订单管理员或老板可填写承运商和运单号。销售只能查看。

登录时先匿名读取一次性挑战和接收方公钥，再以 JWE 紧凑格式封装账号、密码。请求体只有 `envelope` 一个字段。共享层生成受保护的头和五段格式，JVM 和 Android 使用 JCA，iOS 使用 Security 和 CryptoKit，鸿蒙使用 CryptoArchitectureKit。挑战、公钥或加密失败时终止登录。客户端须与支持 `GET /api/v1/staff/login-challenge` 的 Go 版本一同升级。正式环境仍须使用 HTTPS 保护公钥下发和后续会话。

## 三端登录与原生安全存储

[iOS、Android、鸿蒙的登录与业务请求](composeApp/src/commonMain/kotlin/cafe/StaffApi.kt) 使用同一套 [KMP 设备会话](composeApp/src/commonMain/kotlin/cafe/DeviceSessions.kt)。登录及续签固定发送 `X-Session-Mode: app`，从响应头读取加密 JWT 和刷新凭据。访问令牌有效 15 分钟，只留在内存。刷新凭据自登录或上次成功续签起有效 30 天。并发请求遇到 401 时合并续签，原请求最多重发一次，保留原有幂等键。403、5xx 和超时不重放。

各宿主在显示工作台前安装 `SessionVault`，按完整的 HTTPS 源站实现 `read`、`save` 和 `clear`。本地 HTTP 调试、系统锁定或未安装适配器时，仅维持进程内的会话，仍使用同一个请求头协议。只有明确的身份拒绝才会因续签失败而清理凭据，临时网络故障可稍后重试。

Ktor 按目标平台选择底层传输。Android 使用系统网络栈，按实际主机名执行网络安全配置。iOS 使用 Darwin，鸿蒙使用 Curl，JVM 测试使用 CIO。各目标共用请求构造、重试和禁止跟随重定向的规则。Android 在模拟器上另测 HTTPS 登录挑战、401 响应与重定向，参见[三端验收记录](../../docs/qa/device-session/README.md)。

| 平台 | 持久化适配器 | 处理方式 |
| --- | --- | --- |
| iOS | [Keychain](iosApp/Source/StaffKeychain.swift) | 解锁时可用，仅本机保存，与自愿勾选的「记住密码」分开 |
| Android | [Android Keystore](composeApp/src/androidMain/kotlin/cafe/AndroidSessionVault.kt) | 系统保管密钥，AES-GCM 加密后的刷新凭据保存在应用不备份目录，绑定源站 |
| 鸿蒙 | [Asset Store Kit](harmonyApp/entry/src/main/ets/pages/SecureStorage.ets) | 通过 [Ark 桥](composeApp/src/ohosMain/kotlin/cafe/ArkHost.kt) 调用原生安全资产服务，解锁时读取，禁止同步 |

退出时先清除本机登录态，随后撤销当前设备会话。服务重启导致旧令牌无法识别时，只用这次退出前捕获的刷新凭据重试撤销，不回写安全存储。离线退出时服务端撤销可能失败。各端登录状态独立。包名暂为 `cn.yuroast.staff`，发布前按实际登记核对。

[交互约定](contracts.json) · [TDD 与自动化验收](TDD.md) · [中文文案资源](resources/zh-Hans.json)

共用页面只引用资源键。修改 JSON 后重新构建即可自动生成 Kotlin 类型化访问器。禁止在业务代码直接填写中文文案、测试账号或服务地址。

登录页使用「姜姜好咖啡」和「够姜，啱啱好」，底部标注深圳市姜姜好咖啡有限公司。更新[品牌源文件](../../brand/identity.json)和同目录的图标后，在仓库根目录运行 `node apps/staff/scripts/sync-brand.cjs`，同步三个桌面名称与图标、共享登录文案及色板。此脚本使用根目录依赖中的 sharp，无需修改应用标识。

## 本机

从项目根目录先运行 `npm run dev` 启动本地 Go，再在第二个终端进入 `apps/staff`。JDK 17、Android SDK Platform 35、Xcode 和 DevEco Studio 按需要安装。环境脚本默认使用 macOS 常用目录，可提前设置 ANDROID_HOME、DEVECO_SDK_HOME 和 OHOS_NDK_HOME 覆盖。

~~~sh
source ./env.sh
export CAFE_API_BASE_URL=http://127.0.0.1:8080
./gradlew :composeApp:jvmTest
./gradlew :composeApp:assembleDebug
~~~

- Android 使用 `composeApp/build/outputs/apk/debug/` 下的 APK。连接自己指定的调试设备后，使用 `adb -s 设备序列号 reverse tcp:8080 tcp:8080` 转发到本机服务，调试结束后用同一设备的 `reverse --remove tcp:8080` 删除转发。开发配置仅允许本机明文。
- iOS 打开 [Xcode 工程](iosApp/CafeStaffHost.xcodeproj/)，选择 Apple Silicon 模拟器。参见 [iOS 构建说明](iosApp/README.md)。共享框架由 Xcode 构建阶段生成。
- 鸿蒙从 apps/staff 运行下列命令。第一步编译两个 ABI 并向宿主复制 libkn.so 和关联头文件。第二步解析宿主依赖，第三步使用 DevEco 工具链构建。模拟器与设备访问主机回环地址需要平台端口转发。正式分发另需签名。

~~~sh
./gradlew -p ark :composeApp:publishDebugBinariesToHarmonyApp
source ../../harmony/env.sh
cd harmonyApp
ohpm install
hvigorw --mode module -p product=default -p module=entry@default -p buildMode=debug assembleHap --no-daemon
~~~

宿主接入参考 [CPF 示例](https://gitcode.com/CPF-KMP-CMP/kmp-cmp-example/tree/cmp-example) 的 ABI、控制器和桥接方式。项目仅要求联网，未复制相机、媒体和备份权限。共享业务 UI 在 `App.kt`、`Dispatch.kt`、`Detail.kt`、`Registration.kt`。HTTP 契约在 [本地 OpenAPI](../../contracts/openapi.local.json)，运行环境只接收源站，不能传入路径、认证信息或查询参数。

## 核验与发布

在项目根目录运行 `source apps/staff/env.sh && node tools/check-kmp.cjs`，脚本会为 JVM 测试启动临时 Go 服务并注入随机账号凭据，测试结束后关闭。单独运行 jvmTest 时会跳过需要 Go 的联调用例，其余交互、领域、隐私与契约测试仍执行。

不提交本机的 local.properties、签名、构建缓存、私钥和开发包。Release 需要显式配置 HTTPS 地址，禁止打入测试账号或采购凭据。当前 SSH 隧道内的测试环境使用模拟微信和证照存储。真实 iOS 离线推送需单独接通 APNs。旧的 `harmony/` 目录是独立 ArkTS 样例。
