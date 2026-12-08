import { randomUUID } from 'node:crypto'
import type { AttachmentReference, Workspace, WorkspaceDocument, WorkspaceEdit } from '../shared/workspaces.ts'
import { IMPORT_LIMITS } from '../shared/imports.ts'

export const MAX_WORKSPACES = 50
export const MAX_WORKSPACE_BYTES = 8 * 1024 * 1024
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid workspace data.')
  return value as Record<string, unknown>
}

export function workspaceId(value: unknown): string {
  if (typeof value !== 'string' || !idPattern.test(value)) throw new Error('Invalid workspace identifier.')
  return value
}

function text(value: unknown, limit: number): string {
  if (typeof value !== 'string' || value.length > limit || value.includes('\0')) throw new Error('Workspace text is invalid or too long.')
  return value
}

export function workspaceName(value: unknown): string {
  const name = text(value, 80).trim()
  if (!name || /[\r\n]/.test(name)) throw new Error('Use a workspace name of 1–80 characters on one line.')
  return name
}

function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Workspace preferences must be true or false.')
  return value
}

function attachment(value: unknown): AttachmentReference {
  const item = record(value)
  const name = text(item.name, 255)
  const mediaTypes = ['text/plain', 'text/markdown', 'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif']
  if (!name.trim() || /[\\/<>:"|?*\r\n]/.test(name) || /[. ]$/.test(name) || !mediaTypes.includes(item.mediaType as string) ||
      !Number.isSafeInteger(item.size) || (item.size as number) < 0 || (item.size as number) > 100 * 1024 * 1024) {
    throw new Error('Invalid attachment reference.')
  }
  const result: AttachmentReference = { id: workspaceId(item.id), name, mediaType: item.mediaType as AttachmentReference['mediaType'],
    size: item.size as number, selected: boolean(item.selected) }
  if (item.textStatus !== undefined) {
    if (!['ready', 'unreadable', 'image'].includes(item.textStatus as string) || !Number.isSafeInteger(item.textLength) ||
        (item.textLength as number) < 0 || (item.textLength as number) > IMPORT_LIMITS.textCharacters ||
        (item.textStatus === 'image') !== result.mediaType.startsWith('image/')) throw new Error('Invalid extraction metadata.')
    result.textStatus = item.textStatus as AttachmentReference['textStatus']
    result.textLength = item.textLength as number
  }
  if (item.warning !== undefined) result.warning = text(item.warning, 300)
  return result
}

function workspace(value: unknown): Workspace {
  const item = record(value)
  if (item.provider !== 'chatgpt' || !Array.isArray(item.attachments) || item.attachments.length > 100) throw new Error('Invalid workspace data.')
  const attachments = item.attachments.map(attachment)
  if (new Set(attachments.map(file => file.id)).size !== attachments.length) throw new Error('Duplicate attachment references.')
  return { id: workspaceId(item.id), name: workspaceName(item.name), provider: 'chatgpt',
    instructions: text(item.instructions, 50_000), notes: text(item.notes, 100_000), attachments,
    autoLoadContext: boolean(item.autoLoadContext), autoSendContext: boolean(item.autoSendContext) }
}

export function newWorkspace(name: unknown): Workspace {
  return { id: randomUUID(), name: workspaceName(name), provider: 'chatgpt', instructions: '', notes: '',
    attachments: [], autoLoadContext: false, autoSendContext: false }
}

export function parseWorkspaceDocument(value: unknown): WorkspaceDocument {
  const data = record(value)
  if (data.version !== 1 || !Array.isArray(data.workspaces) || !data.workspaces.length || data.workspaces.length > MAX_WORKSPACES) {
    throw new Error('Invalid workspace collection.')
  }
  const workspaces = data.workspaces.map(workspace)
  if (new Set(workspaces.map(item => item.id)).size !== workspaces.length ||
      new Set(workspaces.map(item => item.name.toLowerCase())).size !== workspaces.length ||
      !workspaces.some(item => item.id === data.selectedId)) throw new Error('Invalid workspace selection or duplicate names.')
  const result: WorkspaceDocument = { version: 1, selectedId: workspaceId(data.selectedId), workspaces }
  if (Buffer.byteLength(JSON.stringify(result, null, 2) + '\n', 'utf8') > MAX_WORKSPACE_BYTES) throw new Error('Workspace storage exceeds the 8 MiB limit.')
  return result
}

export function parseWorkspaceEdit(value: unknown): WorkspaceEdit {
  const edit = record(value)
  const keys = Object.keys(edit)
  if (!keys.length || keys.some(key => !['name', 'instructions', 'notes', 'autoLoadContext', 'autoSendContext'].includes(key))) {
    throw new Error('Unsupported workspace edit.')
  }
  const result: WorkspaceEdit = {}
  if ('name' in edit) result.name = workspaceName(edit.name)
  if ('instructions' in edit) result.instructions = text(edit.instructions, 50_000)
  if ('notes' in edit) result.notes = text(edit.notes, 100_000)
  if ('autoLoadContext' in edit) result.autoLoadContext = boolean(edit.autoLoadContext)
  if ('autoSendContext' in edit) result.autoSendContext = boolean(edit.autoSendContext)
  return result
}
