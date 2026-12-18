# 预装管理页的 HTTP 跳转

在本机设置 `CAFE_HTTPS_HOST`（主域名）和 `CAFE_HTTP_IPV4`（公网 IPv4），用已验证主机密钥的 SSH 别名 `cafe` 执行 `bash tools/redirect/stage.sh`。可用 `CAFE_TEST_HOST` 指定其他已配置的别名。脚本要求工作区干净，从当前 Git 提交在本机构建 Linux amd64 程序。

服务器只安装 `/opt/jiangjianghao-http/redirect` 和 `/etc/systemd/system/jiangjianghao-http.service`。脚本核验 SHA-256，在只有回环接口的独立网络命名空间中测试 TCP 80，复核原管理服务的健康状态和进程号。重复执行只复验相同文件，遇到不同版本会停止。脚本不改安全组、防火墙或原管理服务。

主域名、www 子域名和指定 IP 的 `/`、`/admin`、`/admin/` 只接受无正文、无查询参数的 GET 和 HEAD，返回 308 到主域名的 HTTPS 管理页。HTTP 不提供登录、API 或管理页面内容。

## 启用前

预装后必须保持 `disabled` 和 `inactive`，宿主机无 80 监听。可执行以下只读检查。

```sh
systemctl show jiangjianghao-http.service -p LoadState -p UnitFileState -p ActiveState
ss -H -ltn 'sport = :80'
```

备案完成、证书和 443 管理页经验证、确认可以公开后，再由运维人员放置 `/etc/jiangjianghao-http/ready` 并手动启用。该标记用于记录人工确认，服务不会自动查询备案状态。启动前还会检查主域名的证书及 `/admin/` 返回码，只有 HTTPS 请求成功且直接返回 200 才会启动。后续如需停用，先执行 `systemctl disable --now jiangjianghao-http.service`，再撤销标记并复核监听状态。
