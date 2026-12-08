import React, { useState } from 'react'
import type { Workspace, WorkspaceState } from '../../shared/workspaces'
import type { ImportBatchResult, ImportPreview } from '../../shared/imports'

export function WorkspaceFiles({ workspace, receive }: { workspace: Workspace; receive: (state: WorkspaceState) => void }): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<ImportBatchResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<(ImportPreview & { name: string }) | null>(null)

  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true)
    setError(null)
    try { await action() }
    catch { setError('That file action could not finish. Check the file limits, that the saved copy exists, and the workspace storage warning. You can retry.') }
    finally { setBusy(false) }
  }

  function imported(result: ImportBatchResult): void { setReport(result) }

  return <section className="workspace-files" aria-label="Workspace file imports">
    <h3>Saved files ({workspace.attachments.length})</h3>
    <div className={`file-drop-zone ${busy ? 'file-busy' : ''}`} onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = busy ? 'none' : 'copy' }}
      onDrop={event => {
        event.preventDefault()
        event.stopPropagation()
        if (busy) return
        const files = Array.from(event.dataTransfer.files)
        void run(async () => imported(await window.contextOverlay.importDroppedFiles(workspace.id, files)))
      }}>
      <button type="button" disabled={busy} onClick={() => { void run(async () => imported(await window.contextOverlay.pickWorkspaceFiles(workspace.id))) }}>Import files…</button>
      <p>Or drop files here. TXT, Markdown, PDF, PNG, JPEG, GIF and WebP.</p>
    </div>
    <p className="workspace-hint">Up to 10 files / 50 MiB per batch. Text 2 MiB; PDF 20 MiB / 200 pages; images 10 MiB. Workspace total 100 MiB / 100 files. Extraction limit: 200,000 characters and 20 seconds per document. No OCR.</p>
    {busy && <p role="status">Working locally… You can continue using ChatGPT. Quitting cancels unfinished imports.</p>}
    {error && <p role="alert" className="workspace-error">{error}</p>}
    {report && <div role="status"><p>{report.added} file(s) saved locally.</p>{report.issues.map((issue, index) => <p className="workspace-error" key={index}>{issue.name}: {issue.message}</p>)}</div>}
    {!workspace.attachments.length && <p className="workspace-hint">No saved files yet.</p>}
    <ul className="workspace-file-list">{workspace.attachments.map(file => <li key={file.id}>
      <strong>{file.name}</strong><p>{file.mediaType} · {file.size.toLocaleString()} bytes</p>
      <p>{file.textStatus === 'ready' ? `${file.textLength?.toLocaleString()} characters extracted locally`
        : file.textStatus === 'image' ? 'Image saved; attach manually in ChatGPT' : file.warning || 'No extracted text — re-import this reference'}</p>
      <label className="workspace-check"><input type="checkbox" checked={file.selected} disabled={busy || file.textStatus === 'unreadable' || !file.textStatus}
        onChange={event => { const selected = event.currentTarget.checked; void run(async () => receive(await window.contextOverlay.selectWorkspaceFile(workspace.id, file.id, selected))) }} />{file.textStatus === 'image' ? 'List for manual attachment in context' : 'Include extracted text in context'}</label>
      {file.textStatus === 'ready' && <button type="button" disabled={busy} onClick={() => { void run(async () => setPreview({ ...await window.contextOverlay.previewWorkspaceFile(workspace.id, file.id), name: file.name })) }}>View extracted text</button>}
      <button type="button" disabled={busy} onClick={() => { void run(() => window.contextOverlay.showWorkspaceFile(workspace.id, file.id)) }}>Show saved file</button>
      <button type="button" disabled={busy} onClick={() => { void run(async () => { receive(await window.contextOverlay.removeWorkspaceFile(workspace.id, file.id)); setPreview(null) }) }}>Remove file</button>
      <p className="workspace-hint">Saved in this workspace. Not attached or sent to ChatGPT by this app.</p>
    </li>)}</ul>
    {preview && <div className="file-text-preview"><h3>{preview.name}</h3><p>{preview.message}</p><p>{preview.totalCharacters.toLocaleString()} total characters</p>
      <pre>{preview.text}</pre><button type="button" onClick={() => setPreview(null)}>Close text preview</button></div>}
    <p className="workspace-hint">To attach a file, use ChatGPT’s normal Add files / + control and choose the saved copy or your original. Show saved file locates the copy in Explorer. This app does not upload files. Copy context copies text only; it never attaches images.</p>
  </section>
}
