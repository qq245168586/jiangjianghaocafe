# iOS、Android、鸿蒙统一设备会话验收

2026-12-20 · [交互契约](../../../apps/staff/contracts.json) · [共享层](../../../apps/staff/composeApp/src/commonMain/kotlin/cafe/StaffApi.kt) · [原生适配器](../../../apps/staff/README.md#三端登录与原生安全存储)

## 交互约定

三个 App 均使用同一个 KMP 登录、续签和退出实现。平台提供 `SessionVault.read(origin)`、`save(origin, refresh)` 和 `clear(origin)`。完整 HTTPS 源站是存储键。源站变更、锁定、未配置存储或存储异常均不得使网络层回到旧的正文令牌协议。系统只保存刷新凭据。iOS 用户主动勾选的记住密码使用另一条钥匙串记录。

## 共享层与服务端用例

| 编号 | 输入与操作 | 预期结果 | 实测 |
| --- | --- | --- | --- |
| KMP-01 | 无适配器、读写及删除均抛错，分别登录并请求过期接口 | 仍用 app 模式和响应头，自动刷新后返回原用户，退出后不再恢复 | 通过 |
| KMP-02 | 同一环境冷启动，在另一地址尝试恢复 | 只读取当前源站的记录。续签后的凭据替换原值 | 通过 |
| KMP-03 | 同时读取工作台多项数据，注入 401 | 同一批请求只换取一次新凭据，原有操作对象仍可用 | 通过 |
| KMP-04 | 写操作返回 403、500 或连续 401 | 前两种不重发，401 最多重试一次，再次未授权则清理会话 | 通过 |
| KMP-05 | 退出时原访问令牌被重启后的服务器拒绝 | 仅使用退出时捕获的刷新凭据续签和撤销一次，不回写本机记录 | 通过 |
| KMP-06 | 续签过程中退出，随后收到网络响应 | 不复活会话，不写回凭据，不跨用户发出旧请求 | 通过 |
| API-01 | 模拟时钟推进至 15 分钟、7 天、30 天边界，重建服务并尝试复用旧凭据 | 访问令牌短期有效。成功续签重新计算网页 7 天、App 30 天。已轮换或撤销的刷新凭据无效 | 通过 |
| API-02 | 用 iOS、Android、HarmonyOS、网页及异常 User-Agent 发请求 | 仅记录约定的平台及版本，用户与登录编号来自认证结果，日志不含原始凭据 | 通过 |

## 原生用例

| 编号 | 验证内容 | 环境 |
| --- | --- | --- |
| AND-01 | 模拟器内重新创建存储对象，跨源站读取、轮换、清除；损坏或错放密文；拒绝明文与带路径地址 | Android API 36，3 项通过 |
| OH-01 | 检查宿主安装顺序，模拟冷启动、轮换、退出、资产服务锁定、写入失败、非法源站及原有摘要功能 | ArkTS 桥接测试，4 项通过，系统资产服务由测试替身提供 |
| IOS-01 | 检查 Test 模式源站、链接的共享层、环境隔离和测试运行器 | Xcode 模拟器构建通过，配置 5 项、运行器 17 项通过 |

## 分轮记录

1. **首轮**。未安装安全存储时 KMP 走旧登录响应，服务重启后的退出未尝试使用旧会话的刷新凭据。两个新增用例均失败。服务端和网关无法识别 Android、鸿蒙的日志来源。原生存储尚未接入。
2. **共享层修复**。去掉 KMP 中读取正文令牌的分支。把刷新凭据设为必需字段，将持久化限定在安全存储适配器中。共享层共 81 项通过，零跳过。权限与轮换专项测试及网关 6 项通过。
3. **宿主复测**。安卓模拟器两次在启动测试进程时超时，降低并发负载后 3 项原生测试全部通过。鸿蒙初次编译触发 ArrayBufferLike 类型不兼容，改为传入 Uint8Array 后通过 ArkTS 编译。iOS 的旧静态检查依赖二进制内存在完整 User-Agent 字符串，共享层改为运行时组合后，检查改为核对平台选择和编译标识，由 Ktor 请求测试验证完整值。

## 如何复测

在仓库根目录运行以下命令。Go 和 KMP 集成测试在回环环境使用临时账号。Android 原生测试需单独指定测试模拟器，鸿蒙宿主构建见[管理 App 指南](../../../apps/staff/README.md)。各原生平台的构建和模拟测试不等同于实体手机验收。

~~~sh
source apps/staff/env.sh
node tools/check-kmp.cjs
npm run test:go
node --test tools/https-preview/check.cjs
node --test apps/staff/harmonyApp/tests/session-vault.test.cjs
python3 -B apps/staff/scripts/test_ios_runner.py
python3 -B apps/staff/scripts/check-ios-config.py --app .local/ios/Build/Products/Test-iphonesimulator/CafeStaffHost.app
~~~
