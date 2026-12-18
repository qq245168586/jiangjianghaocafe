import type { CustomerType, Role } from '@client'
import identity from '../../brand/identity.json'
import copy from './resources/zh-CN.json'

export const zh = Object.freeze({
  ...copy,
  brand: identity.name,
  company: identity.company,
  wordmark: identity.caption,
  slogan: identity.slogan,
  title: [identity.name, copy.title].join(copy.separator),
} satisfies typeof copy & {
  brand: string
  company: string
  wordmark: string
  slogan: string
  role: Record<Role, string>
  kinds: Record<CustomerType, string>
})
