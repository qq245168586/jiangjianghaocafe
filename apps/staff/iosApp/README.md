# 姜姜好咖啡管理 · iOS 宿主

在 Xcode 打开 [CafeStaffHost.xcodeproj](CafeStaffHost.xcodeproj/)，使用 `CafeStaffHost` 方案。默认构建目标为运行 iOS 16 及以上的 iPhone、iPad，Bundle ID 为 `cn.yuroast.staff`。模拟器目标要求 Apple Silicon。

[SwiftUI 入口](Source/CafeStaffHost.swift) 使用 `UIViewControllerRepresentable` 嵌入 [Kotlin 入口](../composeApp/src/iosMain/kotlin/cafe/MainViewController.kt)，业务界面由共享的 `App()` 渲染。AppIcon 与 Android 和鸿蒙共用[品牌图标](../../../brand/icon.svg)，使用无透明通道的 1024 像素资源。

## 联调与发行

- Debug 模拟器构建使用 `http://localhost:8080`，关闭模拟器签名。先在 Mac 启动 [本机 Go 服务](../../../server/README.md)，使用服务启动时配置的管理账号。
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
