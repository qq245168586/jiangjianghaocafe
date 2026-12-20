# 姜姜好咖啡管理 · iOS 宿主

在 Xcode 打开 [CafeStaffHost.xcodeproj](CafeStaffHost.xcodeproj/)，选 `CafeStaffHost` 和你的 iPhone，按 ⌘R，点「测试环境」即可登录。默认构建目标为运行 iOS 16 及以上的 iPhone、iPad，Bundle ID 为 `cn.yuroast.staff`。模拟器目标要求 Apple Silicon。

[SwiftUI 入口](Source/CafeStaffHost.swift) 通过 [Kotlin 入口](../composeApp/src/iosMain/kotlin/cafe/MainViewController.kt) 创建共享管理会话。Debug 把本次选择的地址传入 `StaffSession`，其他配置由 `App()` 传入固定构建地址。AppIcon 与 Android 和鸿蒙共用[品牌图标](../../../brand/icon.svg)，使用无透明通道的 1024 像素资源。

## 联调与发行

| Xcode 操作 | Build Configuration | 启动行为 |
| --- | --- | --- |
| `CafeStaffHost` → Run | Debug | 每次冷启动先选环境。点选后恢复该环境会话，失效时进入登录，结束进程再启动可重新选择。切到后台再返回不会重置选择。 |
| `CafeStaffHost-Test` → Run | Test | 直接进入 [HTTPS 测试环境](https://cafe-test.infintraining.work)，先恢复有效会话，无会话时显示登录页。 |
| 任一方案 → Archive | Release | 固定正式服务，尝试恢复该环境会话。编译时排除选择页，归档使用独立的 Info-Release.plist。 |

两种方案共用 Bundle ID，安装后会覆盖同一设备上的旧包。测试站仅允许测试网络访问。

- Debug 的[环境选择页](Source/DebugEnvironments.swift)只显示构建预设地址，不保存上次选择。真机默认提供测试站，模拟器还提供本机开发地址。正式地址留空时显示「尚未启用」。不同选项地址相同会隐藏重复的开发选项。
- 测试域名由 [project.yml](project.yml) 的 `CAFE_TEST_DOMAIN` 统一提供。只填域名，不带协议、端口或路径。API 地址无需网页入口的 `/admin/`。自定义开发地址用 `CAFE_API_BASE_URL`，真机需 HTTPS，地址末尾不加斜杠。
- App 在所有 Ktor 请求中发送 `CafeStaff-iOS/<CFBundleShortVersionString>`，HTTPS 写请求附上同源 Origin。网页保留浏览器自带的 User-Agent。服务端[请求日志](../../../server/README.md#请求追踪)独立校验登录身份。
- Debug 模拟器默认使用 `http://localhost:8000`，通过 Mac 的 SSH 隧道访问测试机，关闭模拟器签名。已有连接可直接使用。断开后从仓库根目录运行 `npm run tunnel`，在另一个交互终端运行 `npm run accounts` 查看 admin、sales、orders 的测试密码。若改用 `npm run dev` 的本机开发服务，构建时传入 `CAFE_API_BASE_URL=http://localhost:8080`。
- 仅 Debug 的 Info.plist 允许本地网络加载。真机的 localhost 指向设备自身。
- 发行时在 CI 或 Xcode 的 Build Settings 设置 `CAFE_PRODUCTION_ORIGIN`，填写完整 HTTPS 源站，省略端口、路径和末尾斜杠。要同时启用 Debug 的正式选项，请给 Debug 配置同一值。发行还需配置 Apple 团队、证书与签名。缺少正式地址、误用测试站或覆盖为其他地址时，Release 会在编译前报错。
- 编译 Swift 源文件前，Xcode 运行 `:composeApp:embedAndSignAppleFrameworkForXcode` 生成并链接 `CafeStaff`。请保证 Xcode 的脚本环境能找到项目适用的 JDK 和 Gradle 工具链。集成方式参见 [JetBrains 直接集成指南](https://kotlinlang.org/docs/multiplatform/multiplatform-direct-integration.html)。

## iPhone 登录

### 会话恢复

打开 App 或在 Debug 中选定相同环境后，先从本机钥匙串读取该 HTTPS 源站的刷新凭据。服务端确认有效才进入当前账号的工作台。测试、正式源站各自独立，模拟器本机 HTTP 环境只在内存保存。切换账号时请先退出。退出清除本机刷新凭据，并携带退出前的访问令牌请求撤销对应会话。断网时远端撤销可能失败。

| 请求 | 凭据与重试规则 |
| --- | --- |
| 登录 | 原有加密登录请求增加 `X-Session-Mode: app`，响应体只读 `user`，访问令牌和刷新令牌从 `Authorization`、`X-Refresh-Token` 响应头读取 |
| 业务请求 | 仅携带 Bearer 访问令牌。服务端在业务执行前拒绝身份验证时，同一会话合并并发刷新。每个原请求最多重发一次，保留原始业务载荷及幂等键。超时、403、5xx 不重放 |
| 续签 | `POST /api/v1/common/sessions/refresh`，只带设备模式和刷新凭据，不带访问令牌，不发送请求体。服务端的访问令牌有效期为 15 分钟，设备刷新凭据每次轮换后有效 30 天 |
| 退出 | `DELETE /api/v1/common/sessions/current` 使用退出前的访问令牌。若重启后的服务拒绝该令牌，使用同一会话的刷新凭据重试撤销一次。迟到的刷新响应不能重新登入 |

设备会话与下方的记住密码选项独立。即使未勾选记住密码，只要刷新凭据仍有效，重开 App 也可以自动恢复会话。共用设备上请主动退出。钥匙串不可用时不回退到普通文件，重开 App 可能需要再次登录。

### 记住密码

账号、密码使用原生输入框，分别声明为 [username 和 password](https://developer.apple.com/documentation/security/enabling-password-autofill-on-a-text-input-view)。启用 iPhone 密码自动填充后，可以从键盘选择系统中已有的凭据，填入后仍需点登录。

在 HTTPS 环境勾选「记住密码」，登录成功后才会保存。下次点「使用已存密码」，通过设备身份验证后填入。旁边的更多菜单可移除本机保存的登录信息。退出账号会清除会话，保留已选保存的密码。关闭勾选不会主动删除先前的保存记录。

[本机钥匙串](Source/StaffKeychain.swift) 为各个 HTTPS 源站分别保留最近一次选择保存的账号。账号和密码均在受保护的数据中，不放进可搜索的属性。设备须设置锁屏密码，读取使用 [设备身份验证](https://developer.apple.com/documentation/localauthentication/accessing-keychain-items-with-face-id-or-touch-id)。条目不通过 iCloud 同步。保存出错会提示，登录仍然有效。

本机钥匙串与系统「密码」中的网站条目分别管理。当前开发签名未开通关联域名，尚未启用与网站的凭据共享。后续如需跨 App 和网页自动匹配，需要配置 [Associated Domains](https://developer.apple.com/documentation/xcode/supporting-associated-domains) 与同一主机下的 apple-app-site-association 文件，并分别验证测试站和正式站。

## 工程配置

[project.yml](project.yml) 是 XcodeGen 源文件。修改构建设置或增删源文件后在本目录运行 `xcodegen generate` 并同步项目文件。以下命令只检查工程、配置和 Swift 语法，不执行完整的 KMP 编译。

```sh
xcodebuild -project CafeStaffHost.xcodeproj -list
xcodebuild -project CafeStaffHost.xcodeproj -scheme CafeStaffHost -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -showBuildSettings
plutil -lint Config/Info-Debug.plist Config/Info-Test.plist Config/Info-Release.plist
xcrun swiftc -frontend -parse Source/*.swift
python3 -B ../scripts/check-ios-config.py
python3 -B ../scripts/test_ios_runner.py
```

在项目根目录使用以下命令编译模拟器应用，产物位于 `.local/ios/Build/Products/Debug-iphonesimulator/`。使用 Apple Silicon 模拟器，Debug 和 Test 采用本地临时签名，使模拟器可以使用应用专属钥匙串。无需提供发布证书。

~~~sh
source apps/staff/env.sh
xcodebuild -project apps/staff/iosApp/CafeStaffHost.xcodeproj \
  -scheme CafeStaffHost -configuration Debug -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$PWD/.local/ios" \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=YES build
~~~

本轮构建与运行记录见[联调指南](../../../docs/engineering/05-联调指南.md)。不包含真机签名和商店分发。

## 模拟器操作和三个角色的只读测试

以下命令从仓库根目录运行，假设已启动一台 iPhone 模拟器。模拟器安装包仅适用于 Apple Silicon。

~~~sh
source apps/staff/env.sh
UDID=$(xcrun simctl list devices booted -j | python3 -c 'import json,sys;print(next(d["udid"] for rows in json.load(sys.stdin)["devices"].values() for d in rows if d["name"].startswith("iPhone")))')
xcodebuild -project apps/staff/iosApp/CafeStaffHost.xcodeproj -scheme CafeStaffHost -configuration Debug -sdk iphonesimulator -destination "platform=iOS Simulator,id=$UDID" -derivedDataPath "$PWD/.local/ios" ARCHS=arm64 ONLY_ACTIVE_ARCH=YES build-for-testing
python3 apps/staff/scripts/test-ios.py "$UDID"
xcrun simctl install "$UDID" .local/ios/Build/Products/Debug-iphonesimulator/CafeStaffHost.app
xcrun simctl launch "$UDID" cn.yuroast.staff
~~~

测试 HTTPS 环境时，沿用上面的 `UDID`，改用以下命令。运行器只接受与 App 源站一致的本机 `.local/experience/accounts.json`，不会回退到隧道账号。

~~~sh
xcodebuild -project apps/staff/iosApp/CafeStaffHost.xcodeproj -scheme CafeStaffHost-Test -configuration Test -sdk iphonesimulator -destination "platform=iOS Simulator,id=$UDID" -derivedDataPath "$PWD/.local/ios" ARCHS=arm64 ONLY_ACTIVE_ARCH=YES build-for-testing
python3 apps/staff/scripts/check-ios-config.py --app .local/ios/Build/Products/Test-iphonesimulator/CafeStaffHost.app
python3 apps/staff/scripts/test-ios.py "$UDID" --configuration Test
~~~

测试入口为 `testAllStaffRoles`。老板和销售依次检查经营、订单、客户、豆单及消息入口，订单管理员（orders，周宁）检查独立的发货工作台、待发货详情（有待发单时）、全部订单与首条可点击订单的详情。测试机需至少有一笔订单。每个账号退出后再切换下一位。测试只登录、浏览和退出，不提交发货等业务变更。

Debug 测试脚本默认由 SSH 在运行时获得测试机账号，也可由环境同时提供 `CAFE_ADMIN_PASSWORD`、`CAFE_SALES_PASSWORD` 和 `CAFE_ORDER_PASSWORD`。它仅更新权限为 0600 的短期测试运行配置，完成后清除临时配置。密码不会被写入 App 或放到登录页。验证结果保存在本机 Xcode 测试报告中，报告按私有调试资料处理。

## 新订单通知

老板或销售登录后，在消息页授权新订单提醒。订单管理员的发货工作台不发起设备注册。拒绝授权不影响收件箱，允许后从系统设置返回应用即可重新检查。点开通知时，App 只根据当前账号收件箱匹配消息，找不到就不打开订单。退出时清除设备上的待发和已送达通知、撤销远程注册并清空内存令牌。

- **模拟器**使用本机通知和前台消息同步，不主动注册 APNs。只在 App 运行并完成首次收件箱同步后，对新收到的未读消息提醒。可以用 Xcode 模拟器的 `simctl push` 在开发设备上验证通知点击。选择测试账号收件箱中的一条消息，用其 32 位十六进制消息 ID 填写测试载荷顶层的 `messageId`，使用 `aps.alert.title` 和 `aps.alert.body` 提供不包含个人资料的提示。运行 `xcrun simctl push booted cn.yuroast.staff /path/to/fixture.apns`，在已登录和冷启动两种状态分别验证。用另一账号独有的消息 ID 验证无法打开其他销售的订单。
- **真机**需要与登记 Bundle ID 一致的 App ID、启用 Push Notifications 的签名团队与描述文件，以及服务端配置的 APNs 凭据。Debug 的 `aps-environment` 为 `development`，Release 为 `production`，最终以签名描述文件为准。服务端须使用对应的 APNs 环境和主题。私钥只在服务端配置，禁止加入客户端包。服务端未开启该投递通道时，App 仍可在同步时生成本地通知。真机验收应将 App 置于后台，从测试小程序创建一笔订单，检查老板和归属销售收到提醒，其他销售没有提醒，老板本人绑定该客户时只收到一次。
- 通知授权与设备注册状态独立。启动后由 [StaffNotifications.swift](Source/StaffNotifications.swift) 处理 [Apple 的通知权限](https://developer.apple.com/documentation/usernotifications/asking-permission-to-use-notifications)、[注册 APNs](https://developer.apple.com/documentation/usernotifications/registering-your-app-with-apns) 和[通知点击](https://developer.apple.com/documentation/usernotifications/handling-notifications-and-notification-related-actions)。仅持久化随机安装标识，设备令牌由系统重新提供。
