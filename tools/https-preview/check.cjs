const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const file=name=>readFileSync(join(__dirname,name),'utf8')
test('gateway covers static and rejected requests without duplicating API traces or logging raw inputs',()=>{
  const {nginx}=require('./render.cjs').render('internal.example.org')
  assert.ok(nginx.includes('map $upstream_http_x_request_id $edge_request_id'))
  assert.ok(nginx.includes('add_header X-Request-ID $edge_request_id always;'))
  assert.ok(nginx.includes('if=$edge_request_id;'))
  for (const [platform,label] of [['iOS','ios'],['Android','android'],['HarmonyOS','harmony']]) {
    const rule=nginx.split('\n').find(line=>line.includes('~^CafeStaff-'+platform+'/'))
    assert.ok(rule?.endsWith(' '+label+';'))
  }
  const format=nginx.match(/log_format edge escape=json ([^;]+);/)?.[1]
  assert.ok(format)
  const fields=[...format.matchAll(/\$\w+/g)].map(m=>m[0]).sort()
  assert.deepEqual(fields,['$edge_client','$edge_request_id','$edge_route','$request_method','$request_time','$status','$time_iso8601'])
})
test('iOS can load the signed-in profile and bind only UUID installation routes',()=>{
  const {nginx}=require('./render.cjs').render('internal.example.org')
  assert.ok(nginx.includes('GET:/api/v1/staff/profile 1;'))
  const rule=nginx.split('\n').find(line=>line.includes('/api/v1/app/devices/'))
  assert.ok(rule)
  const matcher=new RegExp(rule.trim().match(/^"~(.+)" 1;$/)[1])
  const path='/api/v1/app/devices/'
  const id='78AC376F-D101-4A69-A995-EC91CB3CFA84'
  for(const method of ['PUT','DELETE']) {
    assert.ok(matcher.test(method+':'+path+id))
    assert.ok(matcher.test(method+':'+path+id.toLowerCase()))
    for(const bad of ['blocked',id+'/other',id+'1','',id.slice(1)])
      assert.ok(!matcher.test(method+':'+path+bad))
  }
  for(const method of ['GET','POST','PATCH'])assert.ok(!matcher.test(method+':'+path+id))
  assert.ok(nginx.includes('if ($same_origin = 0) { return 403; }'))
})
test('HTTPS frontend is pinned to a single hostname and can renew without HTTP',()=>{
  const {render}=require('./render.cjs')
  for(const bad of ['foo','*','example.org:80','example.org/path','bad.example.org\n{','192.0.2.1']) assert.throws(()=>render(bad))
  const {nginx,caddy}=render('internal.example.org')
  assert.match(caddy,/disable_http_challenge/)
  assert.match(caddy,/auto_https disable_redirects/)
  assert.match(caddy,/https:\/\/internal\.example\.org/)
  assert.match(caddy,/abort @outside/)
  assert.match(caddy,/header_up X-Real-IP \{remote_host\}/)
  assert.equal(nginx.match(/listen [^;]+;/g).join(''),'listen 127.0.0.1:18083;')
  assert.match(nginx,/set_real_ip_from 127.0.0.1;/)
  assert.match(nginx,/if \(\$admitted = 0\) \{ return 444; \}/)
  assert.match(nginx,/POST:https:\/\/internal\.example\.org/)
  assert.ok(!nginx.includes('http://internal.example.org'))
  assert.match(nginx,/https:\/\/internal\.example\.org\/mock-exports\//)
  assert.match(nginx,/https:\/\/internal\.example\.org\/mock-storage\//)
  assert.ok(!nginx.includes('@IP@')&&!nginx.includes('/run/jjh-ip-test'))
})
test('no lifetime limit or ephemeral credential paths on the persistent services',()=>{
  for(const name of ['jjh-preview-web','jjh-preview-tls','jjh-ip-api']) {
    const unit=file(name+'.service')
    assert.match(unit,/WantedBy=multi-user.target/)
    assert.match(unit,/Restart=on-failure|Restart=always/)
    assert.ok(!unit.includes('72h')&&!unit.includes('/run/jjh-ip-test'))
    assert.match(unit,/RuntimeMaxSec=infinity/)
    assert.match(unit,/NoNewPrivileges=yes/)
  }
  assert.match(file('jjh-ip-api.service'),/StateDirectory=jjh-ip-data/)
  assert.match(file('jjh-ip-api.service'),/showcase-v1.sqlite3/)
  assert.match(file('jjh-preview-tls.service'),/StateDirectory=jjh-preview-tls/)
})

test('category management is confined to staff collection and single IDs',()=>{
  const {nginx}=require('./render.cjs').render('internal.example.org')
  const rules=nginx.split('\n').filter(s=>s.includes('staff/categories')).map(s=>new RegExp(s.trim().slice(1,-3)))
  const permits=key=>rules.some(r=>r.test(key))
  for(const method of ['GET','POST']) assert(permits(method+':/api/v1/staff/categories'))
  for(const method of ['PUT','DELETE']) assert(permits(method+':/api/v1/staff/categories/coffee'))
  for(const key of ['DELETE:/api/v1/staff/categories','POST:/api/v1/staff/categories/a','PUT:/api/v1/staff/categories/a/users','GET:/api/v1/mini/categories']) assert(!permits(key))
})

test('only internal document routes and the POST session refresh are proxied',()=>{
  const {nginx}=require('./render.cjs').render('internal.example.org')
  assert(nginx.includes('POST:/api/v1/common/sessions/refresh 1;'))
  assert(!nginx.includes('GET:/api/v1/common/sessions/refresh'))
  assert(nginx.includes('GET:/api/v1/staff/knowledge 1;'))
  assert(nginx.includes('location ~ ^/api/v1/staff/knowledge(/|$) {'))
  assert.equal(nginx.match(/client_max_body_size 6m;/g).length,1)
  assert(nginx.includes('client_max_body_size 2m;'))
  assert(!nginx.includes('/api/v1/mini/knowledge'))
})
