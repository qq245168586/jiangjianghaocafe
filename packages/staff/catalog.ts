import type { Bean, CategoryAttributeOptions, Product, ProductAttribute, ProductCategory, Spec } from '@client'
import { CATALOG, FEN_PER_YUAN, MAX_BAGS, MAX_GRAMS } from './config'
import { priceInFen } from './summary'
import { zh } from './zh'

const lengthOf = (value: string) => [...value].length
const trimmed = (text: string) => text.trim()
const itemKey = (s: string) => s.toLowerCase()
const separators = /[,，、\n]/u
export function parseList(text: string) {
  const items = text.split(separators).map(trimmed).filter(Boolean)
  return [...new Map(items.map(value => [itemKey(value), value])).values()]
}
export const validList = (items: string[]) =>
  items.length <= CATALOG.fieldLimit && items.every(value => lengthOf(value) <= CATALOG.nameLimit)

export interface OptionDraft { text: string; multiple: boolean }
export function optionDrafts(category?: ProductCategory) {
  return new Map<string,OptionDraft>((category?.attributeOptions ?? []).map(group=>[
    itemKey(group.name), {text:group.values.join('\n'), multiple:!!group.multiple},
  ]))
}
export function categoryOptions(names:string[], drafts:Map<string,OptionDraft>) {
  const groups:CategoryAttributeOptions[]=[]
  for (const name of names) {
    const draft=drafts.get(itemKey(name))
    if (!draft) continue
    const values=draft.text.split(/\r?\n/).map(trimmed).filter(Boolean)
    if (values.length>CATALOG.choiceCount || new Set(values.map(itemKey)).size!==values.length ||
      values.some(value=>lengthOf(value)>CATALOG.choiceLimit || /\p{Cc}/u.test(value) ||
        (draft.multiple && value.includes(zh.fieldDivider)))) return
    if (values.length || draft.multiple) groups.push({name,values,...(draft.multiple ? {multiple:true} : {})})
  }
  return groups
}

export function optionFor(category: ProductCategory | undefined, name: string) {
  return category?.attributeOptions?.find(group=>itemKey(group.name)===itemKey(name.trim()))
}
const selections = (value:string, group:CategoryAttributeOptions) =>
  (group.multiple ? value.split(zh.fieldDivider) : [value]).map(trimmed).filter(Boolean)
export function optionSelected(value:string, option:string, group:CategoryAttributeOptions) {
  return selections(value,group).some(item=>itemKey(item)===itemKey(option))
}
export function changeOption(value:string, option:string, group:CategoryAttributeOptions) {
  const selected=optionSelected(value,option,group)
  if (!group.multiple) return selected ? '' : option
  const items=selections(value,group)
  const next=(selected ? items.filter(item=>itemKey(item)!==itemKey(option)) : [...items,option]).join(zh.fieldDivider)
  return lengthOf(next)<=CATALOG.valueLimit ? next : undefined
}

export function finiteStock(products: Product[]) {
  const finite = products.filter(sku => !sku.unlimited)
  return finite.length ? finite.reduce((sum, sku)=>sum+sku.available, 0) : undefined
}

export function specTitle(item: { specName?: string; weightGrams: number }) {
  return item.specName || (item.weightGrams > 0 ? item.weightGrams + zh.weight : zh.dash)
}

export interface SpecDraft {
  name: string
  code: string
  price: string
  grams: string
  stock: string
  threshold: string
}
export function newSpecDraft(item?: Product): SpecDraft {
  return {
    name: item ? specTitle(item) : '',
    code: item?.specCode ?? item?.id ?? '',
    price: item ? String(item.priceFen / FEN_PER_YUAN) : '',
    grams: item?.weightGrams ? String(item.weightGrams) : '',
    stock: item && !item.unlimited ? String(item.available) : '',
    threshold: String(item?.threshold ?? 0),
  }
}
const whole = (s: string, max: number) => /^\d+$/.test(s) && Number(s) <= max

export function makeSpec(input: SpecDraft, generatedCode: string, previous?: Product): Spec | undefined {
  const priceFen = priceInFen(input.price)
  const specName = input.name.trim()
  const code = input.code.trim() || generatedCode
  const stock = input.stock.trim()
  if (!specName || lengthOf(specName) > CATALOG.nameLimit || !priceFen ||
      !whole(input.grams || '0', MAX_GRAMS) || (stock && !whole(stock, MAX_BAGS)) ||
      (stock && !whole(input.threshold || '0', MAX_BAGS))) return
  return {
    code, specName, priceFen, weightGrams: Number(input.grams),
    threshold: stock ? Number(input.threshold) : 0,
    ...(stock ? { stock: Number(stock) } : {}),
    ...(previous ? { version: previous.specVersion } : {}),
    ...(previous && !previous.unlimited ? { previousStock: previous.available } : {}),
  }
}

export function suggestedAttributes(category: ProductCategory, current: ProductAttribute[]) {
  const occupied = new Set(current.map(p=>itemKey(p.name.trim())))
  const suggestions = (category.attributeNames ?? []).filter(n=>!occupied.has(itemKey(n)))
    .map(name=>({name, value:''}))
  return [...current, ...suggestions].slice(0,CATALOG.fieldLimit)
}

export const categoryIdOf = (bean: Bean) => bean.categoryId || CATALOG.coffee

export function attributesFor(bean: Bean, category: ProductCategory) {
  const saved = bean.attributes ?? []
  const legacy = category.id === CATALOG.coffee ? [
    {name:zh.origin,value:bean.origin}, {name:zh.roast,value:bean.roast}, {name:zh.flavor,value:bean.flavor},
  ].filter(row=>row.value && !saved.some(entry=>entry.name===row.name)) : []
  return suggestedAttributes(category, [...saved,...legacy])
}

export interface CategoryFields { attributes:ProductAttribute[]; tagText:string }
export function fieldsForCategory(drafts:Map<string,CategoryFields>, category:ProductCategory, bean:Bean) {
  const draft=drafts.get(category.id)
  if (draft) return draft
  return category.id===categoryIdOf(bean)
    ? {attributes:attributesFor(bean,category),tagText:(bean.tags ?? []).join(zh.fieldDivider)}
    : {attributes:suggestedAttributes(category,[]),tagText:''}
}

export function selectedAttributes(rows: ProductAttribute[]) {
  const items = rows.map(row=>({name:row.name.trim(),value:row.value.trim()})).filter(row=>row.value)
  const names = items.map(entry=>itemKey(entry.name))
  if (new Set(names).size!==names.length || !validList(names) ||
      items.some(row=>!row.name || lengthOf(row.value)>CATALOG.valueLimit)) return
  return items
}

export function toBean(bean: Bean, category: ProductCategory, rows: ProductAttribute[], tags:string[]): Bean {
  const attributes = selectedAttributes(rows)
  if (!attributes) throw new Error(zh.invalidAttributes)
  const value = (label: string) => attributes.find(row=>row.name===label)?.value ?? ''
  return {
    ...bean, name: bean.name.trim(), description: bean.description?.trim() || '',
    categoryId: category.id, category: category.id===CATALOG.coffee && categoryIdOf(bean)===category.id &&
      bean.category ? bean.category : category.name,
    attributes, tags, origin:value(zh.origin), roast:value(zh.roast), flavor:value(zh.flavor),
  }
}

export type AttributeFilters = Map<string,string[]>
const roastFilters=new Map(Object.entries(zh.roastFilterLabels))
function filterLabels(category:ProductCategory,name:string,values:string[]) {
  return category.id===CATALOG.coffee && name===zh.roast ? values.map(v=>roastFilters.get(v)??v) : values
}
function filterValues(bean:Bean,category:ProductCategory) {
  return attributesFor(bean,category).filter(row=>row.value.trim()).map(({name,value})=>{
    const option=optionFor(category,name)
    const multiple=option ? option.multiple : category.id===CATALOG.coffee && name===zh.flavor
    const values=(multiple ? value.split(zh.fieldDivider) : [value]).map(trimmed).filter(Boolean)
    return {name,values:filterLabels(category,name,values)}
  })
}

export function filterGroups(category:ProductCategory|undefined, beans:Bean[]) {
  if (!category) return []
  const groups=new Map<string,{name:string; values:Map<string,string>}>()
  const add=(name:string,values:string[])=>{
    const key=itemKey(name)
    const group=groups.get(key) ?? {name,values:new Map<string,string>()}
    for (const value of values) if (!group.values.has(itemKey(value))) group.values.set(itemKey(value),value)
    groups.set(key,group)
  }
  for(const name of category.attributeNames ?? []) add(name,filterLabels(category,name,optionFor(category,name)?.values ?? []))
  for(const bean of beans) if(categoryIdOf(bean)===category.id) {
    for(const field of filterValues(bean,category)) add(field.name,field.values)
  }
  return [...groups.values()].filter(g=>g.values.size).map(g=>({name:g.name,values:[...g.values.values()]}))
}

export function toggleFilter(current:AttributeFilters,name:string,value:string) {
  const next=new Map(current)
  const items=current.get(name) ?? []
  const updated=items.includes(value) ? items.filter(v=>v!==value) : [...items,value]
  if (updated.length) next.set(name,updated)
  else next.delete(name)
  return next
}

export function matchFilters(bean:Bean,category:ProductCategory|undefined,selected:AttributeFilters) {
  if (!category || !selected.size) return true
  if (categoryIdOf(bean)!==category.id) return false
  const fields=filterValues(bean,category)
  return [...selected].every(([name,values])=>fields.some(field=>itemKey(field.name)===itemKey(name) &&
    field.values.some(value=>values.some(choice=>itemKey(choice)===itemKey(value)))))
}
