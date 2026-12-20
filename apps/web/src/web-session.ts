import {
  ApiError, ErrorCode, Role, createStaffClient,
  type ClientRequest, type ClientResponse, type Transport, type User,
} from '@client'

const api='/api/v1'
const sessions=api+'/common/sessions'
const route={
  challenge:api+'/staff/login-challenge',login:api+'/staff/sessions',
  refresh:sessions+'/refresh',logout:sessions+'/current',
}
const header={mode:'X-Session-Mode',session:'X-Session-ID',auth:'Authorization'}
const web='web'
const bearer='Bearer '
const lockedSession='staff.web-session.v1'
const expired=401
const success=200
const unauthenticated=()=>new ApiError(ErrorCode.Unauthorized,expired)

export const allowRestore=(endpoint:string,origin:string)=>endpoint===origin && origin.startsWith('https:')

// The cookie belongs to the origin. Serialize every rotation, login and revocation
// across tabs. In-page single-flight also works in browsers without Web Locks.
async function exclusive<T>(action:()=>Promise<T>):Promise<T> {
  const locks=globalThis.navigator?.locks
  return locks ? await locks.request(lockedSession,action) : action()
}

interface Access {user:User;id:string;token:string}
function parse(response:ClientResponse,previous?:Access):Access {
  if(response.status!==success) {
    const code=(response.data as {code?:string}|null)?.code
    throw new ApiError(response.status===expired ? ErrorCode.Unauthorized :
      code ?? ErrorCode.InternalError,response.status)
  }
  const {user}=(response.data as {user?:User}|null)??{}
  const id=response.headers?.get(header.session)
  const auth=response.headers?.get(header.auth)
  if (!auth?.startsWith(bearer) || !auth.slice(bearer.length) || /[\s,]/.test(auth.slice(bearer.length)) ||
    !id || !/^[A-Za-z0-9_-]+$/.test(id) || !user?.id || !user.name ||
    !(user.role===Role.Admin || user.role===Role.Sales || user.role===Role.OrderManager) ||
    (previous && (id!==previous.id || user.id!==previous.user.id || user.role!==previous.user.role))) {
    throw unauthenticated()
  }
  return {user,id,token:auth.slice(bearer.length)}
}

// Adapt the v1 SDK only at the web boundary. No refresh credential is accessible
// here. Only the three session endpoints are called with browser credentials.
export function createWebClient(send:Transport,withCookie:Transport) {
  let access:Access|undefined
  let pending:Promise<Access>|undefined
  let epoch=0
  const sdk=createStaffClient(transport)

  function check(generation:number) {
    if (generation!==epoch) throw unauthenticated()
  }
  function clear() {
    epoch++
    pending=undefined
    access=undefined
    sdk.setToken('')
  }
  function rotate(previous?:Access) {
    const headers:Record<string,string>={[header.mode]:web}
    if(previous) headers[header.session]=previous.id
    return withCookie({path:route.refresh,method:'POST',headers}).then(reply=>parse(reply,previous))
  }
  function renew(previous?:Access) {
    if(pending) return pending
    const generation=epoch
    const job=exclusive(async()=>{
      check(generation)
      const next=await rotate(previous)
      check(generation)
      access=next
      sdk.setToken(next.token)
      return next
    }).finally(()=>{if(pending===job) pending=undefined})
    pending=job
    return job
  }

  async function restoreSession() {
    try { return (access ?? await renew()).user }
    catch(error) {
      if(error instanceof ApiError && error.code===ErrorCode.Unauthorized) return undefined
      throw error
    }
  }
  async function transport(request:ClientRequest):Promise<ClientResponse> {
    const generation=epoch
    if(request.path===route.challenge) return send(request)
    if(request.path===route.login) return exclusive(async()=>{
      check(generation)
      const reply=await withCookie({...request,headers:{...request.headers,[header.mode]:web}})
      check(generation)
      access=parse(reply)
      // Only the in-memory SDK consumes this compatibility shape.
      return {status:reply.status,data:{token:access.token,user:access.user}}
    })
    const original=access
    if (!original || request.headers[header.auth]!==bearer+original.token) throw unauthenticated()
    if(request.path===route.logout) {
      // Capture identity before clearing UI state. Even a delayed revocation
      // must target only this login and must never publish a renewed token.
      clear()
      return exclusive(async()=>{
        const revoke=(item:Access)=>withCookie({...request,headers:{
          [header.auth]:bearer+item.token,[header.session]:item.id,[header.mode]:web,
        }})
        const reply=await revoke(original)
        if(reply.status!==expired) return reply
        return revoke(await rotate(original))
      })
    }
    const reply=await send(request)
    check(generation)
    if(reply.status!==expired) return reply
    // A delayed 401 may arrive after another request has rotated the token.
    const next=access===original ? await renew(original) : access
    check(generation)
    if (!next || next.id!==original.id) throw unauthenticated()
    const retried=await send({...request,headers:{...request.headers,[header.auth]:bearer+next.token}})
    check(generation)
    return retried
  }
  return {
    ...sdk,restoreSession,
    setToken:(value:string)=>{if (value) throw unauthenticated();clear()},
    staffLogin:(account:string,password:string)=>{
      clear()
      return sdk.staffLogin(account,password)
    },
  }
}
