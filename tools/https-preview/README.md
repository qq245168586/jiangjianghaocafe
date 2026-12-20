# 管理端 HTTPS 内测

这套环境使用隔离的测试账号和模拟数据。对外只提供指定域名的 HTTPS 管理站，保留测试网络白名单。网站与小程序正式上线前各自核对备案、清理模拟数据并轮换凭证。

## 固定测试账号

老板使用 `admin`，销售使用 `sales`，订单管理员使用 `orders`。本机的 `.local/experience/测试账号.txt` 记录当前登录地址和三组密码。日常更新前端、替换程序和重启服务均复用同一份 `/etc/jjh-preview/private/preview.env`。保留原文件和数据库，勿运行旧 IP 站的初始化脚本重新生成账号。验收使用原账号登录，失败时先核对连接的环境和配置来源，避免自动重置密码。

## 流量和服务

| 服务 | 入口 | 职责 |
| --- | --- | --- |
| jjh-preview-tls | TCP 443 | Caddy 验证域名、维护证书、限制来源并覆盖 X-Real-IP |
| jjh-preview-web | 127.0.0.1:18083 | Nginx 提供已编译的管理网页，校验路径、来源地址和请求来源，改写模拟上传和导出链接 |
| jjh-ip-api | 127.0.0.1:18082 | 以 staging 模式运行单独的 Go 程序，使用持久的加密模拟库 |

三个 systemd 服务均启用开机启动和异常重启，无倒计时。原有私有服务仍在回环端口 8000。旧 jjh-ip-web 服务保持 masked，80 端口没有 HTTP 或重定向监听。证书签发、续期通过 443 的 TLS-ALPN-01 验证，需保持域名解析正确和 443 的验证可达性。测试人员限制在 TLS 握手后的请求层执行。

## 构建与验证

[iOS 测试方案](../../apps/staff/iosApp/README.md) 与网页使用同一个 HTTPS 源站和测试账号，源站地址不含 `/admin/`。iOS、Android 和鸿蒙共用 KMP 网络层，在写请求中发送该源站的 Origin，经过与网页相同的校验。网关允许已定义的个人资料读取及 UUID 设备注册、注销路径，具体权限仍由 Go 校验。

Go 接口的[请求追踪](../../server/README.md#请求追踪)写入 `jjh-ip-api` 服务日志。Nginx 对没有上游请求编号的访问单独生成编号并返回 `X-Request-ID`，包括静态文件和网关拒绝的请求。使用 `journalctl -t jjh_edge --since '10 minutes ago' -o cat` 查询。网关只记录来源分类、请求编号、路径类别、方法、时间、状态和秒级耗时，不记账号或完整 URL。白名单外在 TLS 层中断的连接不会进入应用日志。

在项目根目录将 CAFE_TEST_DOMAIN 设为完整测试主机名，省略协议、端口和路径。

```sh
export CAFE_TEST_DOMAIN
out="$PWD/.local/experience/https"
mkdir -p "$out"
node --test tools/https-preview/check.cjs
node tools/https-preview/render.cjs "$CAFE_TEST_DOMAIN" "$out"
VITE_API_BASE_URL="https://$CAFE_TEST_DOMAIN" npm --prefix apps/web run build -- --mode preview-https --base /admin/ --outDir "$out/admin"
node tools/swagger/management-check.cjs --https-test "https://$CAFE_TEST_DOMAIN"
```

最后一条命令在部署后执行，使用本机 .local/experience/accounts.json 的独立模拟账号，要求 origin 精确匹配。测试核对证书、浏览器安全上下文、登录、权限和图片，不进行订单业务写入。

## 维护

- 只上传已验证的程序、静态构建产物、配置和服务单元。服务端不存放 Git 仓库、源码或本地账号文件。
- 前端在 /opt/jjh-preview/admin，独立后端在 /opt/jjh-preview/api。Go 进程启动时还会从程序旁的 admin 目录加载静态资源。更新网页时保持两份构建一致。
- /etc/jjh-preview 下的 Caddyfile 和 nginx.conf 由渲染命令生成。allowed.caddy 和 testers.conf 保留相同的授权来源，分别供 Caddy 和 Nginx 使用。变更前验证配置并同步更新，避免扩大访问范围。
- 系统凭证配置在 /etc/jjh-preview/private/preview.env，仅 root 可读。证书与签发账户由 Caddy 保存在 /var/lib/jjh-preview-tls。密钥、口令和访问令牌不写入日志或版本库。
- /var/lib/jjh-ip-data 中的 showcase-v1.sqlite3 保存当前业务状态，test.enc 用于初始导入。迁移时应停止写入，备份并核对两个文件和原始密钥。缺失任一数据文件时服务拒绝启动，以免静默重建。同目录的 test.enc.sessions 另存刷新凭据摘要及登录元数据，权限保持 0600。迁移时一并保护，避免用旧会话备份覆盖当前状态。服务重启后新版客户端可续签，缺失会话文件时需重新登录。
- 在运行中的测试机用 `runuser -u jjh-preview-web -- nginx -t -e stderr -c /etc/jjh-preview/nginx.conf` 校验配置。以 root 校验可能改变临时目录属主。若大文档请求失败而小文档正常，检查请求体临时目录是否仍归服务用户所有，保持目录权限 0700。
- 在服务器检查 systemctl is-enabled jjh-ip-api jjh-preview-web jjh-preview-tls 和 systemctl is-active jjh-ip-api jjh-preview-web jjh-preview-tls。用 ss -ltn 查看 80 未监听且 443 已监听。续期失败时检查 jjh-preview-tls 的服务日志，核对 DNS 和 TLS 验证可达性。
