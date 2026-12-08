export const DEFAULT_SHORTCUT = 'Ctrl+L'

export function parseShortcut(value: unknown): string {
  if (typeof value !== 'string' || value.length > 64) throw new Error('Invalid shortcut')
  const parts = value.trim().split('+').map(part => part.trim().toUpperCase())
  const key = parts.pop() || ''
  const modifiers = parts.map(part => part === 'CONTROL' ? 'CTRL' : part)
  if (!modifiers.length || new Set(modifiers).size !== modifiers.length ||
      modifiers.some(part => !['CTRL', 'ALT', 'SHIFT'].includes(part)) ||
      !modifiers.some(part => part === 'CTRL' || part === 'ALT') ||
      !/^(?:[A-Z0-9]|SPACE|F(?:[1-9]|1[0-9]|2[0-4]))$/.test(key)) {
    throw new Error('Invalid shortcut')
  }
  const labels: Record<string, string> = { CTRL: 'Ctrl', ALT: 'Alt', SHIFT: 'Shift' }
  return [...['CTRL', 'ALT', 'SHIFT'].filter(part => modifiers.includes(part)).map(part => labels[part]),
    key === 'SPACE' ? 'Space' : key].join('+')
}

interface ShortcutRegistry {
  register(shortcut: string, callback: () => void): boolean
  unregister(shortcut: string): void
  isRegistered(shortcut: string): boolean
}

// Keep the old binding until Windows accepts its replacement.
export class OverlayShortcut {
  preferred: string
  active: string | null = null
  error: string | null = null
  private registry: ShortcutRegistry
  private toggle: () => void

  constructor(registry: ShortcutRegistry, preferred: string, toggle: () => void) {
    this.registry = registry
    this.toggle = toggle
    this.preferred = parseShortcut(preferred)
    this.configure(this.preferred)
  }

  configure(value: unknown): boolean {
    const next = parseShortcut(value)
    if (next === this.active) { this.error = null; return true }
    let registered = false
    try {
      registered = !this.registry.isRegistered(next) && this.registry.register(next, this.toggle)
    } catch { /* Windows can reject an unsupported or reserved combination. */ }
    if (!registered) {
      this.error = `${next} is unavailable. Choose another shortcut or close the app using it. ${this.active ? `${this.active} still works.` : 'Use the tray or launch the app again to show it.'}`
      return false
    }
    const previous = this.active
    this.active = next
    this.preferred = next
    this.error = null
    if (previous) this.registry.unregister(previous)
    return true
  }

  dispose(): void {
    if (this.active) this.registry.unregister(this.active)
    this.active = null
  }
}
