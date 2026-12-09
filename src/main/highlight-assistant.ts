import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:net'
import type { Server, Socket } from 'node:net'
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { requireBoolean } from './ipc-policy.ts'
import { highlightPrompt, highlightRequest } from '../shared/selection.ts'
import type { HighlightState } from '../shared/selection.ts'

export class HighlightAssistant {
  private enabled = false
  private server: Server | undefined
  private sockets = new Set<Socket>()
  private token = ''
  private generation = 0
  private busy = false
  private seen = new Map<string, number>()
  private status = 'Off. No selections are being accepted.'
  private error: string | null = null
  private configPath: string
  private transitions: Promise<void> = Promise.resolve()
  private directory: string
  private ask: (prompt: string, stillEnabled: () => boolean) => Promise<void>
  private changed: () => void
  private check: () => Promise<string>

  constructor(directory: string,
    ask: (prompt: string, stillEnabled: () => boolean) => Promise<void>, changed: () => void,
    check: () => Promise<string> = async () => 'Connected. Highlights on allowed sites will be sent to ChatGPT.') {
    this.directory = directory
    this.ask = ask
    this.changed = changed
    this.check = check
    this.configPath = join(directory, 'highlight-bridge.json')
  }

  state(): HighlightState { return { enabled: this.enabled, status: this.status, error: this.error } }

  configure(value: unknown): Promise<void> {
    const enabled = requireBoolean(value)
    // Revoke queued/in-flight work immediately, even while a prior start is awaiting disk IO.
    this.enabled = false
    const generation = ++this.generation
    const transition = this.transitions.then(async () => {
      await this.stop()
      if (!enabled || generation !== this.generation) { this.status = 'Off. Previously sent messages remain in ChatGPT.'; this.error = null; this.changed(); return }
      try {
        const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\context-overlay-highlight-${randomUUID()}` : join(this.directory, `highlight-${randomUUID()}.sock`)
        this.token = randomBytes(32).toString('hex')
        const server = this.server = createServer(socket => this.connection(socket))
        server.on('error', () => { this.enabled = false; this.error = 'The local highlight connection is unavailable. Turn this mode off, then on to retry.'; this.changed() })
        await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(pipe, () => { server.removeListener('error', reject); resolve() }) })
        await mkdir(this.directory, { recursive: true })
        const temporary = `${this.configPath}.${randomUUID()}.tmp`
        try {
          await writeFile(temporary, JSON.stringify({ version: 1, pipe, token: this.token }), { flag: 'wx', mode: 0o600 })
          await rename(temporary, this.configPath)
        } finally { await unlink(temporary).catch(() => {}) }
        if (generation !== this.generation) { await this.stop(); return }
        this.enabled = true
        this.error = null
        this.status = 'Ready. Allowed-site highlights will be sent automatically to this ChatGPT conversation.'
      } catch {
        await this.stop()
        this.error = 'Highlight mode could not start. Check the application data folder and retry.'
      }
      this.changed()
    })
    this.transitions = transition.catch(() => {})
    return transition
  }

  private connection(socket: Socket): void {
    this.sockets.add(socket)
    socket.once('close', () => this.sockets.delete(socket))
    socket.on('error', () => {})
    socket.setTimeout(15_000, () => socket.destroy())
    let bytes = Buffer.alloc(0)
    let handled = false
    socket.on('data', data => {
      if (handled) return
      bytes = Buffer.concat([bytes, data])
      if (bytes.length > 40_000) { handled = true; socket.destroy(); return }
      const end = bytes.indexOf(10)
      if (end < 0) return
      handled = true
      void (async () => {
        let result: { ok: boolean; message: string }
        try {
          const input = JSON.parse(bytes.subarray(0, end).toString('utf8')) as Record<string, unknown>
          const token = typeof input.token === 'string' ? Buffer.from(input.token) : Buffer.alloc(0)
          const expected = Buffer.from(this.token)
          if (!this.enabled || token.length !== expected.length || !timingSafeEqual(token, expected)) throw new Error('Highlight mode is off or the connection is no longer valid.')
          if (input.type === 'ping' && Object.keys(input).every(key => ['token', 'type'].includes(key))) {
            result = { ok: true, message: await this.check() }
          } else if (input.type === 'selection' && Object.keys(input).every(key => ['token', 'type', 'request'].includes(key))) {
            result = await this.accept(input.request)
          } else throw new Error('Invalid highlight message.')
        } catch (error) { result = { ok: false, message: error instanceof Error ? error.message : 'Highlight request failed.' } }
        if (!socket.destroyed) socket.end(JSON.stringify(result) + '\n')
      })()
    })
  }

  async accept(value: unknown): Promise<{ ok: boolean; message: string }> {
    if (!this.enabled) throw new Error('Highlight mode is off.')
    const request = highlightRequest(value)
    const now = Date.now()
    for (const [key, time] of this.seen) if (now - time > 60_000) this.seen.delete(key)
    while (this.seen.size > 256) this.seen.delete(this.seen.keys().next().value!)
    const fingerprint = createHash('sha256').update(request.text).digest('hex')
    if (this.seen.has(request.id) || this.seen.has(fingerprint)) return { ok: true, message: 'This highlight was already handled; it was not sent again.' }
    if (this.busy) throw new Error('A highlight is still being processed. Highlight again after ChatGPT finishes.')
    // Mark before attempting submission; never automatically retry an uncertain send.
    this.seen.set(request.id, now)
    this.seen.set(fingerprint, now)
    this.busy = true
    this.error = null
    this.status = 'Preparing the highlighted question…'
    this.changed()
    const generation = this.generation
    try {
      await this.ask(highlightPrompt(request.text), () => this.enabled && generation === this.generation)
      if (generation === this.generation) this.status = 'Question sent. ChatGPT’s answer appears in the overlay.'
      return { ok: true, message: 'Question sent to ChatGPT in Context Overlay V2.' }
    } catch (error) {
      this.seen.delete(fingerprint) // A fresh physical selection can retry; no automatic retry occurs.
      const message = error instanceof Error ? error.message : 'ChatGPT could not accept this highlight.'
      if (generation === this.generation) { this.error = message; this.status = 'No automatic retry. Check ChatGPT before selecting again.' }
      return { ok: false, message }
    } finally { this.busy = false; this.changed() }
  }

  async dispose(): Promise<void> {
    this.enabled = false
    ++this.generation
    await this.transitions
    await this.stop()
  }

  private async stop(): Promise<void> {
    this.enabled = false
    this.token = ''
    for (const socket of this.sockets) socket.destroy()
    const server = this.server
    this.server = undefined
    if (server?.listening) await new Promise<void>(resolve => server.close(() => resolve()))
    await unlink(this.configPath).catch(() => {})
  }
}
