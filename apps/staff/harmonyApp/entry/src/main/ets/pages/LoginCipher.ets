import { cryptoFramework } from '@kit.CryptoArchitectureKit'

const RSA_SPEC = 'RSA2048'
const WRAP = RSA_SPEC + '|PKCS1_OAEP|SHA256|MGF1_SHA256'
const KEY = 'AES256'
const CONTENT = KEY + '|GCM|NoPadding'
const NONCE_BYTES = 12
const TAG_BYTES = 16

export function sealLogin(spki: ArrayBuffer, aad: ArrayBuffer, input: ArrayBuffer): ArrayBuffer[] {
  const plaintext = new Uint8Array(input)
  try {
    if (canIUse('SystemCapability.Security.CryptoFramework.Cipher') &&
        canIUse('SystemCapability.Security.CryptoFramework.Key') &&
        canIUse('SystemCapability.Security.CryptoFramework.Key.SymKey') &&
        canIUse('SystemCapability.Security.CryptoFramework.Key.AsymKey') &&
        canIUse('SystemCapability.Security.CryptoFramework.Rand')) {
      const receiver = cryptoFramework.createAsyKeyGenerator(RSA_SPEC)
        .convertKeySync({ data: new Uint8Array(spki) }, null).pubKey
      const key = cryptoFramework.createSymKeyGenerator(KEY).generateSymKeySync()
      try {
        const rsa = cryptoFramework.createCipher(WRAP)
        rsa.initSync(cryptoFramework.CryptoMode.ENCRYPT_MODE, receiver, null)
        const raw = key.getEncoded()
        let wrapped: Uint8Array
        try {
          wrapped = rsa.doFinalSync(raw).data
        } finally {
          raw.data.fill(0)
        }
        const iv = cryptoFramework.createRandom().generateRandomSync(NONCE_BYTES)
        const params: cryptoFramework.GcmParamsSpec = {
          algName: 'GcmParamsSpec', iv: iv, aad: { data: new Uint8Array(aad) },
          authTag: { data: new Uint8Array(TAG_BYTES) }
        }
        const aes = cryptoFramework.createCipher(CONTENT)
        aes.initSync(cryptoFramework.CryptoMode.ENCRYPT_MODE, key, params)
        const result = aes.doFinalSync({ data: plaintext }).data
        return [wrapped.slice().buffer, iv.data.slice().buffer, result.slice().buffer]
      } finally {
        key.clearMem()
      }
    }
    return []
  } catch {
    return []
  } finally {
    plaintext.fill(0)
  }
}
