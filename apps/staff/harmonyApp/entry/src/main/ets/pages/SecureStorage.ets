import { asset } from '@kit.AssetStoreKit'
import { util } from '@kit.ArkTS'
import { cryptoFramework } from '@kit.CryptoArchitectureKit'

const Hash = 'SHA256'
const SessionNamespace = 'staff.session.v1.'
const Origin = /^https:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?$/
const MaxSecretBytes = 1024

export function hash(data: Uint8Array): Uint8Array {
  try {
    if (canIUse('SystemCapability.Security.CryptoFramework.MessageDigest')) {
      const digest = cryptoFramework.createMd(Hash)
      digest.updateSync({ data: data })
      return digest.digestSync().data
    }
  } catch {
    // Do not send a partial key to the asset service.
  }
  return new Uint8Array(0)
}

// The alias is independent of both the user's account and the rotating secret.
function item(origin: string): asset.AssetMap | undefined {
  if (!Origin.test(origin) || !canIUse('SystemCapability.Security.Asset')) return undefined
  const alias = hash(new util.TextEncoder().encodeInto(SessionNamespace + origin))
  if (!alias.length) return undefined
  const query: asset.AssetMap = new Map()
  query.set(asset.Tag.ALIAS, alias)
  return query
}

export function readSession(origin: string): ArrayBuffer {
  try {
    const query = item(origin)
    if (query) {
      query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL)
      const rows = asset.querySync(query)
      if (rows.length === 1) {
        const secret = rows[0].get(asset.Tag.SECRET) as Uint8Array
        try {
          if (secret.length <= MaxSecretBytes) return secret.slice().buffer
        } finally {
          secret.fill(0)
        }
      }
    }
  } catch {
    // Missing, unavailable or locked. Do not substitute another environment's login.
  }
  return new ArrayBuffer(0)
}

export function clearSession(origin: string): void {
  try {
    const query = item(origin)
    if (query) asset.removeSync(query)
  } catch {
    // Session revocation must proceed even if the asset is absent.
  }
}

export function saveSession(origin: string, data: ArrayBuffer): void {
  const secret = new Uint8Array(data)
  try {
    const attrs = item(origin)
    if (!attrs || secret.length === 0 || secret.length > MaxSecretBytes) return
    attrs.set(asset.Tag.SECRET, secret)
    attrs.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_UNLOCKED)
    attrs.set(asset.Tag.SYNC_TYPE, asset.SyncType.NEVER)
    attrs.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.OVERWRITE)
    asset.addSync(attrs)
  } catch {
    // Rotation invalidates the old token. Never fall back to plaintext preferences.
    clearSession(origin)
  } finally {
    secret.fill(0)
  }
}
