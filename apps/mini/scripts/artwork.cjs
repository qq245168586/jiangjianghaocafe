// Each build emits an exact key-to-URL table. The runtime never joins server input into a URL.
const packaged = ['sun', 'gold', 'mist', 'pine']
const remoteTones = {
  kenya: 'sun',
  huila: 'gold',
  mandheling: 'mist',
  harbor: 'pine',
}
const variants = {
  primary: [
    'Store',
    'ShoppingBag',
    'ClipboardList',
    'UserRound',
    'MapPin',
    'ChevronRight',
    'ChevronLeft',
    'Plus',
    'Minus',
    'ArrowRight',
    'RefreshCw',
    'Check',
    'Package',
    'Trash2',
    'Search',
    'ShoppingBasket',
    'Truck',
    'Coffee',
    'CircleCheck',
    'X',
  ],
  muted: ['Store', 'ShoppingBag', 'ClipboardList', 'UserRound'],
  white: ['Plus', 'Check', 'ArrowRight', 'ShoppingBag', 'ChevronRight'],
}
const uiImages = new Set([
  'brand.png',
  'ridge.png',
  'icon.png',
  ...Object.entries(variants).flatMap(([tone, names]) =>
    names.map((name) => name + '-' + tone + '.png')
  ),
])

function artworkFor(proxyOrigin) {
  const prefix = proxyOrigin ? proxyOrigin + '/media/products/' : '/static/'
  const keys = proxyOrigin ? [...packaged, ...Object.keys(remoteTones)] : packaged
  return Object.fromEntries(
    keys.map((key) => [key, { tone: remoteTones[key] ?? key, src: prefix + key + '.png' }])
  )
}

module.exports = { packaged, artworkFor, variants, uiImages }
