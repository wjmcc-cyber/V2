import { mkdir, open, readFile, rename, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { AttachmentReference, WorkspaceDocument, WorkspaceState } from '../shared/workspaces.ts'
import { MAX_WORKSPACE_BYTES, MAX_WORKSPACES, newWorkspace, parseWorkspaceDocument, parseWorkspaceEdit, workspaceId } from './workspace-policy.ts'

export class WorkspaceStore {
  readonly path: string
  onChanged: ((state: WorkspaceState) => void) | undefined
  private data: WorkspaceDocument
  private readOnly = false
  private error: string | null = null
  private dirty = false
  private revision = 0
  private queue: Promise<void> = Promise.resolve()
  private timer: ReturnType<typeof setTimeout> | undefined
  private directory: string

  constructor(directory: string) {
    this.directory = directory
    this.path = join(directory, 'workspaces.json')
    const initial = newWorkspace('Personal')
    this.data = { version: 1, selectedId: initial.id, workspaces: [initial] }
  }

  async load(): Promise<void> {
    try {
      if ((await stat(this.path)).size > MAX_WORKSPACE_BYTES) throw new Error('Oversized workspace file')
      this.data = parseWorkspaceDocument(JSON.parse(await readFile(this.path, 'utf8')))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.dirty = true
        await this.flush()
      } else {
        // Never replace unreadable personal data with defaults.
        this.readOnly = true
        this.error = 'Workspaces could not be loaded. The original file is preserved. Editing is disabled; check workspaces.json in the app data folder and restart.'
      }
    }
  }

  getState(): WorkspaceState {
    return { revision: this.revision, data: structuredClone(this.data), saving: this.dirty, readOnly: this.readOnly, error: this.error }
  }

  create(name: unknown): WorkspaceState {
    if (this.data.workspaces.length >= MAX_WORKSPACES) throw new Error('The limit is 50 workspaces.')
    const item = newWorkspace(name)
    return this.change({ ...this.data, selectedId: item.id, workspaces: [...this.data.workspaces, item] })
  }

  select(id: unknown): WorkspaceState {
    this.find(id)
    return this.change({ ...this.data, selectedId: id as string })
  }

  update(id: unknown, value: unknown): WorkspaceState {
    const item = this.find(id)
    const edit = parseWorkspaceEdit(value)
    return this.change({ ...this.data, workspaces: this.data.workspaces.map(entry => entry.id === item.id ? { ...entry, ...edit } : entry) })
  }

  addAttachment(id: string, attachment: AttachmentReference): WorkspaceState {
    const item = this.find(id)
    return this.change({ ...this.data, workspaces: this.data.workspaces.map(entry => entry.id === item.id
      ? { ...entry, attachments: [...entry.attachments, attachment] } : entry) })
  }

  changeAttachment(id: unknown, fileId: unknown, selected: unknown): WorkspaceState {
    const item = this.find(id)
    workspaceId(fileId)
    if (typeof selected !== 'boolean' || !item.attachments.some(file => file.id === fileId)) throw new Error('Invalid attachment selection.')
    if (selected && !['ready', 'image'].includes(item.attachments.find(file => file.id === fileId)?.textStatus || '')) throw new Error('Re-import this file or attach it manually; usable content is unavailable.')
    return this.change({ ...this.data, workspaces: this.data.workspaces.map(entry => entry.id === item.id
      ? { ...entry, attachments: entry.attachments.map(file => file.id === fileId ? { ...file, selected } : file) } : entry) })
  }

  removeAttachment(id: unknown, fileId: unknown): WorkspaceState {
    const item = this.find(id)
    workspaceId(fileId)
    if (!item.attachments.some(file => file.id === fileId)) throw new Error('File reference no longer exists.')
    return this.change({ ...this.data, workspaces: this.data.workspaces.map(entry => entry.id === item.id
      ? { ...entry, attachments: entry.attachments.filter(file => file.id !== fileId) } : entry) })
  }

  remove(id: unknown, confirmedName: unknown): WorkspaceState {
    const item = this.find(id)
    if (confirmedName !== item.name) throw new Error('Confirm the current workspace name before deleting.')
    if (this.data.workspaces.length === 1) throw new Error('Keep at least one workspace. Create another before deleting this one.')
    const remaining = this.data.workspaces.filter(entry => entry.id !== item.id)
    return this.change({ ...this.data, selectedId: this.data.selectedId === item.id ? remaining[0].id : this.data.selectedId, workspaces: remaining })
  }

  private find(id: unknown) {
    workspaceId(id)
    const item = this.data.workspaces.find(entry => entry.id === id)
    if (!item) throw new Error('Workspace no longer exists.')
    return item
  }

  private change(data: WorkspaceDocument): WorkspaceState {
    if (this.readOnly) throw new Error('Workspace storage is read-only until the loading problem is resolved.')
    this.data = parseWorkspaceDocument(data)
    this.revision++
    this.dirty = true
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { void this.flush() }, 300)
    this.publish()
    return this.getState()
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer)
    if (this.readOnly) return
    const save = async (): Promise<void> => {
      if (!this.dirty) return
      const revision = this.revision
      const snapshot = JSON.stringify(this.data, null, 2) + '\n'
      const temporary = `${this.path}.${randomUUID()}.tmp`
      try {
        await mkdir(this.directory, { recursive: true })
        const file = await open(temporary, 'wx')
        try { await file.writeFile(snapshot, 'utf8'); await file.sync() } finally { await file.close() }
        await rename(temporary, this.path)
        if (revision === this.revision) this.dirty = false
        this.error = null
      } catch {
        this.error = 'Workspace changes are in memory but could not be saved. Check disk space and the app data folder, then Retry saving before quitting.'
      } finally {
        await unlink(temporary).catch(() => {})
        this.publish()
      }
    }
    const result = this.queue.then(save)
    this.queue = result.catch(() => {})
    await result
  }

  private publish(): void { this.onChanged?.(this.getState()) }
}
