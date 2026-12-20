import { Role, ApiError, ErrorCode, errorText, CustomerType, OrderStatus } from '@client'
import type { StaffClient, CreateCustomer, Customer, User } from '@client'
import { POLL_INTERVAL_MS } from './config'
import {
  Tab, Tool, Panel, initialState, closedPanel, emptyFilters, fieldsFor, isAdmin, isDispatcher, canShip,
  type State, type Inputs, type Snapshot,
} from './model'
import { zh } from './zh'
import { Draft } from './fields'
import { directoryEntry } from './privacy'

type Listener = () => void
type WorkspaceClient = StaffClient & { restoreSession?: () => Promise<User | undefined> }
const latestFirst = (a: { createdAt: string }, b: { createdAt: string }) =>
  Date.parse(b.createdAt) - Date.parse(a.createdAt)

async function snapshot(client: StaffClient, role: Role): Promise<Snapshot> {
  if (role === Role.OrderManager) {
    const orders = await client.staffOrders()
    return { orders: orders.sort(latestFirst), customers: [], messages: [], sales: [] }
  }
  if (role !== Role.Admin && role !== Role.Sales) throw new ApiError(ErrorCode.Forbidden)
  const [orders, customers, messages, sales] = await Promise.all([
    client.staffOrders(), client.customers(), client.messages(), client.sales(),
  ])
  return { orders: orders.sort(latestFirst), customers: customers.map(directoryEntry), messages: messages.sort(latestFirst), sales }
}

/** A store belongs to one mounted workspace. No cross-session globals. */
export function createWorkspaceStore(client: WorkspaceClient, apiAvailable: boolean) {
  const listeners = new Set<Listener>()
  let state = initialState()
  let generation = 0
  let fetching = false
  let flashTimer: ReturnType<typeof setTimeout> | undefined
  let timer: ReturnType<typeof setInterval> | undefined

  const getState = () => state
  function patch(next: Partial<State>) {
    state = { ...state, ...next }
    listeners.forEach(listener => listener())
  }
  function setField<K extends keyof Inputs>(key: K, value: Inputs[K]) {
    patch({ [key]: value })
  }
  function setDraft<K extends keyof CreateCustomer>(key: K, value: CreateCustomer[K]) {
    if (state.panel !== Panel.Create || state.busy) return
    const draft = { ...state.draft, [key]: value }
    if (draft.type === CustomerType.Company) delete draft.operatorName
    if (key === Draft.SalesId && !isAdmin(state)) return
    patch({ draft })
  }
  function close() {
    if (!state.busy) patch(closedPanel(state.user?.id))
  }
  function clear() { patch(emptyFilters) }

  function navigate(tab: Tab, status?: OrderStatus, linked?: Customer) {
    if (state.busy || isDispatcher(state)) return
    patch({ ...closedPanel(state.user?.id), query: '', tab, status, tool: undefined,
      linked: linked && { id: linked.id, name: linked.name },
      filter: linked || tab === Tab.Messages ? '' : state.filter })
  }
  function openTool(tool: Tool) {
    if (!state.user || state.busy || isDispatcher(state)) return
    if (!Object.values(Tool).includes(tool) || (tool === Tool.Team && !isAdmin(state))) return
    patch({ ...closedPanel(state.user.id), ...emptyFilters, tool, notice: '' })
  }
  function selectOwner(id: string) {
    if (!isAdmin(state) || !state.sales.some(owner => owner.id === id) || state.busy) return
    navigate(Tab.Customers)
    patch({ filter: id })
  }
  function logout() {
    const pending = state.user ? client.logout() : undefined
    resetSession()
    const stamp = generation
    void pending?.catch(() => {
      if (stamp === generation) patch({ error: zh.logoutLocalOnly })
    })
  }
  function resetSession() {
    generation++
    clearTimeout(flashTimer)
    client.setToken('')
    patch(initialState())
  }
  function fail(error: unknown) {
    if (error instanceof ApiError && error.code === ErrorCode.Unauthorized) resetSession()
    patch({ error: errorText(error) })
  }

  // Only the latest generation may update the view. An old poll must never
  // restore a previous account or overwrite a completed shipment.
  async function run(action: (active: () => boolean) => Promise<void>) {
    if (state.busy) return
    const stamp = ++generation
    const active = () => stamp === generation
    patch({ busy: true, error: '', notice: '' })
    try { await action(active) }
    catch (error) { if (active()) fail(error) }
    finally { if (active()) patch({ busy: false }) }
  }
  async function reload(active: () => boolean) {
    if (!state.user) return
    const next = await snapshot(client, state.user.role)
    if (!active()) return
    const order = next.orders.find(item => item.id === state.order?.id)
    const customer = next.customers.find(item => item.id === state.customer?.id)
    const linked = next.customers.find(item => item.id === state.linked?.id)
    const changed = state.customer && customer && (customer.version !== state.customer.version ||
      customer.salesId !== state.customer.salesId)
    const orderChanged = (isDispatcher(state) || isAdmin(state)) && state.order && order &&
      (state.order.status !== order.status || state.order.trackingNo !== order.trackingNo)
    const lost = (state.order && !order) || (state.customer && !customer)
    patch({ ...next, offline: false, linked: linked && { id: linked.id, name: linked.name },
      ...(lost || changed || orderChanged ? closedPanel(state.user.id) : { order, customer }),
      ...(orderChanged ? { error: zh.orderChanged } : {}),
      ...(changed ? { error: errorText(new ApiError(ErrorCode.CustomerChanged)) } : {}),
    })
  }
  async function sync(active: () => boolean) {
    try {
      await reload(active)
    } catch (error) {
      if (!active()) return
      if (error instanceof ApiError &&
        (error.code === ErrorCode.Unauthorized || error.code === ErrorCode.Forbidden)) {
        resetSession()
        patch({error: errorText(error)})
      } else {
        patch({ offline: true })
      }
    }
  }
  async function poll() {
    if (state.busy || fetching || !state.user) return
    const stamp = generation
    fetching = true
    try { await sync(() => stamp === generation) }
    finally { fetching = false }
  }
  function subscribe(listener: Listener) {
    listeners.add(listener)
    if (listeners.size === 1) timer = setInterval(poll, POLL_INTERVAL_MS)
    return () => {
      listeners.delete(listener)
      if (listeners.size) return
      clearInterval(timer)
      clearTimeout(flashTimer)
      generation++
    }
  }
  function login() {
    if (state.user || state.busy) return
    const { account, password } = state
    patch({ password: '' })
    if (!apiAvailable) { patch({ error: zh.apiMissing }); return }
    if (!account.trim() || !password) { patch({ error: zh.credentials }); return }
    return enter(async () => (await client.staffLogin(account.trim(), password)).user)
  }
  function restoreSession() {
    if (state.user || state.busy || !apiAvailable || !client.restoreSession) return
    return enter(client.restoreSession)
  }
  function enter(identify: () => Promise<User | undefined>) {
    return run(async active => {
      const user = await identify()
      if (!user) return
      if (!active()) {
        if (!state.user && !state.busy) client.setToken('')
        return
      }
      try {
        const rows = await snapshot(client, user.role)
        const landing = user.role === Role.OrderManager ? { tab: Tab.Orders, status: OrderStatus.ToShip } : {}
        if (active()) patch({ ...rows, ...landing, user, offline: false })
      } catch (error) {
        if (active()) client.setToken('')
        throw error
      }
    })
  }
  function openOrder(id: string) {
    if (!state.user) return
    return run(async active => {
      const order = await client.staffOrder(id)
      if (order.id !== id) throw new ApiError(ErrorCode.InvalidInput)
      if (!active()) return
      const verifySettlement = isDispatcher(state) || (isAdmin(state) && order.status === OrderStatus.ToShip)
      const [payment, parcel] = verifySettlement ? await Promise.all([
        client.staffPayment(id), order.trackingNo ? client.staffParcel(id) : undefined,
      ]) : []
      if (payment && payment.orderId !== id) throw new ApiError(ErrorCode.InvalidInput)
      if (active()) patch({ ...closedPanel(state.user?.id), order, payment, parcel, panel: Panel.Order })
    })
  }
  async function openMessage(orderId: string) {
    if (state.busy || !state.user || isDispatcher(state)) return
    const entry = state.messages.find(row => row.orderId === orderId)
    if (!entry) return
    const opened = openOrder(orderId)
    const stamp = generation
    await opened
    if (stamp !== generation || state.order?.id !== orderId || entry.read) return
    try {
      await client.markRead(entry.id)
      if (stamp === generation) patch({
        messages: state.messages.map(m => m.id === entry.id ? { ...m, read: true } : m)
      })
    } catch (error) {
      if (stamp === generation) fail(error)
    }
  }
  function openCustomer(customer?: Customer) {
    if (state.busy || !state.user || isDispatcher(state)) return
    if (customer) {
      customer = state.customers.find(item => item.id === customer?.id)
      if (!customer) return
    }
    patch({ ...closedPanel(state.user?.id), customer, assignedTo: customer?.salesId ?? '',
      panel: customer ? Panel.Customer : Panel.Create })
  }

  function save(write: () => Promise<unknown>, notice: string, resetFilters = false) {
    if (state.offline) return
    return run(async active => {
      try {
        await write()
      } catch (error) {
        if (active() && state.panel === Panel.Order &&
          !(error instanceof ApiError && error.code === ErrorCode.Unauthorized)) {
          await sync(active)
        }
        throw error
      }
      if (!active()) return
      patch({ ...closedPanel(state.user?.id), ...(resetFilters ? emptyFilters : {}), notice })
      clearTimeout(flashTimer)
      flashTimer = setTimeout(() => patch({ notice: '' }), POLL_INTERVAL_MS)
      await sync(active)
    })
  }
  function ship() {
    const { order, carrier, trackingNo } = state
    if (!order || !canShip(state)) return
    if (!carrier.trim() || !trackingNo.trim()) { patch({ error: zh.shipRequired }); return }
    return save(() => client.ship(order.id, carrier.trim(), trackingNo.trim()), zh.shipDone)
  }
  function transfer() {
    const { customer, assignedTo } = state
    if (!isAdmin(state) || !customer || !assignedTo || customer.salesId === assignedTo) return
    return save(() => client.transfer(customer.id, assignedTo, customer.version), zh.transferred)
  }
  function create() {
    if (!state.user || state.panel !== Panel.Create) return
    const payload = { ...state.draft }
    if (!fieldsFor(payload.type).every(key => payload[key]?.trim())) { patch({ error: zh.fillAll }); return }
    if (!isAdmin(state)) delete payload.salesId
    if (payload.type === CustomerType.Company) delete payload.operatorName
    return save(() => client.createCustomer(payload), zh.saved, true)
  }
  const refresh = () => state.user ? run(sync) : undefined
  const actions = {
    setField, setDraft, navigate, openTool, selectOwner, clear, close, login, logout, refresh, poll,
    openOrder, openMessage, openCustomer, ship, transfer, create,
  }
  return { subscribe, getState, actions, resetSession, restoreSession }
}
