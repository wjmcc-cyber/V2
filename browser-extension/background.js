/* global chrome, URL */
const HOST = 'com.context_overlay_v2.highlights'

async function sites() { return (await chrome.storage.local.get({ sites: [] })).sites }
async function native(message) {
  try { return await chrome.runtime.sendNativeMessage(HOST, message) }
  catch { return { ok: false, message: 'Chrome helper is not connected. Run the one-time Windows setup and enable highlight mode in Context Overlay V2.' } }
}
async function allowed(sender) {
  if (!sender.tab?.active || sender.frameId !== 0 || !(await chrome.windows.get(sender.tab.windowId)).focused) return false
  try {
    const origin = new URL(sender.url).origin + '/*'
    return (await sites()).includes(origin) && await chrome.permissions.contains({ origins: [origin] })
  } catch { return false }
}
async function register() {
  await chrome.scripting.unregisterContentScripts({ ids: ['highlight-observer'] }).catch(() => {})
  const matches = []
  for (const site of await sites()) if (await chrome.permissions.contains({ origins: [site] })) matches.push(site)
  if (matches.length) await chrome.scripting.registerContentScripts([{ id: 'highlight-observer', matches, js: ['content.js'], runAt: 'document_idle', allFrames: false }])
}

chrome.runtime.onInstalled.addListener(() => { void register() })
chrome.runtime.onStartup.addListener(() => { void register() })
chrome.permissions.onRemoved.addListener(() => { void register() })
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  void (async () => {
    if (sender.id !== chrome.runtime.id) return { ok: false, message: 'Unknown sender.' }
    if (sender.tab) {
      if (message?.type === 'observe') return { ok: await allowed(sender) }
      if (message?.type !== 'selection' || !await allowed(sender)) return { ok: false, message: 'Highlights are paused on this site.' }
      if (typeof message.request?.text !== 'string' || message.request.text.length > 8_000) return { ok: false, message: 'Highlight at most 8,000 characters.' }
      const result = await native({ type: 'selection', request: message.request })
      await chrome.action.setBadgeText({ text: result.ok ? 'SENT' : '!' })
      await chrome.action.setBadgeBackgroundColor({ color: result.ok ? '#236949' : '#a75524' })
      await chrome.storage.session.set({ status: result.message })
      return result
    }
    if (sender.url !== chrome.runtime.getURL('popup.html')) return { ok: false, message: 'Unknown control.' }
    if (message?.type === 'status') return { ok: true, sites: await sites(), status: (await chrome.storage.session.get('status')).status || 'No highlight sent in this browser session.' }
    if (message?.type === 'check') return native({ type: 'ping' })
    if (message?.type === 'site' && typeof message.origin === 'string' && typeof message.enabled === 'boolean') {
      const parsed = new URL(message.origin.slice(0, -2))
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.origin + '/*' !== message.origin) return { ok: false, message: 'Unsupported site.' }
      const previous = await sites()
      if (message.enabled && !await chrome.permissions.contains({ origins: [message.origin] })) return { ok: false, message: 'Site access was not granted.' }
      await chrome.storage.local.set({ sites: message.enabled ? [...new Set([...previous, message.origin])] : previous.filter(site => site !== message.origin) })
      await register()
      const tabs = await chrome.tabs.query({ url: [message.origin] })
      for (const tab of tabs) {
        if (!tab.id) continue
        if (message.enabled) await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] }).catch(() => {})
        await chrome.tabs.sendMessage(tab.id, { type: 'site-mode', enabled: message.enabled }).catch(() => {})
      }
      return { ok: true, message: message.enabled ? 'Enabled on this site. Completed highlights will be sent automatically.' : 'Paused on this site.' }
    }
    return { ok: false, message: 'Unsupported request.' }
  })().then(respond).catch(() => respond({ ok: false, message: 'The browser helper could not complete this action.' }))
  return true
})
