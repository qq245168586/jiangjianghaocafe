/// <reference lib="dom" />
// Standalone Web Crypto implementation shared by the web client and Swagger.
// No crypto globals are accessed when the mini-program loads its shared SDK.
export type LoginChallenge = { challenge: string; publicKey: string }
export const CredentialPurpose = { login: 'login+jwe', reset: 'reset+jwe' } as const
type Purpose = typeof CredentialPurpose[keyof typeof CredentialPurpose]
const keyAlgorithm = { name: 'RSA-OAEP', hash: 'SHA-256' }
const contentAlgorithm = { name: 'AES-GCM', length: 256 }
const keyBits = 2048
const nonceBytes = 12
const tagBytes = 16
const maxPayloadBytes = 4096
const challengeFormat = /^[a-zA-Z0-9_-]{43}$/
const maxPublicKeyLength = 1024
const invalidKey = 'Invalid login challenge'
const encodeSegment = (data: Uint8Array) =>
  btoa(String.fromCharCode(...data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export async function sealCredentials(
  { challenge, publicKey }: LoginChallenge, payload: object, purpose: Purpose,
): Promise<{ envelope: string }> {
  if (typeof challenge !== 'string' || !challengeFormat.test(challenge) ||
      typeof publicKey !== 'string' || publicKey.length > maxPublicKeyLength ||
      !Object.values(CredentialPurpose).includes(purpose)) throw new Error(invalidKey)
  const subtle = globalThis.crypto.subtle
  const der = Uint8Array.from(atob(publicKey), c => c.charCodeAt(0))
  const recipient = await subtle.importKey('spki', der, keyAlgorithm, false, ['wrapKey'])
  if ((recipient.algorithm as RsaHashedKeyAlgorithm).modulusLength !== keyBits) throw new Error(invalidKey)
  const key = await subtle.generateKey(contentAlgorithm, true, ['encrypt'])
  const wrapped = await subtle.wrapKey('raw', key, recipient, keyAlgorithm)
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(nonceBytes))
  const utf8 = new TextEncoder()
  const header = encodeSegment(utf8.encode(JSON.stringify({
    alg: 'RSA-OAEP-256', enc: 'A256GCM', kid: challenge, typ: purpose,
  })))
  const clear = utf8.encode(JSON.stringify(payload))
  try {
    if (clear.byteLength > maxPayloadBytes) throw new Error(invalidKey)
    const sealed = new Uint8Array(await subtle.encrypt({
      name: contentAlgorithm.name, iv, additionalData: utf8.encode(header), tagLength: tagBytes * 8,
    }, key, clear))
    const segments = [new Uint8Array(wrapped), iv, sealed.subarray(0, -tagBytes), sealed.subarray(-tagBytes)]
    return { envelope: [header, ...segments.map(encodeSegment)].join('.') }
  } finally {
    clear.fill(0)
  }
}
