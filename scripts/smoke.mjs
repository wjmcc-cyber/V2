import { createRequire } from 'node:module'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { spawn } from 'node:child_process'
import process from 'node:process'
import { setTimeout, clearTimeout } from 'node:timers'
import { log } from 'node:console'

const require = createRequire(import.meta.url)
const electron = require('electron')
const directory = await mkdtemp(join(tmpdir(), 'context-overlay-smoke-'))

async function run(phase) {
  await new Promise((resolve, reject) => {
    const child = spawn(electron, ['.', `--smoke-test=${phase}`, `--smoke-user-data=${directory}`], {
      stdio: 'inherit', env: { ...process.env, ELECTRON_RENDERER_URL: '' }
    })
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`Electron ${phase} did not exit within 30 seconds`))
    }, 30_000)
    child.once('error', error => { clearTimeout(timer); reject(error) })
    child.once('exit', code => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`Electron ${phase} exited with code ${code}`))
    })
  })
}

try {
  await run('write')
  await run('restore')
  await writeFile(join(directory, 'window.json'), JSON.stringify({
    version: 1, alwaysOnTop: false, maximized: false,
    bounds: { x: 999999, y: 999999, width: 16000, height: 16000 }
  }))
  await run('offscreen')
  await writeFile(join(directory, 'window.json'), '{corrupt')
  await run('corrupt')
  log('All four native Windows lifecycle checks passed.')
} finally {
  // Delete only the unique test directory created above, never user application data.
  if (dirname(directory) === tmpdir() && basename(directory).startsWith('context-overlay-smoke-')) {
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
