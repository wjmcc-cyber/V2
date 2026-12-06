import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopInfo, DesktopWindowState } from '../shared/desktop'

const desktopInfo: DesktopInfo = Object.freeze({
  appName: 'Context Overlay', integration: 'ChatGPT',
  getWindowState: () => ipcRenderer.invoke('window:get-state'),
  setAlwaysOnTop: (value: boolean) => ipcRenderer.invoke('window:set-always-on-top', value),
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  quit: () => ipcRenderer.invoke('window:quit'),
  onWindowStateChanged: (listener: (state: DesktopWindowState) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: DesktopWindowState): void => listener(state)
    ipcRenderer.on('window:state-changed', handler)
    return () => { ipcRenderer.removeListener('window:state-changed', handler) }
  }
})
contextBridge.exposeInMainWorld('contextOverlay', desktopInfo)
