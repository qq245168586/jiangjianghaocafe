// Opt-in simulator-only run. Seed and exercise a disposable Go instance, never staging.
const {execFileSync, spawn} = require('node:child_process')
const {once} = require('node:events')
const {createInterface} = require('node:readline')
const {randomUUID} = require('node:crypto')
const assert = require('node:assert/strict')
const {start, stop, at} = require('../../../tools/local.cjs')
const {Copy} = require('../resources/zh-Hans.json')
const simulator = process.argv[2]
const appID = 'cn.yuroast.staff'

async function test() {
  assert.match(simulator, /^[0-9a-f-]{36}$/i)
  process.chdir(at('.'))
  execFileSync(at('node_modules/.bin/tsc'), ['--target','ES2022','--module','commonjs','--strict',
    '--resolveJsonModule','--outDir',at('.local/client'),'packages/client/index.ts'], {stdio:'inherit'})
  const {createMiniClient,createStaffClient} = require('../../../.local/client')
  const {base,config} = await start(true)
  const request = async ({path,method,headers,body}) => {
    const response = await fetch(base + path,{method,headers,body:JSON.stringify(body)})
    return {status:response.status,headers:response.headers,data:await response.json()}
  }
  const admin = createStaffClient(request), buyer = createMiniClient(request)
  await buyer.miniLogin(config.CAFE_BUYER_CODE)
  await admin.staffLogin('admin',config.CAFE_ADMIN_PASSWORD)
  const customer = await buyer.customer(), [sku] = await buyer.products()
  const order = await buyer.placeOrder({customerVersion:customer.version,
    items:[{skuId:sku.id,quantity:1,expectedPriceFen:sku.priceFen}]},randomUUID())
  const message = (await admin.messages()).find(m=>m.orderId===order.id)
  assert.ok(message && !message.read)
  const payload = {aps:{alert:{title:Copy.alertTitle,body:Copy.alertBody},sound:'default'},messageId:message.id}
  execFileSync('xcodebuild',['-project','apps/staff/iosApp/CafeStaffHost.xcodeproj','-scheme','CafeStaffHost',
    '-configuration','Debug','-sdk','iphonesimulator','-destination','platform=iOS Simulator,id='+simulator,
    '-derivedDataPath',at('.local/ios-alerts'),'ARCHS=arm64','ONLY_ACTIVE_ARCH=YES','CODE_SIGNING_ALLOWED=NO',
    'CAFE_API_BASE_URL=http://localhost:'+config.CAFE_PORT,'build-for-testing'],{stdio:'inherit'})
  const runner = spawn('python3',['apps/staff/scripts/test-ios.py',simulator],{
    env:{...process.env,...config,CAFE_SIMULATOR_ALERTS:'1',CAFE_SIMULATOR_ORDER:order.id},
    stdio:['ignore','pipe','inherit']
  })
  const done = once(runner,'exit')
  let sent = false
  for await (const line of createInterface({input:runner.stdout})) {
    console.log(line)
    if (!sent && line.includes('SIMULATOR_READY_FOR_ORDER')) {
      execFileSync('xcrun',['simctl','push',simulator,appID,'-'],{input:JSON.stringify(payload),stdio:['pipe','inherit','inherit']})
      sent = true
    }
  }
  const [code] = await done
  assert.equal(code,0)
  assert.ok(sent && (await admin.messages()).some(m=>m.id===message.id && m.read))
  console.log('SIMULATOR_ORDER_NOTIFICATION_VERIFIED')
}
test().catch(error=>{console.error(error.message);process.exitCode=1}).finally(stop)
