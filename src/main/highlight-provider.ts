import type { WebContents } from 'electron'

// ChatGPT uses a separate textarea in its compact layout. Only accept known
// composer roots, and refuse ambiguous layouts rather than targeting another editor.
function findComposer(): HTMLElement | null {
  const candidates = new Set<HTMLElement>()
  for (const root of document.querySelectorAll('#prompt-textarea,#mobile-composer-prompt')) {
    for (const node of [root, ...root.querySelectorAll('textarea,[contenteditable="true"]')]) {
      if (!(node instanceof HTMLElement) || !node.closest('form')) continue
      if (!(node instanceof HTMLTextAreaElement || node.isContentEditable)) continue
      if (node instanceof HTMLTextAreaElement && (node.disabled || node.readOnly)) continue
      if (!Array.from(node.getClientRects()).some(rect => rect.width > 0 && rect.height > 0)) continue
      if (getComputedStyle(node).visibility !== 'visible') continue
      candidates.add(node)
    }
  }
  return candidates.size === 1 ? [...candidates][0] : null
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
  const ready = await contents.executeJavaScript(`(() => {
    const editor = (${findComposer.toString()})();
    if (!editor) return 'ChatGPT composer is unavailable. Sign in and open a chat first.';
    if (document.querySelector('[data-testid="stop-button"]')) return 'ChatGPT is still answering. Wait before highlighting another question.';
    if ((editor.value || editor.innerText || '').trim()) return 'ChatGPT already contains a draft. It has been preserved; this highlight was not inserted.';
    const form = editor.closest('form');
    if (!form || form.querySelector('img,video,audio,[data-testid="file-thumbnail"],[data-testid="attachment-preview"],button[aria-label^="Remove"]') ||
      Array.from(form.querySelectorAll('input[type="file"]')).some(input => input.files?.length)) return 'ChatGPT has staged content or an unsupported composer. Review it manually first.';
    return null;
  })()`)
  if (ready) throw new Error(String(ready))
  if (!stillEnabled()) throw new Error('Highlight mode was turned off before submission.')
  const inserted = await contents.executeJavaScript(`(() => {
    const editor = (${findComposer.toString()})();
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
  for (let attempt = 0; attempt < 20; attempt++) {
    if (!stillEnabled()) throw new Error('Highlight mode was turned off. A prepared draft may remain; nothing was automatically retried.')
    const result = await contents.executeJavaScript(`(() => {
      const editor = (${findComposer.toString()})();
      const readText = ${composerText.toString()};
      const actual = editor ? readText(editor).replace(/\\r\\n/g, '\\n').trim() : '';
      if (actual !== ${JSON.stringify(prompt.trim())}) return 'changed';
      const form = editor.closest('form');
      if (form?.querySelector('img,video,audio,[data-testid="file-thumbnail"],[data-testid="attachment-preview"],button[aria-label^="Remove"]') ||
        Array.from(form?.querySelectorAll('input[type="file"]') || []).some(input => input.files?.length) || document.querySelector('[data-testid="stop-button"]')) return 'changed';
      const button = form?.querySelector('button[data-testid="send-button"]');
      if (!button || button.disabled || !button.getClientRects().length) return 'wait';
      button.click();
      return 'sent';
    })()`)
    if (result === 'sent') return
    if (result === 'changed') throw new Error('The prepared message changed. It was not automatically sent.')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error('ChatGPT’s Send control is unavailable. A prepared draft may remain; review it manually. No automatic retry was made.')
}
