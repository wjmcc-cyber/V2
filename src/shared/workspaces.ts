export interface AttachmentReference {
  id: string
  name: string
  mediaType: 'text/plain' | 'text/markdown' | 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
  size: number
  selected: boolean
  textStatus?: 'ready' | 'unreadable' | 'image'
  textLength?: number
  warning?: string
}

export interface Workspace {
  id: string
  name: string
  provider: 'chatgpt'
  instructions: string
  notes: string
  attachments: AttachmentReference[]
  autoLoadContext: boolean
  autoSendContext: boolean
}

export type WorkspaceEdit = Partial<Pick<Workspace, 'name' | 'instructions' | 'notes' | 'autoLoadContext' | 'autoSendContext'>>

export interface WorkspaceDocument {
  version: 1
  selectedId: string
  workspaces: Workspace[]
}

export interface WorkspaceState {
  revision: number
  data: WorkspaceDocument
  saving: boolean
  readOnly: boolean
  error: string | null
  notice?: string
}
