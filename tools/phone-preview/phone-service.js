'use strict'
const {ApiError, ErrorCode, OrderStatus, errorText}=require('./sdk/index')
const {t}=require('./resources')
const {customer, products, history}=require('./samples')
const orderStoreKey='cafe.phone.preview.orders.v1'
const failure=errorText
async function buyer(){return customer.id}
function line(id,quantity){
 const item=products.find(p=>p.id===id)
 if(!item)throw new ApiError(ErrorCode.NotFound)
 const {name,priceFen,weightGrams,artworkKey}=item
 return {skuId:id,quantity,name,priceFen,weightGrams,artworkKey}
}
function order(id,items,createdAt,status){
 const totalFen=items.reduce((sum,l)=>sum+l.quantity*l.priceFen,0)
 return {id,items,customerName:customer.name,salesName:customer.salesName,createdAt,status,totalFen}
}
const existing=history.map(p=>order(p.id,[line(p.skuId,p.quantity)],new Date(Date.now()-p.hoursAgo*3600000).toISOString(),p.status))
function placed(){
 const state=wx.getStorageSync(orderStoreKey)
 return Array.isArray(state)?state:[]
}
function orders(){return placed().map(x=>x.order).concat(existing)}
function stock(){
 const rows=products.map(p=>({...p}))
 for(const entry of placed())for(const l of entry.order.items){
  const sku=rows.find(p=>p.id===l.skuId)
  if(sku)sku.available=Math.max(0,sku.available-l.quantity)
 }
 return rows
}
exports.client={
 products:async()=>stock(),
 customer:async()=>({...customer}),
 miniOrders:async()=>orders(),
 miniOrder:async(id)=>{
  const row=orders().find(o=>o.id===id)
  if(!row)throw new ApiError(ErrorCode.NotFound)
  return row
 },
 placeOrder:async (data,key)=>{
  const rows=placed()
  const prior=rows.find(entry=>entry.key===key)
  if(prior)return prior.order
  if(data.customerVersion!==customer.version||!data.items.length)throw new ApiError(ErrorCode.InvalidInput)
  const remaining=stock()
  const lines=data.items.map(item=>{
   const sku=remaining.find(p=>p.id===item.skuId)
   if(!sku||!Number.isSafeInteger(item.quantity)||item.quantity<1||item.quantity>sku.available)throw new ApiError(ErrorCode.InsufficientStock)
   if(item.expectedPriceFen!==sku.priceFen)throw new ApiError(ErrorCode.PriceChanged)
   sku.available-=item.quantity
   return line(sku.id,item.quantity)
  })
  const row=order('YR'+String(Date.now()).slice(-9),lines,new Date().toISOString(),OrderStatus.Unpaid)
  wx.setStorageSync(orderStoreKey,[{key,order:row},...rows])
  return row
 }
}
exports.buyer=buyer
exports.failure=failure
exports.loadScreen=loadScreen
exports.hideScreen=hideScreen
exports.baseView={busy:false,error:'',t}
