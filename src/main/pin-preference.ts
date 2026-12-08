import { requireBoolean } from './ipc-policy.ts'

interface PinWindow {
  setAlwaysOnTop(enabled: boolean, level: 'normal' | 'pop-up-menu'): void
  isAlwaysOnTop(): boolean
  isDestroyed(): boolean
}

// Saved intent is independent of the window manager's current result. Apply
// only at startup or on an explicit user request, never in a reset/retry loop.
export class PinPreference {
  requested: boolean
  private failure = false
  private window: PinWindow

  constructor(window: PinWindow, requested: boolean) { this.window = window; this.requested = requireBoolean(requested) }

  set(value: unknown): void { this.requested = requireBoolean(value); this.apply() }

  apply(): void {
    try {
      this.window.setAlwaysOnTop(this.requested, this.requested ? 'pop-up-menu' : 'normal')
      this.failure = this.window.isAlwaysOnTop() !== this.requested
    } catch { this.failure = true }
  }

  state(): { active: boolean; error: string | null } {
    let active = false
    try { active = !this.window.isDestroyed() && this.window.isAlwaysOnTop() } catch { this.failure = true }
    return { active, error: this.failure || active !== this.requested
      ? 'Your Always on top preference is saved, but Windows is not currently applying it.' : null }
  }
}
