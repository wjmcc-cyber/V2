import { contextBridge } from 'electron'
import type { DesktopInfo } from '../shared/desktop'

const desktopInfo: DesktopInfo = Object.freeze({ appName: 'Context Overlay', integration: 'ChatGPT' })
contextBridge.exposeInMainWorld('contextOverlay', desktopInfo)
