// Local source gate. Business vocabulary comes from the shared client model.
// TS/JS/JSX/TSX use syntax trees. WXML bindings use the same literal checks.
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const models = 'packages/client/models.ts'
const goModel = 'server/internal/commerce/model.go'
const errorModel = 'packages/client/locale.ts'
const fieldsFile = 'packages/staff/fields.ts'
const contracts = JSON.parse(read('contracts/openapi.local.json'))
const fieldNames = new Set(Object.values(contracts.components.schemas).flatMap(m => Object.keys(m.properties || {})))
const labelAttributes = new Set(['title','alt','placeholder','aria-label','aria-description'])
const config = new Set([
  'packages/staff/config.ts',
  'apps/web/src/config.ts',
  'apps/staff/src/config.ts',
  'apps/mini/src/config.ts',
])
const exclusions = new Set([
  'node_modules', 'dist', 'vendor', 'build', 'miniprogram_npm',
  'fixtures', '__fixtures__', 'test', 'tests', '__tests__',
])
const han = /\p{Script=Han}/u
const httpURL = /https?:\/\//i
const xmlNamespaces = new Set(['http://www.w3.org/2000/svg', 'http://www.w3.org/1999/xlink'])
const exclusionsByFile = /(?:\.d\.ts|\.(?:test|spec|fixture)\.[jt]sx?|_test\.go)$/
const syntaxTree = (file, source) =>
  ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)

function declarationName(node) {
  if (!ts.isPropertyAssignment(node.parent)) return
  let parent = node.parent.parent
  if (!ts.isObjectLiteralExpression(parent)) return
  while (ts.isAsExpression(parent.parent) || ts.isSatisfiesExpression(parent.parent)) parent = parent.parent
  if (ts.isVariableDeclaration(parent.parent)) return parent.parent.name.getText()
}

function wireValues() {
  const values = new Map()
  const groups = new Set(['Role', 'OrderStatus', 'CustomerType', 'ErrorCode'])
  function visit(node) {
    if (ts.isStringLiteralLike(node)) {
      const name = declarationName(node)
      if (groups.has(name)) values.set(node.text, name)
    }
    ts.forEachChild(node, visit)
  }
  for (const source of [models, errorModel]) visit(syntaxTree(source, read(source)))
  for (const name of groups) {
    if (![...values.values()].includes(name)) throw Error(models + ' 未找到枚举 ' + name)
  }
  return values
}
const vocabulary = wireValues()

function inspect(file, source) {
  const warnings = []
  const report = (line, message) => warnings.push(file + ':' + line + '  ' + message)
  const check = (value, line, declaration) => {
    const text = value.trim()
    if (!text) return
    if (han.test(text)) report(line, '界面中文请放入本端文案资源，通过键引用')
    if (!config.has(file) && httpURL.test(text) && !xmlNamespaces.has(text)) {
      report(line, '显式网址请移至环境配置，通过已校验的配置项引用')
    }
    const group = vocabulary.get(text)
    if (group && !((file === (group==='ErrorCode'?errorModel:models)) && declaration === group) && declaration !== 'native-enum') {
      report(line, '请引用共享枚举 ' + group + '，避免散落的 ' + text)
    }
  }

  function script(code, startLine) {
    const tree = syntaxTree(file, code)
    function visit(node) {
      if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) ||
          ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node)) {
        const line = startLine + tree.getLineAndCharacterOfPosition(node.getStart(tree)).line
        const parent = node.parent
        const label = ts.isJsxText(node) || (ts.isJsxAttribute(parent) && labelAttributes.has(parent.name.getText()))
        if (label && /[A-Za-z]/.test(node.text)) report(line, '可见文案请使用资源键')
        // typeof's language-level tags are not property keys (e.g. Invoice.number).
        const runtimeTag = ts.isBinaryExpression(parent) && ['number','string','object','boolean','undefined','bigint','function','symbol'].includes(node.text)
          && (ts.isTypeOfExpression(parent.left) || ts.isTypeOfExpression(parent.right))
        if (!runtimeTag && ts.isStringLiteral(node) && fieldNames.has(node.text) && file!==fieldsFile &&
            !ts.isLiteralTypeNode(parent) && !ts.isJsxAttribute(parent) &&
            (ts.isVariableDeclaration(parent) || ts.isElementAccessExpression(parent) ||
             ts.isCallExpression(parent) || ts.isBinaryExpression(parent) || ts.isCaseClause(parent))) {
          report(line,'业务字段使用已声明的键或类型化属性')
        }
        check(node.text, line, declarationName(node))
      }
      ts.forEachChild(node, visit)
    }
    visit(tree)
  }

  if (file.endsWith('.wxml')) {
    // Mask comments and bindings without moving subsequent lines. Parse bound expressions
    // separately so a ternary, e.g. role === 'ADMIN', is not hidden inside an attribute.
    const mask = text => text.replace(/[^\n]/g, ' ')
    const lineAt = offset => source.slice(0, offset).split('\n').length
    const markup = source.replace(/<!--[\s\S]*?-->/g, mask)
      .replace(/\{\{([\s\S]*?)\}\}/g, (all, expr, offset) => {
        script(expr, lineAt(offset))
        return mask(all)
      })
    const attributes = /[\w:.-]+\s*=\s*(?:"([^"]*)"|'([^']*)')/g
    const tags = /<(?:[^"'>]|"[^"]*"|'[^']*')*>/g
    let cursor = 0
    function checkText(end) {
      const raw = markup.slice(cursor, end)
      const start = raw.search(/\S/)
      if (start >= 0) check(raw, lineAt(cursor + start))
    }
    for (const tag of markup.matchAll(tags)) {
      checkText(tag.index)
      for (const attr of tag[0].matchAll(attributes)) {
        check(attr[1] ?? attr[2], lineAt(tag.index + attr.index))
      }
      cursor = tag.index + tag[0].length
    }
    checkText(markup.length)
  } else if (/\.(kt|swift|ets|cpp)$/.test(file)) {
    const tokens = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"""[\s\S]*?"""|"(?:\\.|[^"\\])*"|\x27(?:\\.|[^\x27\\])*\x27/g
    for (const token of source.matchAll(tokens)) {
      if (!['"',"'"].includes(token[0][0])) continue
      const prefix = source.slice(0,token.index)
      const line = prefix.split('\n').length
      const decoded = token[0].slice(1, -1).replace(/\\u([0-9a-f]{4})/gi, (_,hex)=>String.fromCharCode(parseInt(hex,16)))
      const enumField = file.endsWith('/StaffApi.kt') && /const val \w+\s*=\s*$/.test(prefix) && vocabulary.get(decoded)==='ErrorCode'
      if (/\bText\s*\(\s*(?:text\s*=\s*)?$/.test(prefix) && /[a-z]/i.test(decoded)) report(line,'可见文案请使用资源键')
      if (fieldNames.has(decoded)) report(line,'使用类型化字段')
      check(decoded, line, enumField?'native-enum':undefined)
    }
  } else if (file.endsWith('.go')) {
    // Consume comments and rune literals first so examples in comments never trigger.
    const tokens = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`[^`]*`/g
    for (const token of source.matchAll(tokens)) {
      if (!['"', '`'].includes(token[0][0])) continue
      const text = token[0].slice(1, -1)
      const decoded=text.replace(/\\u([0-9a-f]{4})/gi, (_,hex)=>String.fromCharCode(parseInt(hex,16)))
      if (han.test(decoded)) report(source.slice(0,token.index).split('\n').length,'Go 源码不可内嵌界面中文')
      const group = vocabulary.get(decoded)
      if (!group) continue
      const type = {Role:'Role', OrderStatus:'Status', CustomerType:'Subject', ErrorCode:'Code'}[group]
      const before = source.slice(0, token.index)
      const statement = before.slice(before.lastIndexOf('\n') + 1).trim()
      const declaration = new RegExp('^(?:const\\s+)?\\w+\\s+' + type + '\\s*=\\s*$')
      if (file === goModel && declaration.test(statement)) continue
      report(before.split('\n').length, '请引用 commerce.' + type + ' 的常量，避免散落的 ' + text)
    }
  } else {
    script(source, 1)
  }
  return warnings
}

function* walk(dir, extension) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (entry.name.startsWith('.') || exclusions.has(entry.name)) continue
    const file = dir + '/' + entry.name
    if (entry.isDirectory()) yield* walk(file, extension)
    else if (entry.isFile() && extension.test(file) && !exclusionsByFile.test(file)) yield file
  }
}

function main() {
  const clients = ['packages']
  for (const app of fs.readdirSync(path.join(root, 'apps'), { withFileTypes: true })) {
    const dir = 'apps/' + app.name + '/src'
    if (app.isDirectory() && fs.existsSync(path.join(root, dir))) clients.push(dir)
  }
  const files = clients.flatMap(dir => [...walk(dir, /\.(?:wxml|[jt]sx?)$/)])
  files.push(...[...walk('apps/staff/composeApp/src', /\.kt$/)].filter(f => !f.includes('Test/')))
  files.push(...walk('server', /\.go$/))
  files.push(...walk('apps/staff/iosApp/Source',/\.swift$/))
  files.push(...walk('apps/staff/harmonyApp/entry/src/main',/\.(ets|cpp)$/))
  const warnings = files.sort().flatMap(file => inspect(file, read(file)))
  if (warnings.length) {
    console.error(warnings.join('\n'))
    process.exitCode = 1
  } else {
    console.log('OK · 已检查 ' + files.length + ' 个业务文件的界面文案、字段键、枚举和服务地址')
  }
}

module.exports = { inspect }
if (require.main === module) main()
