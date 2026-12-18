const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const ts = require('typescript')

const root = path.resolve(__dirname, '..')
const source = path.join(root, 'src')
const sdk = path.resolve(root, '../../packages/client')
const dev = process.argv.includes('--dev')
const checking = dev && process.argv.includes('--check')
const output = path.join(root, 'dist', checking ? 'checks' : dev ? 'dev' : 'build', 'mp-weixin')
const env = process.env
const api = env.CAFE_API_BASE_URL || ''
const buyerCode = dev ? env.CAFE_BUYER_CODE : ''
const base = api.replace(/\/+$/, '')
const { resolveAppId, guestId } = require('./app-id.cjs')
const wxAppId = resolveAppId({ dev, checking, env })
if (dev && (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base) || !buyerCode)) {
  throw Error('Local build requires loopback CAFE_API_BASE_URL and temporary CAFE_BUYER_CODE')
}
if (!dev && api && !/^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(base)) {
  throw Error('Release accepts an HTTPS origin without credentials, path or query')
}
const origin = base
const copy = require('../src/zh-CN.json')
function label(key, value) {
  if (typeof value !== 'string' || !value.startsWith('$')) return value
  const [group, id] = value.slice(1).split('.')
  const text = copy[group]?.[id]
  if (typeof text !== 'string' || !text) throw Error('Missing UI resource ' + value)
  return text
}
const slash = (name) => name.split(path.sep).join('/')
const outputPath = (file) => path.join(output, file)
const compilerFolder = { darwin: 'mac', linux: 'linux', win32: 'windows' }[process.platform]
function runCompiler(name, args) {
  const exe = process.platform === 'win32' ? name + '.exe' : name
  const binary = path.join(
    path.dirname(require.resolve('miniprogram-compiler')),
    'bin',
    compilerFolder,
    exe
  )
  if (process.platform !== 'win32') fs.chmodSync(binary, 0o755)
  const result = execFileSync(binary, args, { cwd: output, maxBuffer: 4 * 1024 * 1024 })
  if (!result.length) throw Error('No output from ' + name)
  if (checking && name === 'wcc') fs.writeFileSync(path.join(output, '../compiled-wxml.js'), result)
}

function collect(folder, target) {
  for (const f of fs.readdirSync(folder, { withFileTypes: true })) {
    const input = path.join(folder, f.name)
    const out = path.join(target, f.name)
    if (f.isDirectory()) {
      collect(input, out)
      continue
    }
    if (f.name.endsWith('.d.ts') || f.name.endsWith('.test.ts')) continue
    if (!/\.(ts|png|json|wxml|wxss)$/.test(f.name)) continue
    fs.mkdirSync(target, { recursive: true })
    if (!input.endsWith('.ts')) {
      if (input.endsWith('.json')) {
        const data = fs.readFileSync(input, 'utf8')
        if (input.startsWith(sdk + path.sep) || f.name === 'zh-CN.json') {
          fs.writeFileSync(
            out + '.js',
            'module.exports = ' + JSON.stringify(JSON.parse(data)) + '\n'
          )
        } else {
          fs.writeFileSync(out, JSON.stringify(JSON.parse(data, label), null, 2) + '\n')
        }
      } else fs.copyFileSync(input, out)
      continue
    }
    let src = fs.readFileSync(input, 'utf8')
    const relative = slash(path.relative(target, outputPath('sdk/index')))
    const localSdk = relative.startsWith('.') ? relative : './' + relative
    src = src.replace(/(['"])@client\1/g, JSON.stringify(localSdk))
    const js = ts
      .transpileModule(src, {
        compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS },
      })
      .outputText.replace(
        /require\((["'])([^"']+\.json)\1\)/g,
        (_, quote, file) => 'require(' + JSON.stringify(file + '.js') + ')'
      )
      .replaceAll('__API_ORIGIN__', () => JSON.stringify(origin))
      .replaceAll('__BUYER_CODE__', () => JSON.stringify(buyerCode))
    fs.writeFileSync(out.slice(0, -3) + '.js', js, { mode: 0o600 })
  }
}
collect(source, output)
collect(sdk, outputPath('sdk'))
const project = {
  appid: wxAppId,
  projectname: copy.t.brand,
  compileType: 'miniprogram',
  miniprogramRoot: './',
  setting: { urlCheck: !dev, es6: true, minified: !dev, postcss: true },
}
fs.writeFileSync(outputPath('project.config.json'), JSON.stringify(project, null, 2))
const app = JSON.parse(fs.readFileSync(outputPath('app.json'), 'utf8'))
const pages = app.pages
const components = fs
  .readdirSync(outputPath('components'))
  .filter((f) => f.endsWith('.wxml'))
  .map((f) => 'components/' + f)
const files = [...pages.map((page) => page + '.wxml'), ...components]
const args = pages.flatMap((page) => {
  const used = JSON.parse(fs.readFileSync(outputPath(page + '.json'), 'utf8')).usingComponents
  for (const file of Object.values(used)) {
    const ref = path.join(path.dirname(outputPath(page)), file)
    if (!fs.existsSync(ref + '.wxml') || !fs.existsSync(ref + '.js'))
      throw Error('Component missing: ' + ref)
  }
  return [page + '.wxml', Object.keys(used).length, ...Object.keys(used)]
})
runCompiler('wcc', ['-d', '-cc', [pages.length, ...args].join(' '), ...files, '-gn', '$gwx'])
runCompiler('wcsc', ['-db', '-pc', '0', 'app.wxss'])
console.log(
  'Native mini-program:',
  pages.length,
  'pages,',
  components.length,
  'components, WXML and WXSS checked at',
  output
)
if (!origin || wxAppId === guestId)
  console.log('Local compilation only. Supply HTTPS API and WeChat AppID before release.')
