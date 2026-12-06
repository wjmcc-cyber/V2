import { app, session } from 'electron'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { OverlayWindow } from './overlay.ts'
import { WindowStore } from './window-store.ts'

app.setName('Context Overlay')

const smokePhase = !app.isPackaged ? process.argv.find(arg => arg.startsWith('--smoke-test='))?.split('=')[1] : undefined
if (smokePhase) {
  const directory = process.argv.find(arg => arg.startsWith('--smoke-user-data='))?.slice('--smoke-user-data='.length)
  app.setPath('userData', directory || mkdtempSync(join(tmpdir(), 'context-overlay-smoke-')))
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let overlay: OverlayWindow | undefined
  let quitting = false
  let savingBeforeQuit = false

  app.on('second-instance', () => overlay?.show())
  app.on('activate', () => overlay?.show())
  app.on('before-quit', (event) => {
    if (quitting || !overlay) return
    event.preventDefault()
    if (savingBeforeQuit) return
    savingBeforeQuit = true
    void overlay.persist().finally(() => {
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
    overlay = new OverlayWindow(store, state, error)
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
