import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { spawn } from 'node:child_process'
import process from 'node:process'
import { setTimeout, clearTimeout } from 'node:timers'
import { log } from 'node:console'
import { createServer } from 'node:http'
import { fixturePdf, fixturePng } from '../tests/import-fixtures.ts'

const require = createRequire(import.meta.url)
const electron = require('electron')
const live = process.argv.includes('--live')
const capture = process.argv.includes('--capture')
const highlights = process.argv.includes('--highlights-only')
const windowsSetupOnly = process.argv.includes('--windows-setup-only')
const windowsReading = process.argv.includes('--windows-reading') || windowsSetupOnly
const directory = await mkdtemp(join(tmpdir(), 'context-overlay-smoke-'))
const server = createServer((request, response) => {
  if (request.url === '/blocked') {
    response.writeHead(503, { 'Content-Type': 'text/html' })
    response.end('<h1>Synthetic service unavailable</h1>')
    return
  }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'self'; script-src 'none'" })
  response.end(`<!doctype html><html><head><title>Synthetic ChatGPT fixture</title></head><body>
    <h1>${request.url === '/conversation' ? 'Synthetic conversation' : 'Synthetic ChatGPT'}</h1>
    <a id="internal" href="/conversation">Open synthetic conversation</a>
    <a id="popup" href="/popup" target="signin">Open synthetic sign-in</a>
    <a id="external" href="https://example.com/" target="_blank">External link</a>
  </body></html>`)
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const fixtureOrigin = `http://127.0.0.1:${server.address().port}`

async function run(phase) {
  await new Promise((resolve, reject) => {
    const providerArguments = live ? [] : [`--smoke-provider-origin=${fixtureOrigin}`]
    const child = spawn(electron, ['.', `--smoke-test=${phase}`, `--smoke-user-data=${directory}`, `--smoke-windows-fixture=${join(directory, 'windows-reader-fixture.exe')}`, ...(windowsSetupOnly ? ['--smoke-windows-setup-only'] : []), ...providerArguments], {
      stdio: 'inherit', env: { ...process.env, ELECTRON_RENDERER_URL: '' }
    })
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`Electron ${phase} did not exit within 60 seconds`))
    }, 60_000)
    child.once('error', error => { clearTimeout(timer); reject(error) })
    child.once('exit', code => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`Electron ${phase} exited with code ${code}`))
    })
  })
}

try {
  if (live) {
    await run('live')
  } else if (capture) {
    await run('capture')
  } else if (windowsReading) {
    await new Promise((resolve, reject) => {
      const child=spawn(join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),
        ['-NoProfile','-NonInteractive','-File','scripts/Build-WindowsFixture.ps1','-OutputPath',join(directory,'windows-reader-fixture.exe')],{stdio:'inherit',windowsHide:true})
      child.on('error',reject); child.on('exit',code=>code===0?resolve():reject(new Error('Native fixture compilation failed')))
    })
    await writeFile(join(directory, 'window.json'), JSON.stringify({version:1,alwaysOnTop:false,maximized:false,shortcut:'Ctrl+Alt+Shift+F10'}))
    await run('windows-reading')
  } else if (highlights) {
    await writeFile(join(directory, 'window.json'), JSON.stringify({ version: 1, alwaysOnTop: false, maximized: false, shortcut: 'Ctrl+Alt+Shift+F10' }))
    await run('highlights')
  } else {
  const sources = join(directory, 'source-fixtures')
  await mkdir(sources)
  await Promise.all([
    writeFile(join(sources, 'local.txt'), 'Synthetic imported text'),
    writeFile(join(sources, 'local.md'), '# Synthetic dropped markdown'),
    writeFile(join(sources, 'local.pdf'), fixturePdf()),
    writeFile(join(sources, 'encrypted.pdf'), fixturePdf('Private synthetic fixture', { encrypted: true })),
    writeFile(join(sources, 'local.png'), fixturePng)
  ])
  await writeFile(join(directory, 'window.json'), JSON.stringify({
    version: 1, alwaysOnTop: false, maximized: false, opacity: 1, shortcut: 'Ctrl+Alt+Shift+F10'
  }))
  await run('imports')
  await run('highlights')
  await run('context')
  await run('workspaces')
  await run('write')
  await run('restore')
  await writeFile(join(directory, 'window.json'), JSON.stringify({
    version: 1, alwaysOnTop: false, maximized: false,
    bounds: { x: 999999, y: 999999, width: 16000, height: 16000 }
  }))
  await run('offscreen')
  await writeFile(join(directory, 'window.json'), '{corrupt')
  await writeFile(join(directory, 'workspaces.json'), '{corrupt workspace')
  await run('corrupt')
  if (await readFile(join(directory, 'workspaces.json'), 'utf8') !== '{corrupt workspace') throw new Error('Corrupt workspace data was overwritten')
  log('All eight native Windows lifecycle checks passed.')
  }
} finally {
  await new Promise(resolve => server.close(resolve))
  // Delete only the unique test directory created above, never user application data.
  if (dirname(directory) === tmpdir() && basename(directory).startsWith('context-overlay-smoke-')) {
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
