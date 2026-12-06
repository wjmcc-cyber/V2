export interface DesktopInfo {
  readonly appName: 'Context Overlay'
  readonly integration: 'ChatGPT'
  getWindowState(): Promise<DesktopWindowState>
  setAlwaysOnTop(value: boolean): Promise<DesktopWindowState>
  hideWindow(): Promise<void>
  quit(): Promise<void>
  onWindowStateChanged(listener: (state: DesktopWindowState) => void): () => void
}

export interface DesktopWindowState {
  alwaysOnTop: boolean
  visible: boolean
  closeToTray: boolean
  storageError: string | null
}
