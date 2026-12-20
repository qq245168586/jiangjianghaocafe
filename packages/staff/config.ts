export const TIMEOUT_MS = 10_000
export const POLL_INTERVAL_MS = 4_000
export const RECENT_LIMIT = 5
export const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000
export const DAY_MS = 24 * 60 * 60 * 1000
export const PERIOD = { day: 1, week: 7, fortnight: 14, month: 30 } as const
export const FEN_PER_YUAN = 100
export const MAX_PRICE_FEN = 10_000_000
export const MAX_GRAMS = 1_000_000
export const MAX_BAGS = 1_000_000
export const MAX_IMAGE_BYTES = 2 << 20
export const uploadFormats = ['image/png', 'image/jpeg']

export const CATALOG = Object.freeze({
  coffee: 'coffee', nameLimit: 64, descriptionLimit: 2000, fieldLimit: 20, valueLimit: 128,
  choiceCount: 10, choiceLimit: 32,
  fractionStep: 1 / FEN_PER_YUAN,
})
