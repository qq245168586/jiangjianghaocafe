import ts from 'typescript'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'

const root = process.cwd()
const read = path => readFileSync(path, 'utf8')
const project = ts.readConfigFile('tsconfig.json', ts.sys.readFile)
const config = ts.parseJsonConfigFileContent(project.config, ts.sys, root)
// Mutation probes replace source text only inside this isolated TypeScript host.
const host = ts.createCompilerHost(config.options)
const altered = process.argv[2]
if (altered) {
  const originals = host.readFile
  const probes = new Map([
    ['field', ['src/components/SalesPicker.tsx', 'disabled?: boolean', 'disabled: boolean']],
    ['status', ['../../packages/client/models.ts', "Closed: 'CLOSED'", "Closed: 'INVALID'"]],
    ['literal', ['src/components/Brand.tsx', '{zh.brand}', String.fromCodePoint(0x6d4b)]],
  ])
  assert.ok(probes.has(altered))
  const [target,before,after] = probes.get(altered)
  host.readFile = filename => {
    const content = originals(filename)
    if (relative(root,filename)!==target) return content
    assert.ok(content.includes(before), 'Mutation source changed. Review the probe.')
    return content.replace(before,after)
  }
}
const program = ts.createProgram(config.fileNames,config.options,host)
const checker = program.getTypeChecker()
const describe = type => checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation)
const parameters = (type, node) => Object.fromEntries(type.getProperties().map(symbol => {
  const name = symbol.getName()
  const optional = symbol.flags & ts.SymbolFlags.Optional ? '?' : ''
  const item = checker.getTypeOfSymbolAtLocation(symbol,node)
  return [name + optional, name === 'vm' ? parameters(item, node) : describe(item)]
}).sort(([a],[b])=>a.localeCompare(b,'en')))
const actual = []
const apiModels = {}
const expectedModels = new Set(['Role','CustomerType','OrderStatus','User','Customer','CreateCustomer',
  'Order','OrderLine','Message','Panel','Tab'])
const offenders = []
for (const file of program.getSourceFiles()) {
  const source = relative(root,file.fileName)
  if (source === '../../packages/client/models.ts' || source === '../../packages/staff/model.ts') {
    function collect(node) {
      if ((ts.isInterfaceDeclaration(node) || ts.isVariableDeclaration(node)) && expectedModels.has(node.name.getText())) {
        const value = parameters(checker.getTypeAtLocation(node.name), node)
        apiModels[node.name.getText()] = ts.isVariableDeclaration(node)
          ? Object.fromEntries(Object.entries(value).map(([k,v])=>[k,JSON.parse(v)]))
          : value
      }
      ts.forEachChild(node,collect)
    }
    collect(file)
  }
  if ((source.startsWith('src/') || source.startsWith('../../packages/staff/')) && /\.tsx?$/.test(source)) {
    const code = file.getFullText()
    if (/\p{Script=Han}/u.test(code) || /\b(?:setField|setDraft)\(\s*['"`]/.test(code)) offenders.push(source)
  }
  if (!source.startsWith('src/') || !source.endsWith('.tsx')) continue
  function find(node) {
    const named = ts.isFunctionDeclaration(node) && node.name || ts.isVariableDeclaration(node) &&
      node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) && node.name
    if (named && /^[A-Z]/.test(named.getText())) {
      const id = 'WEB.' + named.getText()
      const fn = ts.isFunctionDeclaration(node) ? node : node.initializer
      const signature = checker.getSignatureFromDeclaration(fn)
      const all = signature.getParameters()
      assert.ok(all.length <= 1,id)
      const props = all.length ? parameters(checker.getTypeOfSymbolAtLocation(all[0],fn),fn) : {}
      actual.push({id,source,props,returns:describe(signature.getReturnType())})
    }
    ts.forEachChild(node,find)
  }
  find(file)
}
const normalize = rows => rows.toSorted((a,b) => a.id.localeCompare(b.id,'en'))
assert.deepEqual(offenders,[],'UI strings and field names must reference resources or constants')
const contracts = JSON.parse(read('contracts.json'))
assert.deepEqual(normalize(actual),normalize(contracts.map(({id,source,props,returns})=>({id,source,props,returns}))),
  'Changed component signature. Add an explicitly versioned adapter instead of silently changing v1.')
assert.deepEqual(Object.keys(apiModels).sort(),Array.from(expectedModels).sort())
assert.deepEqual(apiModels,contracts.find(c=>c.id==='WEB.App').models,'Domain type or enum changed')
const ids = contracts.map(row => row.id)
assert.equal(new Set(ids).size, ids.length)
const declared = new Set(contracts.flatMap(entry=>entry.cases))
const sourceCases = [read('tests/store.mjs'),read('tests/management.mjs')].join('\n')
const executed = [...sourceCases.matchAll(/(?:step|record)\('(WEB-(?:UI|S)\d+)'/g)].map(match=>match[1])
assert.equal(new Set(executed).size, executed.length)
assert.deepEqual(declared,new Set(executed))
const v2 = new Set(['WEB.App', 'WEB.Team', 'WEB.SessionForm', 'WEB.OrderDetail', 'WEB.BeanEditor', 'WEB.SpecEditor', 'WEB.Catalogue', 'WEB.StockEditor'])
for (const id of v2) assert.ok(ids.includes(id))
for (const row of contracts) {
  assert.equal(row.version,v2.has(row.id) ? 2 : 1,row.id)
  for (const field of ['inputs','outputs','cases']) assert.ok(row[field].length>0 && row[field].every(x=>x.trim()), row.id + '.' + field)
  assert.ok(!Object.hasOwn(row.props.vm || {},'password') || row.id==='WEB.SessionForm')
  if(row.props.vm) assert.ok(!Object.hasOwn(row.props.vm,'poll'))
}
console.log('PASS Web contracts',actual.length,'components',declared.size,'cases')
