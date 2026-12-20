const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const source = name => fs.readFileSync(path.join(__dirname, name), 'utf8')
function render(domain) {
  assert(typeof domain === 'string' && domain.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))
  const caddy = source('Caddyfile.in').replaceAll('@DOMAIN@',domain)
  const appRoutes = [
    '~^(GET|HEAD):/$ 1;',
    'GET:/api/v1/staff/profile 1;',
    'POST:/api/v1/common/sessions/refresh 1;',
    'GET:/api/v1/staff/knowledge 1;',
    '~^GET:/api/v1/staff/knowledge/articles/[a-zA-Z0-9_-]+$ 1;',
    '~^POST:/api/v1/staff/knowledge/(search|articles|folders)$ 1;',
    '~^PUT:/api/v1/staff/knowledge/(articles|folders)/[a-zA-Z0-9_-]+$ 1;',
    '~^POST:/api/v1/staff/knowledge/(articles|folders)/[a-zA-Z0-9_-]+/delete$ 1;',
    '~^(GET|POST):/api/v1/staff/categories$ 1;',
    '~^(PUT|DELETE):/api/v1/staff/categories/[a-zA-Z0-9_-]+$ 1;',
    '"~^(PUT|DELETE):/api/v1/app/devices/[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$" 1;',
  ]
  // Reuse the HTTP preview's allowlist of routes and same-origin protection.
  const nginx = source('../ip-test/nginx.conf.in')
    .replace(/^# .*\n/,'# Only the local TLS gateway may forward requests.\n')
    .replace('    access_log off;', () => source('edge-log.conf.in').trimEnd())
    .replace('        add_header Cache-Control', '        add_header X-Request-ID $edge_request_id always;\n        add_header Cache-Control')
    .replaceAll('/run/jjh-ip-nginx','/run/jjh-preview-nginx')
    .replace('include /run/jjh-ip-test/testers.conf;', 'include /etc/jjh-preview/testers.conf;')
    .replace('root /run/jjh-ip-test;', 'root /opt/jjh-preview;')
    .replace('listen 80 default_server;', 'listen 127.0.0.1:18083;\n        set_real_ip_from 127.0.0.1;\n        real_ip_header X-Real-IP;')
    .replace('map "$request_method:$uri" $allowed {', match => [match, ...appRoutes].join('\n        '))
    .replace(/        location \/ \{\n([\s\S]*?)            sub_filter_types/, (prefix,proxy) =>
      '        location ~ ^/api/v1/staff/knowledge(/|$) {\n            client_max_body_size 6m;\n' + proxy + '        }\n' + prefix)
    .replace('location = /admin {','location = / { return 302 /admin/; }\n        location = /admin {')
    .replaceAll('http://@IP@','https://@IP@')
    .replaceAll('@IP@',domain)
  assert(nginx.includes('listen 127.0.0.1:18083;') && !nginx.includes('/run/jjh-ip-'))
  assert(nginx.includes('server_name '+domain+';') && nginx.includes('POST:https://'+domain))
  return {nginx,caddy}
}
if (require.main === module) {
  const [, , domain, output] = process.argv
  const {nginx,caddy} = render(domain)
  fs.writeFileSync(path.join(output,'nginx.conf'),nginx)
  fs.writeFileSync(path.join(output,'Caddyfile'),caddy)
}
module.exports = {render}
