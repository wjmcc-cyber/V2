/* global chrome, document, URL */
const site = document.querySelector('#site'), status = document.querySelector('#status')
const enable = document.querySelector('#enable'), pause = document.querySelector('#pause')
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
let origin = null
try {
  const url = new URL(tab.url)
  if (['https:', 'http:'].includes(url.protocol)) origin = url.origin + '/*'
} catch { /* Restricted browser tab. */ }
async function refresh() {
  const state = await chrome.runtime.sendMessage({ type: 'status' })
  site.textContent = origin ? origin.slice(0, -2) : 'This browser page cannot be observed.'
  enable.disabled = !origin || state.sites?.includes(origin)
  pause.disabled = !origin || !state.sites?.includes(origin)
  status.textContent = state.status || state.message
}
enable.addEventListener('click', async () => {
  if (!origin) return
  const granted = await chrome.permissions.request({ origins: [origin] })
  if (!granted) { status.textContent = 'Site access was not granted.'; return }
  const result = await chrome.runtime.sendMessage({ type: 'site', origin, enabled: true })
  await refresh(); status.textContent = result.message
})
pause.addEventListener('click', async () => {
  const result = await chrome.runtime.sendMessage({ type: 'site', origin, enabled: false })
  await refresh(); status.textContent = result.message
})
document.querySelector('#check').addEventListener('click', async () => {
  const result = await chrome.runtime.sendMessage({ type: 'check' })
  status.textContent = result.message
})
await refresh()
