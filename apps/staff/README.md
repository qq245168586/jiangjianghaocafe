# 姜姜好咖啡管理 App

Kotlin Multiplatform 与 Compose Multiplatform 共用 [业务模块与 UI](composeApp/src/commonMain/kotlin/cafe)。Android、iOS 使用上游 Kotlin 2.2.21 和 Compose 1.9.2。鸿蒙使用配套的 CPF Kotlin 2.2.21-1.3.0、Compose 1.9.2-1.3.0 与同版本 OHPM 渲染库。鸿蒙 Gradle 工程放在 `ark/`，直接引用同一份 commonMain。独立构建目录用于隔离插件、目标平台与依赖仓库。

[iOS 调试版](iosApp/README.md) 默认通过 Mac 上的 SSH 隧道连接深圳测试机。在仓库根目录运行 `npm run tunnel` 保持连接，用另一个终端运行 `npm run accounts` 查看三个管理账号。正式登录页只显示账号和密码框。

当前实现包括按角色查看近 30 天业绩、筛选订单和客户、建档查重、归属转交、查看支付及物流状态、站内提醒。老板可上下架豆款和增减库存，销售只读在售商品。消息在打开期间定期同步。

订单管理员登录后直接进入[发货工作台](composeApp/src/commonMain/kotlin/cafe/Dispatch.kt)。默认展示已收款待发货订单，可按状态、订单号、客户、销售、商品或运单查询全部订单。此身份只加载本人资料与履约所需订单、收款及物流信息，不访问客户、豆单、消息和经营数据。订单详情由服务器确认全额收款、状态为待发货时，订单管理员或老板可填写承运商和运单号。销售只能查看。

登录时先匿名读取一次性挑战和接收方公钥，再以 JWE 紧凑格式封装账号、密码。请求体只有 `envelope` 一个字段。共享层生成受保护的头和五段格式，JVM 和 Android 使用 JCA，iOS 使用 Security 和 CryptoKit，鸿蒙使用 CryptoArchitectureKit。挑战、公钥或加密失败时终止登录。客户端须与支持 `GET /api/v1/staff/login-challenge` 的 Go 版本一同升级。正式环境仍须使用 HTTPS 保护公钥下发和后续会话。

登录凭据只在内存使用。服务器单独校验所有操作。平台包名暂为 `cn.yuroast.staff`，发布前按实际登记核对。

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

在项目根目录运行 `source apps/staff/env.sh && node tools/check-kmp.cjs`，脚本会为 JVM 测试启动临时 Go 服务并注入随机账号凭据，测试结束后关闭。单独运行 jvmTest 时会跳过四个需要 Go 的联调用例，其余交互、领域、隐私与契约测试仍执行。

不提交本机的 local.properties、签名、构建缓存、私钥和开发包。Release 需要显式配置 HTTPS 地址，禁止打入测试账号或采购凭据。目前针对 SSH 隧道内的隔离测试环境，未对接真实微信、证照存储或系统推送。旧的 `harmony/` 是独立 ArkTS 样例，不是本目录的构建产物。
