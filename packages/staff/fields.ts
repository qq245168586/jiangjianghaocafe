import type { CreateCustomer } from '@client'
import type { Inputs } from './model'

type Names<T> = { [Key in keyof T]-?: Key }
export const Input = {
  Account: 'account', Password: 'password', Query: 'query', Status: 'status',
  Filter: 'filter', AssignedTo: 'assignedTo', Carrier: 'carrier', TrackingNo: 'trackingNo',
} as const satisfies Record<string, keyof Names<Inputs>>

export const Draft = {
  Name: 'name', Type: 'type', SalesId: 'salesId', CreditCode: 'creditCode',
  OperatorName: 'operatorName', LicenseRef: 'licenseRef', Contact: 'contact', Phone: 'phone', Address: 'address',
} as const satisfies Record<string, keyof Names<CreateCustomer>>
