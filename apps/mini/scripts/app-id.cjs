const fs = require('node:fs')
const path = require('node:path')
const { parseEnv } = require('node:util')

const guestId = 'touristappid'
const localConfig = path.join(__dirname, '..', '.env.local')

function resolveAppId({ env, dev, checking, localFile = localConfig }) {
  let id = env.MINI_APP_ID
  // Only read the project identity. Never import local URLs, codes or secrets into process.env.
  if (!id && dev && !checking && fs.existsSync(localFile)) {
    id = parseEnv(fs.readFileSync(localFile, 'utf8')).MINI_APP_ID
  }
  if (!id || id === guestId) return guestId
  if (!/^wx[0-9a-f]{16}$/.test(id)) throw Error('Invalid MINI_APP_ID')
  return id
}

module.exports = { resolveAppId, guestId }
