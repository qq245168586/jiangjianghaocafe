// Inline the local alternatives so Vite can drop them from server-backed previews.
import sun from './assets/sun.svg?inline'
import gold from './assets/gold.svg?inline'
import mist from './assets/mist.svg?inline'
import pine from './assets/pine.svg?inline'

// Only these keys are public artwork. All other references need a signed file link.
const artworkKeys = ['sun', 'gold', 'mist', 'pine', 'kenya', 'huila', 'mandheling', 'harbor']
const serverArtwork = import.meta.env.MODE === 'tunnel' || import.meta.env.MODE === 'ip-test' ||
  import.meta.env.MODE === 'preview-https'
export const productArt: ReadonlyMap<string, string> = serverArtwork
  ? new Map(artworkKeys.map(key => [key, `/media/products/${key}.png`]))
  : new Map(Object.entries({sun, gold, mist, pine}))
