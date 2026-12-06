import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { DesktopWindowState } from '../../shared/desktop'
import './styles.css'

function App(): React.JSX.Element {
  const [windowState, setWindowState] = useState<DesktopWindowState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    const unsubscribe = window.contextOverlay.onWindowStateChanged(state => { if (active) setWindowState(state) })
    window.contextOverlay.getWindowState().then(state => { if (active) setWindowState(state) })
      .catch(() => { if (active) setError('Window controls are unavailable. Please restart the app.') })
    return () => { active = false; unsubscribe() }
  }, [])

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

  return (
    <div className="shell">
      <header>
        <span className="brand"><span className="brand-mark" aria-hidden="true">C</span>Context Overlay</span>
        <span className="service">ChatGPT</span>
      </header>
      <div className="toolbar" role="toolbar" aria-label="Window controls">
        <button type="button" aria-label="Always on top" aria-pressed={windowState?.alwaysOnTop ?? false}
          disabled={!windowState || busy} onClick={() => { void toggleAlwaysOnTop() }}>
          Always on top <span>{windowState?.alwaysOnTop ? 'On' : 'Off'}</span>
        </button>
        <button type="button" disabled={!windowState?.closeToTray} onClick={() => { void hide() }}>Hide to tray</button>
      </div>
      {(error || windowState?.storageError) && <p className="controls-error" role="alert">{error || windowState?.storageError}</p>}
      <main>
        <span className="eyebrow">A little space for your best work</span>
        <h1>Your context, close at hand.</h1>
        <p className="intro">A desktop home for ChatGPT, your project notes, and the instructions you use again and again.</p>
        <section className="status" aria-labelledby="status-title">
          <span className="status-dot" aria-hidden="true" />
          <div>
            <h2 id="status-title">Make yourself at home</h2>
            <p>Move and resize this window, pin it above your other apps, or tuck it into the tray. Your window preferences are saved. ChatGPT sign-in and workspaces are coming next.</p>
          </div>
        </section>
        <div className="details"><span>Made for Windows</span><span>Your existing ChatGPT account</span><span>No API key</span></div>
      </main>
      <footer>
        <span>{!windowState ? 'Loading window preferences...' : windowState.closeToTray ? 'Closing hides to tray. Use tray > Quit Context Overlay to exit.' : 'Closing quits the app.'}</span>
        <span>Development preview · Step 2 of 10</span>
      </footer>
    </div>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Application root is missing')
createRoot(root).render(<React.StrictMode><App /></React.StrictMode>)
