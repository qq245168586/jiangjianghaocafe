// Run node tools/showcase/artwork.cjs to rebuild the four storefront illustrations.
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const sharp = require('sharp')
const IDENTITY = require('../../brand/identity.json')
const read = (file) => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8')
const dir = path.resolve(__dirname, '../../server/internal/showcase/images')
const { bag } = vm.runInNewContext(read('src/components.js') + ';({bag})', {
  IDENTITY,
  MARK: read('brand/mark.svg').trim(),
})

// Retain the shared pouch, wordmark, seal, foil highlights and folds.
const template = bag(0)
const start = template.indexOf('<rect x="22" y="84"')
const end = template.indexOf('<g transform="translate(126 92)')
if (start < 0 || end <= start || !template.includes('1 KG'))
  throw Error('Check shared bag template')

function contours(count, curve) {
  const lines = Array.from({ length: count }, (_, i) => curve(i)).join('')
  return `<path d="${lines}" fill="none" stroke="currentColor" stroke-width="1.25"/>`
}

const labels = [
  {
    key: 'kenya',
    title: 'KENYA',
    caption: 'NYERI / WASHED',
    grams: 250,
    paper: '#EA8294',
    ink: '#492030',
    scene: `<circle cx="86" cy="50" r="12" fill="#FFE499"/>
      <path d="M33 71q4-14-3-18l-8-4h5l8 4-2-5h3l2 8 8-7h4L39 60l-1 10Z"/>
      <path d="M11 48q2-4 9-4 1-4 11-4 5-4 13 0 8-1 10 3 7 0 8 5l-12 2-9-1-9 2-8-2-10 1Z"/>
      <path d="M67 38q4-1 6 2 2-3 6-2-4 1-6 5-2-4-6-5M97 40q3 0 5 2 1-2 5-2-4 1-5 4-2-3-5-4"/>
      ${contours(10, (i) => `M-2 ${73 + i * 3.2}Q32 ${64 + i * 3.1} 61 ${69 + i * 3.4}T120 ${58 + i * 3.9}`)}`,
  },
  {
    key: 'huila',
    title: 'COLOMBIA',
    caption: 'HUILA / HONEY',
    grams: 500,
    paper: '#65CFCC',
    ink: '#143F46',
    scene: `<circle cx="32" cy="49" r="11" fill="#FFF0A4"/>
      <path d="M0 61l19-9 16 8 13-13 11 6 16-16 22 18 11-6 11 6v8L92 58 76 48l-17 9-11-5-11 11-16-6L0 65Z"/>
      <path d="M74.8 37 84 44.6l-7.6-2-4 3-2-2-5 2.6Z" fill="#FFFCDE"/>
      ${contours(11, (i) => `M-2 ${62 + i * 3.6}Q9 ${56 + i * 4} 37 ${66 + i * 3}T82 ${66 + i * 3.7}T120 ${57 + i * 3.2}`)}`,
  },
  {
    key: 'mandheling',
    title: 'INDONESIA',
    caption: 'MANDHELING / WET-HULLED',
    grams: 1000,
    paper: '#164D41',
    ink: '#FFE0A1',
    scene: `<circle cx="75" cy="47" r="10" fill="#FF9D56"/>
      <path d="M27 76Q14 55 1 54q18-2 26 16Q23 53 8 45q15 0 20 22Q29 47 19 38q13 4 12 26Q39 45 49 45q-12 7-17 25Q48 52 58 56 45 58 31 74Z"/>
      <path d="M98 37q0 6 5 6-5 0-5 6 0-6-5-6 5 0 5-6M56 35q0 4 3 4-3 0-3 4 0-4-3-4 3 0 3-4"/>
      ${contours(10, (i) => `M-2 ${66 + i * 3.2}Q23 ${79 + i * 2.9} 46 ${68 + i * 3.6}C60 ${63 + i * 3.8} 69 ${54 + i * 4.3} 81 ${55 + i * 4.3}S98 ${69 + i * 3.4} 120 ${62 + i * 3.6}`)}`,
  },
  {
    key: 'harbor',
    title: 'HARBOR',
    caption: 'BRAZIL + COLOMBIA / BLEND',
    grams: 1000,
    paper: '#253F69',
    ink: '#FCE6B4',
    scene: `<circle cx="86" cy="49" r="12" fill="#FF9465"/>
      <path d="M23 63h34l-6 5H28Zm2-3 15-24v24Zm18 0V42l12 18ZM58 40q3-1 6 2 3-3 6-2-4 1-6 5-2-4-6-5"/>
      <path d="M66 55h36m-38 4h45m-52 4h60" stroke="#253F69" stroke-width="1.7"/>
      ${contours(8, (i) => `M-10 ${70 + i * 3.7}q8-5 16 0t16 0t16 0t16 0t16 0t16 0t16 0t16 0t16 0`)}`,
  },
]

async function render({ key, title, caption, grams, paper, ink, scene }) {
  const weight = grams === 1000 ? '1 KG' : grams + ' G'
  const label = `<svg x="22" y="84" width="118" height="98" viewBox="0 0 118 98">
    <defs><clipPath id="print"><rect width="118" height="98" rx="4"/></clipPath></defs>
    <g clip-path="url(#print)" font-family="Arial,sans-serif" color="${ink}" fill="${ink}">
      <rect width="118" height="98" fill="${paper}"/>
      <text x="7" y="21" font-size="${title.length > 7 ? 15.2 : 16.8}" font-weight="900" letter-spacing="-.75">${title}</text>
      <text x="7" y="31" font-size="6.3" font-weight="bold" letter-spacing="${caption.length > 20 ? 0.48 : 1}">${caption}</text>
      ${scene}
    </g></svg>`
  const svg = template.slice(0, start) + label + template.slice(end).replace('1 KG', weight)
  const meta = await sharp(Buffer.from(svg), { density: 144 })
    .resize({ width: 400 })
    .png({ palette: true, quality: 98 })
    .toFile(path.join(dir, key + '.png'))
  if (meta.height !== 522 || meta.channels !== 4) throw Error('Unexpected image format: ' + key)
}

fs.mkdirSync(dir, { recursive: true })
Promise.all(labels.map(render)).catch((error) => {
  console.error(error)
  process.exitCode = 1
})
