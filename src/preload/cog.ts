import { contextBridge, ipcRenderer } from 'electron'
import type { CogState } from '../main/settings-cog'

contextBridge.exposeInMainWorld('settingsCog', Object.freeze({
  getState: (): Promise<CogState> => ipcRenderer.invoke('settings-cog:get'),
  toggle: (): Promise<void> => ipcRenderer.invoke('settings-cog:toggle'),
  onChanged: (listener: (state: CogState) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: CogState): void => listener(state)
    ipcRenderer.on('settings:changed', handler)
    return () => { ipcRenderer.removeListener('settings:changed', handler) }
  }
}))
