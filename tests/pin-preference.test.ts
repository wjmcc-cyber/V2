import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PinPreference } from '../src/main/pin-preference.ts'

test('a native pin reset preserves the saved choice and reports actual availability without overriding the reset', () => {
  let active = true, calls = 0
  const window = { isAlwaysOnTop: () => active, isDestroyed: () => false,
    setAlwaysOnTop: (value: boolean) => { calls++; active = value } }
  const pin = new PinPreference(window, true)
  active = false // Native state changes independently of the user's saved preference.
  assert.equal(pin.requested, true)
  assert.equal(pin.state().active, false)
  assert.ok(pin.state().error)
  assert.equal(calls, 0, 'observing a reset never reapplies the native flag')
  pin.set(false)
  assert.equal(pin.requested, false)
  assert.equal(pin.state().error, null)
  pin.set(true)
  assert.equal(pin.requested, true)
  assert.equal(pin.state().active, true)
})

test('a failed native pin operation keeps the explicit preference while invalid requests cannot change it', () => {
  const pin = new PinPreference({ isAlwaysOnTop: () => false, isDestroyed: () => false,
    setAlwaysOnTop: () => { throw new Error('Synthetic system refusal') } }, false)
  pin.set(true)
  assert.equal(pin.requested, true)
  assert.ok(pin.state().error)
  assert.throws(() => pin.set('false'))
  assert.equal(pin.requested, true)
})
