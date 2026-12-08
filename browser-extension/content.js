/* global chrome, window, document, setTimeout, clearTimeout, crypto */
(() => {
  if (window.__contextOverlayHighlights) return
  window.__contextOverlayHighlights = true
  let enabled = false, timer, last = ''
  const editSelector = 'input,textarea,[contenteditable]:not([contenteditable="false"]),[role="textbox"]'
  const editable = node => !node ? false : node.nodeType === 1 ? !!node.closest(editSelector) : editable(node.parentElement)
  const update = () => { void chrome.runtime.sendMessage({ type: 'observe' }).then(state => { enabled = state.ok }).catch(() => { enabled = false }) }
  chrome.runtime.onMessage.addListener(message => { if (message?.type === 'site-mode') { enabled = message.enabled; clearTimeout(timer); last = '' } })
  window.addEventListener('focus', update)
  update()
  document.addEventListener('selectionchange', () => {
    if (!enabled || editable(document.activeElement)) return
    if (window.getSelection()?.isCollapsed) { clearTimeout(timer); last = '' }
  })
  const completed = event => {
    if (!event.isTrusted || !enabled || !document.hasFocus() || editable(event.target)) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (!enabled || !document.hasFocus()) return
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed || editable(selection.anchorNode) || editable(selection.focusNode)) return
      const text = selection.toString().trim()
      if (text.length < 3 || text.length > 8_000 || text === last) return
      for (let index = 0; index < selection.rangeCount; index++) {
        if (selection.getRangeAt(index).cloneContents().querySelector(editSelector)) return
      }
      last = text
      void chrome.runtime.sendMessage({ type: 'selection', request: { id: crypto.randomUUID(), text } }).catch(() => {})
    }, 700)
  }
  document.addEventListener('pointerup', completed, true)
  document.addEventListener('keyup', event => { if (event.key === 'Shift' || event.key.startsWith('Arrow') || event.key.toLowerCase() === 'a') completed(event) }, true)
})()
