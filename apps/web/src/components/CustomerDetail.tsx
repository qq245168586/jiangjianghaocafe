import { View, type ViewProps } from '../views'
import { ArrowRight } from 'lucide-react'
import { zh } from '@staff/zh'
import { Tab } from '@staff/workspace'
import { SalesPicker } from './SalesPicker'

export function CustomerDetail({ vm }: ViewProps<typeof View.CustomerDetail>) {
  const { customer } = vm
  if (!customer) return null
  return (
    <>
      <div className="summary">
        <h3>{customer.name}</h3>
        <p>{zh.sales} {customer.salesName}</p>
      </div>
      <div className="item row">{zh.contact}<b>{customer.contact}</b></div>
      <div className="item row">{zh.phone}<b>{customer.phone}</b></div>
      <div className="item row">{zh.address}<b>{customer.address}</b></div>
      <button onClick={() => vm.navigate(Tab.Orders, undefined, customer)}>
        {zh.customerOrders}<ArrowRight />
      </button>
      {vm.admin && (
        <form onSubmit={e => { e.preventDefault(); void vm.transfer() }}>
          <label>
            {zh.transfer}
            <SalesPicker value={vm.assignedTo} sales={vm.sales} onPick={id => vm.updateOwner(id)} />
          </label>
          <p>{zh.transferHint}</p>
          <button className="primary" disabled={vm.busy || vm.offline || vm.assignedTo === customer.salesId}>
            {zh.transfer}
          </button>
        </form>
      )}
    </>
  )
}
