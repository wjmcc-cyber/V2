import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, screen, shell, Tray } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { basename, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fitWindowBounds, MIN_HEIGHT, MIN_WIDTH, normalizeOpacity } from './window-state.ts'
import type { Bounds, SavedWindowState } from './window-state.ts'
import type { DesktopWindowState } from '../shared/desktop'
import { WindowStore } from './window-store.ts'
import { isTrustedWindowSender, requireBoolean } from './ipc-policy.ts'
import { createTrayIcon } from './tray-icon.ts'
import { ChatGPTView } from './chatgpt-view.ts'
import { OverlayShortcut } from './shortcut.ts'
import { WorkspaceStore } from './workspace-store.ts'
import { FileImports } from './file-imports.ts'
import { workspaceId } from './workspace-policy.ts'
import { ContextService } from './context-service.ts'
import { SettingsCog } from './settings-cog.ts'
import { CapturePrivacy } from './capture-privacy.ts'
import { HighlightAssistant } from './highlight-assistant.ts'
import { WindowsAssist } from './windows-assist.ts'
import { PinPreference } from './pin-preference.ts'

export class OverlayWindow {
  readonly window: BrowserWindow
  readonly provider: ChatGPTView
  readonly shortcut: OverlayShortcut
  readonly workspaces: WorkspaceStore
  readonly imports: FileImports
  readonly context: ContextService
  readonly cog: SettingsCog
  readonly capturePrivacy: CapturePrivacy
  readonly highlights: HighlightAssistant
  readonly windowsAssist: WindowsAssist
  readonly pin: PinPreference
  private automaticBusy = false
  private startInTray: boolean
  private restoreMaximized: boolean
  private highlightEnabled: boolean
  private settingsOpen = false
  tray: Tray | null = null
  trayMenu: Menu | null = null
  private store: WindowStore
  private expectedUrl: string
  private storageError: string | null
  private loadWarning: string | null
  private closingForQuit = false
  private publishPending = false
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(store: WindowStore, saved: SavedWindowState, error: string | null, workspaces: WorkspaceStore, fixtureOrigin?: string) {
    this.store = store
    this.workspaces = workspaces
    this.imports = new FileImports(app.getPath('userData'), workspaces, join(__dirname, 'import-worker.cjs'))
    this.context = new ContextService(workspaces, this.imports, text => clipboard.writeText(text))
    this.storageError = null
    this.loadWarning = error
    this.capturePrivacy = new CapturePrivacy(saved.captureProtection)
    this.highlightEnabled = saved.highlightAssist
    this.startInTray = saved.startInTray ?? true
    this.restoreMaximized = saved.maximized
    const bounds = fitWindowBounds(saved.bounds, this.workAreas())
    const devUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined
    if (devUrl && new URL(devUrl).origin !== 'http://127.0.0.1:5174') throw new Error('Unexpected development URL')
    this.expectedUrl = devUrl ? new URL(devUrl).href : pathToFileURL(join(__dirname, '../renderer/index.html')).href
    this.window = new BrowserWindow({
      title: 'Context Overlay V2', frame: false, ...bounds,
      minWidth: Math.min(MIN_WIDTH, bounds.width), minHeight: Math.min(MIN_HEIGHT, bounds.height),
      alwaysOnTop: false, resizable: true, minimizable: true, maximizable: true,
      backgroundColor: '#101820', show: false, icon: createTrayIcon(),
      webPreferences: {
        preload: join(__dirname, '../preload/index.cjs'),
        nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true
      }
    })
    this.restoreNormalBounds(bounds)
    // Pinning is an explicit choice for this session, never reapplied on launch.
    this.pin = new PinPreference(this.window, false)
    this.capturePrivacy.track(this.window)
    this.window.setMenu(null)
    this.window.setOpacity(saved.opacity)
    this.shortcut = new OverlayShortcut(globalShortcut, saved.shortcut, () => this.toggle())
    this.window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    this.window.webContents.on('will-navigate', event => event.preventDefault())
    this.window.once('ready-to-show', () => {
      this.pin.apply()
      if (!this.startInTray) this.show()
    })
    this.createTray()
    this.window.on('close', event => {
      if (this.closingForQuit) return
      event.preventDefault()
      if (this.tray && !this.tray.isDestroyed()) this.hide()
      else app.quit() // Flush settings before closing if Windows cannot provide a tray icon.
    })
    this.window.on('closed', () => { if (!this.closingForQuit) app.quit() })
    this.window.on('move', () => this.scheduleSave())
    this.window.on('resize', () => this.scheduleSave())
    this.window.on('maximize', () => this.scheduleSave())
    this.window.on('unmaximize', () => this.scheduleSave())
    this.window.on('show', () => this.queuePublish())
    this.window.on('hide', () => this.queuePublish())
    this.window.on('minimize', () => this.queuePublish())
    this.window.on('restore', () => this.queuePublish())
    this.window.on('always-on-top-changed', () => this.queuePublish())
    screen.on('display-removed', this.repairDisplay)
    screen.on('display-added', this.repairDisplay)
    screen.on('display-metrics-changed', this.repairDisplay)
    this.provider = new ChatGPTView(this.window, state => {
      if (!this.window.webContents.isDestroyed()) this.window.webContents.send('provider:state-changed', state)
      this.updateCog()
    }, fixtureOrigin, popup => { this.capturePrivacy.track(popup); this.queuePublish() })
    this.highlights = new HighlightAssistant(app.getPath('userData'), async (prompt, stillEnabled) => {
      await this.askAutomatically(prompt, stillEnabled)
    }, () => this.queuePublish(), () => this.provider.highlightStatus())
    this.windowsAssist = new WindowsAssist(app.isPackaged ? join(process.resourcesPath, 'windows-helper') : join(app.getAppPath(), 'windows-helper'),
      saved.windowsAssist, globalShortcut, (prompt, active) => this.askAutomatically(prompt, active), () => this.queuePublish(), fixtureOrigin ? 'Ctrl+Alt+Shift+F11' : undefined)
    this.cog = new SettingsCog(this.window, devUrl)
    this.provider.view.webContents.on('before-input-event', (event, input) => {
      if (this.settingsOpen && input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault()
        this.setSettingsOpen(false)
      }
    })
    this.registerIpc()
    this.workspaces.onChanged = state => {
      if (!this.window.webContents.isDestroyed()) this.window.webContents.send('workspaces:changed', state)
      this.updateCog()
    }
  }

  async load(): Promise<void> {
    const shown = new Promise<void>(resolve => this.window.once('ready-to-show', () => resolve()))
    await this.window.loadURL(this.expectedUrl)
    await this.cog.load()
    await shown
    await this.persist()
    this.provider.start()
    await this.highlights.configure(this.highlightEnabled)
    await this.windowsAssist.configure(this.windowsAssist.saved()).catch(() => {})
  }

  getState(): DesktopWindowState {
    const pin = this.pin.state()
    return {
      startInTray: this.startInTray,
      windowsAssist: this.windowsAssist.state(),
      highlightAssist: this.highlights.state(),
      capturePrivacy: this.capturePrivacy.state(this.window),
      settingsOpen: this.settingsOpen, maximized: this.window.isMaximized(),
      alwaysOnTop: this.pin.requested, alwaysOnTopActive: pin.active, alwaysOnTopError: pin.error, visible: this.window.isVisible(),
      opacity: this.window.getOpacity(),
      shortcut: this.shortcut.preferred, activeShortcut: this.shortcut.active, shortcutError: this.shortcut.error,
      closeToTray: this.tray !== null && !this.tray.isDestroyed(), storageError: this.storageError || this.loadWarning
    }
  }

  private async askAutomatically(prompt: string, active: () => boolean): Promise<void> {
    if (!active()) throw new Error('Automatic reading was turned off.')
    if (this.automaticBusy) throw new Error('Another automatic question is being prepared. Nothing was queued; select again when ChatGPT is ready.')
    this.automaticBusy = true
    try {
      await this.provider.askHighlight(prompt, active)
    } finally { this.automaticBusy = false }
  }

  show(): void {
    if (this.window.isMinimized()) this.window.restore()
    this.repairDisplay()
    if (this.restoreMaximized) {
      this.restoreMaximized = false
      this.window.maximize()
    }
    this.window.show()
    this.window.focus()
  }

  setSettingsOpen(value: unknown): void {
    this.settingsOpen = requireBoolean(value)
    this.publish()
  }

  private cogState(): { open: boolean; attention: boolean } {
    const provider = this.provider?.getState()
    const workspace = this.workspaces.getState()
    return { open: this.settingsOpen, attention: Boolean(provider?.status === 'failed' || provider?.signInWarning ||
      provider?.pendingExternalHost || workspace.error || this.storageError || this.loadWarning || this.shortcut.error ||
      this.capturePrivacy.state(this.window).error || this.highlights?.state().error || this.windowsAssist?.state().error || this.pin.state().error) }
  }

  private updateCog(): void { this.cog?.update(this.cogState()) }

  hide(): void {
    if (!this.tray || this.tray.isDestroyed()) throw new Error('Tray is unavailable; use minimize instead')
    void this.persist()
    void this.workspaces.flush()
    this.window.hide()
  }

  toggle(): void {
    if (this.closingForQuit || this.window.isDestroyed()) return
    if (!this.window.isVisible() || this.window.isMinimized()) this.show()
    else if (this.tray && !this.tray.isDestroyed()) this.hide()
    else this.window.minimize()
  }

  async setShortcut(value: unknown): Promise<DesktopWindowState> {
    this.shortcut.configure(value)
    await this.persist()
    return this.getState()
  }

  async setAlwaysOnTop(value: unknown): Promise<DesktopWindowState> {
    this.pin.set(value)
    await this.persist()
    return this.getState()
  }

  async setStartInTray(value: unknown): Promise<DesktopWindowState> {
    this.startInTray = requireBoolean(value)
    await this.persist()
    return this.getState()
  }

  setOpacity(value: unknown): DesktopWindowState {
    this.window.setOpacity(normalizeOpacity(value))
    this.scheduleSave()
    this.publish()
    return this.getState()
  }

  async setCaptureProtection(value: unknown): Promise<DesktopWindowState> {
    this.capturePrivacy.set(value)
    await this.persist()
    return this.getState()
  }

  async setHighlightAssist(value: unknown): Promise<void> {
    this.highlightEnabled = requireBoolean(value)
    await this.highlights.configure(this.highlightEnabled)
    if (!this.highlights.state().enabled) this.highlightEnabled = false
    await this.persist()
  }

  async persist(): Promise<void> {
    clearTimeout(this.timer)
    if (this.window.isDestroyed()) return
    try {
      const snapshot: SavedWindowState = {
        version: 1, bounds: this.window.getNormalBounds(),
        alwaysOnTop: this.pin.requested, startInTray: this.startInTray,
        maximized: this.restoreMaximized || this.window.isMaximized(),
        opacity: this.window.getOpacity(), shortcut: this.shortcut.preferred,
        captureProtection: this.capturePrivacy.requested, highlightAssist: this.highlightEnabled,
        windowsAssist: this.windowsAssist.saved()
      }
      await this.store.save(snapshot)
      this.storageError = null
    } catch {
      this.storageError = 'Window settings could not be saved. Check the application data folder.'
    }
    this.publish()
  }

  prepareToQuit(): void {
    this.closingForQuit = true
    this.shortcut.dispose()
    void this.highlights.dispose()
    this.windowsAssist.stop()
    this.context.dispose()
    this.workspaces.onChanged = undefined
    clearTimeout(this.timer)
    this.cog.dispose()
    this.provider.dispose()
    screen.removeListener('display-removed', this.repairDisplay)
    screen.removeListener('display-added', this.repairDisplay)
    screen.removeListener('display-metrics-changed', this.repairDisplay)
    this.tray?.destroy()
    this.tray = null
  }

  private workAreas(): Bounds[] {
    const primary = screen.getPrimaryDisplay()
    return [primary.workArea, ...screen.getAllDisplays().filter(display => display.id !== primary.id).map(display => display.workArea)]
  }

  private restoreNormalBounds(bounds: Bounds): void {
    // Windows' invisible resize border can inflate a frameless constructor size.
    // Correct the hidden normal window before maximizing so restarts do not grow it.
    const requested = { ...bounds }
    for (let attempt = 0; attempt < 3; attempt++) {
      const actual = this.window.getBounds()
      if ((Object.keys(bounds) as (keyof Bounds)[]).every(key => actual[key] === bounds[key])) break
      requested.width = Math.max(1, requested.width + bounds.width - actual.width)
      requested.height = Math.max(1, requested.height + bounds.height - actual.height)
      this.window.setBounds(requested)
    }
  }

  private repairDisplay = (): void => {
    if (this.window.isDestroyed()) return
    const normal = this.window.getNormalBounds()
    const fitted = fitWindowBounds(normal, this.workAreas())
    this.window.setMinimumSize(Math.min(MIN_WIDTH, fitted.width), Math.min(MIN_HEIGHT, fitted.height))
    if ((Object.keys(fitted) as (keyof Bounds)[]).some(key => normal[key] !== fitted[key])) {
      const maximized = this.window.isMaximized()
      if (maximized) this.window.unmaximize()
      this.restoreNormalBounds(fitted)
      if (maximized) this.window.maximize()
      this.scheduleSave()
    }
  }

  private scheduleSave(): void {
    if (this.closingForQuit) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { void this.persist() }, 250)
  }

  private createTray(): void {
    try {
      this.tray = new Tray(createTrayIcon())
      this.tray.setToolTip('Context Overlay V2')
      this.tray.on('double-click', () => this.show())
      this.updateTray()
    } catch {
      this.tray?.destroy()
      this.tray = null
    }
  }

  private updateTray(): void {
    if (!this.tray || this.tray.isDestroyed() || this.window.isDestroyed()) return
    const visible = this.window.isVisible() && !this.window.isMinimized()
    this.trayMenu = Menu.buildFromTemplate([
      { id: 'toggle', label: visible ? 'Hide overlay' : 'Show overlay', click: () => this.toggle() },
      { label: this.shortcut.active ? `Shortcut: ${this.shortcut.active}` : 'Shortcut unavailable — change it in the app', enabled: false },
      { id: 'always-on-top', label: 'Always on top', type: 'checkbox', checked: this.pin.requested,
        click: item => { void this.setAlwaysOnTop(item.checked) } },
      { id: 'restore-opacity', label: 'Restore opacity to 100%', click: () => { this.setOpacity(1); this.show() } },
      { type: 'separator' },
      { id: 'quit', label: 'Quit Context Overlay V2', click: () => app.quit() }
    ])
    this.tray.setContextMenu(this.trayMenu)
  }

  private publish(): void {
    if (this.window.isDestroyed()) return
    this.updateTray()
    this.updateCog()
    if (!this.window.webContents.isDestroyed()) this.window.webContents.send('window:state-changed', this.getState())
  }

  private queuePublish(): void {
    if (this.publishPending || this.closingForQuit) return
    this.publishPending = true
    // Native window notifications may fire before the Windows state change has completed.
    // Rebuild the native tray menu after that call unwinds, rather than re-entering it.
    setImmediate(() => {
      this.publishPending = false
      if (!this.closingForQuit) this.publish()
    })
  }

  private registerIpc(): void {
    const trusted = (event: IpcMainInvokeEvent): void => {
      if (!isTrustedWindowSender(event.sender.id, this.window.webContents.id,
        event.senderFrame === this.window.webContents.mainFrame,
        event.senderFrame?.url || '', this.expectedUrl)) throw new Error('Untrusted IPC sender')
    }
    const noArguments = (args: unknown[]): void => { if (args.length) throw new Error('Unexpected arguments') }
    ipcMain.handle('windows-reading:list-apps', (event, ...args: unknown[]) => { trusted(event); noArguments(args); return this.windowsAssist.listApps() })
    ipcMain.handle('windows-reading:pick-app', async (event, ...args: unknown[]) => {
      trusted(event); noArguments(args)
      const result = await dialog.showOpenDialog(this.window, {
        title: 'Allow an installed app and enable automatic selections and OCR',
        buttonLabel: 'Allow app', properties: ['openFile'],
        filters: [{ name: 'Windows app or shortcut', extensions: ['exe', 'lnk'] }]
      })
      if (result.canceled || result.filePaths.length !== 1) return false
      let path = result.filePaths[0]
      if (extname(path).toLowerCase() === '.lnk') path = shell.readShortcutLink(path).target
      try { await this.windowsAssist.allowApp({ name: basename(path), path }) }
      finally { await this.persist() }
      return true
    })
    ipcMain.handle('windows-reading:set', async (event, ...args: unknown[]) => {
      trusted(event)
      if (args.length !== 1) throw new Error('Expected Windows reading preferences')
      try { await this.windowsAssist.configure(args[0]) } finally { await this.persist() }
    })
    ipcMain.handle('settings-cog:get', (event, ...args: unknown[]) => {
      this.cog.trusted(event); noArguments(args); return this.cogState()
    })
    ipcMain.handle('settings-cog:toggle', (event, ...args: unknown[]) => {
      this.cog.trusted(event); noArguments(args); this.setSettingsOpen(!this.settingsOpen)
    })
    ipcMain.handle('window:settings', (event, ...args: unknown[]) => {
      trusted(event)
      if (args.length !== 1) throw new Error('Expected one boolean')
      this.setSettingsOpen(args[0])
    })
    for (const [channel, action] of [
      ['window:minimize', () => this.window.minimize()],
      ['window:maximize', () => { if (this.window.isMaximized()) this.window.unmaximize(); else this.window.maximize(); this.publish() }],
      ['window:close', () => this.window.close()]
    ] as const) {
      ipcMain.handle(channel, (event, ...args: unknown[]) => { trusted(event); noArguments(args); action() })
    }
    ipcMain.handle('window:get-state', (event, ...args: unknown[]) => {
      trusted(event); noArguments(args); return this.getState()
    })
    ipcMain.handle('window:set-always-on-top', (event, ...args: unknown[]) => {
      trusted(event)
      if (args.length !== 1) throw new Error('Expected one boolean')
      return this.setAlwaysOnTop(args[0])
    })
    ipcMain.handle('window:set-start-in-tray', (event, ...args: unknown[]) => {
      trusted(event)
      if (args.length !== 1) throw new Error('Expected one boolean')
      return this.setStartInTray(args[0])
    })
    ipcMain.handle('window:hide', (event, ...args: unknown[]) => {
      trusted(event); noArguments(args); this.hide()
    })
    ipcMain.handle('window:set-opacity', (event, ...args: unknown[]) => {
      trusted(event)
      if (args.length !== 1) throw new Error('Expected one opacity value')
      return this.setOpacity(args[0])
    })
    ipcMain.handle('window:set-capture-protection', (event, ...args: unknown[]) => {
      trusted(event)
      if (args.length !== 1) throw new Error('Expected one boolean')
      return this.setCaptureProtection(args[0])
    })
    ipcMain.handle('window:set-highlight-assist', (event, ...args: unknown[]) => {
      trusted(event)
      if (args.length !== 1) throw new Error('Expected one boolean')
      return this.setHighlightAssist(args[0])
    })
    ipcMain.handle('window:set-shortcut', (event, ...args: unknown[]) => {
      trusted(event)
      if (args.length !== 1) throw new Error('Expected one shortcut')
      return this.setShortcut(args[0])
    })
    ipcMain.handle('window:quit', (event, ...args: unknown[]) => {
      trusted(event); noArguments(args); setImmediate(() => app.quit())
    })
    const workspaceCommand = (channel: string, count: number, action: (...args: unknown[]) => unknown): void => {
      ipcMain.handle(channel, (event, ...args: unknown[]) => {
        trusted(event)
        if (args.length !== count) throw new Error('Unexpected workspace arguments')
        return action(...args)
      })
    }
    workspaceCommand('workspaces:get', 0, () => this.workspaces.getState())
    workspaceCommand('workspaces:create', 1, name => this.workspaces.create(name))
    workspaceCommand('workspaces:select', 1, id => this.workspaces.select(id))
    workspaceCommand('workspaces:update', 2, (id, edit) => this.workspaces.update(id, edit))
    workspaceCommand('workspaces:delete', 2, (id, name) => this.imports.removeWorkspace(id, name))
    workspaceCommand('workspaces:save', 0, async () => { await this.workspaces.flush(); return this.workspaces.getState() })
    workspaceCommand('context:preview', 1, id => this.context.preview(id))
    workspaceCommand('context:copy', 1, token => this.context.copy(token))
    workspaceCommand('context:discard', 1, token => this.context.discard(token))
    workspaceCommand('files:pick', 1, async id => {
      workspaceId(id)
      const state = this.workspaces.getState()
      if (state.readOnly || !state.data.workspaces.some(item => item.id === id)) throw new Error('Workspace is unavailable.')
      const result = await dialog.showOpenDialog(this.window, { title: 'Import files into this workspace',
        properties: ['openFile', 'multiSelections'], filters: [{ name: 'Supported documents and images', extensions: ['txt', 'md', 'markdown', 'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp'] }] })
      return result.canceled ? { added: 0, issues: [] } : this.imports.importBatch(id, result.filePaths)
    })
    workspaceCommand('files:import', 2, (id, paths) => this.imports.importBatch(id, paths))
    workspaceCommand('files:remove', 2, (id, fileId) => this.imports.remove(id, fileId))
    workspaceCommand('files:select', 3, (id, fileId, selected) => this.workspaces.changeAttachment(id, fileId, selected))
    workspaceCommand('files:preview', 2, (id, fileId) => this.imports.preview(id, fileId))
    workspaceCommand('files:show', 2, async (id, fileId) => { shell.showItemInFolder(await this.imports.savedFile(id, fileId)) })
    const providerCommand = (channel: string, action: () => unknown): void => {
      ipcMain.handle(channel, (event, ...args: unknown[]) => {
        trusted(event); noArguments(args); return action()
      })
    }
    providerCommand('provider:get-state', () => this.provider.getState())
    providerCommand('provider:retry', () => this.provider.retry())
    providerCommand('provider:back', () => this.provider.back())
    providerCommand('provider:open-browser', () => this.provider.openInBrowser())
    providerCommand('provider:open-link', () => this.provider.openPendingLink())
    providerCommand('provider:dismiss-link', () => this.provider.dismissPendingLink())
    ipcMain.handle('provider:bounds', (event, ...args: unknown[]) => {
      trusted(event)
      if (args.length !== 1) throw new Error('Expected browser bounds')
      this.provider.reportBounds(args[0])
    })
  }
}
