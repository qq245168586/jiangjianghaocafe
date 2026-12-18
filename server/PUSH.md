# 管理 App 的新订单推送

每次客户通过小程序成功提交新订单，交易服务给下单时绑定的有效销售和所有有效老板各生成一条独立的站内消息。老板本人负责客户时只收一次。订单管理员不收此类消息，发货仍需服务端核验支付状态。重复提交同一订单、创建失败和导入演示数据均不触发系统推送。

## 登录后绑定

- 管理 App 通过已登录的会话调用 `PUT /api/v1/app/devices/{id}`，路径使用安装时随机生成的 UUID。请求体送入 `platform` 和 `token`，iOS 使用 `IOS` 和 APNs 返回的十六进制设备令牌。请求必须由当前设备的用户授权。写入成功返回原有的 `BOUND` 回执。不要记录原始请求体或设备令牌。
- 只有 APNs 已配置、绑定有效、账号未关闭通知时，成功响应才有 `X-Push-Transport: apns`。这个提示表示服务端已配置通道，不能证明设备已收到通知。Android 和鸿蒙目前仅支持登记设备和读取站内消息，服务端尚无对应的厂商推送实现。
- 当前设备关闭通知时使用 `DELETE /api/v1/app/devices/{id}`。退出会自动移除本次登录关联的设备。账号级 `PUT /api/v1/staff/preferences` 的 `pushEnabled` 默认开启，关闭后不影响站内消息。每个账号最多同时绑定 16 台设备。
- 同一平台上的同一个令牌只归最新登记的有效登录所有。旧会话不能删除新会话的设备。切换账号前应先解除绑定并退出。冻结、重置密码、注销、会话过期和标记已读会阻止后续发送和重试。已交给 Apple 的请求无法撤回。
- 锁屏仅显示通用标题和提示，业务字段仅携带随机 `messageId`。点开通知后，使用当前账号的 `GET /api/v1/staff/messages` 匹配消息，按当前权限读取订单。推送消息没有客户名、订单号、金额、手机号、地址或凭证。

## iOS 真实通道

默认未设置 `CAFE_APNS_ENVIRONMENT`，不会请求 Apple。测试不需要任何真实账号或密钥。接通前须核对 App 的推送能力、签名配置、设备通知授权和 HTTPS 接口。只在受保护的服务端运行环境配置以下变量，不将私钥放进代码仓库、App 包或日志。现有演示环境和其部署脚本保持原样。

| 服务端变量 | 取值 |
| --- | --- |
| `CAFE_APNS_ENVIRONMENT` | 开发签名用 `sandbox`，TestFlight 和正式签名用 `production`，须与 App 的 aps-environment 相符 |
| `CAFE_APNS_TEAM_ID` | Apple 开发者团队 ID |
| `CAFE_APNS_KEY_ID` | 有该 App 推送权限的 APNs 密钥 ID |
| `CAFE_APNS_TOPIC` | 与实际签名包一致的 Bundle ID |
| `CAFE_APNS_KEY_FILE` | 服务端 .p8 私钥绝对路径，仅进程所用账号可读，权限 0400 或 0600 |

深圳测试机的主环境文件只接收现有测试账号与快照配置。使用独立的 `/etc/systemd/system/jiangjianghao-test.service.d/50-apns.conf` 在 `[Service]` 下指定 `EnvironmentFile=/etc/jiangjianghao-apns.env`，由系统服务加载上述五项。配置文件仅 root 可读。私钥需由 `cafe-test` 可读，置于发布目录、用户主目录和网站目录之外。这样下次发布替换主服务文件时会保留推送配置。

显式开启后缺失凭据或配置错误会阻止启动。服务使用系统证书链校验和 HTTP/2，只连接对应的 Apple 推送主机。按 [Apple 令牌认证说明](https://developer.apple.com/documentation/usernotifications/establishing-a-token-based-connection-to-apns) 缓存签名令牌，在 45 分钟后有新请求时刷新。按 [APNs 请求规范](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns) 以消息 ID 合并重复提醒，设置过期时间为 0，避免离线设备长时间保留待投提醒。未收到系统通知时，重新打开 App 仍能查看站内消息。

## 保障范围和验证

Go 的单进程测试服务在订单提交成功后才发送推送。内存任务最多 4096 个，通道异常不阻塞下单，队列满时保留站内消息。每次发送前复核账号、设备、会话、偏好和已读状态。最多发送 3 次，网络错误分别延迟 4 秒及 16 秒，限流延迟 1 分钟及 2 分钟，5xx 按 [Apple 响应处理说明](https://developer.apple.com/documentation/usernotifications/handling-notification-responses-from-apns) 延迟 15 分钟及 30 分钟。明确失效的令牌会解除绑定，已轮换的新令牌不受旧请求影响。

当前设备绑定、登录会话和重试任务只在进程内存中，重启后要重新登录并登记设备。站内消息随业务快照保存。若正式部署要求跨进程可靠投递，还需持久化投递队列和安全的设备注册表。网络异常重试和 APNs 接收成功均不提供恰好一次送达保证。

在 `server` 目录运行 `go test -count=1 -race ./internal/commerce ./internal/httpapi ./internal/push -run 'Push|DeviceOrder|DeviceTransport|APNS'`。测试用动态密钥和本机 TLS 接收端验证 HTTP/2、ES256 签名、提交去重、权限、退出、换号和重试，不向 Apple 外发请求。真机验收应在隔离的数据集使用全新测试订单，核对老板、归属销售各收到一次，其余销售和订单管理员未收到，再复核退出、关闭通知和点击跳转。
