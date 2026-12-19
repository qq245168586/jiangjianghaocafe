# 管理端限时内测

仅限受邀网络和虚构资料。HTTP 上的登录使用服务端兼容的 JWE。它无法防止网页、公钥或会话被截取或篡改。严禁使用其他系统的密码、真实订单、客户资料、证件或支付信息。

## 首次启动

须有已经运行的私有测试服务、标准 Nginx（含 http_sub_module）、空闲的 80 和 18082 端口、可信 SSH 主机配置以及与 HTTP 测试相同的公网 IPv4 出口。在项目根目录执行以下命令。TEST_IPV4 填服务器的公网 IPv4。

```bash
bash tools/ip-test/start.sh "$TEST_IPV4"
node tools/swagger/management-check.cjs --ip-test "http://$TEST_IPV4"
```

脚本向 SSH 主机 `cafe` 传输编译产物及运行配置。只放行 SSH 连接的来源 IPv4，不信任请求的转发头。Nginx 在 80 提供 `/admin/`，仅代理管理页所用的路径到本机 18082。复用已安装的 Go 可执行文件。原 8000 和原测试库保持独立。系统服务不设开机启动。新站的密码、快照密钥和模拟数据库只在服务器的 /run 临时文件系统中生成，主机重启即清除。

本机账号文件位于 `.local/experience/`，权限 0600。浏览器验收只读该目录里的临时账号，为自动化使用独立的 HTTP 测试进程。默认 Chrome 可能在导航时提示不支持安全连接。切勿全局关闭浏览器安全设置。验收不提交业务修改。

## 范围和关闭

在服务器上用 `systemctl show jjh-ip-api -p ActiveEnterTimestamp -p RuntimeMaxUSec` 检查起始时间及最长运行时长。72 小时后或停止 API 时，入口会随之关闭。提前结束内测可运行 `systemctl stop jjh-ip-web jjh-ip-api`。模拟库随 API 停止而清除。

同一轮测试中，如要增加已核实的测试人员出口，仅允许在 `/run/jjh-ip-test/testers.conf` 添加单个 IPv4 的 `/32 1;` 规则。不要加入任意网段或默认放行。用 `nginx -t -e stderr -c /run/jjh-ip-test/nginx.conf` 检查后执行 `systemctl reload jjh-ip-web`，再运行三角色验收。

结束后，确认两项服务停止才可移除本轮 `/run/systemd/system/jjh-ip-{api,web}.service`、`/run/jjh-ip-test` 及本机临时口令文件，随后运行 `systemctl daemon-reload`。脚本遇到已有内测目录或服务会停止，避免覆盖仍在使用的测试环境。正式版不得复用内测库、口令或该构建模式。
