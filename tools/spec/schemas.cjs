// Shorthand is restricted to this source. The generated contract contains ordinary OAS schemas.
const string = { type:'string', minLength:1 }
const integer = { type:'integer', minimum:0, maximum:Number.MAX_SAFE_INTEGER }
const primitive = {
  jwe:{...string,writeOnly:true,maxLength:8192,pattern:'^[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+){4}$',description:'JWE Compact · RSA-OAEP-256 + A256GCM · kid 为一次性 challenge，typ 区分登录与重置。'},
  challenge:{...string,pattern:'^[A-Za-z0-9_-]{43}$'},
  spki:{...string,maxLength:1024,description:'RSA 2048 公钥，SPKI DER 的标准 Base64 编码。'},
  str:string, text:{type:'string'}, date:{type:'string',format:'date'}, time:{type:'string',format:'date-time'},
  count:{...integer,minimum:1}, int:integer, delta:{type:'integer'}, bool:{type:'boolean'},
  secret:{...string,format:'password',writeOnly:true}, url:{type:'string',format:'uri'},
}
function schema(t) {
  if (typeof t !== 'string') return t
  if (t.endsWith('[]')) return {type:'array',items:schema(t.slice(0,-2))}
  if (t.includes('|')) return {type:'string',enum:t.split('|')}
  return primitive[t] ? {...primitive[t]} : {$ref:'#/components/schemas/'+t}
}
function fields(spec) {
  const properties={}, required=[]
  for (const f of spec.trim().split(/\s+/)) {
    const [key,t='str'] = f.split(':')
    if (!key.endsWith('?')) required.push(key)
    properties[key.replace(/\?$/,'')]=schema(t)
  }
  return { type:'object', additionalProperties:false, ...(required.length?{required}:{}),properties }
}
const models = {
  Health:'status',
  Error:'code',
  User:'id name role:ADMIN|SALES|BUYER|ORDER_MANAGER',
  LoginChallenge:'challenge:challenge publicKey:spki',
  StaffLogin:'envelope:jwe',
  MiniLogin:'code:secret',
  Session:'token user:User',
  Customer:'id name salesId salesName contact phone address version:count',
  CreateCustomer:'type:COMPANY|SOLE_TRADER name operatorName? creditCode licenseRef contact phone address salesId?',
  AssignSales:'salesId version:count',
  Product:'id name origin category? process? artworkKey? featured?:bool roast flavor weightGrams:count priceFen:count available:int threshold?:int specVersion?:count specCode?',
  OrderInput:'customerVersion:count items:Selection[]',
  Selection:'skuId quantity:count expectedPriceFen:count',
  Order:'id customerId customerName salesId salesName totalFen:count status:UNPAID|TO_SHIP|SHIPPED|COMPLETED|CLOSED createdAt:time items:OrderLine[] carrier? trackingNo?',
  OrderLine:'skuId artworkKey? name quantity:count priceFen:count weightGrams:count',
  Shipment:'carrier trackingNo',
  Message:'id orderId customerName totalFen:count createdAt:time read?:bool',
  // Planned extension models. Commands allow only explicit fields.
  Receipt:'id state version:count',
  Challenge:'mobile purpose:ACTIVATE|RESET|STEP_UP|BIND',
  Verify:'challengeId code:secret',
  Verification:'proof expiresAt:time',
  PasswordChange:'envelope:jwe',
  SalesInfo:'id name phone?',
  Invitation:'mobile version:count',
  InviteLink:'inviteId url:url expiresAt:time',
  Join:'inviteId proof:secret',
  Enroll:'salesCode proof:secret profile:BuyerProfile',
  BuyerProfile:'type:COMPANY|SOLE_TRADER name operatorName? creditCode licenseRef contact phone address',
  Upload:'kind:LICENSE|PERMIT|PRODUCT|RETURN contentType bytes:count sha256',
  UploadTicket:'ref uploadUrl:url expiresAt:time',
  FileLink:'url:url expiresAt:time',
  LicenseData:'creditCode? name? operatorName? confidence?:int',
  Address:'storeName contact phone province city district detail isDefault:bool',
  Store:'id address:Address version:count',
  Permit:'kind:LICENSE|FILING number fileRef validUntil?:date version?:count',
  CredentialChange:'version:count licenseRef name type:COMPANY|SOLE_TRADER operatorName? reason',
  ContactUpdate:'version:count name contact phone address',
  VerifyQuote:'customerVersion:count storeId items:Selection[]',
  Quote:'id expiresAt:time salesName items:OrderLine[] goodsFen:int freightFen:int totalFen:int',
  PayParams:'timeStamp nonceStr package signType paySign',
  PayState:'orderId status:UNPAID|TO_SHIP|SHIPPED|COMPLETED|CLOSED verifying:bool paidFen:int paidAt?:time',
  ReturnItem:'skuId quantity:count',
  ReturnRequest:'type:REFUND|RETURN reason items:ReturnItem[] files?:str[]',
  ServiceCase:'id orderId status:PENDING|WAIT_RETURN|INSPECT|REFUNDING|REFUNDED|CLOSED requestedFen:int items:ReturnItem[] version:count',
  Refund:'version:count proof:secret freightFen:int',
  Inspection:'version:count restock:ReturnItem[] note?',
  Note:'note',
  Reason:'reason version:count',
  Invoice:'title taxId email',
  Issue:'number issuedAt:time',
  Correction:'trackingNo carrier reason version:count',
  Parcel:'carrier trackingNo history:TrackingEvent[]',
  TrackingEvent:'at:time text',
  Bean:'name origin category roast flavor mainImage specIds?:str[] version?:count',
  BeanDetail:'id bean:Bean visible:bool skus:Product[]',
  Spec:'code weightGrams:count priceFen:count threshold:int version?:count',
  Publish:'visible:bool version:count',
  InventoryChange:'quantityDelta:delta reason batch? roastDate?:date version:count',
  Movement:'id skuId quantityDelta:delta reason at:time operator',
  StaffInvite:'name phone role:ADMIN|SALES|ORDER_MANAGER proof?:secret',
  StaffChange:'status:ACTIVE|FROZEN|DISABLED version:count proof:secret',
  Preference:'pushEnabled:bool',
  Device:'platform:IOS|ANDROID|HARMONY token:secret',
  Report:'salesId? salesName? netFen:delta paidOrders:int buyers:int averageFen?:int netGrams:delta placed:int',
  Export:'from:date to:date salesId? kind:SALES|INVOICES|ORDERS',
  Audit:'id actor action resourceId at:time',
  Settings:'servicePhone returnAddress baseFreightFen:int regions:str[] version:count',
  WechatNotice:'id create_time:time event_type resource_type resource:EncryptedResource summary:text',
  EncryptedResource:'algorithm ciphertext associated_data:text nonce original_type?',
}
const schemas=Object.fromEntries(Object.entries(models).map(([k,v])=>[k,fields(v)]))
for (const name of ['OrderInput','VerifyQuote','ReturnRequest','Order']) schemas[name].properties.items.minItems=1
schemas.OrderInput.description='按默认地址与当前价格提交。expectedPriceFen 用来发现调价。仅服务端计算金额、确定销售并锁货。'
schemas.Product.properties.id.description='可售规格 ID，与提交时的 skuId 一致。'
schemas.CreateCustomer.description='个体户必须填写 operatorName。销售自动归本人，老板可指定在职销售。信用代码标准化后全局唯一。'
schemas.CreateCustomer.properties.licenseRef.description='本地为模拟附件编号。正式环境必须绑定已安全上传且当前人有权使用的执照原件。'
schemas.MiniLogin.properties.code.description='线上用微信临时登录凭据。本地联调只识别进程注入的开发码。'
schemas.Health.properties.status.enum=['ok']
schemas.Customer.description='按当前权限和场景脱敏的客户视图。'
module.exports={schemas,schema}
