# Current scope and implementation checkpoints

## User decisions

- Working name: Context Overlay; repository: context-overlay-windows.
- ChatGPT only, with the user's existing ChatGPT account.
- Default show/hide shortcut: Ctrl+L, as requested by the user; Ctrl+Shift+Space remains a configurable alternative to the original default.
- Remove Claude, Gemini, custom provider URLs, the provider selector and multiple-provider infrastructure from the original specification.
- All remaining enumerated requirements remain in scope.
- Build in small verified chunks. Do not describe planned features as working.

## Build sequence

1. **Foundation (complete):** inspect environment; pin compatible dependencies; create Electron/React shell, build commands, Windows CI and feature branch. Check types, lint, build and actual desktop launch.
2. **Native window (complete; hardware checks noted in validation):** floating/resizable window, Always on top, visible-monitor restoration, persisted bounds, tray and close-to-tray behavior.
3. **ChatGPT integration (verified for the tested account):** sandboxed WebContentsView, persistent browser session, supported navigation/sign-in popups, loading/errors/retry/external fallback. The user completed sign-in manually; the signed-in interface was observed again after stopping and relaunching the app on December 6, 2026. Google embedded authentication remains unsupported, and other account/provider policies can differ.
4. **Opacity (implemented; validation in VALIDATION.md):** native 20–100% slider, live changes, percentage/reset, main-process validation, persistence and tray recovery. Windows checks cover native opacity with the embedded view visible, restart restoration and recovery from a hidden window.
5. **Shortcut/settings (implemented; validation in VALIDATION.md):** global Ctrl+L toggle, editable shortcut with Ctrl+Shift+Space alternative, saved preference, registration/conflict recovery and conversation preservation. Old bindings stay active until a replacement registers successfully; quitting releases the binding.
6. **Workspaces (implemented; validation in VALIDATION.md):** create/rename/select/confirmed deletion, instructions, notes, attachment reference schema and stored automation preferences; validated atomic JSON outside the repository. No context transfer, file importing or automatic submission is performed in this chunk.
7. **Imports (implemented; validation in VALIDATION.md):** native picker/drop zone, local copies, metadata/selection/removal, worker-based bounded text/PDF extraction and image references. Provider attachments use ChatGPT's manual flow, with explicit instructions and no upload claim. Combined context assembly remains chunk 8.
8. **Manual context (implemented; validation in VALIDATION.md):** labelled assembly of instructions, notes and selected full file text; complete bounded preview and exact-snapshot clipboard copy; stale/missing/oversize guards; explicit manual image/file attachment instructions. No provider insertion or submission is performed.
9. **New chat/automation:** ChatGPT adapter with supported-action detection, readiness, separate auto-load/auto-submit (submission defaults off), duplicate-send prevention and honest manual fallback.
10. **Delivery:** security review, focused tests, Windows manual acceptance, NSIS installer/artifact, setup/troubleshooting docs and validated GitHub integration.

## Acceptance constraints

- Never bypass provider restrictions, certificate checks or browser security.
- External-browser fallback cannot provide overlay automation.
- Instructions are ordinary chat text and do not override ChatGPT system instructions.
- Fresh chats do not bypass usage limits.
- Copy context copies text only; do not imply it attaches images.
- Preserve provider conversations and unrelated workspace data.
- Keep runtime data, imports, profiles, secrets, logs and generated installers out of Git.
- Keep main stable; work on feature/windows-overlay. A published scaffold is not a completed app.

## Compact window revision

The window opens with ChatGPT filling its client area, without the native title bar, app heading, persistent toolbar or footer. A white cog opens a scrollable Settings panel containing the existing controls and explicit window actions. At narrow sizes settings temporarily replace the chat; closing settings restores its native view without reloading. Drag the Settings heading to move the window. The cog is a separate sandboxed local native view whose bridge exposes only settings state/toggling.

## Windows capture privacy revision

Implemented the required default-off capture exclusion setting through Electron’s Windows API, with local persistence, typed validated IPC, actual Electron state reporting, failure/retry handling and pre-show application to the overlay and sign-in popups. The cog and provider remain native child views. The opt-in synthetic capture comparison and exact observed/untested combinations are documented in capture-compatibility.md. This revision does not implement chunk 9 or establish restricted-application compatibility.

## Automatic browser-highlight questions

Added a separate default-off Chrome highlight mode, independent of saved workspace auto-context preferences. A Manifest V3 helper requests site-specific access, detects completed text selections and uses a pinned-origin native messaging host plus an authenticated local named pipe. The app validates/bounds/deduplicates requests, preserves drafts and uses a guarded ChatGPT composer adapter. It raises the existing overlay without activation; no per-question overlay click is required. This is not full chunk 9: automatic workspace context and New chat remain pending. Chrome installation, website permission grants and live website verification are separate acceptance steps; see browser-highlights.md.
