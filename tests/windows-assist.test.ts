import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allowedApp, allowAppAndEnable, DEFAULT_WINDOWS_ASSIST, windowsAssistPreferences } from '../src/shared/windows-assist.ts'
import { parseWindowState } from '../src/main/window-state.ts'
import { WindowsAssist } from '../src/main/windows-assist.ts'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('Windows reading defaults off for existing installs and validates exact app permissions', () => {
  const state = parseWindowState({ version: 1, alwaysOnTop: false, maximized: false })
  assert.deepEqual(state.windowsAssist, DEFAULT_WINDOWS_ASSIST)
  const value = { enabled: true, ocr: true, apps: [{ name: 'Notepad.exe', path: 'C:\\Windows\\notepad.exe' }] }
  const parsed = windowsAssistPreferences(value)
  assert.equal(allowedApp('c:\\WINDOWS\\NOTEPAD.EXE', parsed), true)
  assert.equal(allowedApp('C:\\Other\\notepad.exe', parsed), false)
  assert.equal(allowedApp(value.apps[0].path, { ...parsed, enabled: false }), false)
  for (const input of [null, { ...value, enabled: 'true' }, { ...value, captureAll: true }, { ...value, apps: [...value.apps, ...value.apps] },
    { ...value, apps: [{ name: 'App', path: '\\\\server\\app.exe' }] }, { ...value, apps: [{ name: 'App', path: 'C:\\folder\\..\\app.exe' }] },
    { ...value, apps: [{ name: 'App', path: 'C:\\app.exe\n' }] }]) assert.throws(() => windowsAssistPreferences(input))
  parsed.apps[0].name = 'Changed'
  assert.equal(value.apps[0].name, 'Notepad.exe', 'saved permission objects are not shared')
})

test('paused Windows reading allows stale app permissions to be removed and cannot start OCR', async () => {
  let registrations = 0, questions = 0
  const manager = new WindowsAssist('missing-helper', undefined, { register: () => { registrations++; return true }, unregister: () => {} },
    async () => { questions++ }, () => {})
  await manager.configure({ enabled: false, ocr: true, apps: [{ name: 'Uninstalled app', path: 'C:\\missing-example\\app.exe' }] })
  await manager.readScreen()
  await manager.configure({ enabled: false, ocr: false, apps: [] })
  assert.equal(manager.state().running, false)
  assert.equal(manager.saved().apps.length, 0)
  assert.equal(registrations, 0)
  assert.equal(questions, 0)
  manager.stop()
})

test('allowing a closed app arms both modes, keeps existing permissions and deduplicates executable paths', () => {
  const app = { name: 'Example.exe', path: 'C:\\Installed\\Example.exe' }
  const previous = { enabled: false, ocr: false, apps: [{ name: 'Other.exe', path: 'C:\\Installed\\Other.exe' }] }
  const armed = allowAppAndEnable(previous, app)
  assert.equal(armed.enabled, true)
  assert.equal(armed.ocr, true)
  assert.equal(armed.apps.length, 2)
  assert.equal(allowedApp(app.path, armed), true)
  assert.equal(allowAppAndEnable(armed, { ...app, path: app.path.toUpperCase() }).apps.length, 2)
  assert.deepEqual(previous, { enabled: false, ocr: false, apps: [{ name: 'Other.exe', path: 'C:\\Installed\\Other.exe' }] })
})

test('turning Windows reading off during app validation prevents late helper and shortcut startup', async () => {
  if (process.platform !== 'win32') return
  const directory = await mkdtemp(join(tmpdir(), 'context-overlay-policy-'))
  const path = join(directory, 'synthetic.exe')
  await writeFile(path, '')
  let registrations = 0
  const manager = new WindowsAssist('missing-helper', undefined, { register: () => { registrations++; return true }, unregister: () => {} }, async () => {}, () => {})
  const pending = manager.configure({ enabled: true, ocr: true, apps: [{ name: 'Synthetic app', path }] })
  await manager.configure({ enabled: false, ocr: false, apps: [] })
  await pending
  assert.equal(manager.state().enabled, false)
  assert.equal(manager.state().running, false)
  assert.equal(registrations, 0)
  manager.stop()
})

test('missing allowed apps preserve enabled reading and OCR preferences while making runtime failure visible', async () => {
  const saved = { enabled: true, ocr: true, apps: [{ name: 'Missing app', path: 'C:\\missing-example\\absent.exe' }] }
  const manager = new WindowsAssist('missing-helper', saved, { register: () => true, unregister: () => {} }, async () => {}, () => {})
  await assert.rejects(manager.configure(saved))
  assert.deepEqual(manager.saved(), saved)
  assert.equal(manager.state().running, false)
  assert.ok(manager.state().error)
  await manager.configure({ ...saved, enabled: false, ocr: false })
  assert.equal(manager.state().enabled, false)
  assert.equal(manager.state().ocr, false)
  manager.stop()
})

test('reader process startup failure does not erase enabled settings or silently turn off OCR', async () => {
  if (process.platform !== 'win32') return
  const directory = await mkdtemp(join(tmpdir(), 'context-overlay-failure-'))
  const path = join(directory, 'synthetic.exe')
  await writeFile(path, '')
  let registrations = 0, releases = 0
  const saved = { enabled: true, ocr: true, apps: [{ name: 'Synthetic app', path }] }
  const manager = new WindowsAssist(join(directory, 'no-helper'), undefined,
    { register: () => { registrations++; return true }, unregister: () => { releases++ } }, async () => {}, () => {})
  try {
    await manager.configure(saved)
    const deadline = Date.now() + 8000
    while (!manager.state().error && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50))
    assert.ok(manager.state().error, 'missing helper reports a runtime error')
    assert.deepEqual(manager.saved(), saved, 'both requested preferences survive the failure')
    assert.equal(manager.state().enabled, true)
    assert.equal(manager.state().ocr, true)
    assert.equal(manager.state().running, false)
    assert.equal(manager.state().ocrShortcut, null, 'requested OCR is distinct from a currently registered shortcut')
    assert.equal(registrations, 1)
    assert.equal(releases, 1)
  } finally { manager.stop() }
})
