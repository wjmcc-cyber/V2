import { useState } from 'react'
import type { AllowedApp, WindowsAssistPreferences, WindowsAssistState } from '../../shared/windows-assist'
import { allowAppAndEnable } from '../../shared/windows-assist'

export function WindowsReadingPanel({ state }: { state: WindowsAssistState | undefined }): React.JSX.Element {
  const [apps, setApps] = useState<AllowedApp[]>([])
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const change = async (edit: Partial<WindowsAssistPreferences>): Promise<void> => {
    if (!state) return
    setBusy(true); setError(null)
    try { await window.contextOverlay.setWindowsAssist({ enabled: state.enabled, ocr: state.ocr, apps: state.apps, ...edit }) }
    catch { setError('Windows reading could not be changed. Check that the app is still installed and retry.') }
    finally { setBusy(false) }
  }
  const refresh = async (): Promise<void> => {
    setBusy(true); setError(null)
    try { const next = await window.contextOverlay.listWindowsApps(); setApps(next); setSelected(next[0]?.path || '') }
    catch { setError('The app list could not load. Open the app you want to allow, then refresh.') }
    finally { setBusy(false) }
  }
  const browse = async (): Promise<void> => {
    setBusy(true); setError(null)
    try { await window.contextOverlay.allowWindowsAppFile() }
    catch { setError('Choose the installed app’s .exe or a shortcut pointing directly to it. The app was not launched.') }
    finally { setBusy(false) }
  }
  return <section className="capture-settings" aria-label="Windows app reading">
    <h2>Read chosen Windows apps</h2>
    <p>Allow apps once, then highlight text in them. ChatGPT answers automatically without an overlay click. Selected text is sent to your current chat; existing drafts are preserved.</p>
    <button id="windows-app-browse" type="button" disabled={busy || !state} onClick={() => { void browse() }}>Choose installed app…</button>
    <p>The app can be closed. Choose its .exe or a desktop/Start menu shortcut. Adding an app enables automatic selections and OCR, and remembers permission for when you open it. Context Overlay V2 must be running.</p>
    <button type="button" disabled={busy} onClick={() => { void refresh() }}>Refresh open apps</button>
    <label htmlFor="windows-app-choice">App to allow</label>
    <select id="windows-app-choice" value={selected} disabled={busy || !apps.length} onChange={event => setSelected(event.currentTarget.value)}>
      {!apps.length && <option value="">Refresh to choose an open app</option>}
      {apps.map(app => <option key={app.path} value={app.path}>{app.name}</option>)}
    </select>
    <button type="button" disabled={busy || !state || !selected || state.apps.some(app => app.path.toLowerCase() === selected.toLowerCase())}
      onClick={() => { const app = apps.find(app => app.path === selected); if (app && state) void change(allowAppAndEnable(state, app)) }}>Allow this app</button>
    {state?.apps.map(app => <p key={app.path} title={app.path}>
      {app.name} <button type="button" disabled={busy} aria-label={`Remove ${app.name} permission`}
        onClick={() => { void change({ apps: state.apps.filter(item => item.path !== app.path) }) }}>Remove</button>
    </p>)}
    <label htmlFor="windows-reading-enabled"><input id="windows-reading-enabled" type="checkbox" disabled={busy || !state}
      checked={state?.enabled ?? false} onChange={event => { void change({ enabled: event.currentTarget.checked }) }} /> Automatically answer selections in allowed apps</label>
    <label htmlFor="windows-ocr-enabled"><input id="windows-ocr-enabled" type="checkbox" disabled={busy || !state}
      checked={state?.ocr ?? false} onChange={event => { void change({ ocr: event.currentTarget.checked }) }} /> Enable active-window OCR with Ctrl+Alt+O</label>
    <p>OCR runs locally and sends the recognized text from the active allowed app window to ChatGPT. Press the shortcut while staying in that app. Images are not saved or uploaded. An app permission covers all of its windows; allow only apps whose selected text you want to share.</p>
    <p>Windows must expose the selection or allow window capture. Password selections are excluded. Unsupported or protected windows may not be readable.</p>
    <p>Your enabled preferences stay saved until you turn them off. A reader error does not uncheck either option.</p>
    <p role="status">{state?.status || 'Loading Windows reading preferences…'}{state?.activeApp ? ` Active allowed app: ${state.activeApp}.` : ''}{state?.ocrShortcut ? ` OCR shortcut: ${state.ocrShortcut}.` : ''}</p>
    {(error || state?.error) && <p role="alert">{error || state?.error}</p>}
    {state?.enabled && !state.running && state.apps.length > 0 && <button type="button" disabled={busy} onClick={() => { void change({}) }}>Retry Windows reader</button>}
  </section>
}
