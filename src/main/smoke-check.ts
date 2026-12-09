import assert from 'node:assert/strict'
import { mkdir, readFile, rmdir, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, clipboard, ClipboardItem, dialog, globalShortcut, screen } from 'electron'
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
    const slot = await overlay.window.webContents.executeJavaScript(`(() => {
    const slot = document.querySelector('.provider-viewport').getBoundingClientRect();
    return { left: slot.left, top: slot.top, width: slot.width, height: slot.height };
  })()`)
    if (!slot.width || !slot.height) return !overlay.provider.view.getVisible()
    if (!overlay.provider.view.getVisible()) return false
    const native = overlay.provider.view.getBounds()
    return native.x === Math.round(slot.left) && native.y === Math.round(slot.top) &&
      Math.abs(native.width - slot.width) <= 1 && Math.abs(native.height - slot.height) <= 1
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
  await until(() => window.isMinimized(), 'native window minimizes')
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

async function checkCapturePrivacy(overlay: OverlayWindow): Promise<void> {
  const execute = (code: string): Promise<unknown> => overlay.window.webContents.executeJavaScript(code)
  const remoteId = overlay.provider.view.webContents.id
  for (const opacity of [0.2, 0.5, 1]) {
    await execute(`window.contextOverlay.setOpacity(${opacity})`)
    for (const enabled of [true, false]) {
      await until(async () => await execute("!document.querySelector('#capture-protection').disabled") === true, 'capture toggle ready')
      await execute("document.querySelector('#capture-protection').click()")
      await until(() => overlay.window.isContentProtected() === enabled, 'native content protection matches toggle')
      await until(async () => await execute("document.querySelector('#capture-protection').checked") === enabled, 'capture toggle state')
      assert.equal(overlay.getState().capturePrivacy.error, null)
      overlay.hide()
      clickTray(overlay, 'toggle')
      await until(() => overlay.window.isVisible(), 'privacy show/hide')
      assert.equal(overlay.window.isContentProtected(), enabled)
      assert.equal(overlay.provider.view.webContents.id, remoteId)
      await checkProviderGeometry(overlay)
    }
  }
  assert.equal(await execute("window.contextOverlay.setCaptureProtection('true').then(() => false, () => true)"), true)
  await execute('window.contextOverlay.setCaptureProtection(true)')
  overlay.hide()
  clickTray(overlay, 'restore-opacity')
  await until(() => overlay.window.isVisible() && overlay.window.getOpacity() === 1, 'privacy tray opacity recovery')
  assert.equal(overlay.window.isContentProtected(), true)
  await execute('window.contextOverlay.setOpacity(0.5)')
  console.log('Native capture setting check passed: actual checkbox/IPC, 20/50/100% opacity, view preservation, hide/show and tray recovery. Capture output is tested separately.')
}

async function checkWorkspaces(overlay: OverlayWindow): Promise<void> {
  const window = overlay.window
  const execute = (code: string): Promise<unknown> => window.webContents.executeJavaScript(code)
  const input = async (selector: string, value: string, type = 'HTMLInputElement'): Promise<void> => {
    await execute(`(() => {
      const field = document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(${type}.prototype, 'value').set.call(field, ${JSON.stringify(value)});
      field.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
  }
  const original = overlay.workspaces.getState().data.selectedId
  const remote = overlay.provider.view.webContents
  const remoteId = remote.id
  const remoteUrl = remote.getURL()
  await remote.executeJavaScript("window.__workspaceMarker = 'existing-chat'")
  await execute(`window.contextOverlay.updateWorkspace('${original}', { notes: 'Retain original notes' })`)
  await execute("document.querySelector('button[aria-controls=\"workspace-editor\"]').click()")
  await until(async () => await execute("Boolean(document.querySelector('#new-workspace-name'))") === true, 'workspace editor visible')
  await checkProviderGeometry(overlay)
  await input('#new-workspace-name', 'Synthetic project')
  await execute("document.querySelector('#new-workspace-name').closest('form').requestSubmit()")
  await until(() => overlay.workspaces.getState().data.workspaces.some(item => item.name === 'Synthetic project'), 'create workspace from form')
  const selected = overlay.workspaces.getState().data.selectedId
  await until(async () => await execute("document.querySelector('#workspace-name')?.value") === 'Synthetic project', 'new workspace editor')
  await input('#workspace-instructions', 'Synthetic reusable instructions', 'HTMLTextAreaElement')
  await input('#workspace-notes', 'Synthetic reference notes', 'HTMLTextAreaElement')
  await execute("document.querySelector('#workspace-auto-load').click(); document.querySelector('#workspace-auto-send').click()")
  await until(() => overlay.workspaces.getState().data.workspaces.find(item => item.id === selected)?.autoSendContext === true, 'saved context preferences')
  await input('#workspace-name', 'Renamed synthetic project')
  await execute("document.querySelector('#workspace-name').closest('form').requestSubmit()")
  await until(() => overlay.workspaces.getState().data.workspaces.find(item => item.id === selected)?.name === 'Renamed synthetic project', 'rename workspace')
  assert.equal(await execute("window.contextOverlay.updateWorkspace('../../bad', { notes: 'bad' }).then(() => false, () => true)"), true)
  assert.equal(await execute(`window.contextOverlay.updateWorkspace('${selected}', { provider: 'other' }).then(() => false, () => true)`), true)
  await execute("window.contextOverlay.createWorkspace('Disposable workspace')")
  await until(async () => await execute("document.querySelector('#workspace-name')?.value") === 'Disposable workspace', 'disposable workspace editor')
  const disposable = overlay.workspaces.getState().data.selectedId
  const deleteButton = "Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Delete workspace…').click()"
  await execute(deleteButton)
  await until(async () => await execute("Boolean(document.querySelector('.workspace-confirm'))") === true, 'visible delete confirmation')
  assert.ok(overlay.workspaces.getState().data.workspaces.some(item => item.id === disposable))
  await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Cancel deletion').click()")
  assert.ok(overlay.workspaces.getState().data.workspaces.some(item => item.id === disposable))
  await execute(deleteButton)
  await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Confirm delete workspace').click()")
  await until(() => !overlay.workspaces.getState().data.workspaces.some(item => item.id === disposable), 'confirmed local deletion')
  await execute(`(() => {
    const select = document.querySelector('#workspace-select'); select.value = '${original}';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)
  await until(() => overlay.workspaces.getState().data.selectedId === original, 'workspace selector')
  assert.equal(overlay.workspaces.getState().data.workspaces.find(item => item.id === original)?.notes, 'Retain original notes')
  const bounds = window.getBounds()
  window.setSize(480, 600)
  await until(() => !overlay.provider.view.getVisible(), 'narrow editor keeps native browser out of the way')
  await until(async () => await execute("Math.abs(document.querySelector('.workspace-editor-slot').getBoundingClientRect().width - document.querySelector('.settings-panel').clientWidth) <= 1") === true, 'narrow editor spans the available width including its scrollbar')
  await execute("document.querySelector('button[aria-controls=\"workspace-editor\"]').click()")
  await checkProviderGeometry(overlay)
  window.setBounds(bounds)
  await checkProviderGeometry(overlay)
  await execute(`window.contextOverlay.selectWorkspace('${selected}')`)
  assert.equal(remote.id, remoteId)
  assert.equal(remote.getURL(), remoteUrl)
  assert.equal(await remote.executeJavaScript('window.__workspaceMarker'), 'existing-chat')
  await overlay.workspaces.flush()
  assert.equal(overlay.workspaces.path, join(app.getPath('userData'), 'workspaces.json'))
  await unlink(overlay.workspaces.path)
  await mkdir(overlay.workspaces.path) // Block only this disposable profile's workspace file.
  await execute(`window.contextOverlay.updateWorkspace('${selected}', { notes: 'Retained through failed Quit' })`)
  overlay.hide()
  app.quit()
  await until(() => Boolean(overlay.workspaces.getState().error), 'failed save cancels Quit with edits available')
  assert.equal(window.isVisible(), false, 'failed save does not raise a hidden overlay')
  assert.equal(window.isDestroyed(), false)
  assert.equal(overlay.workspaces.getState().saving, true)
  clickTray(overlay, 'toggle')
  await until(() => window.isVisible(), 'tray opens retained edits after failed Quit')
  await rmdir(overlay.workspaces.path)
  await execute('window.contextOverlay.saveWorkspaces()')
  assert.equal(overlay.workspaces.getState().saving, false)
  assert.equal(overlay.workspaces.getState().error, null)
  // Quit must flush this final edit without a renderer autosave delay or manual Save.
  await execute(`window.contextOverlay.updateWorkspace('${selected}', { notes: 'Saved on graceful quit' })`)
  console.log('Workspace desktop check passed: create/edit/rename, confirmed deletion and cancellation, selection, preferences, narrow layout and existing chat preservation.')
}

async function checkImports(overlay: OverlayWindow): Promise<void> {
  const local = overlay.window.webContents
  const execute = (code: string): Promise<unknown> => local.executeJavaScript(code)
  const id = overlay.workspaces.getState().data.selectedId
  const files = () => overlay.workspaces.getState().data.workspaces.find(item => item.id === id)!.attachments
  const sources = join(app.getPath('userData'), 'source-fixtures')
  const remoteId = overlay.provider.view.webContents.id
  await execute("document.querySelector('button[aria-controls=\"workspace-editor\"]').click()")
  await until(async () => await execute("Boolean(document.querySelector('.file-drop-zone'))") === true, 'file import controls')
  const previous = dialog.showOpenDialog
  dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: ['local.txt', 'local.pdf', 'local.png', 'encrypted.pdf'].map(name => join(sources, name)) })) as typeof dialog.showOpenDialog
  try {
    await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Import files…').click()")
    await until(() => files().length === 4, 'file picker callback imports and extracts')
    await until(async () => await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Import files…')?.disabled") === false, 'import batch completed')
  } finally { dialog.showOpenDialog = previous }
  assert.equal(files().find(file => file.name === 'local.pdf')?.textStatus, 'ready', 'Bundled PDF worker extracts text in Electron')
  assert.match(files().find(file => file.name === 'encrypted.pdf')?.warning || '', /encrypted|password-protected/)
  assert.equal(files().find(file => file.name === 'local.png')?.textStatus, 'image')
  // Chromium creates a disk-backed File; a synthetic drop then exercises webUtils,
  // the isolated preload bridge, validated IPC and the real React drop handler.
  local.debugger.attach('1.3')
  try {
    await execute("(() => { const input = document.createElement('input'); input.type = 'file'; input.id = 'smoke-import-file'; input.hidden = true; document.body.append(input) })()")
    const document = await local.debugger.sendCommand('DOM.getDocument')
    const input = await local.debugger.sendCommand('DOM.querySelector', { nodeId: document.root.nodeId, selector: '#smoke-import-file' })
    await local.debugger.sendCommand('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [join(sources, 'local.md')] })
    await execute("(() => { const data = new DataTransfer(); data.items.add(document.querySelector('#smoke-import-file').files[0]); document.querySelector('.file-drop-zone').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data })); })()")
    await until(() => files().some(file => file.name === 'local.md'), 'disk-backed drag-and-drop import')
  } finally { local.debugger.detach(); await execute("document.querySelector('#smoke-import-file')?.remove()") }
  await until(async () => await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Import files…')?.disabled") === false, 'drop batch completed')
  await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'View extracted text').click()")
  await until(async () => await execute("document.querySelector('.file-text-preview pre')?.textContent") === 'Synthetic imported text', 'visible local text preview')
  const text = files().find(file => file.name === 'local.txt')!
  await execute("document.querySelector('.workspace-file-list input[type=checkbox]').click()")
  await until(() => files().find(file => file.id === text.id)?.selected === false, 'file reference selection')
  await until(async () => await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Remove file')?.disabled") === false)
  await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Remove file').click()")
  await until(() => !files().some(file => file.id === text.id), 'remove imported file')
  await until(async () => await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Import files…')?.disabled") === false, 'owned-copy cleanup complete')
  assert.equal(await readFile(join(sources, 'local.txt'), 'utf8'), 'Synthetic imported text', 'Original remains untouched')
  assert.equal(await execute(`window.contextOverlay.importDroppedFiles('${id}', [new File(['fake'], 'fake.txt')]).then(() => false, () => true)`), true, 'In-memory File cannot claim a disk path')
  await execute("document.querySelector('.workspace-files').scrollIntoView({ block: 'start' })")
  await until(async () => await execute("document.querySelector('.settings-panel').scrollTop > 0") === true, 'file controls scrolled into view')
  await new Promise(resolve => setTimeout(resolve, 100)) // Let the compositor paint the synthetic evidence frame.
  await mkdir(join(app.getAppPath(), '.runtime'), { recursive: true })
  await writeFile(join(app.getAppPath(), '.runtime', 'imports-desktop.png'), (await local.capturePage()).toPNG())
  await execute("document.querySelector('button[aria-controls=\"workspace-editor\"]').click()")
  await checkProviderGeometry(overlay)
  assert.equal(overlay.provider.view.webContents.id, remoteId)
  console.log('Native imports check passed: picker callback, bundled PDF worker, encrypted warning, disk-backed drop bridge, preview, selection, removal and original-file preservation.')
}

async function snapshotClipboard(): Promise<ClipboardItem[]> {
  return Promise.all((await clipboard.read()).filter(item => item.types.length > 0).map(async item => {
    const entries = await Promise.all(item.types.map(async type => [type, await item.getType(type)] as const))
    return new ClipboardItem(Object.fromEntries(entries))
  }))
}

async function checkContext(overlay: OverlayWindow): Promise<void> {
  const local = overlay.window.webContents
  const remote = overlay.provider.view.webContents
  const remoteId = remote.id
  const remoteUrl = remote.getURL()
  const execute = (code: string): Promise<unknown> => local.executeJavaScript(code)
  const id = overlay.workspaces.getState().data.selectedId
  // Opaque clipboard items stay in memory only, are never logged, and are restored.
  const previousClipboard = await snapshotClipboard()
  try {
    clipboard.clear()
    assert.equal((await snapshotClipboard()).length, 0, 'Empty clipboard entries have no formats and must not be constructed')
    await execute(`window.contextOverlay.updateWorkspace('${id}', { instructions: 'Synthetic context instructions', notes: 'Synthetic context notes' })`)
    await execute("document.querySelector('button[aria-controls=\"workspace-editor\"]').click()")
    await until(async () => await execute("Boolean(document.querySelector('.context-panel'))") === true, 'context controls visible')
    await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Preview context').click()")
    await until(async () => await execute("document.querySelector('#combined-context')?.value.includes('Synthetic context notes')") === true, 'combined context preview')
    const preview = await execute("document.querySelector('#combined-context').value") as string
    assert.match(preview, /Synthetic PDF text/)
    assert.match(preview, /Synthetic dropped markdown/)
    assert.match(preview, /MANUAL ATTACHMENTS - NOT INCLUDED/)
    assert.match(preview, /local.png/)
    assert.doesNotMatch(preview, /encrypted.pdf/, 'Unselected unreadable file is excluded')
    assert.equal(await clipboard.readText(), '', 'Preview alone leaves an empty clipboard unchanged')
    await until(async () => await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Copy context')?.disabled") === false, 'copy available after review')
    await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Copy context').click()")
    await until(async () => await execute("Boolean(document.querySelector('.context-copied'))") === true, 'honest copied status')
    assert.equal(await clipboard.readText(), preview, 'Native clipboard contains exactly the reviewed text')
    assert.match(await execute("document.querySelector('.context-copied').textContent") as string, /text only.*manual attachment.*Nothing was pasted, attached or sent/)
    overlay.toggle(); overlay.toggle()
    await until(() => overlay.window.isVisible(), 'show/hide preserves preview')
    assert.equal(await execute("document.querySelector('#combined-context').value"), preview)
    await execute(`window.contextOverlay.updateWorkspace('${id}', { notes: 'Changed after context review' })`)
    await until(async () => await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Copy context')?.disabled") === true, 'stale preview disables Copy')
    await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Preview context').click()")
    await until(async () => await execute("document.querySelector('#combined-context')?.value.includes('Changed after context review')") === true, 'refresh changed context')
    assert.equal(await clipboard.readText(), preview, 'Preparing a new preview does not change the clipboard')
    assert.equal(await execute("window.contextOverlay.copyContext('invalid-token').then(() => false, () => true)"), true, 'Malformed clipboard IPC rejected')
    assert.equal(remote.id, remoteId)
    assert.equal(remote.getURL(), remoteUrl)
    await execute("document.querySelector('.context-panel').scrollIntoView({ block: 'start' })")
    await new Promise(resolve => setTimeout(resolve, 100))
    await mkdir(join(app.getAppPath(), '.runtime'), { recursive: true })
    await writeFile(join(app.getAppPath(), '.runtime', 'context-desktop.png'), (await local.capturePage()).toPNG())
    await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Close context preview').click()")
    await execute("document.querySelector('button[aria-controls=\"workspace-editor\"]').click()")
    await checkProviderGeometry(overlay)
  } finally {
    if (previousClipboard.length) await clipboard.write(previousClipboard)
    else clipboard.clear()
  }
  console.log('Native context check passed: full labelled preview, selected file text, manual image notice, exact native clipboard copy, stale-preview guard and no provider navigation/submission.')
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
    assert.equal(popup.isContentProtected(), false)
    await local.executeJavaScript('window.contextOverlay.setCaptureProtection(true)')
    assert.equal(popup.isContentProtected(), true)
    popup.close()
    await until(() => provider.popups.size === 0, 'first synthetic popup closed')
    let protectedBeforeShow = false
    app.once('browser-window-created', (_event, created) => {
      created.once('show', () => { protectedBeforeShow = created.isContentProtected() })
    })
    await remote.executeJavaScript("document.getElementById('popup').click()", true)
    await until(() => provider.popups.size === 1, 'new protected popup')
    const protectedPopup = [...provider.popups][0]
    assert.equal(protectedPopup.isContentProtected(), true, 'new popup inherits saved privacy before showing')
    assert.equal(protectedBeforeShow, true, 'privacy was already applied at first show')
    protectedPopup.close()
    await until(() => provider.popups.size === 0, 'protected popup closed')
    await local.executeJavaScript('window.contextOverlay.setCaptureProtection(false)')
    await remote.executeJavaScript("document.getElementById('popup').click()", true)
    await until(() => provider.popups.size === 1, 'replacement isolation-test popup')
    const isolationPopup = [...provider.popups][0]
    await until(() => app.getAppMetrics().some(metric => metric.pid === isolationPopup.webContents.getOSProcessId() && metric.sandboxed === true), 'popup OS sandbox')
    assert.equal(await isolationPopup.webContents.executeJavaScript('typeof require'), 'undefined')
    assert.equal(await isolationPopup.webContents.executeJavaScript('typeof window.contextOverlay'), 'undefined')
    isolationPopup.close()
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
  await until(async () => await execute("document.querySelector('h1')?.textContent?.endsWith('Settings')") === true, 'local app rendered')
  assert.equal(await execute('typeof require'), 'undefined')
  assert.equal(await execute('typeof process'), 'undefined')
  assert.equal(await execute('window.contextOverlay.appName'), 'Context Overlay V2')
  assert.ok(overlay.tray && !overlay.tray.isDestroyed(), 'Native tray created')
  const expectedPath = join(app.getPath('userData'), 'smoke-expected.json')
  const area = screen.getPrimaryDisplay().workArea
  assert.equal(window.isAlwaysOnTop(), false, 'Always on top starts off, including with an old saved pin')
  if (overlay.getState().startInTray) {
    assert.equal(window.isVisible(), false, 'startup stays hidden, including when saved maximized')
    assert.equal(window.isFocused(), false, 'startup does not take focus')
    clickTray(overlay, 'toggle')
  }
  await until(() => window.isVisible(), 'native window visible')
  if (phase === 'highlights') {
    const { checkHighlights } = await import('./highlight-smoke.ts')
    await checkHighlights(overlay)
    return false
  }
  if (phase === 'windows-reading') {
    const { checkWindowsReading } = await import('./windows-assist-smoke.ts')
    await checkWindowsReading(overlay)
    return false
  }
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
      composerStructure: await remote.executeJavaScript(`Array.from(document.querySelectorAll('textarea,[contenteditable],#prompt-textarea,[role="textbox"]')).map(node => ({tag:node.tagName,id:node.id,editable:node.isContentEditable,role:node.getAttribute('role'),label:node.getAttribute('aria-label'),placeholder:node.getAttribute('placeholder') || node.getAttribute('data-placeholder'),visible:Array.from(node.getClientRects()).some(rect => rect.width > 0 && rect.height > 0),inForm:!!node.closest('form')}))`).catch(() => null),
      accountSignInVerified: false
    }
    await writeFile(join(output, 'chatgpt-probe.json'), JSON.stringify(evidence, null, 2))
    console.log('Live ChatGPT probe (fresh anonymous test session):', JSON.stringify(evidence))
    try { await writeFile(join(output, 'chatgpt-probe.png'), (await remote.capturePage()).toPNG()) }
    catch { console.log('Anonymous page image unavailable; sanitized structural metadata was recorded.') }
    return false
  }
  await checkProvider(overlay, phase)
  assert.equal(overlay.window.isContentProtected(), phase === 'restore', 'capture privacy restored at startup; old settings default off')
  if (phase === 'capture') {
    const { captureProbe } = await import('./capture-probe.ts')
    await captureProbe(overlay)
    return false
  }
  assert.equal(overlay.getState().settingsOpen, false)
  assert.equal(await execute("document.querySelector('footer') === null && document.querySelector('header') === null"), true)
  const initialProvider = overlay.provider.view.webContents.id
  const [clientWidth, clientHeight] = window.getContentSize()
  assert.deepEqual(overlay.provider.view.getBounds(), { x: 0, y: 0, width: clientWidth, height: clientHeight })
  assert.equal(await overlay.cog.view.webContents.executeJavaScript('typeof window.contextOverlay'), 'undefined')
  assert.equal(await execute('typeof window.settingsCog'), 'undefined')
  await overlay.cog.view.webContents.executeJavaScript("document.querySelector('button').click()")
  await until(() => overlay.getState().settingsOpen, 'cog opens settings')
  await checkProviderGeometry(overlay)
  if (phase === 'imports') {
    const beforeCompact = window.getBounds()
    window.setSize(480, 400)
    await checkProviderGeometry(overlay)
    await execute('window.contextOverlay.setSettingsOpen(false)')
    await checkProviderGeometry(overlay)
    assert.equal(overlay.provider.view.webContents.id, initialProvider, 'Closing settings preserves the chat view')
    await execute('window.contextOverlay.setSettingsOpen(true)')
    await checkProviderGeometry(overlay)
    assert.equal(await execute("window.contextOverlay.setSettingsOpen('yes').then(() => false, () => true)"), true)
    window.setBounds(beforeCompact)
    await checkProviderGeometry(overlay)
    console.log('Compact settings check passed: full chat, isolated cog, narrow menu and preserved browser.')
  }

  if (phase === 'imports') {
    await checkImports(overlay)
    return false
  }

  if (phase === 'context') {
    await checkContext(overlay)
    return false
  }

  if (phase === 'workspaces') {
    await checkWorkspaces(overlay)
    return false
  }

  if (phase === 'write') {
    await until(async () => await execute("document.querySelector('button[aria-label=\"Always on top\"]')?.disabled") === false, 'initial toolbar enabled')
    assert.equal(await execute("window.contextOverlay.setStartInTray('false').then(() => false, () => true)"), true)
    await execute("document.querySelector('#start-in-tray').click()")
    await until(() => !overlay.getState().startInTray, 'startup UI disables tray startup')
    await until(async () => !(await execute("document.querySelector('#start-in-tray').disabled")), 'startup preference saved')
    assert.equal(JSON.parse(await readFile(join(app.getPath('userData'), 'window.json'), 'utf8')).startInTray, false)
    await execute("document.querySelector('#start-in-tray').click()")
    await until(() => overlay.getState().startInTray, 'startup UI enables tray startup')
    await until(async () => !(await execute("document.querySelector('#start-in-tray').disabled")), 'startup preference saved again')
    await checkOpacity(overlay)
    await checkShortcut(overlay)
    await checkCapturePrivacy(overlay)
    const savedWorkspace = overlay.workspaces.getState().data
    const importedOwner = savedWorkspace.workspaces.find(item => item.attachments.some(file => file.name === 'local.pdf'))
    const importedPdf = importedOwner?.attachments.find(file => file.name === 'local.pdf')
    assert.ok(importedOwner && importedPdf, 'Imported metadata survived process restarts')
    assert.match((await overlay.imports.preview(importedOwner.id, importedPdf.id)).text, /Synthetic PDF text/, 'Extracted PDF text survived process restarts')
    const project = savedWorkspace.workspaces.find(item => item.id === savedWorkspace.selectedId)
    assert.equal(project?.name, 'Renamed synthetic project')
    assert.equal(project?.instructions, 'Synthetic reusable instructions')
    assert.equal(project?.notes, 'Saved on graceful quit')
    assert.equal(project?.autoSendContext, true)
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

    // A native window-state change must not rewrite the user's saved choice.
    window.setAlwaysOnTop(false)
    assert.equal(overlay.getState().alwaysOnTop, true)
    assert.equal(overlay.getState().alwaysOnTopActive, false)
    assert.ok(overlay.getState().alwaysOnTopError)
    await overlay.persist()
    assert.equal(JSON.parse(await readFile(join(app.getPath('userData'), 'window.json'), 'utf8')).alwaysOnTop, true)
    assert.equal(overlay.trayMenu?.getMenuItemById('always-on-top')?.checked, true)
    assert.equal(window.isAlwaysOnTop(), false, 'saved preference does not override the native reset')
    await overlay.setAlwaysOnTop(true) // Explicit request restores the synthetic test window.

    const originalContents = window.webContents.id
    const originalProvider = overlay.provider.view.webContents.id
    await overlay.provider.view.webContents.executeJavaScript("window.__remoteSmokeMarker = 'page-preserved'")
    await execute("window.__smokeMarker = 'conversation-preserved'; window.contextOverlay.hideWindow()")
    await until(() => !window.isVisible(), 'native window hides')
    await until(() => overlay.trayMenu?.getMenuItemById('toggle')?.label === 'Show overlay', 'tray reflects hidden window')
    assert.equal(overlay.trayMenu?.getMenuItemById('toggle')?.label, 'Show overlay')
    clickTray(overlay, 'toggle')
    await until(() => window.isVisible(), 'native window shows')
    assert.ok(Math.abs(window.getOpacity() - 0.5) < 0.005, 'Opacity survives hide and show')
    assert.equal(window.webContents.id, originalContents)
    assert.equal(await execute('window.__smokeMarker'), 'conversation-preserved')
    assert.equal(overlay.provider.view.webContents.id, originalProvider)
    assert.equal(await overlay.provider.view.webContents.executeJavaScript('window.__remoteSmokeMarker'), 'page-preserved')

    await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Close window').click()")
    assert.equal(window.isDestroyed(), false, 'Close preserves native window')
    await until(() => !window.isVisible(), 'native window hides')
    await until(() => overlay.trayMenu?.getMenuItemById('toggle')?.label === 'Show overlay', 'tray reflects close-to-tray')
    clickTray(overlay, 'toggle')
    await until(() => window.isVisible(), 'tray restores closed window')
    await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Minimize').click()")
    await until(() => window.isMinimized(), 'settings minimize button')
    overlay.show()
    await until(() => !window.isMinimized() && window.isVisible(), 'native window restores')

    const bounds = fitWindowBounds({ x: area.x + 40, y: area.y + 30, width: 740, height: 560 }, [area])
    window.setBounds(bounds)
    // Windows rounds frameless sizes to physical pixels at fractional display scaling.
    await until(() => Object.entries(bounds).every(([key, value]) => Math.abs(window.getNormalBounds()[key as keyof typeof bounds] - value) <= 1), 'requested normal bounds within one display pixel')
    await execute("Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Maximize').click()")
    await until(() => window.isMaximized(), 'settings maximize button')
    await checkProviderGeometry(overlay)
    await overlay.persist()
    assert.equal(overlay.getState().storageError, null)
    await overlay.setHighlightAssist(true)
    await writeFile(expectedPath, JSON.stringify(window.getNormalBounds()), 'utf8')
    console.log('Desktop write check passed: native pin, validated IPC, tray hide/show, close-to-tray, minimize/restore, maximize and saved bounds.')
  } else if (phase === 'restore') {
    const expected = JSON.parse(await readFile(expectedPath, 'utf8'))
    assert.equal(overlay.highlights.state().enabled, true, 'highlight mode restored at startup')
    await overlay.setHighlightAssist(false)
    await until(() => window.isMaximized(), 'native window maximizes')
    assert.ok(Object.entries(window.getNormalBounds()).every(([key, value]) => Math.abs(value - expected[key]) <= 1), 'Bounds survive a new process within display rounding')
    assert.equal(window.isAlwaysOnTop(), false, 'Always on top stays off in a new process')
    assert.ok(Math.abs(window.getOpacity() - 0.5) < 0.005, 'Opacity survives a new process')
    await until(async () => await execute("document.querySelector('output').textContent") === '50%', 'restarted opacity display')
    assert.equal(overlay.getState().storageError, null)
    assert.equal(overlay.getState().shortcut, 'Ctrl+Alt+Shift+F12')
    assert.equal(globalShortcut.isRegistered('Ctrl+Alt+Shift+F12'), true)
    app.once('will-quit', () => assert.equal(globalShortcut.isRegistered('Ctrl+Alt+Shift+F12'), false, 'Quit unregisters the shortcut'))
    console.log('Desktop restart check passed: hidden startup, deferred maximization, normal bounds and pin off; requesting tray Quit.')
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
    assert.equal(overlay.workspaces.getState().readOnly, true)
    assert.ok(overlay.workspaces.getState().error)
    console.log('Desktop corrupt-settings check passed: safe defaults and warning.')
  } else {
    throw new Error('Unknown smoke phase')
  }
  return false
}
