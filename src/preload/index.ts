import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopInfo, DesktopWindowState, ProviderState } from '../shared/desktop'
import type { WorkspaceEdit, WorkspaceState } from '../shared/workspaces'

const desktopInfo: DesktopInfo = Object.freeze({
  appName: 'Context Overlay', integration: 'ChatGPT',
  getWindowState: () => ipcRenderer.invoke('window:get-state'),
  setAlwaysOnTop: (value: boolean) => ipcRenderer.invoke('window:set-always-on-top', value),
  setOpacity: (value: number) => ipcRenderer.invoke('window:set-opacity', value),
  setShortcut: (value: string) => ipcRenderer.invoke('window:set-shortcut', value),
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  quit: () => ipcRenderer.invoke('window:quit'),
  getWorkspaces: () => ipcRenderer.invoke('workspaces:get'),
  createWorkspace: (name: string) => ipcRenderer.invoke('workspaces:create', name),
  selectWorkspace: (id: string) => ipcRenderer.invoke('workspaces:select', id),
  updateWorkspace: (id: string, edit: WorkspaceEdit) => ipcRenderer.invoke('workspaces:update', id, edit),
  deleteWorkspace: (id: string, confirmedName: string) => ipcRenderer.invoke('workspaces:delete', id, confirmedName),
  saveWorkspaces: () => ipcRenderer.invoke('workspaces:save'),
  onWorkspacesChanged: (listener: (state: WorkspaceState) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: WorkspaceState): void => listener(state)
    ipcRenderer.on('workspaces:changed', handler)
    return () => { ipcRenderer.removeListener('workspaces:changed', handler) }
  },
  getProviderState: () => ipcRenderer.invoke('provider:get-state'),
  retryChatGPT: () => ipcRenderer.invoke('provider:retry'),
  goBackInChatGPT: () => ipcRenderer.invoke('provider:back'),
  openChatGPTInBrowser: () => ipcRenderer.invoke('provider:open-browser'),
  openPendingLink: () => ipcRenderer.invoke('provider:open-link'),
  dismissPendingLink: () => ipcRenderer.invoke('provider:dismiss-link'),
  setProviderBounds: (bounds: { x: number; y: number; width: number; height: number }) => ipcRenderer.invoke('provider:bounds', bounds),
  onProviderStateChanged: (listener: (state: ProviderState) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: ProviderState): void => listener(state)
    ipcRenderer.on('provider:state-changed', handler)
    return () => { ipcRenderer.removeListener('provider:state-changed', handler) }
  },
  onWindowStateChanged: (listener: (state: DesktopWindowState) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: DesktopWindowState): void => listener(state)
    ipcRenderer.on('window:state-changed', handler)
    return () => { ipcRenderer.removeListener('window:state-changed', handler) }
  }
})
contextBridge.exposeInMainWorld('contextOverlay', desktopInfo)
