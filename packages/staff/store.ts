import { Role, ApiError, ErrorCode, errorText, CustomerType } from '@client'
import type { StaffClient, OrderStatus, CreateCustomer, Customer } from '@client'
import { POLL_INTERVAL_MS } from './config'
import {
  Tab, Tool, Panel, initialState, closedPanel, emptyFilters, fieldsFor, isAdmin, canShip,
  type State, type Inputs, type Snapshot,
} from './model'
import { zh } from './zh'
import { Draft } from './fields'
import { directoryEntry } from './privacy'

type Listener = () => void
const latestFirst = (a: { createdAt: string }, b: { createdAt: string }) =>
  Date.parse(b.createdAt) - Date.parse(a.createdAt)

async function snapshot(client: StaffClient): Promise<Snapshot> {
  const [orders, customers, messages, sales] = await Promise.all([
    client.staffOrders(), client.customers(), client.messages(), client.sales(),
  ])
  return { orders: orders.sort(latestFirst), customers: customers.map(directoryEntry), messages: messages.sort(latestFirst), sales }
}

/** A store belongs to one mounted workspace. No cross-session globals. */
export function createWorkspaceStore(client: StaffClient, apiAvailable: boolean) {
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
    if (state.busy) return
    patch({ ...closedPanel(state.user?.id), query: '', tab, status, tool: undefined,
      linked: linked && { id: linked.id, name: linked.name },
      filter: linked || tab === Tab.Messages ? '' : state.filter })
  }
  function openTool(tool: Tool) {
    if (!state.user || state.busy) return
    if ((tool === Tool.Team || tool === Tool.Settings) && !isAdmin(state)) return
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
    const next = await snapshot(client)
    if (!active()) return
    const order = next.orders.find(item => item.id === state.order?.id)
    const customer = next.customers.find(item => item.id === state.customer?.id)
    const linked = next.customers.find(item => item.id === state.linked?.id)
    const changed = state.customer && customer && (customer.version !== state.customer.version ||
      customer.salesId !== state.customer.salesId)
    const lost = (state.order && !order) || (state.customer && !customer)
    patch({ ...next, offline: false, linked: linked && { id: linked.id, name: linked.name },
      ...(lost || changed ? closedPanel(state.user?.id) : { order, customer }),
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
    return run(async active => {
      const { user } = await client.staffLogin(account.trim(), password)
      if (!active()) {
        if (!state.user && !state.busy) client.setToken('')
        return
      }
      try {
        if (user.role !== Role.Admin && user.role !== Role.Sales) throw new ApiError(ErrorCode.Forbidden)
        const rows = await snapshot(client)
        if (active()) patch({ ...rows, user, offline: false })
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
      if (active()) patch({ ...closedPanel(state.user?.id), order, panel: Panel.Order })
    })
  }
  async function openMessage(orderId: string) {
    if (state.busy || !state.user) return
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
    if (state.busy || !state.user) return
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
      await write()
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
  return { subscribe, getState, actions, resetSession }
}
