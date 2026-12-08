import React, { useEffect, useState } from 'react'
import type { ContextPreview } from '../../shared/context'

export function ContextPanel({ workspaceId, revision }: { workspaceId: string; revision: number }): React.JSX.Element {
  const [preview, setPreview] = useState<ContextPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const stale = Boolean(preview && preview.revision !== revision)
  useEffect(() => {
    const token = preview?.token
    return () => { if (token) void window.contextOverlay.discardContext(token).catch(() => {}) }
  }, [preview?.token])

  async function prepare(): Promise<void> {
    setBusy(true); setError(null); setCopied(null); setPreview(null)
    try { setPreview(await window.contextOverlay.previewContext(workspaceId)) }
    catch { setError('Context could not be prepared. Check selected files and workspace storage. If the workspace changed while preparing, preview again.') }
    finally { setBusy(false) }
  }

  async function copy(): Promise<void> {
    if (!preview) return
    setBusy(true); setError(null); setCopied(null)
    try {
      const result = await window.contextOverlay.copyContext(preview.token)
      setCopied(`Copied ${result.characters.toLocaleString()} characters of text only. ${result.manualAttachments ? `${result.manualAttachments} file(s) still need manual attachment. ` : ''}Nothing was pasted, attached or sent to ChatGPT.`)
    } catch { setError('Copy failed or this preview is out of date. Preview again, resolve warnings, then retry. Nothing is reported as sent.') }
    finally { setBusy(false) }
  }

  return <section className="context-panel" aria-label="Manual context transfer">
    <h3>Context for ChatGPT</h3>
    <p className="workspace-hint">Preview instructions, notes and selected file text before copying. Instructions are ordinary chat text, not system instructions. Preparing context stays local.</p>
    <button type="button" disabled={busy} onClick={() => { void prepare() }}>Preview context</button>
    {busy && <p role="status">Preparing or copying context locally…</p>}
    {error && <p role="alert" className="workspace-error">{error}</p>}
    {preview && <div className="context-preview">
      <p>{preview.characters.toLocaleString()} characters · {preview.includedFiles} file(s) of text · {preview.excludedFiles} unselected file(s) excluded</p>
      {stale && <p role="status" className="workspace-error">Workspace changed. Preview again before copying.</p>}
      {preview.issues.length > 0 && <div role="alert" className="workspace-error">{preview.issues.map((issue, index) => <p key={index}>{issue}</p>)}</div>}
      {preview.manualAttachments.length > 0 && <div className="context-manual-files"><h4>Files still needing manual attachment</h4>
        <ul>{preview.manualAttachments.map(file => <li key={file.id}><strong>{file.name}</strong>: {file.reason}</li>)}</ul></div>}
      <label htmlFor="combined-context">Combined context text</label>
      <textarea id="combined-context" readOnly rows={12} value={preview.text} spellCheck={false} />
      <button type="button" disabled={busy || stale || !preview.canCopy} onClick={() => { void copy() }}>Copy context</button>
      <button type="button" disabled={busy} onClick={() => { setPreview(null); setCopied(null) }}>Close context preview</button>
      {copied && !stale && <p role="status" className="context-copied">{copied}</p>}
    </div>}
    <ol className="workspace-hint"><li>Copy the reviewed text, then paste it into ChatGPT’s composer yourself.</li>
      <li>For selected images or other files you need, use ChatGPT’s Add files / + control. Show saved file in Saved files helps locate a local copy.</li>
      <li>Review the message and actual attachments in ChatGPT, then send it yourself. Copying text never attaches images or submits a message.</li></ol>
  </section>
}
