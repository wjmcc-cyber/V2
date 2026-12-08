import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CapturePrivacy } from '../src/main/capture-privacy.ts'

class WindowStub {
  enabled = false
  failure: 'throw' | 'ignore' | null = null
  destroyed = false
  closed = (): void => {}
  setContentProtection(enabled: boolean): void {
    if (this.failure === 'throw') throw new Error('Synthetic OS failure')
    if (this.failure !== 'ignore') this.enabled = enabled
  }
  isContentProtected(): boolean { return this.enabled }
  isDestroyed(): boolean { return this.destroyed }
  once(_event: 'closed', listener: () => void): void { this.closed = listener }
}

test('privacy applies saved preferences to newly tracked windows and changes existing windows together', () => {
  const privacy = new CapturePrivacy(true)
  const main = new WindowStub()
  privacy.track(main)
  const popup = new WindowStub()
  privacy.track(popup)
  assert.equal(main.enabled, true)
  assert.equal(popup.enabled, true)
  assert.deepEqual(privacy.state(main), { requested: true, enabled: true, error: null })
  privacy.set(false)
  assert.equal(main.enabled, false)
  assert.equal(popup.enabled, false)
  assert.throws(() => privacy.set('true'))
  assert.equal(privacy.requested, false)
})

test('privacy reports OS throws and silent mismatches honestly, supports retry, and forgets closed windows', () => {
  const privacy = new CapturePrivacy(false)
  const main = new WindowStub()
  const popup = new WindowStub()
  privacy.track(main)
  privacy.track(popup)
  main.failure = 'ignore'
  popup.failure = 'throw'
  privacy.set(true)
  assert.equal(privacy.state(main).enabled, false)
  assert.ok(privacy.state(main).error)
  main.failure = null
  privacy.set(true)
  assert.equal(privacy.state(main).enabled, true)
  assert.ok(privacy.state(main).error)
  popup.closed()
  assert.equal(privacy.state(main).error, null)
  privacy.set(false)
  assert.deepEqual(privacy.state(main), { requested: false, enabled: false, error: null })
})
