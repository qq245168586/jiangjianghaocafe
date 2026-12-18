// Rebuild local vector assets from the shared design sources, not a network CDN.
const fs = require('node:fs')
const vm = require('node:vm')
const sharp = require('sharp')
const { icons } = require('lucide')
const { IDENTITY, MARK } = require('../../../brand/load.cjs')
const colors = { primary: IDENTITY.espresso, muted: '#786A61', white: '#fff' }
const { ridge, bag } = vm.runInNewContext(
  fs.readFileSync('../../src/components.js', 'utf8') + ';({ ridge, bag })',
  { IDENTITY, MARK }
)
const render = (name, svg, width) =>
  sharp(Buffer.from(svg), { density: 144 })
    .resize({ width })
    .png({ palette: true, quality: 98 })
    .toFile('src/static/' + name + '.png')
const glyph = (name, stroke) => {
  const paths = icons[name].map(([tag, attrs]) => {
    const props = Object.entries(attrs)
      .map(([k, v]) => k + '="' + v + '"')
      .join(' ')
    return '<' + tag + ' ' + props + '/>'
  })
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="' +
    stroke +
    '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    paths.join('') +
    '</svg>'
  )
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
Promise.all([
  ...Object.entries(variants).flatMap(([tone, names]) =>
    names.map((name) => render(name + '-' + tone, glyph(name, colors[tone]), 72))
  ),
  ...['sun', 'gold', 'mist', 'pine'].map((id, index) => render(id, bag(index), 400)),
  render('ridge', ridge(720, 340, false), 1100),
  render('brand', MARK, 144),
  render('icon', fs.readFileSync('../../brand/icon.svg', 'utf8'), 180),
]).catch((error) => {
  console.error(error)
  process.exitCode = 1
})
