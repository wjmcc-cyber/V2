import { DEFAULT_SHORTCUT, parseShortcut } from './shortcut.ts'
import { DEFAULT_WINDOWS_ASSIST, windowsAssistPreferences } from '../shared/windows-assist.ts'
import type { WindowsAssistPreferences } from '../shared/windows-assist.ts'

export interface Bounds { x: number; y: number; width: number; height: number }
export interface SavedWindowState {
  version: 1
  bounds?: Bounds
  alwaysOnTop: boolean
  startInTray?: boolean
  maximized: boolean
  opacity: number
  shortcut: string
  captureProtection: boolean
  highlightAssist: boolean
  windowsAssist?: WindowsAssistPreferences
}

export const MIN_WIDTH = 480
export const MIN_HEIGHT = 400
export const DEFAULT_STATE: SavedWindowState = { version: 1, alwaysOnTop: false, startInTray: true, maximized: false, opacity: 1, shortcut: DEFAULT_SHORTCUT, captureProtection: false, highlightAssist: false, windowsAssist: DEFAULT_WINDOWS_ASSIST }

export function normalizeOpacity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Expected finite opacity')
  return Math.min(1, Math.max(0.2, value))
}

export function isBounds(value: unknown): value is Bounds {
  if (!value || typeof value !== 'object') return false
  const b = value as Record<string, unknown>
  return ['x', 'y', 'width', 'height'].every(key => Number.isSafeInteger(b[key])) &&
    Math.abs(b.x as number) <= 1_000_000 && Math.abs(b.y as number) <= 1_000_000 &&
    (b.width as number) > 0 && (b.width as number) <= 16_384 &&
    (b.height as number) > 0 && (b.height as number) <= 16_384
}

export function parseWindowState(value: unknown): SavedWindowState {
  if (!value || typeof value !== 'object') throw new Error('Invalid window settings')
  const state = value as Record<string, unknown>
  if (state.version !== 1 || typeof state.alwaysOnTop !== 'boolean' ||
      (state.startInTray !== undefined && typeof state.startInTray !== 'boolean') ||
      typeof state.maximized !== 'boolean' || (state.bounds !== undefined && !isBounds(state.bounds)) ||
      (state.captureProtection !== undefined && typeof state.captureProtection !== 'boolean') ||
      (state.highlightAssist !== undefined && typeof state.highlightAssist !== 'boolean')) {
    throw new Error('Invalid window settings')
  }
  return {
    version: 1, alwaysOnTop: state.alwaysOnTop, maximized: state.maximized,
    startInTray: state.startInTray === undefined ? true : state.startInTray as boolean,
    opacity: state.opacity === undefined ? 1 : normalizeOpacity(state.opacity),
    shortcut: state.shortcut === undefined ? DEFAULT_SHORTCUT : parseShortcut(state.shortcut),
    captureProtection: state.captureProtection === undefined ? false : state.captureProtection as boolean,
    highlightAssist: state.highlightAssist === undefined ? false : state.highlightAssist as boolean,
    windowsAssist: windowsAssistPreferences(state.windowsAssist === undefined ? DEFAULT_WINDOWS_ASSIST : state.windowsAssist),
    ...(state.bounds ? { bounds: { ...state.bounds as Bounds } } : {})
  }
}

// Work areas are in Electron's device-independent pixels; primary display goes first.
export function fitWindowBounds(saved: Bounds | undefined, workAreas: Bounds[]): Bounds {
  if (!workAreas.length || workAreas.some(area => !isBounds(area))) throw new Error('No usable display')
  const initial = saved && isBounds(saved) ? saved : {
    x: workAreas[0].x + Math.round((workAreas[0].width - 920) / 2),
    y: workAreas[0].y + Math.round((workAreas[0].height - 680) / 2), width: 920, height: 680
  }
  let target = workAreas[0]
  let largestIntersection = 0
  for (const area of workAreas) {
    const intersection = Math.max(0, Math.min(initial.x + initial.width, area.x + area.width) - Math.max(initial.x, area.x)) *
      Math.max(0, Math.min(initial.y + initial.height, area.y + area.height) - Math.max(initial.y, area.y))
    if (intersection > largestIntersection) { target = area; largestIntersection = intersection }
  }
  const width = Math.min(target.width, Math.max(MIN_WIDTH, initial.width))
  const height = Math.min(target.height, Math.max(MIN_HEIGHT, initial.height))
  return {
    x: Math.round(Math.min(Math.max(initial.x, target.x), target.x + target.width - width)),
    y: Math.round(Math.min(Math.max(initial.y, target.y), target.y + target.height - height)),
    width, height
  }
}
