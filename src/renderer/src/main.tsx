import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { DesktopWindowState, ProviderState } from '../../shared/desktop'
import './styles.css'

function App(): React.JSX.Element {
  const [windowState, setWindowState] = useState<DesktopWindowState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [shortcutDraft, setShortcutDraft] = useState('Ctrl+L')
  const [shortcutBusy, setShortcutBusy] = useState(false)
  const [shortcutInputError, setShortcutInputError] = useState<string | null>(null)
  const [provider, setProvider] = useState<ProviderState | null>(null)
  const viewport = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let active = true
    const unsubscribe = window.contextOverlay.onWindowStateChanged(state => { if (active) setWindowState(state) })
    const unsubscribeProvider = window.contextOverlay.onProviderStateChanged(state => { if (active) setProvider(state) })
    window.contextOverlay.getWindowState().then(state => { if (active) setWindowState(state) })
      .catch(() => { if (active) setError('Window controls are unavailable. Please restart the app.') })
    window.contextOverlay.getProviderState().then(state => { if (active) setProvider(state) })
      .catch(() => { if (active) setError('ChatGPT controls are unavailable. Please restart the app.') })
    return () => { active = false; unsubscribe(); unsubscribeProvider() }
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
  }, [provider, windowState, error])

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

  async function saveShortcut(value: string): Promise<void> {
    setShortcutBusy(true)
    setShortcutInputError(null)
    try { setWindowState(await window.contextOverlay.setShortcut(value)) }
    catch { setShortcutInputError('Use Ctrl or Alt, optional Shift, and a letter, digit, Space or F1–F24. Example: Ctrl+Shift+Space.') }
    finally { setShortcutBusy(false) }
  }

  return (
    <div className="shell">
      <header>
        <h1 className="brand"><span className="brand-mark" aria-hidden="true">C</span>Context Overlay</h1>
        <span className="service">ChatGPT</span>
      </header>
      <div className="toolbar" role="toolbar" aria-label="Window controls">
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
      <div className="opacity-controls">
        <label htmlFor="opacity">Opacity</label>
        <input id="opacity" type="range" min="20" max="100" step="1"
          value={Math.round((windowState?.opacity ?? 1) * 100)} disabled={!windowState}
          aria-valuetext={`${Math.round((windowState?.opacity ?? 1) * 100)} percent`}
          onChange={event => changeOpacity(Number(event.currentTarget.value))} />
        <output htmlFor="opacity">{Math.round((windowState?.opacity ?? 1) * 100)}%</output>
        <button type="button" disabled={!windowState} onClick={() => changeOpacity(100)}>Reset to 100%</button>
      </div>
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
      <main className="provider-main">
        <div ref={viewport} className="provider-viewport" aria-label="Embedded ChatGPT">
          {provider?.status === 'failed' && <div className="provider-fallback">
            <h2>ChatGPT couldn’t load</h2>
            <p>{provider.message}</p>
            <p>If the site rejects this embedded browser, use Open in browser. Browser mode has a separate login and cannot provide the overlay’s future automatic context features.</p>
          </div>}
        </div>
      </main>
      <footer>
        <span>{!windowState ? 'Loading window preferences...' : windowState.closeToTray ? 'Closing hides to tray. Use tray > Quit Context Overlay to exit.' : 'Closing quits the app.'}</span>
        <span>Development preview · Step 5 of 10</span>
      </footer>
    </div>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Application root is missing')
createRoot(root).render(<React.StrictMode><App /></React.StrictMode>)
