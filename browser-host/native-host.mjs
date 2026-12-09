import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createConnection } from 'node:net'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setTimeout, clearTimeout } from 'node:timers'

export function extensionId(key) {
  return [...createHash('sha256').update(Buffer.from(key, 'base64')).digest().subarray(0, 16)]
    .map(byte => 'abcdefghijklmnop'[byte >> 4] + 'abcdefghijklmnop'[byte & 15]).join('')
}

export function nativeFrame(value) {
  const body = Buffer.from(JSON.stringify(value))
  const header = Buffer.alloc(4)
  header.writeUInt32LE(body.length)
  return Buffer.concat([header, body])
}

export async function forward(configPath, message) {
  const config = JSON.parse(await readFile(configPath, 'utf8'))
  if (config.version !== 1 || typeof config.pipe !== 'string' ||
    !/^\\\\\.\\pipe\\context-overlay-highlight-[a-f0-9-]{36}$/.test(config.pipe) ||
    typeof config.token !== 'string' || !/^[a-f0-9]{64}$/.test(config.token)) throw new Error('Invalid local connection.')
  if (!message || typeof message !== 'object' || !['ping', 'selection'].includes(message.type) ||
    Object.keys(message).some(key => !['type', 'request'].includes(key))) throw new Error('Invalid browser message.')
  return new Promise((resolve, reject) => {
    const socket = createConnection(config.pipe)
    const timer = setTimeout(() => { socket.destroy(); reject(new Error('Connection timed out; check ChatGPT before highlighting again. No automatic retry was made.')) }, 12_000)
    let response = ''
    socket.on('connect', () => socket.write(JSON.stringify({ ...message, token: config.token }) + '\n'))
    socket.on('data', data => {
      response += data.toString('utf8')
      if (response.length > 4_000) { socket.destroy(); reject(new Error('Invalid local response.')) }
    })
    socket.on('error', () => { clearTimeout(timer); reject(new Error('Open Context Overlay V2 and enable automatic highlighted-text questions.')) })
    socket.on('end', () => {
      clearTimeout(timer)
      try { resolve(JSON.parse(response)) } catch { reject(new Error('The local connection ended. Check ChatGPT; no retry was made.')) }
    })
  })
}

async function run() {
  const respond = value => process.stdout.write(nativeFrame(value), () => process.exit(0))
  try {
    const manifest = JSON.parse(await readFile(join(dirname(fileURLToPath(import.meta.url)), '../browser-extension/manifest.json'), 'utf8'))
    const expectedOrigin = `chrome-extension://${extensionId(manifest.key)}/`
    if (!process.argv.includes(expectedOrigin)) throw new Error('Unrecognized extension origin.')
    const config = process.argv.find(value => value.startsWith('--config='))?.slice(9)
    if (!config) throw new Error('Local helper setup is incomplete.')
    let buffer = Buffer.alloc(0)
    let complete = false
    const timer = setTimeout(() => { if (!complete) respond({ ok: false, message: 'Browser message timed out.' }) }, 10_000)
    process.stdin.on('data', chunk => {
      if (complete) return
      buffer = Buffer.concat([buffer, chunk])
      if (buffer.length > 40_004 || (buffer.length >= 4 && buffer.readUInt32LE() > 40_000)) {
        complete = true; clearTimeout(timer); respond({ ok: false, message: 'Highlight message is too large.' }); return
      }
      if (buffer.length < 4 || buffer.length < 4 + buffer.readUInt32LE()) return
      complete = true
      clearTimeout(timer)
      void (async () => {
        try {
          const message = JSON.parse(buffer.subarray(4, 4 + buffer.readUInt32LE()).toString('utf8'))
          respond(await forward(config, message))
        } catch { respond({ ok: false, message: 'Open Context Overlay V2, enable highlight mode and check the conversation before selecting again. No automatic retry was made.' }) }
      })()
    })
  } catch { respond({ ok: false, message: 'Browser helper setup is incomplete or the extension origin is not allowed.' }) }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) void run()
