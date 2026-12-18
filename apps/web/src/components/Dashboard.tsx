import { project, View, type ViewProps } from '../views'
import { ArrowUpRight, ClipboardList, Clock3, Truck, Building2, ChevronRight, Info } from 'lucide-react'
import { money } from '@client'
import { zh } from '@staff/zh'
import { paidSummary } from '@staff/summary'
import { Tab } from '@staff/workspace'
import { OrderTable } from './OrderTable'
import { Trend } from './Trend'

const metricIcons = [ClipboardList, Clock3, Truck, Building2]

function PaidOverview({ vm }: ViewProps<typeof View.PaidOverview>) {
  const byOwner = vm.admin && !vm.filter
  const { rows, totalFen, count } = paidSummary(vm.visibleOrders, byOwner)
  return (
    <div className="overview">
      <Trend orders={vm.visibleOrders}/>
      <section className="card breakdown">
        <div className="row">
          <h2>{byOwner ? zh.ownerBreakdown : zh.customerBreakdown}</h2>
          <span>{zh.paidCount} {count}</span>
        </div>
        <section className="amount">
          <span>{zh.paidTotal}<Info aria-label={zh.paidHint} /></span>
          <strong>{money(totalFen)}</strong>
          <p>{zh.paidHint}</p>
        </section>
        {rows.map(row => (
          <div key={row.id} className="contribution">
            <i className="avatar">{row.name[0]}</i>
            <span title={row.name}>{row.name}</span>
            <b>{money(row.totalFen)}</b>
            <meter min={0} max={totalFen} value={row.totalFen} aria-label={row.name} />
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
              <i><Icon /></i>
              <span>{metric.title}</span><strong>{metric.count}</strong>
              <ArrowUpRight/>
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
