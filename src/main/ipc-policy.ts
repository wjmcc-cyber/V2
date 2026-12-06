export function isTrustedWindowSender(
  senderId: number, windowId: number, isMainFrame: boolean, frameUrl: string, expectedUrl: string
): boolean {
  return senderId === windowId && isMainFrame && expectedUrl.length > 0 && frameUrl === expectedUrl
}

export function requireBoolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Expected a boolean')
  return value
}
