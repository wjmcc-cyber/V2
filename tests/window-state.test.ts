import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_STATE, fitWindowBounds, normalizeOpacity, parseWindowState } from '../src/main/window-state.ts'

const primary = { x: 0, y: 0, width: 1920, height: 1040 }

test('an unplugged monitor restores the complete window onto the primary display', () => {
  const result = fitWindowBounds({ x: 2400, y: -300, width: 920, height: 680 }, [primary])
  assert.deepEqual(result, { x: 1000, y: 0, width: 920, height: 680 })
})

test('a window on a negative-coordinate monitor stays on that monitor', () => {
  const saved = { x: -1200, y: 100, width: 700, height: 600 }
  assert.deepEqual(fitWindowBounds(saved, [primary, { x: -1280, y: 0, width: 1280, height: 1000 }]), saved)
})

test('undersized windows and displays use usable sizes without leaving the work area', () => {
  assert.deepEqual(fitWindowBounds({ x: -50, y: -50, width: 20, height: 20 }, [primary]),
    { x: 0, y: 0, width: 480, height: 400 })
  assert.deepEqual(fitWindowBounds({ x: 0, y: 0, width: 900, height: 700 }, [{ x: 10, y: 10, width: 400, height: 300 }]),
    { x: 10, y: 10, width: 400, height: 300 })
})

test('a spanning window is clamped onto the display with the largest overlap', () => {
  assert.deepEqual(fitWindowBounds({ x: 1700, y: 50, width: 900, height: 600 },
    [primary, { x: 1920, y: 0, width: 1280, height: 1000 }]), { x: 1920, y: 50, width: 900, height: 600 })
})

test('settings reject malformed types, unsafe bounds and unsupported versions', () => {
  for (const value of [null, { version: 2 }, { version: 1, alwaysOnTop: 'true', maximized: false },
    { version: 1, alwaysOnTop: false, maximized: false, bounds: { x: 0, y: 0, width: Infinity, height: 600 } }]) {
    assert.throws(() => parseWindowState(value))
  }
})

test('opacity rejects nonnumeric and nonfinite input, and clamps finite input to a usable range', () => {
  for (const value of ['0.5', null, undefined, true, {}, NaN, Infinity, -Infinity]) {
    assert.throws(() => normalizeOpacity(value))
  }
  assert.equal(normalizeOpacity(-100), 0.2)
  assert.equal(normalizeOpacity(10), 1)
  assert.equal(normalizeOpacity(0.57), 0.57)
})

test('old settings migrate to full opacity while saved opacity remains bounded', () => {
  const old = { version: 1, alwaysOnTop: true, maximized: false }
  assert.deepEqual(parseWindowState(old), { ...DEFAULT_STATE, ...old })
  assert.equal(parseWindowState({ ...DEFAULT_STATE, opacity: 0.43 }).opacity, 0.43)
  assert.equal(parseWindowState({ ...old, opacity: 0 }).opacity, 0.2)
  assert.throws(() => parseWindowState({ ...old, opacity: '20%' }))
})

test('highlight mode defaults off and rejects ambiguous saved preferences', () => {
  assert.equal(DEFAULT_STATE.highlightAssist, false)
  assert.equal(parseWindowState({ ...DEFAULT_STATE, highlightAssist: true }).highlightAssist, true)
  for (const highlightAssist of ['true', 1, null, {}]) assert.throws(() => parseWindowState({ ...DEFAULT_STATE, highlightAssist }))
})

test('start in tray defaults on for old settings and preserves explicit choices', () => {
  assert.equal(DEFAULT_STATE.startInTray, true)
  assert.equal(parseWindowState({ version: 1, alwaysOnTop: false, maximized: true }).startInTray, true)
  for (const startInTray of [false, true]) {
    assert.equal(parseWindowState({ ...DEFAULT_STATE, startInTray }).startInTray, startInTray)
  }
  for (const startInTray of ['false', 0, null, {}]) {
    assert.throws(() => parseWindowState({ ...DEFAULT_STATE, startInTray }))
  }
})

test('capture privacy defaults off for old settings, accepts booleans and rejects ambiguous values', () => {
  assert.equal(DEFAULT_STATE.captureProtection, false)
  assert.equal(parseWindowState({ ...DEFAULT_STATE, captureProtection: true }).captureProtection, true)
  for (const captureProtection of ['true', 1, null, {}]) {
    assert.throws(() => parseWindowState({ ...DEFAULT_STATE, captureProtection }))
  }
})
