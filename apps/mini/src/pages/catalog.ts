import { baseView, client, loadScreen } from '../service'
import { add, updateBadge } from '../cart'
import { image, icons, open, Route } from '../resources'
import { catalogTile, project } from '../catalog-filter'

Page({
  data: {
    ...baseView,
    ...project([]),
    products: [] as ReturnType<typeof catalogTile>[],
    facetsOpen: false,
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
        const products = (await client.products()).map(catalogTile)
        const { term, filter, selected } = this.data
        this.setData({ products, ...project(products, term, filter, selected) })
      },
      false
    )
  },
  search(event: WechatMiniprogram.Input) {
    const { products, filter, selected } = this.data
    this.setData(project(products, event.detail.value, filter, selected))
  },
  reset() {
    this.setData({ ...project(this.data.products), facetsOpen: false })
  },
  choose(event: WechatMiniprogram.TouchEvent) {
    const { products, term, filter, filters } = this.data
    const { name } = event.currentTarget.dataset
    if (name !== filter && filters.includes(name)) this.setData(project(products, term, name))
  },
  toggleFacets() {
    this.setData({ facetsOpen: !this.data.facetsOpen })
  },
  toggleValue(event: WechatMiniprogram.TouchEvent) {
    const { name, value } = event.currentTarget.dataset
    const { products, term, filter, selected, facets, facetsOpen } = this.data
    const choice = facets
      .find((group) => group.name === name)
      ?.values.find((item) => item.value === value)
    if (!facetsOpen || !choice) return
    const next = choice.chosen
      ? selected.filter((item) => item.name !== name || item.value !== value)
      : [...selected, { name, value }]
    this.setData(project(products, term, filter, next))
  },
  detail(event: WechatMiniprogram.TouchEvent) {
    const { id } = event.currentTarget.dataset
    if (!this.data.error && !this.data.busy && this.data.shown.some((p) => p.id === id))
      open(Route.Product, id)
  },
  addItem(event: WechatMiniprogram.TouchEvent) {
    if (this.data.busy || this.data.error) return
    const p = this.data.shown.find((p) => p.id === event.currentTarget.dataset.id)
    if (p?.limit) add(p)
  },
})
