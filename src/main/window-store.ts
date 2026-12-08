import { mkdir, open, readFile, rename, stat, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DEFAULT_STATE, parseWindowState } from './window-state.ts'
import type { SavedWindowState } from './window-state.ts'

export class WindowStore {
  readonly path: string
  private queue: Promise<void> = Promise.resolve()

  constructor(directory: string) { this.path = join(directory, 'window.json') }

  async load(): Promise<{ state: SavedWindowState; error: string | null }> {
    try {
      if ((await stat(this.path)).size > 32_768) throw new Error('Oversized window settings')
      const state = parseWindowState(JSON.parse(await readFile(this.path, 'utf8')))
      return { state, error: null }
    } catch (error) {
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
      return { state: { ...DEFAULT_STATE }, error: missing ? null : 'Window settings could not be loaded. Defaults are in use.' }
    }
  }

  save(value: SavedWindowState): Promise<void> {
    const snapshot = JSON.stringify(parseWindowState(value), null, 2) + '\n'
    const write = async (): Promise<void> => {
      const directory = dirname(this.path)
      await mkdir(directory, { recursive: true })
      const temporary = `${this.path}.${randomUUID()}.tmp`
      try {
        const file = await open(temporary, 'wx')
        try { await file.writeFile(snapshot, 'utf8'); await file.sync() } finally { await file.close() }
        await rename(temporary, this.path)
      } finally {
        await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error
        })
      }
    }
    const result = this.queue.then(write)
    this.queue = result.catch(() => {})
    return result
  }

  async flush(): Promise<void> { await this.queue }
}
