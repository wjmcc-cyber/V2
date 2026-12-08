import './cog.css'

interface CogBridge {
  getState(): Promise<{ open: boolean; attention: boolean }>
  toggle(): Promise<void>
  onChanged(listener: (state: { open: boolean; attention: boolean }) => void): () => void
}
const bridge = (window as unknown as { settingsCog: CogBridge }).settingsCog
const button = document.querySelector<HTMLButtonElement>('#settings-cog')!
const attention = document.querySelector<HTMLSpanElement>('#attention')!
let open = false
function render(state: { open: boolean; attention: boolean }): void {
  open = state.open
  button.setAttribute('aria-expanded', String(open))
  button.setAttribute('aria-label', `${open ? 'Close' : 'Open'} settings${state.attention ? ' — attention needed' : ''}`)
  button.title = open ? 'Close settings' : 'Settings'
  attention.hidden = !state.attention
}
bridge.onChanged(render)
void bridge.getState().then(render)
button.addEventListener('click', () => { void bridge.toggle() })
window.addEventListener('keydown', event => { if (event.key === 'Escape' && open) void bridge.toggle() })
