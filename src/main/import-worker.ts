import { parentPort, workerData } from 'node:worker_threads'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { IMPORT_LIMITS } from '../shared/imports.ts'
import type { ExtractionResult } from '../shared/imports.ts'

async function extract(): Promise<ExtractionResult> {
  const { data, mediaType } = workerData as { data: Uint8Array; mediaType: string }
  if (mediaType.startsWith('text/')) {
    let encoding = 'utf-8'
    if (data[0] === 255 && data[1] === 254) encoding = 'utf-16le'
    if (data[0] === 254 && data[1] === 255) encoding = 'utf-16be'
    let text: string
    try { text = new TextDecoder(encoding, { fatal: true }).decode(data).replace(/\r\n?/g, '\n') }
    catch { return { status: 'unreadable', text: '', warning: 'Text encoding is unsupported. Save a UTF-8 or BOM-marked UTF-16 copy and re-import.' } }
    if (text.includes('\0')) return { status: 'unreadable', text: '', warning: 'This looks like binary data, not a plain text document.' }
    if (text.length > IMPORT_LIMITS.textCharacters) return { status: 'unreadable', text: '', warning: 'Text exceeds 200,000 characters. Import a smaller document; no text was silently truncated.' }
    return text.trim() ? { status: 'ready', text } : { status: 'unreadable', text: '', warning: 'This document has no readable text.' }
  }
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const assets = dirname(createRequire((workerData as { moduleAnchor: string }).moduleAnchor).resolve('pdfjs-dist/package.json'))
  const task = getDocument({ data, verbosity: 0, useWorkerFetch: false,
    cMapUrl: join(assets, 'cmaps').replace(/\\/g, '/') + '/', cMapPacked: true,
    standardFontDataUrl: join(assets, 'standard_fonts').replace(/\\/g, '/') + '/',
    useSystemFonts: false, disableFontFace: true, stopAtErrors: true })
  try {
    const pdf = await task.promise
    if (pdf.numPages > IMPORT_LIMITS.pdfPages) return { status: 'unreadable', text: '', warning: 'PDF exceeds the 200-page extraction limit. Import a smaller PDF.' }
    let text = ''
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number)
      const content = await page.getTextContent()
      for (const item of content.items) {
        if ('str' in item) text += item.str + (item.hasEOL ? '\n' : ' ')
        if (text.length > IMPORT_LIMITS.textCharacters) return { status: 'unreadable', text: '', warning: 'PDF text exceeds 200,000 characters. Import a smaller PDF; no text was silently truncated.' }
      }
      text += '\n\n'
      page.cleanup()
    }
    return text.trim() ? { status: 'ready', text: text.trim() } : { status: 'unreadable', text: '', warning: 'No selectable PDF text was found. Scanned pages need OCR outside this app, or manual attachment.' }
  } catch (error) {
    return { status: 'unreadable', text: '', warning: error instanceof Error && error.name === 'PasswordException'
      ? 'This PDF is encrypted or password-protected. Import an unlocked copy or attach it manually if supported.'
      : 'PDF text could not be read. The saved original is available for manual attachment.' }
  } finally { await task.destroy() }
}

void extract().then(result => parentPort?.postMessage(result)).catch(() => {
  parentPort?.postMessage({ status: 'unreadable', text: '', warning: 'Text extraction failed. The saved original is available for manual attachment.' } satisfies ExtractionResult)
})
