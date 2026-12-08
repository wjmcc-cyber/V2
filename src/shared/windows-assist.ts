export interface AllowedApp { name: string; path: string }
export interface WindowsAssistPreferences { enabled: boolean; ocr: boolean; apps: AllowedApp[] }
export interface WindowsAssistState extends WindowsAssistPreferences {
  running: boolean
  activeApp: string | null
  ocrShortcut: string | null
  status: string
  error: string | null
}

export const DEFAULT_WINDOWS_ASSIST: WindowsAssistPreferences = { enabled: false, ocr: false, apps: [] }

export function windowsAssistPreferences(value: unknown): WindowsAssistPreferences {
  if (!value || typeof value !== 'object') throw new Error('Invalid Windows reading preferences.')
  const input = value as Record<string, unknown>
  if (Object.keys(input).some(key => !['enabled', 'ocr', 'apps'].includes(key)) ||
    typeof input.enabled !== 'boolean' || typeof input.ocr !== 'boolean' || !Array.isArray(input.apps) || input.apps.length > 20) throw new Error('Invalid Windows reading preferences.')
  const paths = new Set<string>()
  const apps = input.apps.map(value => {
    if (!value || typeof value !== 'object') throw new Error('Invalid app permission.')
    const app = value as Record<string, unknown>
    if (Object.keys(app).some(key => !['name', 'path'].includes(key)) || typeof app.name !== 'string' ||
      !app.name.trim() || app.name.length > 120 || Array.from(app.name).some(char => char.charCodeAt(0) < 32) || typeof app.path !== 'string' ||
      app.path.length > 1024 || !/^[a-z]:\\.+\.exe$/i.test(app.path) || Array.from(app.path).some(char => char.charCodeAt(0) < 32) || app.path.split('\\').some(part => part === '..' || part === '.')) throw new Error('Choose an installed Windows executable.')
    const key = app.path.toLowerCase()
    if (paths.has(key)) throw new Error('This app is already allowed.')
    paths.add(key)
    return { name: app.name.trim(), path: app.path }
  })
  return { enabled: input.enabled, ocr: input.ocr, apps }
}

export function allowedApp(path: unknown, preferences: WindowsAssistPreferences): boolean {
  return typeof path === 'string' && preferences.enabled && preferences.apps.some(app => app.path.toLowerCase() === path.toLowerCase())
}

export function allowAppAndEnable(preferences: WindowsAssistPreferences, app: AllowedApp): WindowsAssistPreferences {
  const saved = windowsAssistPreferences({ enabled: preferences.enabled, ocr: preferences.ocr, apps: preferences.apps })
  const entry = windowsAssistPreferences({ enabled: false, ocr: false, apps: [app] }).apps[0]
  const apps = saved.apps.filter(item => item.path.toLowerCase() !== entry.path.toLowerCase())
  return windowsAssistPreferences({ enabled: true, ocr: true, apps: [...apps, entry] })
}
