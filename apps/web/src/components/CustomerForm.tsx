import { View, type ViewProps } from '../views'
import { Draft } from '@staff/fields'
import type { CustomerType } from '@client'
import { zh } from '@staff/zh'
import { kinds } from '@staff/workspace'
import { SalesPicker } from './SalesPicker'

export function CustomerForm({ vm }: ViewProps<typeof View.CustomerForm>) {
  return (
    <form onSubmit={e => { e.preventDefault(); void vm.create() }}>
      {import.meta.env.DEV && <p>{zh.temporary}</p>}
      <label>
        {zh.sales}
        <SalesPicker value={vm.draft.salesId} sales={vm.sales}
                     onPick={id => vm.setDraft(Draft.SalesId, id)} disabled={!vm.admin} />
      </label>
      <label>
        {zh.type}
        <select value={vm.draft.type} onChange={e => vm.setDraft(Draft.Type, e.target.value as CustomerType)}>
          {kinds.map(kind => <option key={kind} value={kind}>{zh.kinds[kind]}</option>)}
        </select>
      </label>
      {vm.fields.map(field => (
        <label key={field}>
          {zh[field]}
          <input required autoComplete="off" value={vm.draft[field] ?? ''}
                 onChange={e => vm.setDraft(field, e.target.value)} />
        </label>
      ))}
      <button className="primary" disabled={vm.busy || vm.offline}>{zh.save}</button>
    </form>
  )
}
