import React, { useState } from 'react'
import type { Workspace, WorkspaceEdit, WorkspaceState } from '../../shared/workspaces'

interface Props {
  workspace: Workspace
  state: WorkspaceState
  receive: (state: WorkspaceState) => void
}

export function WorkspacePanel({ workspace, state, receive }: Props): React.JSX.Element {
  const [name, setName] = useState(workspace.name)
  const [newName, setNewName] = useState('')
  const [instructions, setInstructions] = useState(workspace.instructions)
  const [notes, setNotes] = useState(workspace.notes)
  const [error, setError] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function edit(value: WorkspaceEdit): void {
    void window.contextOverlay.updateWorkspace(workspace.id, value).then(receive)
      .catch(() => setError('This edit was rejected. Check the field limits and workspace storage warning. Reopen the editor to reload saved values.'))
  }

  async function action(run: () => Promise<WorkspaceState>): Promise<void> {
    setBusy(true)
    setError(null)
    try { receive(await run()); setPendingDelete(null) }
    catch { setError('That change could not be made. Use a unique name of 1–80 characters, keep at least one workspace, and check the storage warning.') }
    finally { setBusy(false) }
  }

  return <aside className="workspace-panel" aria-label="Workspace editor">
    <h2>{workspace.name}</h2>
    <p className="workspace-hint">ChatGPT workspace · Changes to instructions, notes and preferences save locally as you type.</p>
    <p role="status" className="workspace-save-status">{state.readOnly ? 'Read-only recovery mode' : state.error ? 'Not saved — retry needed' : state.saving ? 'Saving…' : 'Saved on this computer'}</p>
    {error && <p className="workspace-error" role="alert">{error}</p>}
    <fieldset disabled={state.readOnly || busy}>
      <legend>Workspace details</legend>
      <form onSubmit={event => { event.preventDefault(); void action(() => window.contextOverlay.updateWorkspace(workspace.id, { name })) }}>
        <label htmlFor="workspace-name">Workspace name</label>
        <div className="workspace-form-row"><input id="workspace-name" required maxLength={80} value={name} onChange={event => setName(event.currentTarget.value)} />
          <button type="submit">Rename</button></div>
      </form>
      <label htmlFor="workspace-instructions">Reusable instructions</label>
      <textarea id="workspace-instructions" rows={5} maxLength={50_000} value={instructions}
        onChange={event => { setInstructions(event.currentTarget.value); edit({ instructions: event.currentTarget.value }) }} />
      <label htmlFor="workspace-notes">Reference notes</label>
      <textarea id="workspace-notes" rows={5} maxLength={100_000} value={notes}
        onChange={event => { setNotes(event.currentTarget.value); edit({ notes: event.currentTarget.value }) }} />
      <p className="workspace-hint">Instructions and notes stay on this computer. They have not been sent to ChatGPT.</p>
      <h3>Future context preferences</h3>
      <label className="workspace-check"><input id="workspace-auto-load" type="checkbox" checked={workspace.autoLoadContext}
        onChange={event => edit({ autoLoadContext: event.currentTarget.checked })} />Prepare context automatically in a new chat</label>
      <label className="workspace-check"><input id="workspace-auto-send" type="checkbox" checked={workspace.autoSendContext}
        onChange={event => edit({ autoSendContext: event.currentTarget.checked })} />Submit prepared context automatically</label>
      <p className="workspace-hint">These preferences are saved for chunk 9. They do not trigger preparation or submission in this build. Automatic submission defaults to off.</p>
      <h3>Saved file references ({workspace.attachments.length})</h3>
      {workspace.attachments.length ? <ul>{workspace.attachments.map(file => <li key={file.id}>{file.name} · {file.size.toLocaleString()} bytes · {file.selected ? 'Selected' : 'Not selected'} · Not attached to ChatGPT by this app</li>)}</ul>
        : <p className="workspace-hint">No saved files. File importing arrives in chunk 7.</p>}
      <form className="workspace-create" onSubmit={event => { event.preventDefault(); void action(() => window.contextOverlay.createWorkspace(newName)) }}>
        <label htmlFor="new-workspace-name">New workspace name</label>
        <div className="workspace-form-row"><input id="new-workspace-name" required maxLength={80} value={newName} onChange={event => setNewName(event.currentTarget.value)} />
          <button type="submit" disabled={state.data.workspaces.length >= 50}>Create workspace</button></div>
      </form>
      {pendingDelete === null ? <button className="workspace-delete" type="button" disabled={state.data.workspaces.length === 1}
        onClick={() => setPendingDelete(workspace.name)}>Delete workspace…</button>
        : <div className="workspace-confirm" role="group" aria-label="Confirm workspace deletion">
          <p>Delete “{pendingDelete}” and its saved instructions, notes and file references? Your ChatGPT chats and other workspaces will stay.</p>
          <button type="button" onClick={() => { void action(() => window.contextOverlay.deleteWorkspace(workspace.id, pendingDelete)) }}>Confirm delete workspace</button>
          <button type="button" onClick={() => setPendingDelete(null)}>Cancel deletion</button>
        </div>}
      {state.data.workspaces.length === 1 && <p className="workspace-hint">Keep at least one workspace. Create another before deleting this one.</p>}
    </fieldset>
  </aside>
}
