import type { WebContents } from 'electron'

// ChatGPT uses a separate textarea in its compact layout. Only accept known
// composer roots, and refuse ambiguous layouts rather than targeting another editor.
function inspectComposer(): { editor: HTMLElement | null; container: Element | null; reason: string } {
  const candidates = new Map<HTMLElement, Element>()
  const containerSelector = '[data-testid="composer"],[data-testid="composer-form"],#composer-background,[data-type="unified-composer"]'
  const sendSelector = 'button[data-testid="send-button"],button#composer-submit-button,button[aria-label="Send prompt"],button[aria-label="Send message"],button[aria-label="Send"]'
  // Exact provider labels cover revisions that change IDs. Never fall back to an
  // arbitrary textbox (search, Canvas and other editors can coexist with chat).
  const selectors = ['#prompt-textarea', '#mobile-composer-prompt']
  for (const tag of ['textarea', '[contenteditable]:not([contenteditable="false"])']) {
    for (const attribute of ['placeholder', 'data-placeholder', 'aria-label']) {
      for (const label of ['Ask ChatGPT', 'Ask anything', 'Chat with ChatGPT']) selectors.push(`${tag}[${attribute}="${label}"]`)
    }
  }
  // A multiline rich editor must also have a provider-specific Send control in
  // its own composer. This supports editor-library changes without choosing search.
  for (const node of document.querySelectorAll('[role="textbox"][contenteditable][aria-multiline="true"]')) {
    const container = node.closest('form') || node.closest(containerSelector)
    if (container?.querySelector(sendSelector)) selectors.push('[role="textbox"][contenteditable][aria-multiline="true"]')
  }
  const roots = document.querySelectorAll(selectors.join(','))
  let editable = 0
  let visible = 0
  for (const root of roots) {
    for (const node of [root, ...root.querySelectorAll('textarea,[contenteditable]:not([contenteditable="false"])')]) {
      if (!(node instanceof HTMLElement)) continue
      if (!(node instanceof HTMLTextAreaElement || node.isContentEditable)) continue
      if (node instanceof HTMLTextAreaElement && (node.disabled || node.readOnly)) continue
      editable++
      if (!Array.from(node.getClientRects()).some(rect => rect.width > 0 && rect.height > 0)) continue
      if (getComputedStyle(node).visibility !== 'visible') continue
      visible++
      // The Send control can be a sibling of the inner composer background.
      // Prefer the actual form so those controls remain in scope.
      const container = node.closest('form') || node.closest(containerSelector)
      if (!container) continue
      // Unlabelled rich editors require a local Send control even when another
      // multiline editor elsewhere caused the selector to be registered.
      const labelled = node.matches('#prompt-textarea,#mobile-composer-prompt') ||
        ['placeholder', 'data-placeholder', 'aria-label'].some(attribute => ['Ask ChatGPT', 'Ask anything', 'Chat with ChatGPT'].includes(node.getAttribute(attribute) || '')) || root !== node
      if (!labelled && !container.querySelector(sendSelector)) continue
      candidates.set(node, container)
    }
  }
  if (candidates.size === 1) {
    const [editor, container] = [...candidates][0]
    return { editor, container, reason: '' }
  }
  // Structural status only: no draft, message, page text, URL or account data.
  const reason = candidates.size > 1 ? 'multiple visible message boxes' :
    visible ? 'message box has no supported composer container' : editable ? 'message box is hidden' :
      roots.length ? 'message box is not editable' : 'no recognized message box'
  return { editor: null, container: null, reason }
}

function inspectSendControl(container: Element | null): { button: HTMLButtonElement | null; reason: string } {
  if (!container) return { button: null, reason: 'missing composer container' }
  const visible = (node: Element): boolean => Array.from(node.getClientRects()).some(rect => rect.width > 0 && rect.height > 0) && getComputedStyle(node).visibility === 'visible'
  const known = Array.from(container.querySelectorAll<HTMLButtonElement>('button[data-testid="send-button"],button#composer-submit-button,button[aria-label="Send prompt"],button[aria-label="Send message"],button[aria-label="Send"]')).filter(visible)
  // Only an explicit submit button in the recognized composer's own form is a
  // fallback. Never submit via an arbitrary button, Enter key or another form.
  const candidates = (known.length ? known : container.matches('form') ? Array.from(container.querySelectorAll<HTMLButtonElement>('button[type="submit"]')) : []).filter(button =>
    (container.matches('form') ? button.form === container : button.form === null) && visible(button))
  if (candidates.length !== 1) return { button: null, reason: candidates.length > 1 ? 'multiple Send controls' : 'no visible Send control' }
  const button = candidates[0]
  if (button.disabled || button.getAttribute('aria-disabled') === 'true' || button.hasAttribute('data-disabled')) return { button: null, reason: 'Send control is disabled' }
  return { button, reason: 'ready' }
}

// Read-only connection diagnostics. Enumerate control types and fixed booleans,
// never values, innerText, HTML, arbitrary labels/IDs, messages or account details.
export async function highlightConnectionStatus(contents: WebContents): Promise<string> {
  return contents.executeJavaScript(`(() => {
    const {editor,container,reason} = (${inspectComposer.toString()})();
    if (editor) {
      const send = (${inspectSendControl.toString()})(container);
      return 'Connected (adapter 4). ChatGPT message box recognized. Send control: ' + send.reason + '. No draft or conversation content was read; nothing was sent.';
    }
    const controls = Array.from(document.querySelectorAll('textarea,[contenteditable]:not([contenteditable="false"]),[role="textbox"]')).slice(0,8).map(node => {
      const tag = ['TEXTAREA','DIV','P'].includes(node.tagName) ? node.tagName : 'OTHER';
      const kind = node.getAttribute('contenteditable') === 'plaintext-only' ? 'plain' : node.isContentEditable ? 'rich' : 'text';
      const visible = Array.from(node.getClientRects()).some(rect => rect.width > 0 && rect.height > 0) && getComputedStyle(node).visibility === 'visible';
      const labelled = ['aria-label','placeholder','data-placeholder'].some(attr => ['Ask ChatGPT','Ask anything','Chat with ChatGPT'].includes(node.getAttribute(attr)));
      return tag + '/' + kind + '/visible=' + Number(visible) + '/textbox=' + Number(node.getAttribute('role') === 'textbox') + '/multiline=' + Number(node.getAttribute('aria-multiline') === 'true') + '/form=' + Number(!!node.closest('form')) + '/label=' + Number(labelled);
    });
    return 'Connected (adapter 4), but ' + reason + '. Controls: ' + (controls.join('; ') || 'none') + '. Frames=' + document.querySelectorAll('iframe').length + '. Read-only check: no content read or sent.';
  })()`)
}

function composerText(editor: Element): string {
  if (editor instanceof HTMLTextAreaElement) return editor.value
  const read = (node: Node): string => {
    if (node.nodeType === 3) return node.nodeValue || ''
    if (node.nodeName === 'BR') return (node as Element).classList.contains('ProseMirror-trailingBreak') ? '' : '\n'
    return Array.from(node.childNodes).map((child, index) => {
      const block = /^(DIV|P|LI|PRE)$/.test(child.nodeName)
      const emptyLine = block && child.childNodes.length === 1 && child.firstChild?.nodeName === 'BR'
      return (block && index > 0 ? '\n' : '') + (emptyLine ? '' : read(child))
    }).join('')
  }
  return read(editor)
}

// Only used on the guarded ChatGPT view. No message content is evaluated as code.
export async function submitHighlight(contents: WebContents, prompt: string, stillEnabled: () => boolean): Promise<void> {
  // Restoring the overlay or closing settings can briefly reflow the website.
  // Wait only before preparing a draft; never retry insertion or clicking Send.
  let ready: { missing: boolean; error: string | null } = { missing: true, error: null }
  for (let attempt = 0; attempt < 20; attempt++) {
    if (!stillEnabled()) throw new Error('Highlight mode was turned off before submission.')
    ready = await contents.executeJavaScript(`(() => {
    const {editor, container:form, reason} = (${inspectComposer.toString()})();
    if (!editor) return {missing:true, error:'ChatGPT message box unavailable (adapter 4: ' + reason + '). Use Check app connection for the read-only control report.'};
    const check = () => {
    if (document.querySelector('[data-testid="stop-button"]')) return 'ChatGPT is still answering. Wait before highlighting another question.';
    if ((editor.value || editor.innerText || '').trim()) return 'ChatGPT already contains a draft. It has been preserved; this highlight was not inserted.';
    if (!form || form.querySelector('img,video,audio,[data-testid="file-thumbnail"],[data-testid="attachment-preview"],button[aria-label^="Remove"]') ||
      Array.from(form.querySelectorAll('input[type="file"]')).some(input => input.files?.length)) return 'ChatGPT has staged content or an unsupported composer. Review it manually first.';
    return null;
    };
    return {missing:false,error:check()};
  })()`)
    if (!ready.missing) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  if (ready.error) throw new Error(ready.error)
  if (!stillEnabled()) throw new Error('Highlight mode was turned off before submission.')
  const inserted = await contents.executeJavaScript(`(() => {
    const {editor} = (${inspectComposer.toString()})();
    if (!editor || (editor.value || editor.innerText || '').trim()) return false;
    editor.focus({preventScroll:true});
    const text = ${JSON.stringify(prompt)};
    if (editor.matches('textarea')) {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(editor, text);
      editor.dispatchEvent(new InputEvent('input', {bubbles:true, inputType:'insertText', data:text}));
    } else {
      const range = document.createRange(); range.selectNodeContents(editor); range.collapse(false);
      const selection = document.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      if (!document.execCommand('insertText', false, text)) return false;
    }
    return true;
  })()`)
  if (!inserted) throw new Error('The ChatGPT composer changed; the existing content was preserved.')
  // Give the site's own input handlers time to update the Send button.
  let sendReason = 'no visible Send control'
  for (let attempt = 0; attempt < 50; attempt++) {
    if (!stillEnabled()) throw new Error('Highlight mode was turned off. A prepared draft may remain; nothing was automatically retried.')
    const result = await contents.executeJavaScript(`(() => {
      const {editor, container:form} = (${inspectComposer.toString()})();
      const readText = ${composerText.toString()};
      const actual = editor ? readText(editor).replace(/\\r\\n/g, '\\n').trim() : '';
      if (actual !== ${JSON.stringify(prompt.trim())}) return 'changed';
      if (form?.querySelector('img,video,audio,[data-testid="file-thumbnail"],[data-testid="attachment-preview"],button[aria-label^="Remove"]') ||
        Array.from(form?.querySelectorAll('input[type="file"]') || []).some(input => input.files?.length) || document.querySelector('[data-testid="stop-button"]')) return 'changed';
      const {button,reason} = (${inspectSendControl.toString()})(form);
      if (!button) return 'wait:' + reason;
      button.click();
      return 'sent';
    })()`)
    if (result === 'sent') return
    if (result === 'changed') throw new Error('The prepared message changed. It was not automatically sent.')
    if (typeof result === 'string' && result.startsWith('wait:')) sendReason = result.slice(5)
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error(`ChatGPT’s Send control is unavailable (adapter 4: ${sendReason}). A prepared draft may remain; review it manually. No automatic retry was made.`)
}
