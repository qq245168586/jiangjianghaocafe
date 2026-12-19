// Credentials go only to the user's private local output, never stdout.
const {execFileSync}=require('node:child_process')
const {isIPv4}=require('node:net')
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const [host,ip]=process.argv.slice(2)
assert(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(host) && isIPv4(ip))
const origin='http://'+ip
const dir=path.join(__dirname,'../../.local/experience')
const result=execFileSync('ssh',['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',host,
  "systemctl is-active --quiet jjh-ip-web.service && grep -Fq 'server_name "+ip+";' /run/jjh-ip-test/nginx.conf && grep -E '^CAFE_(ADMIN|SALES|ORDER)_PASSWORD=' /run/jjh-ip-test/private/preview.env"
],{encoding:'utf8'})
const entries=Object.fromEntries(result.trim().split('\n').map(line=>line.split('=')))
const data={origin,admin:entries.CAFE_ADMIN_PASSWORD,sales:entries.CAFE_SALES_PASSWORD,orders:entries.CAFE_ORDER_PASSWORD}
const roles={admin:'老板',sales:'销售员工',orders:'订单管理员'}
const lines=[origin+'/admin/','仅限模拟数据，切勿输入真实密码、客户资料或证件。','','角色\t账号\t临时密码']
for(const [id,role] of Object.entries(roles)){
  assert(/^[0-9a-f]{16}$/.test(data[id]))
  lines.push([role,id,data[id]].join('\t'))
}
for(const [file,body] of [['accounts.json',JSON.stringify(data)],['测试账号.txt',lines.join('\n')+'\n']]){
  const tmp=path.join(dir,file+'.'+process.pid)
  fs.writeFileSync(tmp,body,{mode:0o600,flag:'wx'})
  fs.renameSync(tmp,path.join(dir,file))
}
