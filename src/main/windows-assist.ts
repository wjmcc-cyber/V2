import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { allowedApp, allowAppAndEnable, DEFAULT_WINDOWS_ASSIST, windowsAssistPreferences } from '../shared/windows-assist.ts'
import type { AllowedApp, WindowsAssistPreferences, WindowsAssistState } from '../shared/windows-assist.ts'
import { highlightPrompt, highlightRequest } from '../shared/selection.ts'

interface Shortcuts { register(key: string, callback: () => void): boolean; unregister(key: string): void }
const OCR_SHORTCUT = 'Ctrl+Alt+O'
const errors: Record<string, string> = {
  'not-allowed': 'The active app is not in your allowed apps list.',
  changed: 'The active window changed. Nothing was sent; press the OCR shortcut again in the intended app.',
  'ocr-language': 'Windows has no usable OCR language. Add a Windows language with OCR support, then retry.',
  unavailable: 'Windows could not read this app. Some protected, elevated or graphics-based windows do not support this method.'
}

// All content stays in anonymous process pipes and short-lived memory. No shell,
// clipboard, persistent content logs or screen-wide capture is used.
export class WindowsAssist {
  private preferences: WindowsAssistPreferences
  private child: ChildProcessWithoutNullStreams | undefined
  private ocrChild: ChildProcessWithoutNullStreams | undefined
  private generation = 0
  private running = false
  private registered = false
  private busy = false
  private foreground: { path: string; pid: number; handle: number } | null = null
  private status = 'Off. No Windows apps are being read.'
  private error: string | null = null
  private watchdog: ReturnType<typeof setInterval> | undefined
  private seen = new Map<string, number>()
  private helper: string
  private executable: string
  private shortcuts: Shortcuts
  private ask: (prompt: string, active: () => boolean) => Promise<void>
  private changed: () => void
  private ocrKey: string

  constructor(helperDirectory: string, saved: WindowsAssistPreferences | undefined, shortcuts: Shortcuts,
    ask: (prompt: string, active: () => boolean) => Promise<void>, changed: () => void, ocrKey = OCR_SHORTCUT) {
    this.helper = join(helperDirectory, 'Read-Windows.ps1')
    this.executable = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    this.preferences = windowsAssistPreferences(saved || DEFAULT_WINDOWS_ASSIST)
    this.shortcuts = shortcuts; this.ask = ask; this.changed = changed
    this.ocrKey = ocrKey
  }

  state(): WindowsAssistState { return { ...this.saved(), running: this.running, activeApp: this.preferences.apps.find(app => app.path.toLowerCase() === this.foreground?.path.toLowerCase())?.name || null, ocrShortcut: this.registered ? this.ocrKey : null, status: this.status, error: this.error } }
  saved(): WindowsAssistPreferences { return windowsAssistPreferences(this.preferences) }

  async allowApp(app: AllowedApp): Promise<void> {
    await this.configure(allowAppAndEnable(this.preferences, app))
  }

  private launch(mode: string): ChildProcessWithoutNullStreams {
    return spawn(this.executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-File', this.helper, '-Mode', mode],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
  }

  private async once(mode: 'apps' | 'ocr'): Promise<Record<string, unknown>> {
    const child = this.launch(mode)
    if (mode === 'ocr') this.ocrChild = child
    child.stderr.resume() // Do not expose provider errors or text through logs.
    child.stdin.on('error', () => {})
    child.stdin.end(mode === 'ocr' ? JSON.stringify({ paths: this.preferences.apps.map(app => app.path), expected: this.foreground }) + '\n' : '')
    try {
      return await new Promise((resolve, reject) => {
        let output = '', finished = false
        const timer = setTimeout(() => { child.kill(); finish(new Error('Windows reader timed out. Nothing was automatically retried.')) }, mode === 'ocr' ? 25_000 : 12_000)
        const finish = (error?: Error): void => {
          if (finished) return
          finished = true; clearTimeout(timer)
          if (error) { reject(error); return }
          try { resolve(JSON.parse(output.trim())) } catch { reject(new Error('Windows reader returned an invalid response.')) }
        }
        child.stdout.setEncoding('utf8')
        child.stdout.on('data', chunk => { output += chunk; if (output.length > 50_000) { child.kill(); finish(new Error('Windows text exceeds the supported size.')) } })
        child.on('error', () => finish(new Error('Windows reader could not start.')))
        child.on('close', () => finish())
      })
    } finally { if (this.ocrChild === child) this.ocrChild = undefined }
  }

  async listApps(): Promise<AllowedApp[]> {
    if (process.platform !== 'win32') throw new Error('Windows app reading requires Windows.')
    const result = await this.once('apps')
    if (result.type !== 'apps' || !Array.isArray(result.apps)) throw new Error('Open the apps you want to allow, then refresh this list.')
    const apps = result.apps.filter((app): app is AllowedApp => !!app && typeof app.name === 'string' && typeof app.path === 'string' && app.path.toLowerCase() !== process.execPath.toLowerCase())
    return apps.slice(0, 100).flatMap(app => {
      try { return windowsAssistPreferences({ enabled: false, ocr: false, apps: [app] }).apps } catch { return [] }
    })
  }

  async configure(value: unknown): Promise<void> {
    const next = windowsAssistPreferences(value)
    // Revoke immediately; validation or a late callback cannot leave the old watcher running.
    this.stop()
    const generation = this.generation
    try {
      for (const app of next.enabled ? next.apps : []) {
        if (app.path.toLowerCase() === process.execPath.toLowerCase() || !(await stat(app.path)).isFile()) throw new Error('Choose another installed app, not Context Overlay V2 itself.')
        if (generation !== this.generation) return
      }
    } catch (error) {
      if (generation === this.generation) {
        this.error = 'An app permission could not be validated. Your previous preferences were preserved; check the allowed app paths.'
        this.status = 'Reader unavailable. No new content is being read.'; this.changed()
      }
      throw error
    }
    this.preferences = next
    this.error = null; this.seen.clear()
    if (!next.enabled) { this.status = 'Off. No Windows apps are being read.'; this.changed(); return }
    if (process.platform !== 'win32' || !next.apps.length) { this.status = 'Reading preference is On. Choose at least one installed Windows app to start the reader.'; this.changed(); return }
    this.status = 'Starting Windows selection reader…'
    try { this.startReader(next, generation) }
    catch { this.fail('Windows reader could not start. Your enabled preferences remain saved.') }
  }

  private startReader(next: WindowsAssistPreferences, generation: number): void {
    if (next.ocr) {
      this.registered = this.shortcuts.register(this.ocrKey, () => { void this.readScreen() })
      if (!this.registered) this.error = `${this.ocrKey} is already in use. OCR is unavailable; text selections can still work.`
    }
    const child = this.child = this.launch('watch')
    child.stderr.resume(); child.stdin.on('error', () => {})
    child.stdin.write(JSON.stringify({ paths: next.apps.map(app => app.path) }) + '\n')
    let buffer = '', heartbeat = Date.now()
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => {
      if (generation !== this.generation) return
      buffer += chunk
      if (buffer.length > 50_000) { this.fail('Windows reader returned too much data. Turn this mode off and on to retry.'); return }
      let end: number
      while ((end = buffer.indexOf('\n')) >= 0) {
        if (generation !== this.generation) return
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 1)
        try {
          const message = JSON.parse(line)
          if (message.type === 'ready' || message.type === 'heartbeat') {
            heartbeat = Date.now(); this.running = true
            if (this.status.startsWith('Starting')) this.status = 'Ready. Completed selections in allowed foreground apps will be sent automatically.'
            this.changed()
          } else if (message.type === 'foreground') {
            this.foreground = allowedApp(message.path, this.preferences) && Number.isSafeInteger(message.pid) && Number.isSafeInteger(message.handle)
              ? { path: message.path, pid: message.pid, handle: message.handle } : null
          } else if (message.type === 'selection') { void this.accept(message, generation) }
          else if (message.type === 'error') this.fail(errors[message.code] || errors.unavailable)
        } catch { this.fail('Windows reader returned an invalid response.') }
      }
    })
    child.on('error', () => { if (generation === this.generation) this.fail('Windows reader could not start. Check that Windows PowerShell and UI Automation are available.') })
    child.on('close', () => { if (generation === this.generation) this.fail('Windows reader stopped. Turn this mode off and on to retry.') })
    this.watchdog = setInterval(() => { if (Date.now() - heartbeat > (this.running ? 8_000 : 20_000)) this.fail('This app’s accessibility provider stopped responding. Windows reading was paused; turn it off and on to retry.') }, 2000)
    this.changed()
  }

  private fail(message: string): void {
    this.stop(); this.error = message; this.status = 'Enabled preferences are saved, but the reader is currently unavailable. No new content is being read.'; this.changed()
  }

  private async accept(message: Record<string, unknown>, generation: number): Promise<void> {
    if (generation !== this.generation || !allowedApp(message.path, this.preferences) || this.busy || (message.type !== 'ocr' && this.ocrChild)) return
    let text: string
    try { text = highlightRequest({ id: randomUUID(), text: message.text }).text } catch { this.error = 'Select between 3 and 8,000 characters. OCR with no readable text is not sent.'; this.status = 'No text was sent.'; this.changed(); return }
    const now = Date.now()
    for (const [key, time] of this.seen) if (now - time > 60_000) this.seen.delete(key)
    const fingerprint = createHash('sha256').update(text).digest('hex')
    if (this.seen.has(fingerprint)) { this.status = 'This text was recently sent; it was not submitted again.'; this.changed(); return }
    this.seen.set(fingerprint, now)
    while (this.seen.size > 20) this.seen.delete(this.seen.keys().next().value!)
    this.busy = true; this.error = null; this.status = 'Sending selected text to ChatGPT…'; this.changed()
    try {
      const passage = message.type === 'ocr' ? '[Text recognized locally from the active app window]\n' + text : text
      await this.ask(highlightPrompt(passage), () => generation === this.generation && allowedApp(message.path, this.preferences))
      if (generation === this.generation) this.status = 'Question sent. The answer appears in the overlay; focus stays in your app.'
    } catch (error) {
      this.seen.delete(fingerprint)
      if (generation === this.generation) { this.error = error instanceof Error ? error.message : 'ChatGPT could not accept this text.'; this.status = 'Nothing was retried. Check the existing ChatGPT draft before selecting again.' }
    } finally { this.busy = false; this.changed() }
  }

  async readScreen(): Promise<void> {
    if (!this.preferences.enabled || !this.registered || this.ocrChild || this.busy) return
    if (!this.foreground || !allowedApp(this.foreground.path, this.preferences)) { this.error = errors['not-allowed']; this.changed(); return }
    const generation = this.generation
    this.status = 'Reading the active allowed app with local Windows OCR…'; this.error = null; this.changed()
    try {
      const result = await this.once('ocr')
      if (generation !== this.generation) return
      if (result.type !== 'ocr') throw new Error(errors[String(result.code)] || errors.unavailable)
      await this.accept(result, generation)
    } catch (error) { if (generation === this.generation) { this.error = error instanceof Error ? error.message : errors.unavailable; this.changed() } }
  }

  stop(): void {
    ++this.generation; this.running = false; this.foreground = null
    clearInterval(this.watchdog)
    this.child?.stdin.end(); this.child?.kill(); this.child = undefined
    this.ocrChild?.kill(); this.ocrChild = undefined
    if (this.registered) this.shortcuts.unregister(this.ocrKey)
    this.registered = false
  }
}
