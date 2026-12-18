import { baseView, client, loadScreen } from '../service'
import { add, updateBadge } from '../cart'
import { image, icons, open, Route } from '../resources'
import { presentProduct } from '../presentation'

type Tile = ReturnType<typeof presentProduct>
const allCategories = ''
function project(products: Tile[], term: string, filter: string) {
  const filters = new Set<string>([allCategories])
  for (const p of products) if (p.category) filters.add(p.category)
  const selected = filters.has(filter) ? filter : allCategories
  const shown = products.filter((p) => {
    const match = selected === allCategories || p.category === selected
    const text = [p.name, p.origin, p.flavor, p.description, p.category].join(' ').toLowerCase()
    return match && text.includes(term.trim().toLowerCase())
  })
  return {
    term,
    filter: selected,
    shown,
    filters: Array.from(filters),
    feature: products.find((p) => p.featured) ?? null,
  }
}
Page({
  data: {
    ...baseView,
    ...project([], '', allCategories),
    products: [] as Tile[],
    image,
    searchIcon: icons.Search,
    closeIcon: icons.X,
    exploreIcon: icons.ArrowRight,
    plusIcon: icons.PlusWhite,
    inset: 0,
  },
  onLoad() {
    const { statusBarHeight } = wx.getWindowInfo()
    this.setData({ inset: statusBarHeight })
  },
  onShow() {
    return this.reload()
  },
  reload() {
    return loadScreen(
      this,
      async () => {
        updateBadge()
        const products = (await client.products()).map(presentProduct)
        this.setData({ products, ...project(products, this.data.term, this.data.filter) })
      },
      false
    )
  },
  search(event: WechatMiniprogram.Input) {
    this.setData(project(this.data.products, event.detail.value, this.data.filter))
  },
  reset() {
    this.setData(project(this.data.products, '', allCategories))
  },
  choose(event: WechatMiniprogram.TouchEvent) {
    this.setData(project(this.data.products, this.data.term, event.currentTarget.dataset.name))
  },
  detail(event: WechatMiniprogram.TouchEvent) {
    const { id } = event.currentTarget.dataset
    if (!this.data.error && !this.data.busy && this.data.shown.some((p) => p.id === id))
      open(Route.Product, id)
  },
  addItem(event: WechatMiniprogram.TouchEvent) {
    if (this.data.busy || this.data.error) return
    const p = this.data.shown.find((p) => p.id === event.currentTarget.dataset.id)
    if (p?.available) add(p)
  },
})
