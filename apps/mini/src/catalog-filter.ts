import type { Product } from '@client'
import { presentProduct } from './presentation'
import { t } from './resources'
import { roastAliases } from './zh-CN.json'

const coffeeId = 'coffee'
const separator = '、'
const aliases = new Map(Object.entries(roastAliases))
type Tile = ReturnType<typeof presentProduct>
export interface Choice {
  name: string
  value: string
}
type Fields = Map<string, Set<string>>

// A merchant-defined value takes precedence over its historic coffee field.
export function catalogTile(product: Product) {
  const saved = new Map(product.attributes?.map(({ name, value }) => [name.trim(), value]))
  return presentProduct({
    ...product,
    origin: saved.get(t.origin) || product.origin,
    roast: saved.get(t.roast) || product.roast,
    flavor: saved.get(t.flavor) || product.flavor,
    process: saved.get(t.process) || product.process,
  })
}

function categories(p: Tile): string[] {
  const labels = p.categoryId === coffeeId ? [t.coffeeCategory] : []
  if (p.category && !labels.includes(p.category)) labels.push(p.category)
  return labels
}

function add(fields: Fields, name: string, value: string) {
  if (!name || !value) return
  if (!fields.has(name)) fields.set(name, new Set())
  fields.get(name)!.add(value)
}

function fieldsFor(p: Tile) {
  const fields: Fields = new Map()
  const addValues = (name: string, raw?: string) => {
    for (const token of raw?.split(separator) ?? []) {
      const value = token.trim()
      add(fields, name, name === t.roast ? (aliases.get(value) ?? value) : value)
    }
  }
  addValues(t.origin, p.origin)
  addValues(t.roast, p.roast)
  addValues(t.flavor, p.flavor)
  addValues(t.process, p.process)
  for (const attr of p.attributes ?? []) addValues(attr.name.trim(), attr.value)
  return fields
}

function searchable(p: Tile, fields: Fields) {
  return [
    p.name,
    p.description,
    p.specName,
    p.origin,
    p.flavor,
    p.process,
    p.roast,
    ...categories(p),
    ...(p.tags ?? []),
    ...(p.attributes ?? []).map((attr) => attr.value),
    ...Array.from(fields, ([name, values]) => [name, ...values]).flat(),
  ]
    .join(' ')
    .toLowerCase()
}

export function project(products: Tile[], term = '', filter = '', choices: Choice[] = []) {
  const filters = [...new Set(['', ...products.flatMap(categories)])]
  if (!filters.includes(filter)) {
    filter = ''
    choices = []
  }
  const all: Fields = new Map()
  const rows = products
    .filter((p) => !filter || categories(p).includes(filter))
    .map((p) => {
      const fields = fieldsFor(p)
      for (const [name, values] of fields) for (const value of values) add(all, name, value)
      return { p, fields }
    })
  // Losing a product during a refresh may invalidate a selection. A search
  // that temporarily hides a product must still let the user deselect it.
  const selected = choices
    .filter(({ name, value }) => all.get(name)?.has(value))
    .map(({ name, value }) => ({ name, value, key: JSON.stringify([name, value]) }))
  const active: Fields = new Map()
  for (const { name, value } of selected) add(active, name, value)
  const query = term.trim().toLowerCase()
  const shown: Tile[] = []
  const available: Fields = new Map()
  for (const { p, fields } of rows) {
    if (query && !searchable(p, fields).includes(query)) continue
    const missing = [...active].filter(
      ([name, values]) => ![...values].some((value) => fields.get(name)?.has(value))
    )
    if (!missing.length) shown.push(p)
    // Within a group, a second selection broadens the result. Only the other
    // groups constrain which alternatives are worth displaying here.
    if (missing.length > 1) continue
    for (const [name, values] of fields) {
      if (missing.length && missing[0][0] !== name) continue
      for (const value of values) add(available, name, value)
    }
  }
  const facets = [...all]
    .map(([name, values]) => ({
      name,
      values: [...values]
        .filter((value) => active.get(name)?.has(value) || available.get(name)?.has(value))
        .map((value) => ({ value, chosen: active.get(name)?.has(value) ?? false })),
    }))
    .filter((group) => group.values.length)
  return {
    term,
    filter,
    filters,
    selected,
    facets,
    shown,
    feature: products.find((p) => p.featured) ?? null,
  }
}
