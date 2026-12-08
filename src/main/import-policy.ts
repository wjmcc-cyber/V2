import { basename, extname, isAbsolute } from 'node:path'
import type { AttachmentReference } from '../shared/workspaces.ts'
import { IMPORT_LIMITS } from '../shared/imports.ts'

const types: Record<string, AttachmentReference['mediaType']> = {
  '.txt': 'text/plain', '.md': 'text/markdown', '.markdown': 'text/markdown', '.pdf': 'application/pdf',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp'
}

export function importPaths(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > IMPORT_LIMITS.batchFiles || value.some(path => typeof path !== 'string' ||
      !isAbsolute(path) || path.length > 32_768 || path.includes('\0') || path.startsWith('\\\\') || path.startsWith('//'))) {
    throw new Error('Choose up to 10 files from a local drive.')
  }
  return [...new Set(value as string[])]
}

export function importType(path: string): { name: string; mediaType: AttachmentReference['mediaType']; limit: number } {
  const name = basename(path)
  const mediaType = types[extname(name).toLowerCase()]
  if (!mediaType || name.length > 255 || /[\0\\/<>:"|?*\r\n]/.test(name) || /[. ]$/.test(name) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) throw new Error('Use TXT, MD, PDF, PNG, JPEG, GIF or WebP files with an ordinary filename.')
  return { name, mediaType, limit: mediaType === 'application/pdf' ? IMPORT_LIMITS.pdfBytes
    : mediaType.startsWith('image/') ? IMPORT_LIMITS.imageBytes : IMPORT_LIMITS.textBytes }
}

export function validateSignature(data: Uint8Array, type: AttachmentReference['mediaType']): void {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  const ascii = (start: number, end: number) => bytes.subarray(start, end).toString('ascii')
  const valid = type === 'application/pdf' ? ascii(0, 5) === '%PDF-'
    : type === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : type === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    : type === 'image/gif' ? ['GIF87a', 'GIF89a'].includes(ascii(0, 6))
    : type === 'image/webp' ? ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP' : true
  if (!valid) throw new Error('The file contents do not match its PDF or image extension.')
}
