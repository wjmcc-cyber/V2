export const MAX_CONTEXT_CHARACTERS = 500_000

export interface ManualAttachment {
  id: string
  name: string
  reason: string
}

export interface ContextPreview {
  token: string
  workspaceId: string
  revision: number
  text: string
  characters: number
  includedFiles: number
  excludedFiles: number
  manualAttachments: ManualAttachment[]
  issues: string[]
  canCopy: boolean
}

export interface ContextCopyResult {
  characters: number
  manualAttachments: number
}
