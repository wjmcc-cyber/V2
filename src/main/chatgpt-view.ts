import { BrowserWindow, session, shell, WebContentsView } from 'electron'
import type { WebContents, Session } from 'electron'
import type { ProviderState } from '../shared/desktop'
import { CHATGPT_PARTITION, CHATGPT_URL, providerDestination, providerViewBounds, safeHttpsUrl, validateFixtureOrigin } from './provider-policy.ts'
import { highlightConnectionStatus, submitHighlight } from './highlight-provider.ts'

export class ChatGPTView {
  readonly view: WebContentsView
  readonly browserSession: Session
  readonly popups = new Set<BrowserWindow>()
  private parent: BrowserWindow
  private homeUrl: string
  private fixtureOrigin: string | undefined
  private changed: (state: ProviderState) => void
  private preparePopup: (popup: BrowserWindow) => void
  private pendingLink: string | null = null
  private layoutReady = false
  private disposed = false
  private mainDocumentFailed = false
  private loadTimer: ReturnType<typeof setTimeout> | undefined
  private state: ProviderState = {
    status: 'loading', page: 'chatgpt', canGoBack: false,
    message: 'Connecting to ChatGPT…', pendingExternalHost: null, popupCount: 0, signInWarning: null
  }

  constructor(parent: BrowserWindow, changed: (state: ProviderState) => void, fixtureOrigin?: string,
    preparePopup: (popup: BrowserWindow) => void = () => {}) {
    this.parent = parent
    this.changed = changed
    this.preparePopup = preparePopup
    this.fixtureOrigin = fixtureOrigin ? validateFixtureOrigin(fixtureOrigin) : undefined
    this.homeUrl = this.fixtureOrigin ? `${this.fixtureOrigin}/` : CHATGPT_URL
    this.browserSession = session.fromPartition(CHATGPT_PARTITION)
    this.browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    this.browserSession.setPermissionCheckHandler(() => false)
    this.browserSession.setDevicePermissionHandler(() => false)
    this.view = new WebContentsView({ webPreferences: {
      session: this.browserSession, nodeIntegration: false, nodeIntegrationInSubFrames: false,
      contextIsolation: true, sandbox: true, webSecurity: true,
      allowRunningInsecureContent: false, webviewTag: false, navigateOnDragDrop: false
    } })
    this.view.setBackgroundColor('#ffffff')
    this.view.setVisible(false)
    this.parent.contentView.addChildView(this.view)
    this.guardContents(this.view.webContents)
    this.installLoadingEvents()
    this.parent.on('resize', this.suspendLayout)
  }

  getState(): ProviderState { return { ...this.state, popupCount: this.popups.size } }

  start(): void { void this.navigateHome() }

  async highlightStatus(): Promise<string> {
    if (this.disposed || this.state.status !== 'ready' || this.state.page !== 'chatgpt' ||
      providerDestination(this.view.webContents.getURL(), this.fixtureOrigin) !== 'chatgpt') {
      return 'Connected (adapter 4). ChatGPT is not ready in the overlay. No content was read or sent.'
    }
    return highlightConnectionStatus(this.view.webContents)
  }

  async askHighlight(prompt: string, stillEnabled: () => boolean): Promise<void> {
    if (this.disposed || this.state.status !== 'ready' || this.state.page !== 'chatgpt' ||
      providerDestination(this.view.webContents.getURL(), this.fixtureOrigin) !== 'chatgpt') {
      throw new Error('ChatGPT is not ready. Sign in and open a chat in the overlay first.')
    }
    await submitHighlight(this.view.webContents, prompt, stillEnabled)
  }

  async retry(): Promise<void> {
    if (this.disposed) return
    if (this.state.status === 'failed' || this.state.signInWarning) await this.navigateHome()
    else this.view.webContents.reload()
  }

  back(): void {
    if (!this.disposed && this.view.webContents.navigationHistory.canGoBack()) {
      this.view.webContents.navigationHistory.goBack()
    }
  }

  async openInBrowser(): Promise<void> {
    // Always open the fixed public home page; never export account callback URLs or tokens.
    await shell.openExternal(CHATGPT_URL)
    this.update({ message: 'Opened ChatGPT in your browser. Browser sign-in and conversations are separate from this embedded session.' })
  }

  async openPendingLink(): Promise<void> {
    const url = this.pendingLink
    if (!url || !safeHttpsUrl(url)) throw new Error('No safe external link is pending')
    await shell.openExternal(url)
    this.dismissPendingLink()
  }

  dismissPendingLink(): void {
    this.pendingLink = null
    this.update({ pendingExternalHost: null })
  }

  reportBounds(value: unknown): void {
    const bounds = providerViewBounds(value, this.parent.getContentSize())
    this.layoutReady = bounds !== null
    if (bounds) this.view.setBounds(bounds)
    this.updateVisibility()
  }

  async flush(): Promise<void> {
    this.browserSession.flushStorageData()
    await this.browserSession.cookies.flushStore()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    clearTimeout(this.loadTimer)
    this.parent.removeListener('resize', this.suspendLayout)
    for (const popup of this.popups) popup.destroy()
    this.popups.clear()
    if (!this.parent.isDestroyed()) this.parent.contentView.removeChildView(this.view)
    if (!this.view.webContents.isDestroyed()) this.view.webContents.close({ waitForBeforeUnload: false })
  }

  private suspendLayout = (): void => {
    this.layoutReady = false
    this.view.setVisible(false)
  }

  private async navigateHome(): Promise<void> {
    this.update({ status: 'loading', message: 'Connecting to ChatGPT…' })
    try { await this.view.webContents.loadURL(this.homeUrl) }
    catch (error) {
      if ((error as { errno?: number }).errno !== -3) this.fail('ChatGPT could not be loaded. Check your connection, retry, or open it in your browser.')
    }
  }

  private update(patch: Partial<ProviderState>): void {
    if (this.disposed) return
    this.state = { ...this.state, ...patch }
    this.suspendLayout()
    this.changed(this.getState())
  }

  private updateVisibility(): void {
    if (!this.disposed) this.view.setVisible(this.layoutReady && this.state.status !== 'failed')
  }

  private fail(message: string): void {
    this.mainDocumentFailed = true
    clearTimeout(this.loadTimer)
    this.update({ status: 'failed', message })
  }

  private offerExternal(value: string): void {
    if (providerDestination(value, this.fixtureOrigin) === 'restricted-sign-in') {
      clearTimeout(this.loadTimer)
      this.mainDocumentFailed = true
      this.pendingLink = null
      this.update({
        status: 'ready', pendingExternalHost: null,
        message: 'Google sign-in is unavailable inside this embedded browser.',
        signInWarning: 'Google blocks sign-in in embedded browsers. If your account supports an OpenAI password, use the email/password option. Otherwise use Open in browser; its login stays separate from the overlay.'
      })
      return
    }
    const url = safeHttpsUrl(value)
    if (!url) {
      this.update({ message: 'This link uses an unsupported address and was blocked.' })
      return
    }
    this.pendingLink = url.href
    this.update({ pendingExternalHost: url.hostname })
  }

  private guardContents(contents: WebContents): void {
    const allowNavigation = (url: string): boolean => {
      const destination = providerDestination(url, this.fixtureOrigin)
      return destination === 'chatgpt' || destination === 'sign-in'
    }
    contents.on('will-navigate', (event, url) => {
      if (!allowNavigation(url)) { event.preventDefault(); this.offerExternal(url) }
    })
    contents.on('will-redirect', (event, url, _inPlace, mainFrame) => {
      if (mainFrame && !allowNavigation(url)) { event.preventDefault(); this.offerExternal(url) }
    })
    contents.on('will-frame-navigate', event => {
      if (!event.isMainFrame && event.url !== 'about:blank' && !safeHttpsUrl(event.url) &&
          providerDestination(event.url, this.fixtureOrigin) !== 'chatgpt') event.preventDefault()
    })
    contents.on('will-attach-webview', event => event.preventDefault())
    contents.setWindowOpenHandler(details => {
      if (this.disposed) return { action: 'deny' }
      if (!(allowNavigation(details.url) || details.url === 'about:blank')) {
        this.offerExternal(details.url)
        return { action: 'deny' }
      }
      if (this.popups.size >= 2) {
        this.update({ message: 'Two sign-in windows are already open. Close one before opening another.' })
        return { action: 'deny' }
      }
      return { action: 'allow', overrideBrowserWindowOptions: {
        parent: this.parent, width: 520, height: 720, minWidth: 400, minHeight: 400,
        autoHideMenuBar: true, show: false,
        webPreferences: {
          session: this.browserSession, preload: undefined,
          nodeIntegration: false, nodeIntegrationInSubFrames: false,
          contextIsolation: true, sandbox: true, webSecurity: true,
          allowRunningInsecureContent: false, webviewTag: false, navigateOnDragDrop: false
        }
      } }
    })
    contents.on('did-create-window', popup => {
      this.preparePopup(popup) // Apply the saved privacy flag before first showing it.
      this.popups.add(popup)
      popup.setMenu(null)
      this.guardContents(popup.webContents)
      popup.webContents.on('did-fail-load', (_event, code, _description, _url, mainFrame) => {
        if (mainFrame && code !== -3) this.update({ message: 'A sign-in window could not load. Close it and retry, or use Open in browser.' })
      })
      popup.webContents.on('render-process-gone', () => {
        this.update({ message: 'A sign-in window stopped responding. Close it and retry, or use Open in browser.' })
      })
      popup.on('closed', () => {
        this.popups.delete(popup)
        this.update({ popupCount: this.popups.size })
      })
      this.update({ popupCount: this.popups.size })
      popup.show()
    })
  }

  private installLoadingEvents(): void {
    const contents = this.view.webContents
    contents.on('did-start-navigation', (_event, url, inPlace, mainFrame) => {
      if (!mainFrame || inPlace) return
      this.mainDocumentFailed = false
      this.pendingLink = null
      clearTimeout(this.loadTimer)
      this.update({ status: 'loading', pendingExternalHost: null, signInWarning: null, page: providerDestination(url, this.fixtureOrigin) === 'sign-in' ? 'sign-in' : 'chatgpt', message: 'Loading ChatGPT…' })
      this.loadTimer = setTimeout(() => {
        this.update({ message: 'This is taking longer than usual. You can wait, retry, or open ChatGPT in your browser.' })
      }, 30_000)
    })
    contents.on('did-navigate', (_event, _url, responseCode) => {
      if (responseCode >= 400) this.fail(`ChatGPT returned HTTP ${responseCode}. Retry or open it in your browser; this does not establish whether embedded sign-in is supported.`)
    })
    contents.on('did-finish-load', () => {
      clearTimeout(this.loadTimer)
      if (!this.mainDocumentFailed) {
        const page = providerDestination(contents.getURL(), this.fixtureOrigin) === 'sign-in' ? 'sign-in' : 'chatgpt'
        this.update({
          status: 'ready', page, canGoBack: contents.navigationHistory.canGoBack(),
          message: page === 'sign-in' ? 'Sign-in page loaded. Complete sign-in in the page or its popup.' : 'ChatGPT page loaded. Sign in inside the page if needed.'
        })
      }
    })
    contents.on('did-navigate-in-page', (_event, _url, mainFrame) => {
      if (mainFrame) this.update({ canGoBack: contents.navigationHistory.canGoBack() })
    })
    contents.on('did-fail-load', (_event, code, _description, _url, mainFrame) => {
      if (mainFrame && code !== -3) this.fail('ChatGPT could not be loaded. Check your connection, retry, or open it in your browser.')
    })
    contents.on('render-process-gone', () => this.fail('The ChatGPT page stopped responding. Retry to reopen it.'))
  }
}
