import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, stat, truncate, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { FileImports } from '../src/main/file-imports.ts'
import { importPaths, importType, validateSignature } from '../src/main/import-policy.ts'
import { WorkspaceStore } from '../src/main/workspace-store.ts'
import { IMPORT_LIMITS } from '../src/shared/imports.ts'
import { fixturePdf, fixturePng } from './import-fixtures.ts'

const workerPath = fileURLToPath(new URL('../src/main/import-worker.ts', import.meta.url))
async function setup() {
  const location = await mkdtemp(join(tmpdir(), 'context-overlay-imports-'))
  const sources = join(location, 'sources')
  await mkdir(sources)
  const store = new WorkspaceStore(location)
  await store.load()
  const imports = new FileImports(location, store, workerPath)
  const id = store.getState().data.selectedId
  return { location, sources, store, imports, id }
}

test('import policy rejects nonlocal paths, overlarge batches, executable types and mismatched signatures', () => {
  for (const value of [null, ['relative.txt'], ['https://example.com/file.pdf'], ['\\\\server\\share\\file.txt'], Array(11).fill('C:\\file.txt')]) assert.throws(() => importPaths(value))
  assert.throws(() => importType('C:\\source.exe'))
  assert.throws(() => importType('C:\\CON.txt'))
  assert.throws(() => validateSignature(Buffer.from('not png'), 'image/png'))
  validateSignature(fixturePng, 'image/png')
})

test('text, Markdown, selectable PDF and image copies persist locally without changing originals', async () => {
  const { location, sources, store, imports, id } = await setup()
  const files = [join(sources, 'plain.txt'), join(sources, 'notes.md'), join(sources, 'document.pdf'), join(sources, 'image.png')]
  await Promise.all([writeFile(files[0], 'Local text\r\nSecond line'), writeFile(files[1], '# Local markdown'), writeFile(files[2], fixturePdf()), writeFile(files[3], fixturePng)])
  const result = await imports.importBatch(id, files)
  assert.equal(result.added, 4)
  assert.deepEqual(result.issues, [])
  const attachments = store.getState().data.workspaces[0].attachments
  assert.deepEqual(attachments.map(file => file.textStatus), ['ready', 'ready', 'ready', 'image'])
  assert.match((await imports.preview(id, attachments[2].id)).text, /Synthetic PDF text/)
  assert.equal((await imports.preview(id, attachments[0].id)).text, 'Local text\nSecond line')
  await writeFile(files[0], 'Changed original')
  assert.equal(await readFile(await imports.savedFile(id, attachments[0].id), 'utf8'), 'Local text\r\nSecond line')
  const restored = new WorkspaceStore(location)
  await restored.load()
  assert.deepEqual(restored.getState().data, store.getState().data)
  const restarted = new FileImports(location, restored, workerPath)
  assert.match((await restarted.preview(id, attachments[2].id)).text, /Synthetic PDF text/)
  assert.equal((await restarted.preview(id, attachments[3].id)).text, '')
  await imports.shutdown()
})

test('encrypted, scanned, malformed and oversized-text documents report honest extraction warnings', async () => {
  const { sources, store, imports, id } = await setup()
  const paths = ['encrypted.pdf', 'scanned.pdf', 'broken.pdf', 'long.txt', 'binary.txt'].map(name => join(sources, name))
  await Promise.all([writeFile(paths[0], fixturePdf('Secret fixture', { encrypted: true })), writeFile(paths[1], fixturePdf('', { blank: true })),
    writeFile(paths[2], '%PDF-1.7\nbroken'), writeFile(paths[3], 'x'.repeat(200_001)), writeFile(paths[4], Buffer.from([0, 0, 255]))])
  const result = await imports.importBatch(id, paths)
  assert.equal(result.added, 5)
  assert.equal(result.issues.length, 5)
  assert.match(result.issues[0].message, /encrypted|password-protected/)
  assert.match(result.issues[1].message, /selectable PDF text/)
  assert.match(result.issues[3].message, /200,000/)
  assert.ok(store.getState().data.workspaces[0].attachments.every(file => file.textStatus === 'unreadable' && !file.selected))
  assert.throws(() => store.changeAttachment(id, store.getState().data.workspaces[0].attachments[0].id, true))
  await imports.shutdown()
})

test('size, page, type and filename collisions are bounded without silent content truncation', async () => {
  const { sources, store, imports, id } = await setup()
  const big = join(sources, 'large.txt')
  await writeFile(big, 'text'); await truncate(big, IMPORT_LIMITS.textBytes + 1)
  const pages = join(sources, 'pages.pdf'); await writeFile(pages, fixturePdf('Many pages', { pages: 201 }))
  const bad = join(sources, 'fake.png'); await writeFile(bad, 'not an image')
  const collision = join(sources, 'text.txt'); await writeFile(collision, 'Sidecar filename does not collide')
  const result = await imports.importBatch(id, [big, pages, bad, collision])
  assert.equal(result.added, 2)
  assert.match(result.issues[0].message, /too large/)
  assert.match(result.issues[1].message, /200-page/)
  assert.match(result.issues[2].message, /contents do not match/)
  assert.equal(store.getState().data.workspaces[0].attachments.length, 2)
  await imports.shutdown()
})

test('removing references and workspaces cleans owned copies while preserving sources and other workspaces', async () => {
  const { location, sources, store, imports, id } = await setup()
  const source = join(sources, 'sample.txt'); await writeFile(source, 'Source remains')
  await imports.importBatch(id, [source])
  const file = store.getState().data.workspaces[0].attachments[0]
  const other = store.create('Other workspace').data.selectedId
  store.addAttachment(other, file) // Shared references must retain the copy until the last reference is removed.
  await imports.remove(id, file.id)
  assert.equal(await readFile(await imports.savedFile(other, file.id), 'utf8'), 'Source remains')
  await imports.removeWorkspace(other, 'Other workspace')
  await assert.rejects(stat(join(location, 'imports', file.id)))
  assert.equal(await readFile(source, 'utf8'), 'Source remains')
  assert.equal(store.getState().data.workspaces.length, 1)
  await imports.shutdown()
})

test('selection persists, previews are bounded, and missing copies fail without exposing paths', async () => {
  const { sources, store, imports, id } = await setup()
  const source = join(sources, 'preview.md'); await writeFile(source, 'x'.repeat(25_000))
  await imports.importBatch(id, [source])
  const file = store.getState().data.workspaces[0].attachments[0]
  store.changeAttachment(id, file.id, false)
  await store.flush()
  const preview = await imports.preview(id, file.id)
  assert.equal(preview.text.length, 20_000)
  assert.equal(preview.totalCharacters, 25_000)
  assert.match(preview.message, /first 20,000/)
  assert.equal(store.getState().data.workspaces[0].attachments[0].selected, false)
  await unlink(await imports.savedFile(id, file.id))
  await assert.rejects(imports.savedFile(id, file.id), /missing or unavailable/)
  await assert.rejects(imports.savedFile(id, 'bad-id'), /missing or unavailable/)
  await imports.shutdown()
})

test('Quit cancels unfinished extraction, cleans partial copies and can resume after a canceled shutdown', async () => {
  const { location, sources, store, id } = await setup()
  const hanging = join(location, 'hanging.mjs')
  await writeFile(hanging, 'setInterval(() => {}, 1000)')
  const imports = new FileImports(location, store, hanging)
  const source = join(sources, 'slow.txt'); await writeFile(source, 'Cancelable fixture')
  const job = imports.importBatch(id, [source])
  const deadline = Date.now() + 5000
  while (!await readdir(join(location, 'imports')).then(items => items.length > 0, () => false)) {
    if (Date.now() > deadline) throw new Error('Test import did not start')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  await imports.shutdown()
  assert.equal((await job).added, 0)
  assert.equal(store.getState().data.workspaces[0].attachments.length, 0)
  assert.deepEqual(await readdir(join(location, 'imports')), [])
  imports.resume()
  assert.deepEqual(await imports.importBatch(id, []), { added: 0, issues: [] })
  await imports.shutdown()
})
