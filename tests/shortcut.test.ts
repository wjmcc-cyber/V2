import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OverlayShortcut, parseShortcut } from '../src/main/shortcut.ts'

function registry() {
  const callbacks = new Map<string, () => void>()
  const blocked = new Set<string>()
  return {
    callbacks, blocked,
    register(key: string, callback: () => void) {
      if (blocked.has(key)) return false
      callbacks.set(key, callback)
      return true
    },
    unregister(key: string) { callbacks.delete(key) },
    isRegistered(key: string) { return callbacks.has(key) }
  }
}

test('shortcut validation normalizes supported keys and rejects ambiguous or unsafe input', () => {
  assert.equal(parseShortcut(' shift + control + space '), 'Ctrl+Shift+Space')
  assert.equal(parseShortcut('ctrl+l'), 'Ctrl+L')
  assert.equal(parseShortcut('Alt+F24'), 'Alt+F24')
  for (const value of [null, 1, {}, '', 'L', 'Shift+L', 'Ctrl+Ctrl+L', 'Win+L', 'Ctrl+F25', 'Ctrl++', 'Ctrl+Enter', 'x'.repeat(65)]) {
    assert.throws(() => parseShortcut(value))
  }
})

test('replacement conflict retains the working binding and preference, and can be retried', () => {
  const native = registry()
  let toggles = 0
  const shortcut = new OverlayShortcut(native, 'Ctrl+L', () => toggles++)
  native.blocked.add('Ctrl+Shift+Space')
  assert.equal(shortcut.configure('Ctrl+Shift+Space'), false)
  assert.equal(shortcut.active, 'Ctrl+L')
  assert.equal(shortcut.preferred, 'Ctrl+L')
  assert.match(shortcut.error!, /still works/)
  native.callbacks.get('Ctrl+L')!()
  assert.equal(toggles, 1)
  native.blocked.clear()
  assert.equal(shortcut.configure('Ctrl+Shift+Space'), true)
  assert.equal(native.callbacks.has('Ctrl+L'), false)
  assert.equal(shortcut.error, null)
  native.callbacks.get('Ctrl+Shift+Space')!()
  assert.equal(toggles, 2)
  shortcut.dispose()
  assert.equal(native.callbacks.size, 0)
})

test('startup conflict stays recoverable without unregistering another owner', () => {
  const native = registry()
  native.register('Ctrl+L', () => {})
  const shortcut = new OverlayShortcut(native, 'Ctrl+L', () => {})
  assert.equal(shortcut.active, null)
  assert.match(shortcut.error!, /unavailable/)
  assert.equal(shortcut.configure('Alt+Space'), true)
  shortcut.dispose()
  assert.equal(native.callbacks.has('Ctrl+L'), true)
})

test('invalid updates and native registration exceptions preserve the old binding', () => {
  const native = registry()
  const shortcut = new OverlayShortcut(native, 'Ctrl+L', () => {})
  assert.throws(() => shortcut.configure('L'))
  native.register = () => { throw new Error('native failure') }
  assert.equal(shortcut.configure('Ctrl+Shift+Space'), false)
  assert.equal(shortcut.active, 'Ctrl+L')
  assert.equal(native.callbacks.has('Ctrl+L'), true)
})
