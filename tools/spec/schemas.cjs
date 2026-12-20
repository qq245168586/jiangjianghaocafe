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
const summary='id title folderId:text version:count updatedBy updatedAt:time'
const models = {
  FolderInput:'name parentId:text version:int', Folder:'id name parentId:text version:count',
  ArticleInput:'title folderId:text version:int content', ArticleSummary:summary, Article:summary+' content',
  KnowledgeHit:summary+' snippet:text', KnowledgeResults:'hits:KnowledgeHit[]', KnowledgeQuery:'query:text',
  KnowledgeIndex:'folders:Folder[] articles:ArticleSummary[]', KnowledgeRevision:'version:count', KnowledgeRemoved:'id',
  Health:'status',
  Error:'code',
  User:'id name role:ADMIN|SALES|BUYER|ORDER_MANAGER',
  LoginChallenge:'challenge:challenge publicKey:spki',
  StaffLogin:'envelope:jwe',
  MiniLogin:'code:secret',
  Session:'token user:User', RenewedSession:'user:User',
  Customer:'id name salesId salesName contact phone address version:count',
  CreateCustomer:'type:COMPANY|SOLE_TRADER name operatorName? creditCode licenseRef contact phone address salesId?',
  AssignSales:'salesId version:count',
  ProductAttribute:'name value',
  CategoryAttributeOptions:'name values:str[] multiple?:bool',
  CategoryInput:'name description?:text attributeNames:str[] attributeOptions?:CategoryAttributeOptions[] tags:str[] version?:count',
  ProductCategory:'id name description?:text attributeNames:str[] attributeOptions?:CategoryAttributeOptions[] tags:str[] version:count',
  Product:'id productId? name origin:text category? categoryId? description?:text attributes?:ProductAttribute[] tags?:str[] process? artworkKey? featured?:bool roast:text flavor:text weightGrams:int priceFen:count available:int unlimited?:bool specName? threshold?:int specVersion?:count specCode?',
  OrderInput:'customerVersion:count items:Selection[]',
  Selection:'skuId quantity:count expectedPriceFen:count',
  Order:'id customerId customerName salesId salesName totalFen:count status:UNPAID|TO_SHIP|SHIPPED|COMPLETED|CLOSED createdAt:time items:OrderLine[] carrier? trackingNo?',
  OrderLine:'skuId artworkKey? name specName? quantity:count priceFen:count weightGrams:int',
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
  Bean:'name origin:text category categoryId? description?:text attributes?:ProductAttribute[] tags?:str[] roast:text flavor:text mainImage:text initialSpec?:Spec specIds?:str[] version?:count',
  BeanDetail:'id bean:Bean visible:bool skus:Product[]',
  Spec:'code weightGrams:int priceFen:count threshold:int specName? stock?:int previousStock?:int version?:count',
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
schemas.Bean.properties.initialSpec.description='创建带品类的商品必须提供首个规格，原子保存，更新商品时不传。'
schemas.Bean.properties.initialSpec.writeOnly=true
schemas.Spec.properties.specName.description='自定义规格名称，非称重商品可将重量设为 0。'
schemas.Spec.properties.stock.description='新规格未设置即不限库存，显式 0 为售罄。保留旧版无规格名称的库存流水模式。'
schemas.Spec.properties.previousStock.description='修改有限库存时须提供上次读取的可售数，冲突时重新加载。'
schemas.Product.properties.unlimited.description='为真时不显示库存，不以 available 限制购买数量。'
for(const key of ['stock','previousStock'])schemas.Spec.properties[key].maximum=1000000
schemas.Spec.properties.specName.maxLength=64
schemas.ProductAttribute.properties.name.maxLength=64
schemas.ProductAttribute.properties.value.maxLength=128
const choices=schemas.CategoryAttributeOptions.properties
choices.name.maxLength=64
choices.name.description='对应 attributeNames 中的一项，每个属性最多配置一组候选值。'
choices.values.maxItems=10
choices.values.items.maxLength=32
choices.values.uniqueItems=true
choices.values.description='允许空列表。候选值去除首尾空白后不得为空，组内忽略大小写去重。多选候选值不能包含顿号。'
choices.multiple.default=false
choices.multiple.description='多选时以顿号「、」连接，保存为商品属性原有的 value 字段，总长度不超过 128 个字符。仍允许手工输入。'
for(const model of ['CategoryInput','ProductCategory','Product','Bean']){
  const fields=schemas[model].properties
  fields.description.maxLength=2000
  fields.tags.maxItems=20
  fields.tags.items.maxLength=64
  if(fields.attributeNames){
    fields.name.maxLength=64
    fields.attributeNames.maxItems=20
    fields.attributeNames.items.maxLength=64
    fields.attributeOptions.maxItems=20
    fields.attributeOptions.description='品类属性的候选值模板。更新时省略字段可保留仍存在的同名属性配置，显式传 [] 清空。不覆盖商品已保存的属性。'
  } else {
    fields.attributes.maxItems=20
    for(const key of ['origin','roast','flavor']) fields[key].maxLength=128
  }
}
schemas.CreateCustomer.description='个体户必须填写 operatorName。销售自动归本人，老板可指定在职销售。信用代码标准化后全局唯一。'
schemas.CreateCustomer.properties.licenseRef.description='本地为模拟附件编号。正式环境必须绑定已安全上传且当前人有权使用的执照原件。'
schemas.MiniLogin.properties.code.description='线上用微信临时登录凭据。本地联调只识别进程注入的开发码。'
schemas.Health.properties.status.enum=['ok']
schemas.Customer.description='按当前权限和场景脱敏的客户视图。'
for (const key of ['ArticleInput','Article']) {
  schemas[key].properties.content.description='文档块数组的 JSON 字符串，支持段落、标题、表格和内嵌 JPEG，最大 2800000 字节。'
  schemas[key].properties.title.maxLength=120
}
schemas.FolderInput.properties.name.maxLength=48
schemas.KnowledgeQuery.properties.query.maxLength=80
module.exports={schemas,schema}
