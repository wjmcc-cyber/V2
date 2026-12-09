import { app, session } from 'electron'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { OverlayWindow } from './overlay.ts'
import { WindowStore } from './window-store.ts'
import { WorkspaceStore } from './workspace-store.ts'

app.setName('Context Overlay V2')
app.setAppUserModelId('com.contextoverlay.windows.v2')
// Separate profiles also give V2 its own single-instance lock and browser session.
app.setPath('userData', join(app.getPath('appData'), 'Context Overlay V2'))

const smokePhase = !app.isPackaged ? process.argv.find(arg => arg.startsWith('--smoke-test='))?.split('=')[1] : undefined
if (smokePhase) {
  const directory = process.argv.find(arg => arg.startsWith('--smoke-user-data='))?.slice('--smoke-user-data='.length)
  app.setPath('userData', directory || mkdtempSync(join(tmpdir(), 'context-overlay-smoke-')))
}
app.setPath('sessionData', app.getPath('userData'))

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let overlay: OverlayWindow | undefined
  let quitting = false
  let savingBeforeQuit = false

  // Relaunching must not raise the overlay; use the tray or global shortcut.
  app.on('second-instance', () => {})
  app.on('before-quit', (event) => {
    if (quitting || !overlay) return
    event.preventDefault()
    if (savingBeforeQuit) return
    savingBeforeQuit = true
    // Stop imports before the final workspace flush so no late file reference is lost.
    void overlay.imports.shutdown().then(() => Promise.all([overlay!.persist(), overlay!.provider.flush(), overlay!.workspaces.flush()])).catch(() => {
      console.error('Browser session could not be flushed before exit.')
    }).finally(() => {
      if (overlay?.workspaces.getState().saving) {
        savingBeforeQuit = false
        overlay.imports.resume()
        return // Keep unsaved personal edits available for retry rather than discarding them.
      }
      quitting = true
      overlay?.prepareToQuit()
      app.quit()
    })
  })

  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    session.defaultSession.setPermissionCheckHandler(() => false)
    const store = new WindowStore(app.getPath('userData'))
    const { state, error } = await store.load()
    const workspaces = new WorkspaceStore(app.getPath('userData'))
    await workspaces.load()
    const fixtureOrigin = smokePhase ? process.argv.find(arg => arg.startsWith('--smoke-provider-origin='))?.slice('--smoke-provider-origin='.length) : undefined
    overlay = new OverlayWindow(store, state, error, workspaces, fixtureOrigin)
    await overlay.load()
    if (smokePhase) {
      const { runSmokeCheck } = await import('./smoke-check.ts')
      const quitThroughTray = await runSmokeCheck(overlay, smokePhase)
      if (!quitThroughTray) app.quit()
    }
  }).catch((error: unknown) => {
    console.error('Application startup failed', error instanceof Error ? error.message : 'Unknown error')
    overlay?.prepareToQuit()
    app.exit(1)
  })
}
