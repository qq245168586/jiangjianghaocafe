import type { Workspace } from '@staff/workspace'
import { Input } from '@staff/fields'

// A view receives a projection of the model, never the complete session.
// Plain callbacks are exposed by name, not a general-purpose field writer.
export function bindActions(vm: Workspace) {
  return {
    ...vm,
    updateAccount: (value: string) => vm.setField(Input.Account, value),
    updatePassword: (value: string) => vm.setField(Input.Password, value),
    updateQuery: (value: string) => vm.setField(Input.Query, value),
    updateStatus: (value: Workspace['status']) => vm.setField(Input.Status, value),
    updateOwner: (value: string) => vm.setField(Input.AssignedTo, value),
    updateCarrier: (value: string) => vm.setField(Input.Carrier, value),
    updateTracking: (value: string) => vm.setField(Input.TrackingNo, value),
  } as const
}

type Model = ReturnType<typeof bindActions>
type Fields = readonly (keyof Model)[]
const paidOverview = ['admin', 'filter', 'visibleOrders'] as const
const customerTable = ['visibleCustomers', 'openCustomer'] as const
const shipment = ['order', 'canShip', 'ship', Input.Carrier, Input.TrackingNo,
  'updateCarrier', 'updateTracking', 'busy', 'offline'] as const

export const View = {
  SessionForm: [Input.Account, Input.Password, 'error', 'busy', 'updateAccount', 'updatePassword', 'login'],
  PaidOverview: paidOverview,
  Dashboard: [...paidOverview, 'metrics', 'recent', 'openOrder', 'navigate'],
  CustomerTable: customerTable,
  Directory: [...customerTable, 'tab', 'linked', Input.Query, Input.Status,
    'updateQuery', 'updateStatus', 'clear', 'visibleOrders', 'openOrder'],
  Inbox: ['messages', 'openOrder'],
  DetailDrawer: ['panel', 'title', 'busy', 'close', 'error', 'offline'],
  CustomerDetail: ['customer', 'navigate', 'admin', 'transfer', Input.AssignedTo, 'updateOwner', 'sales', 'busy', 'offline'],
  CustomerForm: ['sales', 'admin', 'fields', 'draft', 'setDraft', 'create', 'busy', 'offline'],
  ShipmentForm: shipment,
  OrderDetail: [...shipment, 'payment'],
  Dispatch: ['notice', 'busy', 'offline', 'error', 'panel', 'refresh', 'visibleOrders', 'openOrder',
    Input.Query, Input.Status, 'updateQuery', 'updateStatus', 'clear'],
  DispatchDetail: [...shipment, 'payment', 'parcel'],
} as const satisfies Record<string, Fields>

export type ViewProps<T extends Fields> = { vm: Readonly<Pick<Model, T[number]>> }
export function project<T extends Fields>(data: Pick<Model, T[number]>, keys: T): ViewProps<T> {
  const vm = Object.fromEntries(keys.map((key: T[number]) => [key, data[key]]))
  return { vm: Object.freeze(vm) as ViewProps<T>['vm'] }
}
