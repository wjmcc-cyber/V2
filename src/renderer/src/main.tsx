import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { DesktopWindowState, ProviderState } from '../../shared/desktop'
import type { WorkspaceState } from '../../shared/workspaces'
import { WorkspacePanel } from './WorkspacePanel'
import { WindowsReadingPanel } from './WindowsReadingPanel'
import './styles.css'

function App(): React.JSX.Element {
  const [windowState, setWindowState] = useState<DesktopWindowState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [startupBusy, setStartupBusy] = useState(false)
  const [captureBusy, setCaptureBusy] = useState(false)
  const [highlightBusy, setHighlightBusy] = useState(false)
  const [shortcutDraft, setShortcutDraft] = useState('Ctrl+Alt+2')
  const [shortcutBusy, setShortcutBusy] = useState(false)
  const [shortcutInputError, setShortcutInputError] = useState<string | null>(null)
  const [provider, setProvider] = useState<ProviderState | null>(null)
  const [workspaces, setWorkspaces] = useState<WorkspaceState | null>(null)
  const [workspaceOpen, setWorkspaceOpen] = useState(false)
  const selectedWorkspace = workspaces?.data.workspaces.find(item => item.id === workspaces.data.selectedId)
  const viewport = useRef<HTMLDivElement>(null)

  function receiveWorkspaces(state: WorkspaceState): void {
    setWorkspaces(current => !current || state.revision >= current.revision ? state : current)
  }
  useEffect(() => {
    let active = true
    const unsubscribe = window.contextOverlay.onWindowStateChanged(state => { if (active) setWindowState(state) })
    const unsubscribeProvider = window.contextOverlay.onProviderStateChanged(state => { if (active) setProvider(state) })
    const unsubscribeWorkspaces = window.contextOverlay.onWorkspacesChanged(state => { if (active) receiveWorkspaces(state) })
    window.contextOverlay.getWorkspaces().then(state => { if (active) receiveWorkspaces(state) })
      .catch(() => { if (active) setError('Workspaces are unavailable. Please restart the app.') })
    window.contextOverlay.getWindowState().then(state => { if (active) setWindowState(state) })
      .catch(() => { if (active) setError('Window controls are unavailable. Please restart the app.') })
    window.contextOverlay.getProviderState().then(state => { if (active) setProvider(state) })
      .catch(() => { if (active) setError('ChatGPT controls are unavailable. Please restart the app.') })
    return () => { active = false; unsubscribe(); unsubscribeProvider(); unsubscribeWorkspaces() }
  }, [])

  useEffect(() => {
    if (windowState?.shortcut) setShortcutDraft(windowState.shortcut)
  }, [windowState?.shortcut])

  useLayoutEffect(() => {
    const report = (): void => {
      // Animation frames can pause when another window fully covers the overlay.
      // Measure after the React commit so the native browser can still be placed.
      const bounds = viewport.current?.getBoundingClientRect()
      if (!bounds) return
      void window.contextOverlay.setProviderBounds({
        x: Math.round(bounds.x), y: Math.round(bounds.y),
        width: Math.round(bounds.width), height: Math.round(bounds.height)
      }).catch(() => { /* A native resize can briefly precede the DOM layout measurement. */ })
    }
    const observer = new ResizeObserver(report)
    if (viewport.current) observer.observe(viewport.current)
    window.addEventListener('resize', report)
    report()
    return () => { observer.disconnect(); window.removeEventListener('resize', report) }
  }, [provider, windowState, error, workspaceOpen])

  function providerAction(action: () => Promise<void>): void {
    void action().catch(() => setError('That action could not be completed. Please try again.'))
  }

  async function toggleAlwaysOnTop(): Promise<void> {
    if (!windowState) return
    setBusy(true)
    try {
      setWindowState(await window.contextOverlay.setAlwaysOnTop(!windowState.alwaysOnTop))
      setError(null)
    } catch { setError('Always on top could not be changed. Please try again.') }
    finally { setBusy(false) }
  }

  async function hide(): Promise<void> {
    try { await window.contextOverlay.hideWindow(); setError(null) }
    catch { setError('The tray is unavailable. Use the minimize button instead.') }
  }

  function changeOpacity(percent: number): void {
    // Main-process notifications are authoritative; don't apply potentially stale IPC replies.
    void window.contextOverlay.setOpacity(percent / 100)
      .catch(() => setError('Opacity could not be changed. Please try again.'))
  }

  async function changeCaptureProtection(enabled: boolean): Promise<void> {
    setCaptureBusy(true)
    try { await window.contextOverlay.setCaptureProtection(enabled); setError(null) }
    catch { setError('Capture privacy could not be changed. Please retry.') }
    finally { setCaptureBusy(false) }
  }

  async function saveShortcut(value: string): Promise<void> {
    setShortcutBusy(true)
    setShortcutInputError(null)
    try { setWindowState(await window.contextOverlay.setShortcut(value)) }
    catch { setShortcutInputError('Use Ctrl or Alt, optional Shift, and a letter, digit, Space or F1–F24. Example: Ctrl+Shift+Space.') }
    finally { setShortcutBusy(false) }
  }

  useEffect(() => {
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && windowState?.settingsOpen) providerAction(() => window.contextOverlay.setSettingsOpen(false))
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [windowState?.settingsOpen])

  return (
    <div className={`shell ${windowState?.settingsOpen ? 'settings-open' : ''}`}>
      <aside className="settings-panel" aria-label="Settings" hidden={!windowState?.settingsOpen}>
        <div className="settings-header"><h1>Settings</h1><span>Drag here to move</span></div>
        <div className="window-actions" role="toolbar" aria-label="Window actions">
          <button type="button" onClick={() => providerAction(() => window.contextOverlay.setSettingsOpen(false))}>Close settings</button>
          <button type="button" onClick={() => providerAction(() => window.contextOverlay.minimizeWindow())}>Minimize</button>
          <button type="button" onClick={() => providerAction(() => window.contextOverlay.toggleMaximizeWindow())}>{windowState?.maximized ? 'Restore size' : 'Maximize'}</button>
          <button type="button" onClick={() => providerAction(() => window.contextOverlay.closeWindow())}>Close window</button>
          <button type="button" onClick={() => providerAction(() => window.contextOverlay.quit())}>Quit app</button>
        </div>
        <div className="toolbar" role="toolbar" aria-label="Window controls">
          <label className="workspace-selector-label" htmlFor="workspace-select">Workspace</label>
          <select id="workspace-select" value={workspaces?.data.selectedId || ''} disabled={!workspaces || workspaces.readOnly}
            onChange={event => { void window.contextOverlay.selectWorkspace(event.currentTarget.value).then(receiveWorkspaces).catch(() => setError('Workspace selection failed.')) }}>
            {!workspaces && <option value="">Loading…</option>}
            {workspaces?.data.workspaces.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
          <button type="button" aria-expanded={workspaceOpen} aria-controls="workspace-editor" disabled={!workspaces}
            onClick={() => setWorkspaceOpen(open => !open)}>{workspaceOpen ? 'Close workspace editor' : 'Edit workspaces'}</button>
          <button type="button" disabled={!provider?.canGoBack} onClick={() => providerAction(() => window.contextOverlay.goBackInChatGPT())}>Back</button>
          <button type="button" onClick={() => providerAction(() => window.contextOverlay.retryChatGPT())}>
            {provider?.signInWarning ? 'Return to ChatGPT' : provider?.status === 'failed' ? 'Retry ChatGPT' : 'Reload ChatGPT'}
          </button>
          <button type="button" onClick={() => providerAction(() => window.contextOverlay.openChatGPTInBrowser())}>Open in browser</button>
          <button type="button" aria-label="Always on top" aria-pressed={windowState?.alwaysOnTop ?? false}
            disabled={!windowState || busy} onClick={() => { void toggleAlwaysOnTop() }}>
            Always on top <span>{windowState?.alwaysOnTop ? 'On' : 'Off'}</span>
          </button>
          <button type="button" disabled={!windowState?.closeToTray} onClick={() => { void hide() }}>Hide to tray</button>
        </div>
        {windowState?.alwaysOnTopError && <p role="alert">{windowState.alwaysOnTopError}</p>}
        <section className="capture-settings" aria-label="Startup">
          <label htmlFor="start-in-tray">
            <input id="start-in-tray" type="checkbox" checked={windowState?.startInTray ?? true}
              disabled={!windowState || startupBusy} onChange={event => {
                const enabled = event.currentTarget.checked
                setStartupBusy(true)
                void window.contextOverlay.setStartInTray(enabled)
                  .catch(() => setError('Startup preference could not be changed. Please try again.'))
                  .finally(() => setStartupBusy(false))
              }} />
            Start in tray
          </label>
          <p>On the next launch, keep the overlay hidden until you choose Show overlay in the tray or use the shortcut. Automatic questions keep the current window visibility and focus. Always on top starts off each session.</p>
        </section>
        <div className="opacity-controls">
          <label htmlFor="opacity">Opacity</label>
          <input id="opacity" type="range" min="20" max="100" step="1"
            value={Math.round((windowState?.opacity ?? 1) * 100)} disabled={!windowState}
            aria-valuetext={`${Math.round((windowState?.opacity ?? 1) * 100)} percent`}
            onChange={event => changeOpacity(Number(event.currentTarget.value))} />
          <output htmlFor="opacity">{Math.round((windowState?.opacity ?? 1) * 100)}%</output>
          <button type="button" disabled={!windowState} onClick={() => changeOpacity(100)}>Reset to 100%</button>
        </div>
        <WindowsReadingPanel state={windowState?.windowsAssist} />
        <section className="capture-settings" aria-label="Automatic highlighted-text questions">
          <label htmlFor="highlight-assist">
            <input id="highlight-assist" type="checkbox" checked={windowState?.highlightAssist.enabled ?? false}
              disabled={!windowState || highlightBusy} onChange={event => {
                const enabled = event.currentTarget.checked
                setHighlightBusy(true)
                void window.contextOverlay.setHighlightAssist(enabled).catch(() => setError('Highlight mode could not be changed.'))
                  .finally(() => setHighlightBusy(false))
              }} />
            Automatically ask ChatGPT about browser highlights
          </label>
          <p>When enabled, completed page-text highlights on sites you allow in the Chrome helper are sent automatically to your current ChatGPT conversation. No per-question overlay click is needed. Existing drafts are preserved.</p>
          <p>One-time Chrome helper setup is required. Use Always on top to keep answers visible while working in another tab. Turning this off stops new requests; messages already sent remain in ChatGPT.</p>
          <p role="status">{windowState?.highlightAssist.status || 'Loading highlight preferences…'}</p>
          {windowState?.highlightAssist.error && <p role="alert">{windowState.highlightAssist.error}</p>}
        </section>
        <section className="capture-settings" aria-label="Screen-capture privacy">
          <label htmlFor="capture-protection">
            <input id="capture-protection" type="checkbox" checked={windowState?.capturePrivacy.requested ?? false}
              disabled={!windowState || captureBusy} aria-describedby="capture-help capture-state"
              onChange={event => { void changeCaptureProtection(event.currentTarget.checked) }} />
            Exclude overlay from supported screen captures
          </label>
          <p id="capture-state" role="status">Electron setting for overlay: <strong>{windowState?.capturePrivacy.enabled ? 'On' : 'Off'}</strong></p>
          <p id="capture-help">Windows capture privacy is best effort. Keep using the overlay on your own screen; supported capture tools may exclude it. This is not a security guarantee, does not stop a camera, and does not establish compatibility with restricted apps. External browser windows and native dialogs are outside this setting.</p>
          {windowState?.capturePrivacy.error && <div role="alert">
            <p>{windowState.capturePrivacy.error}</p>
            <button type="button" disabled={captureBusy} onClick={() => { void changeCaptureProtection(windowState.capturePrivacy.requested) }}>Retry capture setting</button>
          </div>}
        </section>
        <details className="shortcut-settings">
          <summary>Keyboard shortcut: {windowState?.activeShortcut || 'unavailable'}</summary>
          <form onSubmit={event => { event.preventDefault(); void saveShortcut(shortcutDraft) }}>
            <label htmlFor="shortcut">Show / hide shortcut</label>
            <input id="shortcut" type="text" maxLength={64} value={shortcutDraft}
              onChange={event => setShortcutDraft(event.currentTarget.value)} aria-describedby="shortcut-help" />
            <button type="submit" disabled={!windowState || shortcutBusy}>Save shortcut</button>
            <button type="button" disabled={!windowState || shortcutBusy}
              onClick={() => { setShortcutDraft('Ctrl+Shift+Space'); void saveShortcut('Ctrl+Shift+Space') }}>Use Ctrl+Shift+Space</button>
          </form>
          <p id="shortcut-help">Type the key combination, then Save. Press it once to show the overlay and again to hide it. Works while the app is running, even when another app is focused. Ctrl+L replaces other apps’ Ctrl+L action while registered.</p>
          {shortcutInputError && <p role="alert">{shortcutInputError}</p>}
        </details>
        {windowState?.shortcutError && <p className="controls-error" role="alert">{windowState.shortcutError}</p>}
        {workspaces?.notice && <p className="controls-error" role="status">{workspaces.notice}</p>}
        {workspaces?.error && <div className="controls-error workspace-storage-error" role="alert">
          <span>{workspaces.error}</span>
          {!workspaces.readOnly && <button type="button" onClick={() => { void window.contextOverlay.saveWorkspaces().then(receiveWorkspaces).catch(() => setError('Workspace saving failed.')) }}>Retry saving</button>}
        </div>}
        {(error || windowState?.storageError) && <p className="controls-error" role="alert">{error || windowState?.storageError}</p>}
        {provider?.signInWarning && <p className="controls-error" role="alert">{provider.signInWarning}</p>}
        <div className="provider-status" role="status" aria-live="polite">
          <span className={`status-dot ${provider?.status === 'failed' ? 'failed' : ''}`} aria-hidden="true" />
          <span>{provider?.message || 'Preparing ChatGPT…'}{provider?.popupCount ? ' A sign-in window is open.' : ''}</span>
        </div>
        {provider?.pendingExternalHost && <div className="external-notice">
          <span>Open a link to <strong>{provider.pendingExternalHost}</strong> in your browser?</span>
          <button type="button" onClick={() => providerAction(() => window.contextOverlay.openPendingLink())}>Open link</button>
          <button type="button" onClick={() => providerAction(() => window.contextOverlay.dismissPendingLink())}>Dismiss</button>
        </div>}
          {workspaceOpen && workspaces && selectedWorkspace && <div id="workspace-editor" className="workspace-editor-slot">
            <WorkspacePanel key={selectedWorkspace.id} workspace={selectedWorkspace} state={workspaces} receive={receiveWorkspaces} />
          </div>}
      </aside>
      <main className="provider-main">
        <div ref={viewport} className="provider-viewport" aria-label="Embedded ChatGPT">
          {provider?.status === 'failed' && <div className="provider-fallback">
            <h2>ChatGPT couldn’t load</h2>
            <p>{provider.message}</p>
            <p>If the site rejects this embedded browser, use Open in browser. Browser mode has a separate login and cannot provide the overlay’s future automatic context features.</p>
          </div>}
        </div>
      </main>
    </div>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Application root is missing')
createRoot(root).render(<React.StrictMode><App /></React.StrictMode>)
