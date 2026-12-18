import { project, View, type ViewProps } from '../views'
import { ArrowUpRight, ClipboardList, Clock3, Truck, Building2, ChevronRight } from 'lucide-react'
import { money } from '@client'
import { zh } from '@staff/zh'
import { paidSummary } from '@staff/summary'
import { Tab } from '@staff/workspace'
import { OrderTable } from './OrderTable'

const metricIcons = [ClipboardList, Clock3, Truck, Building2]

function PaidOverview({ vm }: ViewProps<typeof View.PaidOverview>) {
  const byOwner = vm.admin && !vm.filter
  const { rows, totalFen, count } = paidSummary(vm.visibleOrders, byOwner)
  return (
    <div className="card overview">
      <section className="amount">
        <h2>{zh.paidTotal}</h2>
        <strong>{money(totalFen)}</strong>
        <b>{zh.paidCount} {count}</b>
        <p>{zh.paidHint}</p>
      </section>
      <section className="breakdown">
        <h2>{byOwner ? zh.ownerBreakdown : zh.customerBreakdown}</h2>
        {rows.map(row => (
          <div key={row.id} className="contribution">
            <span title={row.name}>{row.name}</span>
            <meter min={0} max={totalFen} value={row.totalFen} aria-label={row.name} />
            <b>{money(row.totalFen)}</b>
          </div>
        ))}
        {!rows.length && <p>{zh.noPaid}</p>}
      </section>
    </div>
  )
}

export function Dashboard({ vm }: ViewProps<typeof View.Dashboard>) {
  return (
    <>
      <section className="metrics">
        {vm.metrics.map((metric, index) => {
          const Icon = metricIcons[index]
          return (
            <button key={metric.title} onClick={() => vm.navigate(metric.tab, metric.status)}>
              <div className="row"><Icon /><ArrowUpRight /></div>
              <span>{metric.title}</span><strong>{metric.count}</strong>
            </button>
          )
        })}
      </section>
      <PaidOverview {...project(vm, View.PaidOverview)} />
      <section className="card">
        <div className="row tools">
          <h2>{zh.latest}</h2>
          <button className="link" onClick={() => vm.navigate(Tab.Orders)}>{zh.seeMore}<ChevronRight /></button>
        </div>
        <OrderTable rows={vm.recent} onOpen={vm.openOrder} />
      </section>
    </>
  )
}
