import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isTrustedWindowSender, requireBoolean } from '../src/main/ipc-policy.ts'

test('only the exact trusted top-level local UI can access native window controls', () => {
  const local = 'file:///app/out/renderer/index.html'
  assert.equal(isTrustedWindowSender(7, 7, true, local, local), true)
  assert.equal(isTrustedWindowSender(8, 7, true, local, local), false)
  assert.equal(isTrustedWindowSender(7, 7, false, local, local), false)
  assert.equal(isTrustedWindowSender(7, 7, true, 'https://chatgpt.com/', local), false)
  assert.equal(isTrustedWindowSender(7, 7, true, '', ''), false)
})

test('always-on-top values are validated without coercion', () => {
  assert.equal(requireBoolean(false), false)
  assert.equal(requireBoolean(true), true)
  for (const value of ['true', 1, null, undefined, {}]) assert.throws(() => requireBoolean(value))
})
