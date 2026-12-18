import { zh } from '@staff/zh'
import type { User } from '@client'

interface Props {
  sales: User[]
  value?: string
  onPick: (id: string) => void
  currentUserId?: string
  disabled?: boolean
}

export function SalesPicker({ value, sales, onPick, currentUserId, disabled }: Props) {
  return (
    <select value={value} onChange={e => onPick(e.target.value)} aria-label={zh.sales} disabled={disabled}>
      {currentUserId && <option value="">{zh.team}</option>}
      {sales.map(s => (
        <option key={s.id} value={s.id}>{s.id === currentUserId ? zh.me : s.name}</option>
      ))}
    </select>
  )
}
