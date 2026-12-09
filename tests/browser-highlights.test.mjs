import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { randomUUID } from 'node:crypto'
import { URL } from 'node:url'
import { extensionId, nativeFrame } from '../browser-host/native-host.mjs'

test('Chrome helper identity is pinned, asks for site access only when enabled, and has no browsing/clipboard permissions', async () => {
  const manifest = JSON.parse(await readFile(new URL('../browser-extension/manifest.json', import.meta.url), 'utf8'))
  assert.equal(extensionId(manifest.key), 'najinalcmppkfacjakcbfcaimooolhgo')
  assert.equal(manifest.manifest_version, 3)
  assert.equal(manifest.content_scripts, undefined)
  assert.equal(manifest.host_permissions, undefined)
  assert.equal(manifest.incognito, 'not_allowed')
  assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'nativeMessaging', 'scripting', 'storage'].sort())
  const frame = nativeFrame({ type: 'ping' })
  assert.equal(frame.readUInt32LE(), frame.length - 4)
  assert.equal(JSON.parse(frame.subarray(4).toString()).type, 'ping')
})

test('selection observer sends completed trusted page selections only, debounces, avoids drafts and stops when paused', async () => {
  const code = await readFile(new URL('../browser-extension/content.js', import.meta.url), 'utf8')
  const listeners = {}, messages = [], timers = new Map()
  let listener, focused = true, selected = '', editable = false, editableInside = false, nextTimer = 0
  const element = { nodeType: 1, closest: () => editable ? {} : null }
  const window = { getSelection: () => ({ toString: () => selected, isCollapsed: !selected, anchorNode: element, focusNode: element,
    rangeCount: 1, getRangeAt: () => ({ cloneContents: () => ({ querySelector: () => editableInside ? {} : null }) }) }), addEventListener: () => {} }
  const document = { addEventListener: (name, callback) => { listeners[name] = callback }, hasFocus: () => focused }
  const chrome = { runtime: { onMessage: { addListener: callback => { listener = callback } }, sendMessage: async message => { messages.push(message); return { ok: true } } } }
  runInNewContext(code, { window, document, chrome, crypto: { randomUUID },
    setTimeout: callback => { timers.set(++nextTimer, callback); return nextTimer }, clearTimeout: id => timers.delete(id) })
  await Promise.resolve()
  const fire = (trusted = true) => listeners.pointerup({ isTrusted: trusted, target: element })
  const flush = () => { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach(callback => callback()) }
  selected = 'What is a contribution margin?'
  fire(false); flush()
  assert.equal(messages.filter(message => message.type === 'selection').length, 0)
  fire(); fire(); flush()
  let selections = messages.filter(message => message.type === 'selection')
  assert.equal(selections.length, 1)
  assert.deepEqual(Object.keys(selections[0].request).sort(), ['id', 'text'])
  fire(); flush()
  assert.equal(messages.filter(message => message.type === 'selection').length, 1)
  selected = ''; listeners.selectionchange()
  selected = 'A different question'; editable = true; fire(); flush()
  editable = false; editableInside = true; fire(); flush(); editableInside = false
  editable = false; focused = false; fire(); flush()
  focused = true; listener({ type: 'site-mode', enabled: false }); fire(); flush()
  assert.equal(messages.filter(message => message.type === 'selection').length, 1)
  listener({ type: 'site-mode', enabled: true }); selected = 'x'.repeat(8_001); fire(); flush()
  assert.equal(messages.filter(message => message.type === 'selection').length, 1)
})

test('browser worker forwards only authorized active-site selection messages and sends no page metadata', async () => {
  const code = await readFile(new URL('../browser-extension/background.js', import.meta.url), 'utf8')
  const forwarded = []
  let receive, focused = true, permitted = true, allowedSites = ['https://example.com/*']
  const listener = { addListener: () => {} }
  const chrome = {
    runtime: { id: 'test-extension', onInstalled: listener, onStartup: listener,
      getURL: path => `chrome-extension://test-extension/${path}`,
      onMessage: { addListener: callback => { receive = callback } },
      sendNativeMessage: async (host, message) => { forwarded.push({ host, message }); return { ok: true, message: 'Sent.' } } },
    windows: { get: async () => ({ focused }) },
    permissions: { contains: async () => permitted, onRemoved: listener },
    scripting: { unregisterContentScripts: async () => {}, registerContentScripts: async () => {} },
    storage: { local: { get: async () => ({ sites: allowedSites }) }, session: { set: async () => {} } },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} }
  }
  runInNewContext(code, { chrome, URL })
  const send = (message, sender) => new Promise(resolve => receive(message, sender, resolve))
  const sender = { id: 'test-extension', tab: { active: true, windowId: 1 }, frameId: 0, url: 'https://example.com/private?not-forwarded=1' }
  const message = { type: 'selection', request: { id: 'request-1234', text: 'A public test question' } }
  assert.equal((await send(message, sender)).ok, true)
  assert.equal(forwarded.length, 1)
  assert.deepEqual(Object.keys(forwarded[0].message).sort(), ['request', 'type'])
  focused = false; assert.equal((await send(message, sender)).ok, false)
  focused = true; permitted = false; assert.equal((await send(message, sender)).ok, false)
  permitted = true; allowedSites = []; assert.equal((await send(message, sender)).ok, false)
  assert.equal((await send({ type: 'site', enabled: true, origin: 'https://other.example/*' }, sender)).ok, false)
  assert.equal((await send(message, { ...sender, id: 'another-extension' })).ok, false)
  assert.equal(forwarded.length, 1)
})
