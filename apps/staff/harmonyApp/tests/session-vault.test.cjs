// Exercise the actual ArkTS host callback against a strict stand-in for Asset Store Kit.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const { createHash, randomBytes } = require('node:crypto')

const pages = path.join(__dirname, '../entry/src/main/ets/pages')
const bridge = fs.readFileSync(path.join(__dirname,
  '../../composeApp/src/ohosMain/kotlin/cafe/ArkHost.kt'), 'utf8')
const origin = 'https://one.example.test'
const other = origin + ':8443'
const tag = { ALIAS: 1, SECRET: 2, ACCESSIBILITY: 3, SYNC_TYPE: 4, CONFLICT_RESOLUTION: 5, RETURN_TYPE: 6 }
const operation = name => Number(bridge.match(new RegExp(name + '\\((\\d+)\\)'))?.[1])
const encode = value => new TextEncoder().encode(value).buffer
const token = () => randomBytes(32).toString('base64url')

function fixture() {
  const db = new Map()
  const policy = []
  let locked = false
  let rejectSave = false
  let handler
  function key(query) {
    const alias = query.get(tag.ALIAS)
    if (locked || !alias?.length) throw Error()
    return Buffer.from(alias).toString('hex')
  }
  const asset = {
    Tag: tag, ReturnType: { ALL: 0 }, Accessibility: { DEVICE_UNLOCKED: 2 },
    SyncType: { NEVER: 0 }, ConflictResolution: { OVERWRITE: 0 },
    addSync(attrs) {
      const id = key(attrs)
      if (rejectSave) throw Error()
      policy.push([attrs.get(tag.ACCESSIBILITY), attrs.get(tag.SYNC_TYPE), attrs.get(tag.CONFLICT_RESOLUTION)])
      db.set(id, attrs.get(tag.SECRET).slice())
    },
    querySync(query) {
      const value = db.get(key(query))
      if (!value || query.get(tag.RETURN_TYPE) !== asset.ReturnType.ALL) throw Error()
      return [new Map([[tag.SECRET, value.slice()]])]
    },
    removeSync(query) { db.delete(key(query)) }
  }
  const imports = {
    '@kit.AssetStoreKit': { asset },
    '@kit.ArkTS': { util: { TextEncoder: class { encodeInto(text) { return new Uint8Array(encode(text)) } } } },
    '@kit.CryptoArchitectureKit': { cryptoFramework: { createMd(name) {
      const hash = createHash(name)
      return { updateSync: ({ data }) => hash.update(data), digestSync: () => ({ data: new Uint8Array(hash.digest()) }) }
    } } },
    '@kit.AbilityKit': {}, '@kit.NotificationKit': {}, '@kit.CoreFileKit': {},
    'libentry.so': { default: { installHost(cb) { handler = cb } } },
  }
  function load(name) {
    if (Object.hasOwn(imports, name)) return imports[name]
    const { outputText } = ts.transpileModule(fs.readFileSync(path.join(pages, name + '.ets'), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    })
    const exports = {}
    new Function('require', 'exports', 'canIUse', outputText)(load, exports, () => true)
    return exports
  }
  function launch() { load('./NativeHost').installNativeHost({}) }
  launch()
  return {
    db, policy, launch, lock(value) { locked = value },
    rejectSave() { rejectSave = true },
    digest(buffer) { return handler(operation('Digest'), '', '', '', buffer) },
    save(host, value) {
      const buffer = encode(value)
      handler(operation('SaveSession'), host, '', '', buffer)
      assert.ok(new Uint8Array(buffer).every(b => b === 0), 'clear temporary native input')
    },
    read(host) {
      return new TextDecoder().decode(handler(operation('ReadSession'), host, '', '', new ArrayBuffer(0)))
    },
    clear(host) { handler(operation('ClearSession'), host, '', '', new ArrayBuffer(0)) },
  }
}

test('Harmony installs the session vault before creating the Compose screen', () => {
  assert.match(bridge, /deviceSessionVault\s*=/)
  const index = fs.readFileSync(path.join(pages, 'Index.ets'), 'utf8')
  assert.match(index, /installNativeHost\(context\)[\s\S]+host\.createScreen\(\)/)
})

test('refresh survives a cold launch, rotates in place, and clears by HTTPS origin', () => {
  const store = fixture()
  const a = token(), b = token(), c = token()
  assert.equal(store.read(origin), '')
  store.save(origin, a)
  store.save(other, b)
  assert.deepEqual([...store.db.keys()], [origin, other].map(url =>
    createHash('sha256').update('staff.session.v1.' + url).digest('hex')))
  store.launch()
  assert.equal(store.read(origin), a)
  assert.equal(store.read(other), b)
  store.save(origin, c)
  assert.equal(store.db.size, 2)
  assert.deepEqual(store.policy, Array(3).fill([2, 0, 0]))
  assert.equal(store.read(origin), c)
  store.clear(origin)
  assert.equal(store.read(origin), '')
  assert.equal(store.read(other), b)
})

test('failed rotation removes only the invalidated grant and leaves file digests intact', () => {
  const store = fixture()
  const value = token()
  store.save(origin, token())
  store.save(other, value)
  store.rejectSave()
  store.save(origin, token())
  assert.equal(store.read(origin), '')
  assert.equal(store.read(other), value)
  const input = randomBytes(500)
  const actual = Buffer.from(store.digest(Uint8Array.from(input).buffer))
  assert.deepEqual(actual, createHash('sha256').update(input).digest())
})

test('invalid origins and unavailable Asset Store never use a fallback store', () => {
  const store = fixture()
  for (const invalid of ['http://localhost', origin + '/path', origin + '?login', '']) {
    store.save(invalid, token())
    assert.equal(store.read(invalid), '')
  }
  store.lock(true)
  store.save(origin, token())
  assert.equal(store.read(origin), '')
  assert.equal(store.db.size, 0)
  store.lock(false)
  assert.equal(store.read(origin), '')
})
