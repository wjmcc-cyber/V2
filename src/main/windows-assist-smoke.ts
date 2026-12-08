import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import type { OverlayWindow } from './overlay.ts'

async function until(check: () => Promise<boolean> | boolean, label: string): Promise<void> {
  const deadline = Date.now() + 20_000
  while (!await check()) {
    if (Date.now() > deadline) throw new Error(`Windows reading smoke timed out: ${label}`)
    await new Promise(resolve => setTimeout(resolve, 100))
  }
}

export async function checkWindowsReading(overlay: OverlayWindow): Promise<void> {
  const fixture = process.argv.find(arg => arg.startsWith('--smoke-windows-fixture='))?.slice('--smoke-windows-fixture='.length)
  assert.ok(fixture)
  const remote = overlay.provider.view.webContents
  await until(() => overlay.provider.getState().status === 'ready', 'provider ready')
  await remote.executeJavaScript(`(() => {
    const form=document.createElement('form'); form.innerHTML='<div id="prompt-textarea" contenteditable="true"></div><button type="button" data-testid="send-button">Send</button>';
    document.body.append(form); window.__windowsQuestions=[];
    form.querySelector('button').addEventListener('click',()=>{const editor=form.querySelector('[contenteditable]');window.__windowsQuestions.push(editor.innerText);editor.innerHTML=''});
  })()`)
  assert.equal(overlay.windowsAssist.state().enabled, false)
  const options = { enabled: true, ocr: true, apps: [{ name: 'Synthetic Windows fixture', path: fixture }] }
  const local = overlay.window.webContents
  assert.equal(await local.executeJavaScript("window.contextOverlay.setWindowsAssist('true').then(()=>false,()=>true)"), true)
  await local.executeJavaScript(`window.contextOverlay.setWindowsAssist(${JSON.stringify({ ...options, enabled: false })})`)
  overlay.setSettingsOpen(true)
  await until(async () => await local.executeJavaScript("document.querySelector('#windows-reading-enabled')?.disabled") === false, 'permission enables Windows checkbox')
  await local.executeJavaScript("document.querySelector('#windows-reading-enabled').click()")
  await until(() => overlay.windowsAssist.state().running, 'native helper ready')
  overlay.window.show(); overlay.window.focus()
  const child = spawn(fixture, [dirname(fixture)], { stdio: 'ignore' })
  const count = (): Promise<number> => remote.executeJavaScript('window.__windowsQuestions.length')
  try {
    try { await until(async () => await count() === 1, 'real UI Automation selection automatically submits') }
    catch { const state=overlay.windowsAssist.state(); const focus=await readFile(join(dirname(fixture),'fixture-focus.txt'),'utf8').catch(()=>'unknown'); throw new Error(`Windows fixture selection failed: focus=${focus}; active=${state.activeApp}; running=${state.running}; status=${state.status}; error=${state.error}`) }
    assert.ok(String(await remote.executeJavaScript('window.__windowsQuestions[0]')).includes('What is 2 plus 2?'))
    await until(async () => await readFile(join(dirname(fixture), 'fixture-focus.txt'), 'utf8') === 'focused', 'selection submission preserves native app focus')
    const apps: { path: string }[] = await local.executeJavaScript('window.contextOverlay.listWindowsApps()')
    assert.ok(apps.some(app => app.path.toLowerCase() === fixture.toLowerCase()), 'picker lists the open native fixture')
    await writeFile(join(dirname(fixture), 'fixture-command.txt'), 'password')
    await new Promise(resolve => setTimeout(resolve, 1400))
    assert.equal(await count(), 1, 'password selection is excluded')
    await writeFile(join(dirname(fixture), 'fixture-command.txt'), 'selection')
    await until(async () => await count() === 2, 'second native selection submits')
    await writeFile(join(dirname(fixture), 'fixture-command.txt'), 'clear')
    await new Promise(resolve => setTimeout(resolve, 400))
    assert.equal(overlay.windowsAssist.state().ocrShortcut, 'Ctrl+Alt+O')
    await overlay.windowsAssist.readScreen()
    assert.equal(await count(), 3, overlay.windowsAssist.state().error || 'real local Windows OCR automatically submits')
    const question = String(await remote.executeJavaScript('window.__windowsQuestions[2]'))
    assert.ok(question.includes('recognized locally from the active app window'))
    assert.equal(question.includes('SYNTHETIC-PASSWORD-MUST-NOT-BE-SENT'), false)
    await until(async () => await readFile(join(dirname(fixture), 'fixture-focus.txt'), 'utf8') === 'focused', 'OCR submission preserves native app focus')
    await local.executeJavaScript(`window.contextOverlay.setWindowsAssist(${JSON.stringify({ ...options, enabled: false })})`)
    assert.equal(overlay.windowsAssist.state().running, false)
    assert.equal(overlay.windowsAssist.state().ocrShortcut, null)
    await overlay.windowsAssist.readScreen()
    assert.equal(await count(), 3, 'disabled mode cannot capture or send')
    console.log('Windows reading passed: real native selection, app picker metadata, password exclusion, local active-window OCR, automatic submission and disable/shortcut cleanup. Synthetic content only.')
  } finally {
    overlay.windowsAssist.stop()
    child.kill()
  }
}
