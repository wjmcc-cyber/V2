import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitWindowBounds, parseWindowState } from '../src/main/window-state.ts'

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
