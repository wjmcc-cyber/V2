import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, screen } from 'electron'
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

export async function runSmokeCheck(overlay: OverlayWindow, phase: string): Promise<boolean> {
  const window = overlay.window
  const execute = (code: string): Promise<unknown> => window.webContents.executeJavaScript(code)
  await until(async () => await execute("document.querySelector('h1')?.textContent") === 'Your context, close at hand.')
  assert.equal(await execute('typeof require'), 'undefined')
  assert.equal(await execute('typeof process'), 'undefined')
  assert.equal(await execute('window.contextOverlay.appName'), 'Context Overlay')
  assert.ok(overlay.tray && !overlay.tray.isDestroyed(), 'Native tray created')
  const expectedPath = join(app.getPath('userData'), 'smoke-expected.json')
  const area = screen.getPrimaryDisplay().workArea
  await until(() => window.isVisible(), 'native window visible')

  if (phase === 'write') {
    await until(async () => await execute("document.querySelector('button[aria-label=\"Always on top\"]')?.disabled") === false, 'initial toolbar enabled')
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
    await execute("window.__smokeMarker = 'conversation-preserved'; window.contextOverlay.hideWindow()")
    await until(() => !window.isVisible())
    await until(() => overlay.trayMenu?.getMenuItemById('toggle')?.label === 'Show overlay', 'tray reflects hidden window')
    assert.equal(overlay.trayMenu?.getMenuItemById('toggle')?.label, 'Show overlay')
    clickTray(overlay, 'toggle')
    await until(() => window.isVisible())
    assert.equal(window.webContents.id, originalContents)
    assert.equal(await execute('window.__smokeMarker'), 'conversation-preserved')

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
    await overlay.persist()
    assert.equal(overlay.getState().storageError, null)
    await writeFile(expectedPath, JSON.stringify(window.getNormalBounds()), 'utf8')
    console.log('Desktop write check passed: native pin, validated IPC, tray hide/show, close-to-tray, minimize/restore, maximize and saved bounds.')
  } else if (phase === 'restore') {
    const expected = JSON.parse(await readFile(expectedPath, 'utf8'))
    await until(() => window.isMaximized())
    assert.deepEqual(window.getNormalBounds(), expected, 'Bounds survive a new process')
    assert.equal(window.isAlwaysOnTop(), true, 'Always on top survives a new process')
    assert.equal(overlay.getState().storageError, null)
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
    assert.ok(overlay.getState().storageError, 'Corrupt settings produce a visible warning')
    console.log('Desktop corrupt-settings check passed: safe defaults and warning.')
  } else {
    throw new Error('Unknown smoke phase')
  }
  return false
}
