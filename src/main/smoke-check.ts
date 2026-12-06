import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, globalShortcut, screen } from 'electron'
import type { OverlayWindow } from './overlay.ts'
import { fitWindowBounds } from './window-state.ts'

async function until(check: () => boolean | Promise<boolean>, label = 'readiness'): Promise<void> {
  const deadline = Date.now() + 5_000
  while (!await check()) {
    if (Date.now() > deadline) throw new Error(`Desktop smoke check timed out: ${label}`)
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

function clickTray(overlay: OverlayWindow, id: string): void {
  const item = overlay.trayMenu?.getMenuItemById(id)
  assert.ok(item, `Tray action ${id} is present`)
  item.click(item, overlay.window, {} as Electron.KeyboardEvent)
}

async function checkProviderGeometry(overlay: OverlayWindow): Promise<void> {
  // Opening/closing settings changes DOM layout before ResizeObserver's IPC arrives.
  // Wait for the native child to match that layout, rather than reading old bounds.
  await until(async () => {
    if (!overlay.provider.view.getVisible()) return false
    const slot = await overlay.window.webContents.executeJavaScript(`(() => {
    const slot = document.querySelector('.provider-viewport').getBoundingClientRect();
    const toolbar = document.querySelector('.toolbar').getBoundingClientRect();
    const footer = document.querySelector('footer').getBoundingClientRect();
    return { left: slot.left, top: slot.top, width: slot.width, height: slot.height, toolbarBottom: toolbar.bottom, footerTop: footer.top };
  })()`)
    const native = overlay.provider.view.getBounds()
    return native.x === Math.round(slot.left) && native.y === Math.round(slot.top) &&
      Math.abs(native.width - slot.width) <= 1 && Math.abs(native.height - slot.height) <= 1 &&
      native.y >= slot.toolbarBottom && native.y + native.height <= Math.round(slot.footerTop) + 1
  }, 'native browser matches current layout')
}

async function checkOpacity(overlay: OverlayWindow): Promise<void> {
  const window = overlay.window
  const execute = (code: string): Promise<unknown> => window.webContents.executeJavaScript(code)
  const near = (value: number): boolean => Math.abs(window.getOpacity() - value) < 0.005
  // Use the native slider's events, exercising React, preload, IPC and Windows together.
  for (const percent of [20, 50, 73, 100]) {
    await execute(`(() => {
      const slider = document.querySelector('#opacity');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, '${percent}');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      slider.dispatchEvent(new Event('change', { bubbles: true }));
    })()`)
    await until(() => near(percent / 100), `native opacity ${percent}%`)
    await until(async () => await execute("document.querySelector('output').textContent") === `${percent}%`, 'opacity percentage display')
    await checkProviderGeometry(overlay)
  }
  assert.equal(await execute("window.contextOverlay.setOpacity('50').then(() => false, () => true)"), true)
  assert.ok(near(1), 'Rejected IPC leaves native opacity unchanged')
  await execute('window.contextOverlay.setOpacity(-1)')
  assert.ok(near(0.2), 'IPC clamps opacity at 20%')
  await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Reset to 100%').click()")
  await until(() => near(1), 'toolbar opacity reset')
  await execute('window.contextOverlay.setOpacity(2)')
  assert.ok(near(1), 'IPC clamps opacity at 100%')
  await execute('window.contextOverlay.setOpacity(0.2)')
  overlay.hide()
  clickTray(overlay, 'restore-opacity')
  await until(() => near(1) && window.isVisible(), 'tray opacity recovery restores visible window')
  await until(async () => await execute("document.querySelector('output').textContent") === '100%', 'tray reset synchronizes toolbar')
  await execute('window.contextOverlay.setOpacity(0.5)')
  console.log('Native opacity check passed: live slider, visible embedded view, range validation, toolbar reset and hidden-window tray recovery.')
}

async function checkShortcut(overlay: OverlayWindow): Promise<void> {
  const window = overlay.window
  const execute = (code: string): Promise<unknown> => window.webContents.executeJavaScript(code)
  assert.equal(overlay.getState().activeShortcut, 'Ctrl+Alt+Shift+F10')
  assert.equal(globalShortcut.isRegistered('Ctrl+Alt+Shift+F10'), true)
  const remote = overlay.provider.view.webContents
  const originalId = remote.id
  await remote.executeJavaScript("window.__shortcutMarker = 'preserved'")
  overlay.toggle()
  await until(() => !window.isVisible(), 'shortcut hides visible overlay')
  overlay.toggle()
  await until(() => window.isVisible() && window.isFocused(), 'shortcut shows and focuses overlay')
  window.minimize()
  await until(() => window.isMinimized())
  overlay.toggle()
  await until(() => !window.isMinimized() && window.isVisible(), 'shortcut restores minimized overlay')
  assert.equal(remote.id, originalId)
  assert.equal(await remote.executeJavaScript('window.__shortcutMarker'), 'preserved')
  const occupied = 'Ctrl+Alt+Shift+F11'
  assert.equal(globalShortcut.register(occupied, () => {}), true)
  try {
    await execute(`window.contextOverlay.setShortcut('${occupied}')`)
    assert.equal(overlay.getState().activeShortcut, 'Ctrl+Alt+Shift+F10')
    assert.ok(overlay.getState().shortcutError)
    assert.equal(overlay.getState().shortcut, 'Ctrl+Alt+Shift+F10')
  } finally { globalShortcut.unregister(occupied) }
  assert.equal(await execute("window.contextOverlay.setShortcut('L').then(() => false, () => true)"), true)
  await execute(`(() => {
    document.querySelector('.shortcut-settings').open = true;
    const input = document.querySelector('#shortcut');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Ctrl+Alt+Shift+F12');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  await execute("document.querySelector('.shortcut-settings form').requestSubmit()")
  await until(() => overlay.getState().activeShortcut === 'Ctrl+Alt+Shift+F12', 'shortcut settings form applied')
  assert.equal(globalShortcut.isRegistered('Ctrl+Alt+Shift+F10'), false)
  assert.equal(globalShortcut.isRegistered('Ctrl+Alt+Shift+F12'), true)
  assert.equal(overlay.getState().shortcutError, null)
  await execute("document.querySelector('.shortcut-settings').open = false")
  await checkProviderGeometry(overlay)
  console.log('Shortcut check passed: native registration, show/hide/focus, minimized recovery, page preservation, conflict retention and settings form replacement.')
}

async function checkProvider(overlay: OverlayWindow, phase: string): Promise<void> {
  const provider = overlay.provider
  const remote = provider.view.webContents
  const local = overlay.window.webContents
  await until(() => provider.getState().status === 'ready' && provider.view.getVisible() && provider.view.getBounds().height > 0, 'embedded fixture and layout')
  await until(() => app.getAppMetrics().some(metric => metric.pid === remote.getOSProcessId() && metric.sandboxed === true), 'remote OS sandbox')
  assert.notEqual(remote.session, local.session)
  assert.equal(remote.session, provider.browserSession)
  assert.equal(await remote.executeJavaScript('typeof require'), 'undefined')
  assert.equal(await remote.executeJavaScript('typeof process'), 'undefined')
  assert.equal(await remote.executeJavaScript('typeof window.contextOverlay'), 'undefined')
  assert.ok(provider.browserSession.getStoragePath()?.startsWith(app.getPath('userData')))

  await checkProviderGeometry(overlay)

  if (phase === 'write') {
    await remote.executeJavaScript("document.getElementById('internal').click()", true)
    await until(() => remote.getURL().endsWith('/conversation') && provider.getState().canGoBack, 'ordinary navigation')
    await local.executeJavaScript("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Back').click()")
    await until(() => new URL(remote.getURL()).pathname === '/' && provider.getState().status === 'ready', 'back navigation')

    await remote.executeJavaScript("document.getElementById('popup').click()", true)
    await until(() => provider.popups.size === 1, 'sandboxed sign-in popup')
    const popup = [...provider.popups][0]
    await until(() => popup.webContents.getURL().endsWith('/popup') && !popup.webContents.isLoading(), 'popup loaded')
    assert.equal(popup.webContents.session, provider.browserSession)
    await until(() => app.getAppMetrics().some(metric => metric.pid === popup.webContents.getOSProcessId() && metric.sandboxed === true), 'popup OS sandbox')
    assert.equal(await popup.webContents.executeJavaScript('typeof require'), 'undefined')
    assert.equal(await popup.webContents.executeJavaScript('typeof window.contextOverlay'), 'undefined')
    popup.close()
    await until(() => provider.popups.size === 0, 'popup closed')

    await remote.executeJavaScript("document.getElementById('external').click()", true)
    await until(() => provider.getState().pendingExternalHost === 'example.com', 'external link requires a local decision')
    assert.equal(provider.popups.size, 0)
    await local.executeJavaScript('window.contextOverlay.dismissPendingLink()')
    await until(() => provider.getState().pendingExternalHost === null)

    await remote.executeJavaScript("void window.open('https://accounts.google.com/', '_blank')", true)
    await until(() => Boolean(provider.getState().signInWarning), 'unsupported Google sign-in warning')
    assert.equal(provider.popups.size, 0)
    assert.notEqual(new URL(remote.getURL()).hostname, 'accounts.google.com')
    await until(async () => await local.executeJavaScript("Boolean(Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Return to ChatGPT'))"), 'return from unsupported sign-in')
    await local.executeJavaScript("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Return to ChatGPT').click()")
    await until(() => provider.getState().signInWarning === null && provider.getState().status === 'ready', 'return to ChatGPT recovers')

    const blocked = `${new URL(remote.getURL()).origin}/blocked`
    await remote.loadURL(blocked).catch(() => {})
    await until(() => provider.getState().status === 'failed', 'HTTP failure fallback')
    assert.equal(provider.view.getVisible(), false)
    await until(async () => await local.executeJavaScript("Boolean(Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Retry ChatGPT'))"), 'retry control')
    await local.executeJavaScript("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Retry ChatGPT').click()")
    await until(() => provider.getState().status === 'ready', 'retry recovers the page')
    await remote.executeJavaScript("localStorage.setItem('synthetic-session', 'restart-check'); document.cookie = 'synthetic-session=restart-check; Max-Age=3600; SameSite=Lax; Path=/'")
    console.log('Embedded browser check passed: isolated remote view, navigation, sandboxed popup, external-link guard and failure/retry.')
  } else if (phase === 'restore') {
    assert.equal(await remote.executeJavaScript("localStorage.getItem('synthetic-session')"), 'restart-check')
    const cookies = await provider.browserSession.cookies.get({ url: remote.getURL(), name: 'synthetic-session' })
    assert.ok(cookies.some(cookie => cookie.value === 'restart-check'))
    console.log('Synthetic browser session check passed: cookies and local storage survived restart.')
  }
}

export async function runSmokeCheck(overlay: OverlayWindow, phase: string): Promise<boolean> {
  const window = overlay.window
  const execute = (code: string): Promise<unknown> => window.webContents.executeJavaScript(code)
  await until(async () => await execute("document.querySelector('h1')?.textContent?.endsWith('Context Overlay')") === true, 'local app rendered')
  assert.equal(await execute('typeof require'), 'undefined')
  assert.equal(await execute('typeof process'), 'undefined')
  assert.equal(await execute('window.contextOverlay.appName'), 'Context Overlay')
  assert.ok(overlay.tray && !overlay.tray.isDestroyed(), 'Native tray created')
  const expectedPath = join(app.getPath('userData'), 'smoke-expected.json')
  const area = screen.getPrimaryDisplay().workArea
  await until(() => window.isVisible(), 'native window visible')
  if (phase === 'live') {
    const deadline = Date.now() + 40_000
    while (overlay.provider.getState().status === 'loading' && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    await new Promise(resolve => setTimeout(resolve, 2500))
    const remote = overlay.provider.view.webContents
    const output = join(app.getAppPath(), '.runtime')
    await mkdir(output, { recursive: true })
    const evidence = {
      state: overlay.provider.getState(),
      origin: remote.getURL() ? new URL(remote.getURL()).origin : null,
      title: remote.getTitle(),
      sandboxed: app.getAppMetrics().find(metric => metric.pid === remote.getOSProcessId())?.sandboxed,
      nodeAvailable: await remote.executeJavaScript("typeof require !== 'undefined' || typeof process !== 'undefined'").catch(() => null),
      appBridgeAvailable: await remote.executeJavaScript("typeof window.contextOverlay !== 'undefined'").catch(() => null),
      bounds: overlay.provider.view.getBounds(),
      accountSignInVerified: false
    }
    await writeFile(join(output, 'chatgpt-probe.png'), (await remote.capturePage()).toPNG())
    await writeFile(join(output, 'chatgpt-probe.json'), JSON.stringify(evidence, null, 2))
    console.log('Live ChatGPT probe (fresh anonymous test session):', JSON.stringify(evidence))
    return false
  }
  await checkProvider(overlay, phase)

  if (phase === 'write') {
    await until(async () => await execute("document.querySelector('button[aria-label=\"Always on top\"]')?.disabled") === false, 'initial toolbar enabled')
    await checkOpacity(overlay)
    await checkShortcut(overlay)
    await execute("document.querySelector('button[aria-label=\"Always on top\"]').click()")
    await until(() => window.isAlwaysOnTop(), 'native pin from toolbar')
    await until(async () => await execute("document.querySelector('button[aria-label=\"Always on top\"]')?.getAttribute('aria-pressed')") === 'true')
    await until(async () => await execute("document.querySelector('button[aria-label=\"Always on top\"]')?.disabled") === false, 'toolbar request completed')
    assert.equal(overlay.trayMenu?.getMenuItemById('always-on-top')?.checked, true)
    await execute("document.querySelector('button[aria-label=\"Always on top\"]').click()")
    await until(() => !window.isAlwaysOnTop(), 'pin switched off')
    await until(async () => await execute("document.querySelector('button[aria-label=\"Always on top\"]')?.disabled") === false, 'off request completed')
    assert.equal(overlay.trayMenu?.getMenuItemById('always-on-top')?.checked, false)
    await execute("document.querySelector('button[aria-label=\"Always on top\"]').click()")
    await until(() => window.isAlwaysOnTop(), 'pin switched on again')
    await until(async () => await execute("document.querySelector('button[aria-label=\"Always on top\"]')?.disabled") === false, 'on request completed')
    const rejected = await execute("window.contextOverlay.setAlwaysOnTop('yes').then(() => false, () => true)")
    assert.equal(rejected, true, 'Invalid IPC value rejected')
    assert.equal(window.isAlwaysOnTop(), true)

    const originalContents = window.webContents.id
    const originalProvider = overlay.provider.view.webContents.id
    await overlay.provider.view.webContents.executeJavaScript("window.__remoteSmokeMarker = 'page-preserved'")
    await execute("window.__smokeMarker = 'conversation-preserved'; window.contextOverlay.hideWindow()")
    await until(() => !window.isVisible())
    await until(() => overlay.trayMenu?.getMenuItemById('toggle')?.label === 'Show overlay', 'tray reflects hidden window')
    assert.equal(overlay.trayMenu?.getMenuItemById('toggle')?.label, 'Show overlay')
    clickTray(overlay, 'toggle')
    await until(() => window.isVisible())
    assert.ok(Math.abs(window.getOpacity() - 0.5) < 0.005, 'Opacity survives hide and show')
    assert.equal(window.webContents.id, originalContents)
    assert.equal(await execute('window.__smokeMarker'), 'conversation-preserved')
    assert.equal(overlay.provider.view.webContents.id, originalProvider)
    assert.equal(await overlay.provider.view.webContents.executeJavaScript('window.__remoteSmokeMarker'), 'page-preserved')

    window.close()
    assert.equal(window.isDestroyed(), false, 'Close preserves native window')
    await until(() => !window.isVisible())
    await until(() => overlay.trayMenu?.getMenuItemById('toggle')?.label === 'Show overlay', 'tray reflects close-to-tray')
    clickTray(overlay, 'toggle')
    await until(() => window.isVisible(), 'tray restores closed window')
    window.minimize()
    await until(() => window.isMinimized())
    overlay.show()
    await until(() => !window.isMinimized() && window.isVisible())

    const bounds = fitWindowBounds({ x: area.x + 40, y: area.y + 30, width: 740, height: 560 }, [area])
    window.setBounds(bounds)
    await until(() => JSON.stringify(window.getNormalBounds()) === JSON.stringify(bounds))
    window.maximize()
    await until(() => window.isMaximized())
    await checkProviderGeometry(overlay)
    await overlay.persist()
    assert.equal(overlay.getState().storageError, null)
    await writeFile(expectedPath, JSON.stringify(window.getNormalBounds()), 'utf8')
    console.log('Desktop write check passed: native pin, validated IPC, tray hide/show, close-to-tray, minimize/restore, maximize and saved bounds.')
  } else if (phase === 'restore') {
    const expected = JSON.parse(await readFile(expectedPath, 'utf8'))
    await until(() => window.isMaximized())
    assert.deepEqual(window.getNormalBounds(), expected, 'Bounds survive a new process')
    assert.equal(window.isAlwaysOnTop(), true, 'Always on top survives a new process')
    assert.ok(Math.abs(window.getOpacity() - 0.5) < 0.005, 'Opacity survives a new process')
    await until(async () => await execute("document.querySelector('output').textContent") === '50%', 'restarted opacity display')
    assert.equal(overlay.getState().storageError, null)
    assert.equal(overlay.getState().shortcut, 'Ctrl+Alt+Shift+F12')
    assert.equal(globalShortcut.isRegistered('Ctrl+Alt+Shift+F12'), true)
    app.once('will-quit', () => assert.equal(globalShortcut.isRegistered('Ctrl+Alt+Shift+F12'), false, 'Quit unregisters the shortcut'))
    console.log('Desktop restart check passed: normal bounds, maximized state and pin restored; requesting tray Quit.')
    clickTray(overlay, 'quit')
    return true
  } else if (phase === 'offscreen') {
    const bounds = window.getNormalBounds()
    assert.ok(bounds.x >= area.x && bounds.y >= area.y)
    assert.ok(bounds.x + bounds.width <= area.x + area.width)
    assert.ok(bounds.y + bounds.height <= area.y + area.height)
    console.log('Desktop off-screen recovery check passed: complete window restored within the work area.')
  } else if (phase === 'corrupt') {
    assert.equal(window.isAlwaysOnTop(), false)
    assert.equal(window.getOpacity(), 1)
    assert.ok(overlay.getState().storageError, 'Corrupt settings produce a visible warning')
    console.log('Desktop corrupt-settings check passed: safe defaults and warning.')
  } else {
    throw new Error('Unknown smoke phase')
  }
  return false
}
