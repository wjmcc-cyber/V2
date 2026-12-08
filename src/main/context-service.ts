import { randomUUID } from 'node:crypto'
import { MAX_CONTEXT_CHARACTERS } from '../shared/context.ts'
import type { ContextCopyResult, ContextPreview } from '../shared/context.ts'
import { WorkspaceStore } from './workspace-store.ts'
import { workspaceId } from './workspace-policy.ts'
import { buildContext } from './context-builder.ts'
import type { ContextFileContent } from './context-builder.ts'

interface ContextFiles {
  readText(id: unknown, fileId: unknown): Promise<string>
  savedFile(id: unknown, fileId: unknown): Promise<string>
}

export class ContextService {
  private store: WorkspaceStore
  private files: ContextFiles
  private writeText: (text: string) => void | Promise<void>
  private current: ContextPreview | undefined
  private generation = 0

  constructor(store: WorkspaceStore, files: ContextFiles, writeText: (text: string) => void | Promise<void>) {
    this.store = store
    this.files = files
    this.writeText = writeText
  }

  async preview(id: unknown): Promise<ContextPreview> {
    workspaceId(id)
    const generation = ++this.generation
    this.current = undefined
    const state = this.store.getState()
    const workspace = state.data.workspaces.find(item => item.id === id)
    if (state.readOnly || !workspace || state.data.selectedId !== id) throw new Error('Select an available workspace before preparing context.')
    const selected = workspace.attachments.filter(file => file.selected)
    const size = workspace.instructions.length + workspace.notes.length + selected.reduce((sum, file) => sum + (file.textStatus === 'ready' ? file.textLength || 0 : 0), 0)
    const content: ContextFileContent[] = []
    let result: ReturnType<typeof buildContext>
    if (size > MAX_CONTEXT_CHARACTERS) {
      result = { text: '', characters: 0, includedFiles: 0, excludedFiles: workspace.attachments.length - selected.length,
        manualAttachments: [], issues: ['Selected context exceeds 500,000 characters before section labels. Deselect files or shorten the text, then preview again. No content was copied or silently truncated.'], canCopy: false }
    } else {
      for (const file of selected) {
        try {
          if (file.textStatus === 'ready') content.push({ id: file.id, text: await this.files.readText(id, file.id) })
          else if (file.textStatus === 'image') { await this.files.savedFile(id, file.id); content.push({ id: file.id }) }
        } catch {
          content.push({ id: file.id, error: 'The saved content is missing or unavailable. Re-import or deselect this file before copying.' })
        }
      }
      result = buildContext(workspace, content)
    }
    if (generation !== this.generation || state.revision !== this.store.getState().revision) throw new Error('Workspace changed while preparing context. Preview again.')
    const preview: ContextPreview = { ...result, token: randomUUID(), workspaceId: workspace.id, revision: state.revision }
    this.current = structuredClone(preview)
    return preview
  }

  async copy(token: unknown): Promise<ContextCopyResult> {
    workspaceId(token)
    const preview = this.current
    const state = this.store.getState()
    if (!preview || preview.token !== token || !preview.canCopy || state.readOnly ||
        preview.revision !== state.revision || state.data.selectedId !== preview.workspaceId) {
      throw new Error('Context is unavailable or out of date. Resolve warnings and preview again before copying.')
    }
    try { await this.writeText(preview.text) }
    catch { throw new Error('Clipboard writing failed. The preview is unchanged; try copying again.') }
    return { characters: preview.characters, manualAttachments: preview.manualAttachments.length }
  }

  discard(token: unknown): void {
    workspaceId(token)
    if (this.current?.token === token) this.current = undefined
  }

  dispose(): void { this.generation++; this.current = undefined }
}
