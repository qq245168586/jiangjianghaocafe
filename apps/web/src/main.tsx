import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { zh } from '@staff/zh'
import icon from '../../../brand/icon.svg'
import { App } from './App'
import './theme.css'

document.title = zh.title
document.querySelector<HTMLLinkElement>('link[rel="icon"]')!.href = icon
createRoot(document.getElementById('app')!).render(<StrictMode><App /></StrictMode>)
