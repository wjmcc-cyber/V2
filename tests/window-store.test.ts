import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WindowStore } from '../src/main/window-store.ts'
import { DEFAULT_STATE } from '../src/main/window-state.ts'

test('missing settings use defaults; concurrent saves commit complete snapshots in order', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'context-overlay-store-'))
  const store = new WindowStore(directory)
  assert.deepEqual(await store.load(), { state: DEFAULT_STATE, error: null })
  const last = { ...DEFAULT_STATE, highlightAssist: true, captureProtection: true, shortcut: 'Ctrl+Shift+Space', opacity: 0.57, alwaysOnTop: true, bounds: { x: -800, y: 10, width: 700, height: 550 } }
  await Promise.all([store.save(DEFAULT_STATE), store.save(last)])
  assert.deepEqual(JSON.parse(await readFile(store.path, 'utf8')), last)
  assert.deepEqual((await new WindowStore(directory).load()).state, last)
  assert.deepEqual(await readdir(directory), ['window.json'])
})

test('corrupt and oversized settings report fallback and leave their contents intact on load', async () => {
  const store = new WindowStore(await mkdtemp(join(tmpdir(), 'context-overlay-store-')))
  for (const contents of ['{invalid', 'x'.repeat(32_769)]) {
    await writeFile(store.path, contents)
    const loaded = await store.load()
    assert.deepEqual(loaded.state, DEFAULT_STATE)
    assert.ok(loaded.error)
    assert.equal(await readFile(store.path, 'utf8'), contents)
  }
})

test('a failed write rejects and the serialized queue can recover', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'context-overlay-store-'))
  const blocked = join(directory, 'blocked')
  await writeFile(blocked, 'a file is not a directory')
  const store = new WindowStore(blocked)
  await assert.rejects(store.save(DEFAULT_STATE))
  assert.equal(await readFile(blocked, 'utf8'), 'a file is not a directory')
  await assert.rejects(store.save({ ...DEFAULT_STATE, alwaysOnTop: true }))
  await unlink(blocked)
  await store.save(DEFAULT_STATE)
  assert.deepEqual((await store.load()).state, DEFAULT_STATE)
  await store.flush()
})
