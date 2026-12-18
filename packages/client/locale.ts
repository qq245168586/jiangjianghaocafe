import * as copy from './zh-CN.json'
import { OrderStatus } from './models'

const statusLabels: Record<OrderStatus, string> = copy.statuses

export const ErrorCode = {
  InvalidInput: 'INVALID_INPUT',
  Unauthorized: 'UNAUTHORIZED',
  Forbidden: 'FORBIDDEN',
  NotFound: 'NOT_FOUND',
  DuplicateCustomer: 'DUPLICATE_CUSTOMER',
  CustomerChanged: 'CUSTOMER_CHANGED',
  PriceChanged: 'PRICE_CHANGED',
  InsufficientStock: 'INSUFFICIENT_STOCK',
  IdempotencyConflict: 'IDEMPOTENCY_CONFLICT',
  InvalidStatus: 'INVALID_STATUS',
  InternalError: 'INTERNAL_ERROR',
  Network: 'NETWORK',
} as const

const errors: Record<typeof ErrorCode[keyof typeof ErrorCode], string> = copy.errors

export class ApiError extends Error {
  readonly code: keyof typeof errors
  constructor(code: string, readonly status = 0) {
    const safe = Object.prototype.hasOwnProperty.call(errors, code) ? code as keyof typeof errors : ErrorCode.InternalError
    super(safe)
    this.code = safe
  }
}

export const errorText = (error: unknown): string =>
  error instanceof ApiError
    ? (Object.prototype.hasOwnProperty.call(errors, error.code) ? errors[error.code] : errors[ErrorCode.InternalError])
    : errors[ErrorCode.Network]

const currency = { sign: copy.currency, scale: 100, digits: 2 } as const
export const money = (fen: number): string =>
  currency.sign + (fen / currency.scale).toFixed(currency.digits)
export const statusText = (status: OrderStatus): string => statusLabels[status] ?? copy.unknownStatus
