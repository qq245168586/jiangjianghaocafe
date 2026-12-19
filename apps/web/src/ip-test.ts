// Only Vite's isolated ip-test mode imports this module. The envelope protects
// against passive password disclosure. It cannot authenticate a page sent over HTTP.
import forge from 'node-forge'
import { CredentialPurpose, sealCredentials as nativeSeal } from '../../../packages/client/envelope'
export { CredentialPurpose }

const keyBytes = 32
const ivBytes = 12
const tagBits = 128
const maxPayload = 4096
const maxSpki = 1024
const requiredBits = 2048
const challengePattern = /^[a-zA-Z0-9_-]{43}$/
const rejected = 'Invalid login challenge'
const asBinary = (bytes: Uint8Array<ArrayBuffer>) => forge.util.createBuffer(bytes).getBytes()
const segment = (bytes: string) => btoa(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
function random(size: number) {
  const data = crypto.getRandomValues(new Uint8Array(size))
  try { return asBinary(data) } finally { data.fill(0) }
}

export const sealCredentials: typeof nativeSeal = async (input, payload, purpose) => {
  if (crypto.subtle) return nativeSeal(input, payload, purpose)
  const { challenge, publicKey } = input
  if (typeof challenge !== 'string' || !challengePattern.test(challenge) ||
    typeof publicKey !== 'string' || publicKey.length > maxSpki ||
    !Object.values(CredentialPurpose).includes(purpose)) throw new Error(rejected)
  const recipient = forge.pki.publicKeyFromAsn1(forge.asn1.fromDer(atob(publicKey)))
  if (recipient.n.bitLength() !== requiredBits) throw new Error(rejected)
  const key = random(keyBytes)
  const wrapped = recipient.encrypt(key, 'RSA-OAEP', {
    md: forge.md.sha256.create(), mgf1: { md: forge.md.sha256.create() }, seed: random(keyBytes),
  })
  const iv = random(ivBytes)
  const header = segment(JSON.stringify({alg:'RSA-OAEP-256',enc:'A256GCM',kid:challenge,typ:purpose}))
  const clear = new TextEncoder().encode(JSON.stringify(payload))
  try {
    if (clear.byteLength > maxPayload) throw new Error(rejected)
    const cipher = forge.cipher.createCipher('AES-GCM', key)
    cipher.start({iv, additionalData: header, tagLength: tagBits})
    cipher.update(forge.util.createBuffer(clear))
    if (!cipher.finish()) throw new Error(rejected)
    const parts = [wrapped, iv, cipher.output.getBytes(), cipher.mode.tag.getBytes()]
    return {envelope: [header, ...parts.map(segment)].join('.')}
  } finally {
    clear.fill(0)
  }
}

export function fileDigest(bytes: ArrayBuffer) {
  return forge.md.sha256.create().update(asBinary(new Uint8Array(bytes))).digest().toHex()
}
