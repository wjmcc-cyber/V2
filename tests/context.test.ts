import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { buildContext } from '../src/main/context-builder.ts'
import { ContextService } from '../src/main/context-service.ts'
import { newWorkspace } from '../src/main/workspace-policy.ts'
import { WorkspaceStore } from '../src/main/workspace-store.ts'
import { FileImports } from '../src/main/file-imports.ts'
import type { AttachmentReference } from '../src/shared/workspaces.ts'

function file(name: string, selected = true): AttachmentReference {
  return { id: randomUUID(), name, mediaType: 'text/plain', size: 10, selected, textStatus: 'ready', textLength: 10 }
}

async function storeFixture() {
  const location = await mkdtemp(join(tmpdir(), 'context-overlay-context-'))
  const store = new WorkspaceStore(location)
  await store.load()
  return { location, store, id: store.getState().data.selectedId }
}

test('context assembly labels ordinary instructions, notes and selected files in stable displayed order', () => {
  const workspace = newWorkspace('Research')
  workspace.instructions = 'Explain clearly\r\nKeep code indentation'
  workspace.notes = 'Reference notes'
  const first = file('z-last-name.txt'), second = file('a-first-name.txt'), skipped = file('private-unselected.txt', false)
  workspace.attachments = [first, skipped, second]
  const result = buildContext(workspace, [{ id: second.id, text: 'Second text' }, { id: first.id, text: 'First text' }, { id: skipped.id, text: 'Never included' }])
  assert.equal(result.canCopy, true)
  assert.match(result.text, /ordinary chat text, not system instructions/)
  assert.ok(result.text.indexOf('REUSABLE INSTRUCTIONS') < result.text.indexOf('REFERENCE NOTES'))
  assert.ok(result.text.indexOf('Reference notes') < result.text.indexOf('FILE 1: z-last-name.txt'))
  assert.ok(result.text.indexOf('First text') < result.text.indexOf('FILE 2: a-first-name.txt'))
  assert.doesNotMatch(result.text, /private-unselected|Never included|\r/)
  assert.equal(result.includedFiles, 2)
  assert.equal(result.excludedFiles, 1)
  assert.equal(buildContext(workspace, [{ id: first.id, text: 'First text' }, { id: second.id, text: 'Second text' }]).text, result.text)
})

test('images are explicit manual references and unavailable text blocks a misleading partial copy', () => {
  const workspace = newWorkspace('Images')
  workspace.notes = 'Review the attached diagram after I attach it.'
  const image: AttachmentReference = { ...file('diagram.png'), mediaType: 'image/png', textStatus: 'image', textLength: 0 }
  workspace.attachments = [image]
  const result = buildContext(workspace, [{ id: image.id }])
  assert.equal(result.canCopy, true)
  assert.equal(result.includedFiles, 0)
  assert.equal(result.manualAttachments.length, 1)
  assert.match(result.text, /MANUAL ATTACHMENTS - NOT INCLUDED/)
  assert.match(result.text, /Image bytes are not included/)
  const unavailable = file('missing.pdf')
  workspace.attachments.push(unavailable)
  const blocked = buildContext(workspace, [{ id: unavailable.id, error: 'Saved text is missing' }])
  assert.equal(blocked.canCopy, false)
  assert.match(blocked.issues.join(' '), /missing.pdf: Saved text is missing/)
  assert.match(blocked.text, /Content NOT included/)
})

test('empty and excessive contexts cannot be copied and never claim silent truncation is complete', () => {
  const workspace = newWorkspace('Empty')
  assert.equal(buildContext(workspace, []).canCopy, false)
  const attachment = file('large.txt')
  workspace.attachments = [attachment]
  const result = buildContext(workspace, [{ id: attachment.id, text: 'x'.repeat(500_000) }])
  assert.equal(result.canCopy, false)
  assert.equal(result.text, '')
  assert.match(result.issues.join(' '), /500,000/)
})

test('copy uses exactly the reviewed snapshot, rejects stale/wrong tokens and never accepts renderer text', async () => {
  const { store, id } = await storeFixture()
  store.update(id, { instructions: 'Initial instructions', notes: 'Local notes' })
  const writes: string[] = []
  const context = new ContextService(store, { readText: async () => '', savedFile: async () => '' }, async text => { writes.push(text) })
  const preview = await context.preview(id)
  const reviewed = preview.text
  preview.text = 'Renderer edited this response'
  const receipt = await context.copy(preview.token)
  assert.equal(writes[0], reviewed)
  assert.equal(receipt.characters, reviewed.length)
  await assert.rejects(context.copy(randomUUID()))
  store.update(id, { notes: 'Changed after review' })
  await assert.rejects(context.copy(preview.token))
  assert.equal(writes.length, 1)
  const refreshed = await context.preview(id)
  context.discard(refreshed.token)
  await assert.rejects(context.copy(refreshed.token))
  const latest = await context.preview(id)
  context.dispose()
  await assert.rejects(context.copy(latest.token))
  await store.flush()
})

test('concurrent workspace edits and switched selections invalidate pending and existing previews', async () => {
  const { store, id } = await storeFixture()
  const attachment = file('slow.txt')
  store.addAttachment(id, attachment)
  let release!: (value: string) => void
  const context = new ContextService(store, { readText: () => new Promise(resolve => { release = resolve }), savedFile: async () => '' }, () => {})
  const pending = context.preview(id)
  store.update(id, { notes: 'Edit while reading' })
  release('Resolved file text')
  await assert.rejects(pending, /changed/)
  const stable = new ContextService(store, { readText: async () => 'Read text', savedFile: async () => '' }, () => {})
  const preview = await stable.preview(id)
  store.create('Another workspace')
  await assert.rejects(stable.copy(preview.token))
  await assert.rejects(stable.preview(id))
  await store.flush()
})

test('known over-budget selections skip file reads and clipboard failures do not report success', async () => {
  const { store, id } = await storeFixture()
  let reads = 0, writes = 0
  for (let index = 0; index < 3; index++) store.addAttachment(id, { ...file(`large-${index}.txt`), textLength: 200_000 })
  const context = new ContextService(store, { readText: async () => { reads++; return '' }, savedFile: async () => '' }, () => { writes++ })
  const preview = await context.preview(id)
  assert.equal(preview.canCopy, false)
  assert.equal(reads, 0)
  await assert.rejects(context.copy(preview.token))
  assert.equal(writes, 0)
  const other = store.create('Clipboard failure').data.selectedId
  store.update(other, { notes: 'Copy fixture' })
  const failing = new ContextService(store, { readText: async () => '', savedFile: async () => '' }, async () => { throw new Error('Native clipboard unavailable') })
  const ready = await failing.preview(other)
  await assert.rejects(failing.copy(ready.token), /Clipboard writing failed/)
  await store.flush()
})

test('context reads full stored text beyond the individual preview limit and detects missing sidecars', async () => {
  const { location, store, id } = await storeFixture()
  const sources = join(location, 'sources'); await mkdir(sources)
  const path = join(sources, 'long.md')
  const text = 'x'.repeat(25_000) + '\nVISIBLE END OF FULL FILE'
  await writeFile(path, text)
  const imports = new FileImports(location, store, fileURLToPath(new URL('../src/main/import-worker.ts', import.meta.url)))
  await imports.importBatch(id, [path])
  const attachment = store.getState().data.workspaces[0].attachments[0]
  assert.equal((await imports.preview(id, attachment.id)).text.length, 20_000)
  const writes: string[] = []
  const context = new ContextService(store, imports, value => { writes.push(value) })
  const preview = await context.preview(id)
  assert.match(preview.text, /VISIBLE END OF FULL FILE/)
  await context.copy(preview.token)
  assert.equal(writes[0], preview.text)
  await unlink(join(location, 'imports', attachment.id, 'text.txt'))
  const missing = await context.preview(id)
  assert.equal(missing.canCopy, false)
  await assert.rejects(context.copy(missing.token))
  assert.equal(writes.length, 1)
  await imports.shutdown()
})
