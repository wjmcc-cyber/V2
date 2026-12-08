import { requireBoolean } from './ipc-policy.ts'
import type { CapturePrivacyState } from '../shared/desktop'

interface CaptureWindow {
  setContentProtection(enabled: boolean): void
  isContentProtected(): boolean
  isDestroyed(): boolean
  once(event: 'closed', listener: () => void): unknown
}

// Track only app-owned windows. A reported Electron flag is not capture verification.
export class CapturePrivacy {
  requested: boolean
  private windows = new Map<CaptureWindow, boolean>()

  constructor(enabled: boolean) { this.requested = requireBoolean(enabled) }

  track(window: CaptureWindow): void {
    this.windows.set(window, false)
    window.once('closed', () => { this.windows.delete(window) })
    this.apply(window)
  }

  set(value: unknown): void {
    this.requested = requireBoolean(value)
    for (const window of this.windows.keys()) this.apply(window)
  }

  state(main: CaptureWindow): CapturePrivacyState {
    let enabled = false
    try { enabled = !main.isDestroyed() && main.isContentProtected() } catch { this.windows.set(main, true) }
    return { requested: this.requested, enabled,
      error: [...this.windows.values()].some(failed => failed)
        ? 'Capture exclusion could not be applied to every app window. Some content may appear in captures. Retry or turn the setting off.' : null }
  }

  private apply(window: CaptureWindow): void {
    if (window.isDestroyed()) { this.windows.delete(window); return }
    try {
      window.setContentProtection(this.requested)
      this.windows.set(window, window.isContentProtected() !== this.requested)
    } catch { this.windows.set(window, true) }
  }
}
