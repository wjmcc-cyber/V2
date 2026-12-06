import type { Bounds } from './window-state.ts'

export const CHATGPT_URL = 'https://chatgpt.com/'
export const CHATGPT_PARTITION = 'persist:context-overlay-chatgpt'
const CHATGPT_HOSTS = new Set(['chatgpt.com', 'www.chatgpt.com'])
const SIGN_IN_HOSTS = new Set([
  'auth.openai.com', 'auth0.openai.com',
  'login.microsoftonline.com', 'login.live.com',
  'appleid.apple.com', 'account.apple.com'
])

export function safeHttpsUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || value.length > 8192) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
    return url
  } catch { return null }
}

export function validateFixtureOrigin(value: string): string {
  const url = new URL(value)
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Invalid test fixture origin')
  }
  return url.origin
}

export function providerDestination(value: string, fixtureOrigin?: string): 'chatgpt' | 'sign-in' | 'restricted-sign-in' | 'external' | 'blocked' {
  if (fixtureOrigin) {
    try {
      if (new URL(value).origin === validateFixtureOrigin(fixtureOrigin)) return 'chatgpt'
    } catch { /* Apply the production policy to everything else. */ }
  }
  const url = safeHttpsUrl(value)
  if (!url) return 'blocked'
  if (CHATGPT_HOSTS.has(url.hostname)) return 'chatgpt'
  if (url.hostname === 'accounts.google.com') return 'restricted-sign-in'
  if (SIGN_IN_HOSTS.has(url.hostname)) return 'sign-in'
  return 'external'
}

export function providerViewBounds(value: unknown, contentSize: number[]): Bounds | null {
  if (!value || typeof value !== 'object') throw new Error('Invalid browser bounds')
  const bounds = value as Record<string, unknown>
  if (!['x', 'y', 'width', 'height'].every(key => Number.isSafeInteger(bounds[key]))) throw new Error('Invalid browser bounds')
  const { x, y, width, height } = bounds as unknown as Bounds
  if (x < 0 || y < 0 || width < 0 || height < 0 || x > contentSize[0] || y > contentSize[1] ||
      width > contentSize[0] + 1 || height > contentSize[1] + 1) throw new Error('Browser bounds exceed window')
  if (!width || !height) return null
  return { x, y, width: Math.max(0, Math.min(width, contentSize[0] - x)), height: Math.max(0, Math.min(height, contentSize[1] - y)) }
}
