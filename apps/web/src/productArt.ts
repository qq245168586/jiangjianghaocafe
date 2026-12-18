// Inline the local alternatives so Vite can drop them entirely from the tunnel bundle.
import sun from './assets/sun.svg?inline'
import gold from './assets/gold.svg?inline'
import mist from './assets/mist.svg?inline'
import pine from './assets/pine.svg?inline'

// Only these keys are public artwork. All other references need a signed file link.
const artworkKeys = ['sun', 'gold', 'mist', 'pine', 'kenya', 'huila', 'mandheling', 'harbor']
export const productArt: ReadonlyMap<string, string> = import.meta.env.MODE === 'tunnel'
  ? new Map(artworkKeys.map(key => [key, `/media/products/${key}.png`]))
  : new Map(Object.entries({sun, gold, mist, pine}))
