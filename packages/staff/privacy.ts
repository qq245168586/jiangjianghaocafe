import type { Customer } from '@client'
import { zh } from './zh'

const visiblePrefix = 3
const visibleSuffix = 4

// Ignore over-delivered registration and payment fields. Never retain raw
// addresses or complete contact numbers in the staff directory.
export function directoryEntry(source: Customer): Customer {
  const { id, name, salesId, salesName, version } = source
  const first = Array.from(source.contact.trim())[0]
  const contact = first && first !== zh.redacted[0] ? first + zh.redacted : zh.redacted
  const raw = source.phone.trim()
  const phone = raw.length > visiblePrefix + visibleSuffix
    ? raw.slice(0,visiblePrefix) + zh.redacted + raw.slice(-visibleSuffix)
    : zh.redacted
  return { id, name, salesId, salesName, contact, version, phone, address: zh.redacted }
}
