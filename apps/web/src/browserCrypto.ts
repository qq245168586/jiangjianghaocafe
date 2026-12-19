const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2,'0')).join('')

export function stockKey(): string {
  if (import.meta.env.MODE === 'ip-test' && !crypto.randomUUID) {
    return hex(crypto.getRandomValues(new Uint8Array(16)))
  }
  return crypto.randomUUID()
}

export async function sha256(bytes: ArrayBuffer): Promise<string> {
  if (import.meta.env.MODE === 'ip-test' && !crypto.subtle) {
    const { fileDigest } = await import('./ip-test')
    return fileDigest(bytes)
  }
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
}
