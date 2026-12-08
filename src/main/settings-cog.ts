import { WebContentsView } from 'electron'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isTrustedWindowSender } from './ipc-policy.ts'

export interface CogState { open: boolean; attention: boolean }

export class SettingsCog {
  readonly view: WebContentsView
  private parent: BrowserWindow
  private url: string

  constructor(parent: BrowserWindow, devUrl?: string) {
    this.parent = parent
    this.url = devUrl ? new URL('cog.html', devUrl).href : pathToFileURL(join(__dirname, '../renderer/cog.html')).href
    this.view = new WebContentsView({ webPreferences: { preload: join(__dirname, '../preload/cog.cjs'),
      nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true } })
    this.view.setBackgroundColor('#00000000')
    this.view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    this.view.webContents.on('will-navigate', event => event.preventDefault())
    parent.contentView.addChildView(this.view) // Last child stays above the native ChatGPT view.
    parent.on('resize', this.layout)
    this.layout()
  }

  async load(): Promise<void> { await this.view.webContents.loadURL(this.url) }

  trusted(event: IpcMainInvokeEvent): void {
    if (!isTrustedWindowSender(event.sender.id, this.view.webContents.id,
      event.senderFrame === this.view.webContents.mainFrame, event.senderFrame?.url || '', this.url)) {
      throw new Error('Untrusted settings control sender')
    }
  }

  update(state: CogState): void {
    if (!this.view.webContents.isDestroyed()) this.view.webContents.send('settings:changed', state)
  }

  private layout = (): void => {
    if (this.parent.isDestroyed()) return
    const [width] = this.parent.getContentSize()
    this.view.setBounds({ x: Math.max(0, width - 48), y: 6, width: 42, height: 42 })
  }

  dispose(): void {
    this.parent.removeListener('resize', this.layout)
    if (!this.parent.isDestroyed()) this.parent.contentView.removeChildView(this.view)
    if (!this.view.webContents.isDestroyed()) this.view.webContents.close({ waitForBeforeUnload: false })
  }
}
