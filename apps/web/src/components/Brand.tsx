import { zh } from '@staff/zh'
import logo from '../assets/brand.svg'

export function Brand() {
  return (
    <div className="brand">
      <img src={logo} alt="" />
      <span>{zh.brand}</span>
      <small>{zh.wordmark}</small>
    </div>
  )
}
