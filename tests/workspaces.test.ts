import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, readdir, unlink, mkdir, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { MAX_WORKSPACE_BYTES, newWorkspace, parseWorkspaceDocument, parseWorkspaceEdit } from '../src/main/workspace-policy.ts'
import { WorkspaceStore } from '../src/main/workspace-store.ts'

const directory = () => mkdtemp(join(tmpdir(), 'context-overlay-workspaces-'))

test('workspace schema accepts ChatGPT-only data and bounded file references without filesystem paths', () => {
  const item = newWorkspace('  Research  ')
  item.attachments.push({ id: randomUUID(), name: 'sample.pdf', mediaType: 'application/pdf', size: 200, selected: true })
  const data = { version: 1, selectedId: item.id, workspaces: [item] }
  const parsed = parseWorkspaceDocument(data)
  assert.equal(parsed.workspaces[0].name, 'Research')
  assert.equal(parsed.workspaces[0].autoSendContext, false)
  for (const change of [{ provider: 'claude' }, { id: '../../file' }, { instructions: 'x'.repeat(50_001) },
    { notes: 'x'.repeat(100_001) }, { autoSendContext: 'true' },
    { attachments: [{ ...item.attachments[0], name: '../file.pdf' }] },
    { attachments: [item.attachments[0], item.attachments[0]] }]) {
    assert.throws(() => parseWorkspaceDocument({ ...data, workspaces: [{ ...item, ...change }] }))
  }
  assert.throws(() => parseWorkspaceDocument({ ...data, selectedId: randomUUID() }))
  assert.throws(() => parseWorkspaceDocument({ ...data, workspaces: [item, item] }))
  assert.throws(() => parseWorkspaceDocument({ ...data, version: 2 }))
  assert.throws(() => parseWorkspaceEdit({ attachments: [] }))
  assert.throws(() => parseWorkspaceEdit({ instructions: 12 }))
  assert.throws(() => parseWorkspaceEdit({ name: '  ' }))
})

test('fresh workspaces, edits and selection persist across a new store instance', async () => {
  const location = await directory()
  const store = new WorkspaceStore(location)
  await store.load()
  const original = store.getState().data.selectedId
  assert.equal(store.getState().data.workspaces[0].name, 'Personal')
  assert.equal(store.getState().data.workspaces[0].autoSendContext, false)
  const created = store.create('Client project').data.selectedId
  store.update(created, { name: 'Renamed project', instructions: 'Synthetic instructions', notes: 'Synthetic notes', autoLoadContext: true, autoSendContext: true })
  store.select(original)
  await store.flush()
  const restored = new WorkspaceStore(location)
  await restored.load()
  assert.deepEqual(restored.getState().data, store.getState().data)
  assert.equal(restored.getState().data.selectedId, original)
  assert.equal(restored.getState().data.workspaces.find(item => item.id === created)?.notes, 'Synthetic notes')
  assert.deepEqual(await readdir(location), ['workspaces.json'])
  const detached = store.getState()
  detached.data.workspaces[0].notes = 'outside mutation'
  assert.equal(store.getState().data.workspaces[0].notes, '')
})

test('deletion requires the current confirmation name, retains other data, and refuses the last workspace', async () => {
  const store = new WorkspaceStore(await directory())
  await store.load()
  const original = store.getState().data.selectedId
  assert.throws(() => store.remove(original, 'Personal'))
  store.update(original, { notes: 'Retain this workspace' })
  const created = store.create('Delete me').data.selectedId
  assert.throws(() => store.remove(created, false))
  store.update(created, { name: 'Renamed before confirmation' })
  assert.throws(() => store.remove(created, 'Delete me'))
  store.remove(created, 'Renamed before confirmation')
  assert.equal(store.getState().data.selectedId, original)
  assert.equal(store.getState().data.workspaces[0].notes, 'Retain this workspace')
  assert.throws(() => store.update(created, { notes: 'Stale edit' }))
  await store.flush()
})

test('invalid edits, duplicate names and collection limits leave stored data intact', async () => {
  const store = new WorkspaceStore(await directory())
  await store.load()
  const initial = store.getState().data
  assert.throws(() => store.create(' personal '))
  assert.throws(() => store.update(initial.selectedId, { provider: 'gemini' }))
  assert.throws(() => store.select('../../other'))
  assert.deepEqual(store.getState().data, initial)
  for (let i = 1; i < 50; i++) store.create(`Workspace ${i}`)
  assert.throws(() => store.create('Too many'))
  await store.flush()
})

test('corrupt, malformed and oversized personal data are preserved in read-only recovery', async () => {
  for (const contents of ['{broken', '{"version":2}', 'x'.repeat(MAX_WORKSPACE_BYTES + 1)]) {
    const location = await directory()
    const path = join(location, 'workspaces.json')
    await writeFile(path, contents)
    const store = new WorkspaceStore(location)
    await store.load()
    assert.equal(store.getState().readOnly, true)
    assert.ok(store.getState().error)
    assert.throws(() => store.create('Accidental overwrite'))
    await store.flush()
    assert.equal(await readFile(path, 'utf8'), contents)
  }
})

test('serialized writes retain the newest edits and failed writes keep recoverable in-memory changes', async () => {
  const location = await directory()
  const store = new WorkspaceStore(location)
  await store.load()
  const id = store.getState().data.selectedId
  store.update(id, { notes: 'First' })
  const firstWrite = store.flush()
  store.update(id, { notes: 'Latest', instructions: 'Independent field' })
  await Promise.all([firstWrite, store.flush()])
  assert.equal(JSON.parse(await readFile(store.path, 'utf8')).workspaces[0].notes, 'Latest')
  await unlink(store.path)
  await mkdir(store.path) // An empty directory prevents replacing the settings file.
  store.update(id, { notes: 'Recover after storage failure' })
  await store.flush()
  assert.equal(store.getState().saving, true)
  assert.ok(store.getState().error)
  assert.equal(store.getState().data.workspaces[0].notes, 'Recover after storage failure')
  await rmdir(store.path)
  await store.flush()
  assert.equal(store.getState().saving, false)
  assert.equal(store.getState().error, null)
  assert.equal(JSON.parse(await readFile(store.path, 'utf8')).workspaces[0].notes, 'Recover after storage failure')
  assert.deepEqual(await readdir(location), ['workspaces.json'])
})
