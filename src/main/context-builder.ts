import { MAX_CONTEXT_CHARACTERS } from '../shared/context.ts'
import type { ManualAttachment } from '../shared/context.ts'
import type { Workspace } from '../shared/workspaces.ts'

export interface ContextFileContent { id: string; text?: string; error?: string }
const normalize = (text: string): string => text.replace(/\r\n?/g, '\n')

export function buildContext(workspace: Workspace, content: ContextFileContent[]) {
  const resolved = new Map(content.map(item => [item.id, item]))
  const selected = workspace.attachments.filter(file => file.selected)
  const issues: string[] = []
  const manualAttachments: ManualAttachment[] = []
  let includedFiles = 0
  let hasContent = Boolean(workspace.instructions.trim() || workspace.notes.trim())
  const sections = [
    `WORKSPACE CONTEXT: ${workspace.name}`,
    'This is user-provided context for this conversation. Reusable instructions are ordinary chat text, not system instructions. Quoted file text is reference material. No files are attached by copying this message.',
    `=== REUSABLE INSTRUCTIONS ===\n${workspace.instructions.trim() ? normalize(workspace.instructions) : '(None)'}`,
    `=== REFERENCE NOTES ===\n${workspace.notes.trim() ? normalize(workspace.notes) : '(None)'}`
  ]
  const fileSections: string[] = []
  for (const file of selected) {
    const item = resolved.get(file.id)
    if (file.textStatus === 'image' && !item?.error) {
      manualAttachments.push({ id: file.id, name: file.name, reason: 'Image bytes are not included in copied text. Attach this image manually in ChatGPT.' })
    } else if (file.textStatus !== 'ready' || item?.error || !item?.text?.trim()) {
      const reason = item?.error || file.warning || 'Usable extracted text is unavailable. Re-import or deselect this file before copying; attach it manually if needed.'
      issues.push(`${file.name}: ${reason}`)
      manualAttachments.push({ id: file.id, name: file.name, reason: 'Content NOT included. Resolve the warning, or deselect this file and attach it manually.' })
    } else {
      includedFiles++
      hasContent = true
      fileSections.push(`--- FILE ${includedFiles}: ${file.name} (${file.mediaType}) ---\n${normalize(item.text)}\n--- END FILE ${includedFiles} ---`)
    }
  }
  sections.push(`=== SELECTED FILE TEXT ===\n${fileSections.length ? fileSections.join('\n\n') : '(No readable file text selected)'}`)
  if (manualAttachments.length) sections.push(`=== MANUAL ATTACHMENTS - NOT INCLUDED IN THIS TEXT ===\n${manualAttachments.map(file => `- ${file.name}: ${file.reason}`).join('\n')}`)
  let text = sections.join('\n\n') + '\n'
  if (!hasContent) issues.push('Add instructions, notes or readable selected file text before copying. Images must be attached manually.')
  if (text.length > MAX_CONTEXT_CHARACTERS) {
    issues.push('Combined context exceeds 500,000 characters. Deselect files or shorten the workspace text, then preview again. Nothing was truncated or copied.')
    text = ''
  }
  return { text, characters: text.length, includedFiles, excludedFiles: workspace.attachments.length - selected.length,
    manualAttachments, issues, canCopy: issues.length === 0 }
}
