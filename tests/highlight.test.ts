import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createConnection } from 'node:net'
import { highlightPrompt, highlightRequest } from '../src/shared/selection.ts'
import { HighlightAssistant } from '../src/main/highlight-assistant.ts'

test('highlight requests accept only bounded selected text and IDs, and frame it as ordinary quoted content', () => {
  assert.deepEqual(highlightRequest({ id: 'request-1234', text: '  Explain this  ' }), { id: 'request-1234', text: 'Explain this' })
  for (const value of [null, {}, { id: 'request-1234', text: 'ok' }, { id: 'request-1234', text: 'x'.repeat(8_001) },
    { id: 'request-1234', text: 'A question', url: 'https://private.example' }]) assert.throws(() => highlightRequest(value))
  assert.ok(highlightPrompt('some text').includes('--- Highlighted passage ---\nsome text'))
})

test('highlight mode defaults off, authenticates its local pipe, deduplicates, and revokes connections on disable', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'context-overlay-highlight-'))
  const submitted: string[] = []
  let checks = 0
  const manager = new HighlightAssistant(directory, async prompt => { submitted.push(prompt) }, () => {},
    async () => { checks++; return 'Synthetic read-only control report.' })
  const exchange = (pipe: string, message: unknown): Promise<{ ok: boolean; message: string }> => new Promise((resolve, reject) => {
    const socket = createConnection(pipe)
    let response = ''
    socket.on('connect', () => socket.write(JSON.stringify(message) + '\n'))
    socket.on('data', data => { response += data.toString() })
    socket.on('end', () => { try { resolve(JSON.parse(response)) } catch (error) { reject(error) } })
    socket.on('error', reject)
  })
  try {
    assert.equal(manager.state().enabled, false)
    await assert.rejects(manager.accept({ id: 'request-1234', text: 'What is a margin?' }))
    assert.throws(() => manager.configure('true'))
    await manager.configure(true)
    const config = JSON.parse(await readFile(join(directory, 'highlight-bridge.json'), 'utf8'))
    const request = { id: 'request-1234', text: 'What is a margin?' }
    assert.equal((await exchange(config.pipe, { type: 'ping', token: 'wrong' })).ok, false)
    assert.equal(checks, 0, 'unauthenticated requests do not inspect controls')
    assert.deepEqual(await exchange(config.pipe, { type: 'ping', token: config.token }), { ok: true, message: 'Synthetic read-only control report.' })
    assert.equal(checks, 1)
    assert.equal(submitted.length, 0, 'read-only connection check never submits a question')
    assert.equal((await exchange(config.pipe, { type: 'selection', token: 'wrong', request })).ok, false)
    assert.equal(submitted.length, 0)
    assert.equal((await exchange(config.pipe, { type: 'selection', token: config.token, request })).ok, true)
    assert.equal(submitted.length, 1)
    await manager.accept({ ...request, id: 'different-1234' })
    assert.equal(submitted.length, 1)
    await manager.configure(false)
    assert.equal(manager.state().enabled, false)
    await assert.rejects(readFile(join(directory, 'highlight-bridge.json')))
  } finally { await manager.dispose() }
})

test('turning highlight mode off cancels pending submission; failed requests do not retry themselves', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'context-overlay-highlight-'))
  let release = (): void => {}
  let calls = 0
  const manager = new HighlightAssistant(directory, async (_prompt, active) => {
    calls++
    await new Promise<void>(resolve => { release = resolve })
    if (!active()) throw new Error('Canceled before sending.')
  }, () => {})
  try {
    await manager.configure(true)
    const pending = manager.accept({ id: 'request-1234', text: 'A synthetic question' })
    await manager.configure(false)
    release()
    assert.equal((await pending).ok, false)
    assert.equal(calls, 1)
    const enable = manager.configure(true)
    const disable = manager.configure(false)
    await Promise.all([enable, disable])
    assert.equal(manager.state().enabled, false)
  } finally { await manager.dispose() }
})
