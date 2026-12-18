const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { resolveAppId, guestId } = require('../scripts/app-id.cjs')

const localId = 'wx' + 'a'.repeat(16)
const explicitId = 'wx' + 'b'.repeat(16)
function setup(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-id-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  return { dev: true, checking: false, env: {}, localFile: path.join(folder, '.env.local') }
}

test('dev reads only the local AppID and leaves the process environment untouched', (t) => {
  const options = setup(t)
  assert.equal(resolveAppId(options), guestId)
  const original = process.env.CAFE_API_BASE_URL
  fs.writeFileSync(options.localFile, `MINI_APP_ID="${localId}"\nCAFE_API_BASE_URL=ignored\n`)
  assert.equal(resolveAppId(options), localId)
  assert.equal(process.env.CAFE_API_BASE_URL, original)
  assert.deepEqual(options.env, {})
})

test('explicit AppID takes precedence, release and automated checks ignore local config', (t) => {
  const options = setup(t)
  fs.writeFileSync(options.localFile, 'MINI_APP_ID=' + localId)
  assert.equal(resolveAppId({ ...options, dev: false }), guestId)
  assert.equal(resolveAppId({ ...options, checking: true }), guestId)
  options.env.MINI_APP_ID = explicitId
  assert.equal(resolveAppId(options), explicitId)
  assert.equal(resolveAppId({ ...options, dev: false }), explicitId)
})

test('malformed AppID fails without echoing the configured value', (t) => {
  const options = setup(t)
  fs.writeFileSync(options.localFile, 'MINI_APP_ID=bad-value')
  assert.throws(resolveAppId.bind(null, options), { message: 'Invalid MINI_APP_ID' })
})
