import { lstat, mkdir, open, realpath, rmdir, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { IMPORT_LIMITS } from '../shared/imports.ts'
import type { ExtractionResult, ImportBatchResult, ImportPreview } from '../shared/imports.ts'
import type { AttachmentReference, Workspace } from '../shared/workspaces.ts'
import { WorkspaceStore } from './workspace-store.ts'
import { workspaceId } from './workspace-policy.ts'
import { importPaths, importType, validateSignature } from './import-policy.ts'

class ImportFailure extends Error {}

export class FileImports {
  private root: string
  private workspaces: WorkspaceStore
  private workerPath: string
  private queue: Promise<unknown> = Promise.resolve()
  private queued = 0
  private stopping = false
  private worker: Worker | undefined

  constructor(directory: string, workspaces: WorkspaceStore, workerPath: string) {
    this.root = join(directory, 'imports')
    this.workspaces = workspaces
    this.workerPath = workerPath
  }

  private workspace(id: unknown): Workspace {
    workspaceId(id)
    const state = this.workspaces.getState()
    const item = state.data.workspaces.find(item => item.id === id)
    if (state.readOnly || !item) throw new ImportFailure('Workspace is unavailable or read-only.')
    return item
  }

  private serialize<T>(job: () => Promise<T>): Promise<T> {
    if (this.stopping || this.queued >= 3) return Promise.reject(new Error('Imports are busy or shutting down. Try again shortly.'))
    this.queued++
    const result = this.queue.then(job)
    this.queue = result.catch(() => {}).finally(() => { this.queued-- })
    return result
  }

  async shutdown(): Promise<void> {
    this.stopping = true
    await this.worker?.terminate()
    await this.queue
  }

  resume(): void { this.stopping = false }

  importBatch(id: unknown, value: unknown): Promise<ImportBatchResult> {
    this.workspace(id)
    const paths = importPaths(value)
    return this.serialize(async () => {
      const result: ImportBatchResult = { added: 0, issues: [] }
      let batchBytes = 0
      for (const path of paths) {
        let owned: AttachmentReference | undefined
        let referenced = false
        const name = Array.from(basename(path)).filter(character => character.charCodeAt(0) >= 32).join('').slice(0, 255)
        try {
          if (this.stopping) throw new ImportFailure('Import canceled because the app is quitting.')
          const workspace = this.workspace(id)
          if (workspace.attachments.length >= 100) throw new ImportFailure('The workspace already has 100 files.')
          let type: ReturnType<typeof importType>
          try { type = importType(path) } catch { throw new ImportFailure('Unsupported file type or filename. Use TXT, MD, PDF, PNG, JPEG, GIF or WebP.') }
          const sourceInfo = await lstat(path)
          if (sourceInfo.isSymbolicLink() || !sourceInfo.isFile()) throw new ImportFailure('Choose a regular file, not a folder, shortcut or symbolic link.')
          const source = await open(path, 'r')
          let bytes: Buffer
          try {
            const info = await source.stat()
            if (!info.isFile() || info.size > type.limit) throw new ImportFailure('File is too large: text/Markdown 2 MiB, PDF 20 MiB, images 10 MiB.')
            if (batchBytes + info.size > IMPORT_LIMITS.batchBytes) throw new ImportFailure('This batch exceeds 50 MiB. Import the remaining files separately.')
            if (workspace.attachments.reduce((sum, file) => sum + file.size, 0) + info.size > IMPORT_LIMITS.workspaceBytes) throw new ImportFailure('The workspace file limit is 100 MiB. Remove files before importing more.')
            // Bound the read even if another process grows the source after stat().
            const buffer = Buffer.alloc(Math.min(type.limit, info.size) + 1)
            let count = 0
            while (count < buffer.length) {
              const read = await source.read(buffer, count, buffer.length - count, null)
              if (!read.bytesRead) break
              count += read.bytesRead
            }
            if (count > info.size) throw new ImportFailure('The file changed while being read. Try importing it again.')
            bytes = buffer.subarray(0, count)
          } finally { await source.close() }
          batchBytes += bytes.length
          try { validateSignature(bytes, type.mediaType) } catch { throw new ImportFailure('The file contents do not match its PDF or image extension.') }
          await this.ensureRoot()
          owned = { id: randomUUID(), name: type.name, mediaType: type.mediaType, size: bytes.length, selected: true }
          const location = this.locations(owned)
          await mkdir(location.directory) // UUID directory is never derived from the source path.
          await mkdir(dirname(location.original))
          await writeFile(location.original, bytes, { flag: 'wx' })
          const extracted = type.mediaType.startsWith('image/') ? { status: 'image', text: '' } as ExtractionResult
            : await this.extract(bytes, type.mediaType)
          if (this.stopping) throw new ImportFailure('Import canceled because the app is quitting.')
          owned = { ...owned, textStatus: extracted.status, textLength: extracted.text.length,
            selected: extracted.status !== 'unreadable', ...(extracted.warning ? { warning: extracted.warning } : {}) }
          if (extracted.status === 'ready') await writeFile(location.text, extracted.text, { flag: 'wx', encoding: 'utf8' })
          this.workspaces.addAttachment(id as string, owned)
          referenced = true
          result.added++
          if (extracted.warning) result.issues.push({ name: type.name, message: extracted.warning })
          await this.workspaces.flush()
        } catch (error) {
          if (owned && !referenced) await this.cleanFile(owned).catch(() => {})
          result.issues.push({ name, message: error instanceof ImportFailure ? error.message : 'The file could not be imported. Check that it is available locally and the app data folder is writable.' })
        }
      }
      return result
    })
  }

  private extract(data: Uint8Array, mediaType: string): Promise<ExtractionResult> {
    if (this.stopping) return Promise.resolve({ status: 'unreadable', text: '', warning: 'Import canceled.' })
    return new Promise(resolve => {
      const worker = new Worker(this.workerPath, { workerData: { data: new Uint8Array(data), mediaType, moduleAnchor: this.workerPath },
        resourceLimits: { maxOldGenerationSizeMb: 192, maxYoungGenerationSizeMb: 32, stackSizeMb: 8 }, stdout: true, stderr: true })
      this.worker = worker
      // Library diagnostics must not expose document text, filenames or paths in logs.
      worker.stdout.resume()
      worker.stderr.resume()
      let settled = false
      const finish = (result: ExtractionResult): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (this.worker === worker) this.worker = undefined
        void worker.terminate()
        resolve(result)
      }
      const timer = setTimeout(() => finish({ status: 'unreadable', text: '', warning: 'Text extraction exceeded 20 seconds. The original is saved for manual attachment.' }), IMPORT_LIMITS.timeoutMs)
      worker.once('message', (result: ExtractionResult) => {
        if (result && ['ready', 'unreadable'].includes(result.status) && typeof result.text === 'string' && result.text.length <= IMPORT_LIMITS.textCharacters &&
            (result.warning === undefined || typeof result.warning === 'string' && result.warning.length <= 300)) finish(result)
        else finish({ status: 'unreadable', text: '', warning: 'Text extraction returned an invalid result. The original is saved.' })
      })
      worker.once('error', () => finish({ status: 'unreadable', text: '', warning: 'Text extraction failed or exceeded its memory limit. The original is saved.' }))
      worker.once('exit', () => finish({ status: 'unreadable', text: '', warning: 'Text extraction stopped before completion. The original is saved.' }))
    })
  }

  private locations(file: AttachmentReference) {
    workspaceId(file.id)
    const directory = join(this.root, file.id)
    return { directory, original: join(directory, 'original', file.name), text: join(directory, 'text.txt') }
  }

  private async ensureRoot(): Promise<void> {
    await mkdir(this.root, { recursive: true })
    if ((await lstat(this.root)).isSymbolicLink() || await realpath(this.root) !== join(await realpath(dirname(this.root)), 'imports')) throw new ImportFailure('The import folder must be a normal folder inside app data.')
  }

  private async verifyFile(file: AttachmentReference, text = false): Promise<string> {
    await this.ensureRoot()
    const locations = this.locations(file)
    const path = text ? locations.text : locations.original
    for (const directory of [locations.directory, ...(text ? [] : [dirname(locations.original)])]) {
      const info = await lstat(directory)
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Invalid stored file folder.')
    }
    const info = await lstat(path)
    if (!info.isFile() || info.isSymbolicLink() || info.size > (text ? IMPORT_LIMITS.textCharacters * 4 : IMPORT_LIMITS.pdfBytes)) throw new Error('Stored file is unavailable or invalid.')
    return path
  }

  private attachment(id: unknown, fileId: unknown): AttachmentReference {
    workspaceId(fileId)
    const file = this.workspace(id).attachments.find(file => file.id === fileId)
    if (!file) throw new Error('File reference no longer exists.')
    return file
  }

  async savedFile(id: unknown, fileId: unknown): Promise<string> {
    try { return await this.verifyFile(this.attachment(id, fileId)) }
    catch { throw new Error('The saved copy is missing or unavailable. Re-import the original file.') }
  }

  async readText(id: unknown, fileId: unknown): Promise<string> {
    const file = this.attachment(id, fileId)
    if (file.textStatus !== 'ready') throw new Error('Usable extracted text is unavailable.')
    try {
      const handle = await open(await this.verifyFile(file, true), 'r')
      let text: string
      try {
        const bytes = Buffer.alloc(IMPORT_LIMITS.textCharacters * 4 + 1)
        let count = 0
        while (count < bytes.length) {
          const read = await handle.read(bytes, count, bytes.length - count, null)
          if (!read.bytesRead) break
          count += read.bytesRead
        }
        if (count === bytes.length) throw new Error('Stored text exceeds limit')
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, count))
      } finally { await handle.close() }
      if (text.length !== file.textLength || text.length > IMPORT_LIMITS.textCharacters) throw new Error('Invalid stored text')
      return text
    } catch { throw new Error('Extracted text is missing or unavailable. Re-import this file.') }
  }

  async preview(id: unknown, fileId: unknown): Promise<ImportPreview> {
    const file = this.attachment(id, fileId)
    if (file.textStatus !== 'ready') return { text: '', totalCharacters: 0, message: file.warning || 'No extracted text is available. Images need manual attachment; older references need re-importing.' }
    const text = await this.readText(id, fileId)
    return { text: text.slice(0, IMPORT_LIMITS.previewCharacters), totalCharacters: text.length,
      message: text.length > IMPORT_LIMITS.previewCharacters ? 'Showing the first 20,000 characters of locally extracted text. Nothing has been sent to ChatGPT.' : 'Locally extracted text. Nothing has been sent to ChatGPT.' }
  }

  remove(id: unknown, fileId: unknown) {
    return this.serialize(async () => {
      const file = this.attachment(id, fileId)
      this.workspaces.removeAttachment(id, fileId)
      await this.workspaces.flush()
      let retained = this.workspaces.getState().saving
      if (!retained) await this.cleanFile(file).catch(() => { retained = true })
      return { ...this.workspaces.getState(), ...(retained ? { notice: 'File reference removed, but its local copy was retained because saving or cleanup failed. Your source file is untouched. Check the imports folder in app data.' } : {}) }
    })
  }

  removeWorkspace(id: unknown, name: unknown) {
    return this.serialize(async () => {
      const files = this.workspace(id).attachments
      this.workspaces.remove(id, name)
      await this.workspaces.flush()
      let retained = this.workspaces.getState().saving
      if (!retained) for (const file of files) await this.cleanFile(file).catch(() => { retained = true })
      return { ...this.workspaces.getState(), ...(retained && files.length ? { notice: 'Workspace removed, but some local file copies were retained because saving or cleanup failed. Source files and other workspaces are untouched. Check the imports folder in app data.' } : {}) }
    })
  }

  private async cleanFile(file: AttachmentReference): Promise<void> {
    if (this.workspaces.getState().data.workspaces.some(item => item.attachments.some(entry => entry.id === file.id))) return
    // Remove only known files in this opaque-ID directory, never recursively or at a source path.
    await this.ensureRoot()
    const paths = this.locations(file)
    for (const path of [paths.original, paths.text]) {
      try { await this.verifyFile(file, path === paths.text); await unlink(path) }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
    }
    await rmdir(dirname(paths.original)).catch(() => {})
    await rmdir(paths.directory).catch(() => {})
  }
}
