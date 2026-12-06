import { app, BrowserWindow, session } from 'electron'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

app.setName('Context Overlay')

// Test launches must not share a browser cache with an open development window.
if (process.argv.includes('--smoke-test')) {
  app.setPath('userData', mkdtempSync(join(tmpdir(), 'context-overlay-smoke-')))
}

async function createWindow(): Promise<void> {
  const window = new BrowserWindow({
    title: 'Context Overlay',
    width: 920,
    height: 680,
    minWidth: 480,
    minHeight: 400,
    backgroundColor: '#101820',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  })

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.once('ready-to-show', () => window.show())

  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devUrl) {
    const url = new URL(devUrl)
    if (url.origin !== 'http://127.0.0.1:5173') throw new Error('Unexpected development URL')
    await window.loadURL(url.href)
  } else {
    await window.loadFile(join(__dirname, '../renderer/index.html'))
  }

  if (process.argv.includes('--smoke-test')) {
    const state = await window.webContents.executeJavaScript(`({
      heading: document.querySelector('h1')?.textContent,
      bridge: window.contextOverlay?.appName,
      nodeAvailable: typeof require !== 'undefined' || typeof process !== 'undefined'
    })`)
    if (state.heading !== 'Your context, close at hand.' ||
        state.bridge !== 'Context Overlay' || state.nodeAvailable) {
      console.error('Desktop smoke check failed', state)
      app.exit(1)
      return
    }
    console.log('Desktop smoke check passed: React rendered, preload available, Node isolated.')
    app.quit()
  }
}

app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  await createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
}).catch((error: unknown) => {
  console.error('Application startup failed', error instanceof Error ? error.message : 'Unknown error')
  app.exit(1)
})

app.on('window-all-closed', () => app.quit())
