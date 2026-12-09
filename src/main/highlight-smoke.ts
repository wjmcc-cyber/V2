import assert from 'node:assert/strict'
import { BrowserWindow, app } from 'electron'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import type { OverlayWindow } from './overlay.ts'
import { highlightConnectionStatus, submitHighlight } from './highlight-provider.ts'

async function until(check: () => boolean | Promise<boolean>, label: string): Promise<void> {
  const deadline = Date.now() + 5_000
  while (!await check()) {
    if (Date.now() > deadline) throw new Error(`Highlight smoke timed out: ${label}`)
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

export async function checkHighlights(overlay: OverlayWindow): Promise<void> {
  const local = overlay.window.webContents
  const remote = overlay.provider.view.webContents
  const originalId = remote.id
  await until(() => overlay.provider.getState().status === 'ready', 'fixture ready')
  await remote.executeJavaScript(`(() => {
    const form = document.createElement('form');
    form.innerHTML = '<div id="prompt-textarea" contenteditable="true" role="textbox"></div><input hidden type="file" data-testid="file-upload"><button type="button" data-testid="send-button">Send</button>';
    document.body.append(form);
    window.__highlightSent = [];
    form.querySelector('button').addEventListener('click', () => {
      const editor = form.querySelector('textarea') || form.querySelector('[contenteditable]');
      window.__highlightSent.push(editor.value ?? editor.innerText);
      if (editor.tagName === 'TEXTAREA') editor.value = ''; else editor.innerHTML = '';
    });
  })()`)
  overlay.setSettingsOpen(true)
  await local.executeJavaScript("document.querySelector('#highlight-assist').click()")
  await until(() => overlay.highlights.state().enabled, 'actual UI enables local bridge')
  assert.equal(await local.executeJavaScript("window.contextOverlay.setHighlightAssist('true').then(() => false, () => true)"), true)

  const manifest = JSON.parse(await readFile(join(app.getAppPath(), 'browser-extension/manifest.json'), 'utf8'))
  const digest = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest().subarray(0, 16)
  const id = [...digest].map(byte => 'abcdefghijklmnop'[byte >> 4] + 'abcdefghijklmnop'[byte & 15]).join('')
  const nativeRequest = (requestId: string, text: string): Promise<{ ok: boolean; message: string }> => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(app.getAppPath(), 'browser-host/native-host.mjs'),
      `--config=${join(app.getPath('userData'), 'highlight-bridge.json')}`, `chrome-extension://${id}/`], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true
    })
    const body = Buffer.from(JSON.stringify({ type: 'selection', request: { id: requestId, text } }))
    const header = Buffer.alloc(4); header.writeUInt32LE(body.length)
    const timer = setTimeout(() => { child.kill(); reject(new Error('Native helper timed out.')) }, 14_000)
    let response = Buffer.alloc(0)
    child.stdout.on('data', data => { response = Buffer.concat([response, data]) })
    child.on('error', error => { clearTimeout(timer); reject(error) })
    child.on('exit', () => {
      clearTimeout(timer)
      try {
        assert.ok(response.length >= 4)
        assert.equal(response.readUInt32LE(), response.length - 4)
        resolve(JSON.parse(response.subarray(4).toString('utf8')))
      } catch (error) { reject(error) }
    })
    child.stdin.end(Buffer.concat([header, body]))
  })

  const browser = new BrowserWindow({ width: 500, height: 400, show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
  try {
    await browser.loadURL('data:text/html,<h1>Synthetic active browser tab</h1>')
    browser.show(); browser.focus()
    await until(() => browser.isFocused(), 'synthetic browser has focus')
    overlay.hide()
    const result = await nativeRequest('synthetic-request-001', 'What is 2 plus 2?')
    assert.equal(result.ok, true, result.message)
    assert.equal(overlay.window.isVisible(), false, 'automatic highlight leaves the overlay hidden')
    assert.equal(overlay.getState().settingsOpen, true, 'automatic highlight preserves Settings')
    assert.equal(browser.isFocused(), true, 'hidden overlay does not take foreground focus')
    assert.equal(remote.id, originalId)
    assert.equal(await remote.executeJavaScript('window.__highlightSent.length'), 1)
    await remote.executeJavaScript(`(() => {
      document.querySelector('#prompt-textarea').hidden = true;
      const editor = document.createElement('textarea'); editor.id = 'mobile-composer-prompt';
      editor.placeholder = 'Ask ChatGPT'; document.querySelector('form').prepend(editor);
    })()`)
    assert.equal((await nativeRequest('synthetic-mobile-001', 'Explain a compact message box.')).ok, true)
    assert.equal(await remote.executeJavaScript('window.__highlightSent.length'), 2, 'visible compact composer works beside hidden desktop editor')
    await remote.executeJavaScript("document.querySelector('#mobile-composer-prompt').value='Existing compact draft'")
    assert.equal((await nativeRequest('synthetic-mobile-002', 'Explain a different compact selection.')).ok, false)
    assert.equal(await remote.executeJavaScript("document.querySelector('#mobile-composer-prompt').value"), 'Existing compact draft')
    await remote.executeJavaScript("const editor=document.querySelector('textarea'); editor.value=''; editor.id='changed-provider-id'")
    assert.equal((await nativeRequest('synthetic-label-001', 'Explain a labeled message box.')).ok, true)
    assert.ok(String(await remote.executeJavaScript('window.__highlightSent[2]')).includes('Explain a labeled message box.'))
    await remote.executeJavaScript("document.querySelector('#prompt-textarea').hidden=false")
    const ambiguous = await nativeRequest('synthetic-ambiguous-001', 'Do not send to either message box.')
    assert.equal(ambiguous.ok, false)
    assert.ok(ambiguous.message.includes('multiple visible message boxes'))
    assert.equal(await remote.executeJavaScript('window.__highlightSent.length'), 3)
    await remote.executeJavaScript("document.querySelector('#prompt-textarea').hidden=true; document.querySelector('textarea').placeholder='Unrelated search editor'")
    const unrelated = await nativeRequest('synthetic-unrelated-001', 'Do not send into an unrelated editor.')
    assert.equal(unrelated.ok, false)
    assert.ok(unrelated.message.includes('message box is hidden'), unrelated.message)
    assert.equal(await remote.executeJavaScript("document.querySelector('textarea').value"), '')
    await remote.executeJavaScript("document.querySelector('textarea').remove(); setTimeout(() => { document.querySelector('#prompt-textarea').hidden=false }, 250)")
    assert.equal((await nativeRequest('synthetic-reflow-001', 'Explain a message box after layout settles.')).ok, true)
    assert.equal(await remote.executeJavaScript('window.__highlightSent.length'), 4, 'brief layout delay is tolerated before preparing a message')
    await remote.executeJavaScript('window.__highlightSent.splice(1)')
    await remote.executeJavaScript(`document.querySelector('#prompt-textarea').innerHTML=''; const image=document.createElement('img'); image.dataset.testid='attachment-preview'; document.querySelector('form').append(image)`)
    assert.equal((await nativeRequest('synthetic-request-005', 'Explain this unrelated selection.')).ok, false)
    assert.equal(await remote.executeJavaScript('window.__highlightSent.length'), 1, 'staged image is not sent with an automatic highlight')
    await remote.executeJavaScript("document.querySelector('form img').remove()")
    assert.ok(String(await remote.executeJavaScript('window.__highlightSent[0]')).includes('What is 2 plus 2?'))
    assert.equal(browser.isFocused(), true, 'automatic question keeps focus in the original browser')
    assert.equal((await nativeRequest('synthetic-request-002', 'What is 2 plus 2?')).ok, true)
    assert.equal(await remote.executeJavaScript('window.__highlightSent.length'), 1, 'same selection is not submitted twice')
    await remote.executeJavaScript("document.querySelector('#prompt-textarea').innerText='Existing synthetic draft'")
    assert.equal((await nativeRequest('synthetic-request-003', 'What is a variable cost?')).ok, false)
    assert.equal(await remote.executeJavaScript("document.querySelector('#prompt-textarea').innerText"), 'Existing synthetic draft')
    assert.equal(await remote.executeJavaScript('window.__highlightSent.length'), 1)
    await local.executeJavaScript('window.contextOverlay.setHighlightAssist(false)')
    assert.equal((await nativeRequest('synthetic-request-004', 'What is a fixed cost?')).ok, false)
    assert.equal(await remote.executeJavaScript('window.__highlightSent.length'), 1)
    // New editor-library variants and read-only diagnostics are tested directly
    // against the isolated renderer; no live account or webpage content is used.
    await remote.executeJavaScript(`(() => {
      const editor=document.querySelector('#prompt-textarea'); editor.innerHTML='';
      editor.id='new-editor-library'; editor.contentEditable='plaintext-only'; editor.setAttribute('aria-label','Ask ChatGPT');
      Object.defineProperty(editor,'innerText',{configurable:true,get(){throw new Error('Diagnostics must not read draft text')}});
      Object.defineProperty(editor,'value',{configurable:true,get(){throw new Error('Diagnostics must not read values')}});
    })()`)
    const recognized = await highlightConnectionStatus(remote)
    assert.ok(recognized.includes('message box recognized'), recognized)
    await remote.executeJavaScript("(() => { const editor=document.querySelector('[contenteditable]'); delete editor.innerText; delete editor.value })()")
    await submitHighlight(remote, 'Synthetic plaintext editor question.', () => true)
    assert.equal(await remote.executeJavaScript('window.__highlightSent[1]'), 'Synthetic plaintext editor question.')
    await remote.executeJavaScript(`(() => {
      document.querySelector('form').remove();
      const container=document.createElement('div'); container.id='composer-background';
      container.innerHTML='<div contenteditable="plaintext-only" role="textbox" aria-multiline="true"></div><button aria-label="Send prompt">Send</button>';
      document.body.append(container);
      container.querySelector('button').addEventListener('click',()=>{
        const editor=container.querySelector('[contenteditable]'); window.__highlightSent.push(editor.innerText); editor.innerHTML='';
      });
    })()`)
    await submitHighlight(remote, 'Synthetic semantic editor without a form.', () => true)
    assert.equal(await remote.executeJavaScript('window.__highlightSent[2]'), 'Synthetic semantic editor without a form.')
    await remote.executeJavaScript(`(() => {
      document.querySelector('#composer-background').remove();
      const form=document.createElement('form');
      form.innerHTML='<div id="composer-background"><div contenteditable="plaintext-only" aria-label="Ask ChatGPT"></div></div><button type="button" aria-label="Send" aria-disabled="true">Send</button><button type="button" aria-label="Use voice">Voice</button>';
      document.body.append(form); window.__sendVariants=[];
      form.addEventListener('submit',event=>event.preventDefault());
      form.querySelector('button').addEventListener('click',event=>{
        event.preventDefault(); const editor=form.querySelector('[contenteditable]');
        window.__sendVariants.push(editor.innerText); editor.innerHTML='';
      });
      form.querySelector('[contenteditable]').addEventListener('input',()=>{
        window.__sendEnableTimer=setTimeout(()=>form.querySelector('button').removeAttribute('aria-disabled'),2300);
      },{once:true});
    })()`)
    assert.ok((await highlightConnectionStatus(remote)).includes('Send control is disabled'))
    const started = Date.now()
    await submitHighlight(remote, 'Synthetic delayed Send button outside composer background.', () => true)
    assert.ok(Date.now()-started >= 2200, 'waits for aria-disabled Send to enable before clicking')
    assert.equal(await remote.executeJavaScript('window.__sendVariants.length'), 1)
    await remote.executeJavaScript("(() => { const button=document.querySelector('form button'); button.removeAttribute('aria-label'); button.type='submit' })()")
    await submitHighlight(remote, 'Synthetic explicit form submit button.', () => true)
    assert.equal(await remote.executeJavaScript('window.__sendVariants[1]'), 'Synthetic explicit form submit button.')
    await remote.executeJavaScript("(() => { const button=document.querySelector('form button'); button.id='composer-submit-button'; button.type='button' })()")
    await submitHighlight(remote, 'Synthetic composer submit ID.', () => true)
    assert.equal(await remote.executeJavaScript('window.__sendVariants.length'), 3, 'each prepared passage clicks Send exactly once')
    await remote.executeJavaScript(`(() => {
      const button=document.querySelector('form button'); button.disabled=true;
      setTimeout(()=>{document.querySelector('[contenteditable]').innerText='Edited synthetic draft'},150);
    })()`)
    await assert.rejects(submitHighlight(remote, 'Synthetic draft that will be edited.', () => true), /prepared message changed/)
    assert.equal(await remote.executeJavaScript('window.__sendVariants.length'), 3, 'edited draft is never sent')
    await remote.executeJavaScript(`(() => {
      document.querySelector('form').remove();
      const editor=document.createElement('div'); editor.contentEditable='plaintext-only'; editor.setAttribute('role','textbox');
      editor.setAttribute('aria-label','PRIVATE-SYNTHETIC-LABEL'); document.body.append(editor);
      Object.defineProperty(editor,'innerText',{get(){throw new Error('Diagnostics must not read text')}});
      Object.defineProperty(editor,'innerHTML',{get(){throw new Error('Diagnostics must not read HTML')}});
      Object.defineProperty(editor,'value',{get(){throw new Error('Diagnostics must not read values')}});
    })()`)
    const report = await highlightConnectionStatus(remote)
    assert.ok(report.includes('DIV/plain/visible=1/textbox=1/multiline=0/form=0/label=0'), report)
    assert.equal(report.includes('PRIVATE-SYNTHETIC-LABEL'), false, 'diagnostics expose only fixed structural tokens')
    assert.equal(await remote.executeJavaScript('window.__highlightSent.length'), 3, 'connection checks do not send messages')
    await remote.executeJavaScript(`(() => {
      const editor=document.querySelector('[contenteditable]'); editor.setAttribute('aria-multiline','true');
      const form=document.createElement('form'); document.body.append(form); form.append(editor);
      const button=document.createElement('button'); button.type='submit'; form.append(button);
    })()`)
    assert.ok((await highlightConnectionStatus(remote)).includes('but no recognized message box'), 'an arbitrary multiline form is not accepted just because it has a submit button')
    console.log('Native highlight check passed: actual checkbox, authenticated helper/pipe, desktop/compact/labeled composers, layout delay, ambiguous/unrelated editor rejection, preserved browser focus, duplicate protection, draft preservation and disable.')
  } finally {
    await overlay.setHighlightAssist(false)
    browser.destroy()
  }
}
