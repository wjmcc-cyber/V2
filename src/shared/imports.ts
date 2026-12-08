export const IMPORT_LIMITS = {
  batchFiles: 10, batchBytes: 50 * 1024 * 1024, workspaceBytes: 100 * 1024 * 1024,
  textBytes: 2 * 1024 * 1024, pdfBytes: 20 * 1024 * 1024, imageBytes: 10 * 1024 * 1024,
  textCharacters: 200_000, pdfPages: 200, timeoutMs: 20_000, previewCharacters: 20_000
} as const

export interface ExtractionResult {
  status: 'ready' | 'unreadable' | 'image'
  text: string
  warning?: string
}

export interface ImportBatchResult {
  added: number
  issues: { name: string; message: string }[]
}

export interface ImportPreview {
  text: string
  totalCharacters: number
  message: string
}
