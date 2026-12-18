# 姜姜好咖啡管理 · iOS 宿主

在 Xcode 打开 [CafeStaffHost.xcodeproj](CafeStaffHost.xcodeproj/)，使用 `CafeStaffHost` 方案。默认构建目标为运行 iOS 16 及以上的 iPhone、iPad，Bundle ID 为 `cn.yuroast.staff`。模拟器目标要求 Apple Silicon。

[SwiftUI 入口](Source/CafeStaffHost.swift) 使用 `UIViewControllerRepresentable` 嵌入 [Kotlin 入口](../composeApp/src/iosMain/kotlin/cafe/MainViewController.kt)，业务界面由共享的 `App()` 渲染。AppIcon 与 Android 和鸿蒙共用[品牌图标](../../../brand/icon.svg)，使用无透明通道的 1024 像素资源。

## 联调与发行

- Debug 模拟器默认使用 `http://localhost:8000`，通过 Mac 的 SSH 隧道访问测试机，关闭模拟器签名。已有连接可直接使用。断开后从仓库根目录运行 `npm run tunnel`，在另一个交互终端运行 `npm run accounts` 查看 admin、sales、orders 的测试密码。若改用 `npm run dev` 的本机开发服务，构建时传入 `CAFE_API_BASE_URL=http://localhost:8080`。
- 仅 Debug 的 Info.plist 允许本地网络加载，不全局关闭传输安全检查。真机的 localhost 指向设备自身，需要单独配置可访问的 HTTPS 源站。
- 发行前在 CI 或 Xcode 构建设置中提供 `CAFE_API_BASE_URL` 的 HTTPS 地址，配置 Apple 团队、证书与签名。Release 配置未包含网络例外。
- 编译 Swift 源文件前，Xcode 运行 `:composeApp:embedAndSignAppleFrameworkForXcode` 生成并链接 `CafeStaff`。请保证 Xcode 的脚本环境能找到项目适用的 JDK 和 Gradle 工具链。集成方式参见 [JetBrains 直接集成指南](https://kotlinlang.org/docs/multiplatform/multiplatform-direct-integration.html)。

## 工程配置

[project.yml](project.yml) 是 XcodeGen 源文件。修改构建设置或增删源文件后在本目录运行 `xcodegen generate` 并同步项目文件。以下命令只检查工程、配置和 Swift 语法，不执行完整的 KMP 编译。

```sh
xcodebuild -project CafeStaffHost.xcodeproj -list
xcodebuild -project CafeStaffHost.xcodeproj -scheme CafeStaffHost -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -showBuildSettings
plutil -lint Config/Info-Debug.plist Config/Info-Release.plist
xcrun swiftc -frontend -parse Source/CafeStaffHost.swift
```

在项目根目录使用以下命令编译模拟器应用，产物位于 `.local/ios/Build/Products/Debug-iphonesimulator/`。使用 Apple Silicon 模拟器，无需提供开发团队和发布证书。

~~~sh
source apps/staff/env.sh
xcodebuild -project apps/staff/iosApp/CafeStaffHost.xcodeproj \
  -scheme CafeStaffHost -configuration Debug -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$PWD/.local/ios" \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=YES CODE_SIGNING_ALLOWED=NO build
~~~

本轮构建与运行记录见[联调指南](../../../docs/engineering/05-联调指南.md)。不包含真机签名和商店分发。

## 模拟器操作和三个角色的只读测试

以下命令从仓库根目录运行，假设已启动一台 iPhone 模拟器。模拟器安装包仅适用于 Apple Silicon。

~~~sh
source apps/staff/env.sh
UDID=$(xcrun simctl list devices booted -j | python3 -c 'import json,sys;print(next(d["udid"] for rows in json.load(sys.stdin)["devices"].values() for d in rows if d["name"].startswith("iPhone")))')
xcodebuild -project apps/staff/iosApp/CafeStaffHost.xcodeproj -scheme CafeStaffHost -configuration Debug -sdk iphonesimulator -destination "platform=iOS Simulator,id=$UDID" -derivedDataPath "$PWD/.local/ios" ARCHS=arm64 ONLY_ACTIVE_ARCH=YES CODE_SIGNING_ALLOWED=NO build-for-testing
python3 apps/staff/scripts/test-ios.py "$UDID"
xcrun simctl install "$UDID" .local/ios/Build/Products/Debug-iphonesimulator/CafeStaffHost.app
xcrun simctl launch "$UDID" cn.yuroast.staff
~~~

测试入口为 `testAllStaffRoles`。老板和销售依次检查经营、订单、客户、豆单及消息入口，订单管理员（orders，周宁）检查独立的发货工作台、待发货详情（有待发单时）、全部订单与首条可点击订单的详情。测试机需至少有一笔订单。每个账号退出后再切换下一位。测试只登录、浏览和退出，不提交发货等业务变更。

测试脚本默认由 SSH 在运行时获得测试机账号，也可由环境同时提供 `CAFE_ADMIN_PASSWORD`、`CAFE_SALES_PASSWORD` 和 `CAFE_ORDER_PASSWORD`。它仅更新权限为 0600 的短期测试运行配置，完成后清除临时配置。密码不会被写入 App 或放到登录页。验证结果保存在本机 Xcode 测试报告中，报告按私有调试资料处理。

## 新订单通知

老板或销售登录后，在消息页授权新订单提醒。订单管理员的发货工作台不发起设备注册。拒绝授权不影响收件箱，允许后从系统设置返回应用即可重新检查。点开通知时，App 只根据当前账号收件箱匹配消息，找不到就不打开订单。退出时清除设备上的待发和已送达通知、撤销远程注册并清空内存令牌。

- **模拟器**使用本机通知和前台消息同步，不主动注册 APNs。只在 App 运行并完成首次收件箱同步后，对新收到的未读消息提醒。可以用 Xcode 模拟器的 `simctl push` 在开发设备上验证通知点击。选择测试账号收件箱中的一条消息，用其 32 位十六进制消息 ID 填写测试载荷顶层的 `messageId`，使用 `aps.alert.title` 和 `aps.alert.body` 提供不包含个人资料的提示。运行 `xcrun simctl push booted cn.yuroast.staff /path/to/fixture.apns`，在已登录和冷启动两种状态分别验证。用另一账号独有的消息 ID 验证无法打开其他销售的订单。
- **真机**需要与登记 Bundle ID 一致的 App ID、启用 Push Notifications 的签名团队与描述文件，以及服务端配置的 APNs 凭据。Debug 的 `aps-environment` 为 `development`，Release 为 `production`，最终以签名描述文件为准。服务端须使用对应的 APNs 环境和主题。私钥只在服务端配置，禁止加入客户端包。服务端未开启该投递通道时，App 仍可在同步时生成本地通知。真机验收应将 App 置于后台，从测试小程序创建一笔订单，检查老板和归属销售收到提醒，其他销售没有提醒，老板本人绑定该客户时只收到一次。
- 通知授权与设备注册状态独立。启动后由 [StaffNotifications.swift](Source/StaffNotifications.swift) 处理 [Apple 的通知权限](https://developer.apple.com/documentation/usernotifications/asking-permission-to-use-notifications)、[注册 APNs](https://developer.apple.com/documentation/usernotifications/registering-your-app-with-apns) 和[通知点击](https://developer.apple.com/documentation/usernotifications/handling-notifications-and-notification-related-actions)。仅持久化随机安装标识，设备令牌由系统重新提供。
