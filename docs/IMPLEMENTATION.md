# Current scope and implementation checkpoints

## User decisions

- Working name: Context Overlay; repository: context-overlay-windows.
- ChatGPT only, with the user's existing ChatGPT account.
- Remove Claude, Gemini, custom provider URLs, the provider selector and multiple-provider infrastructure from the original specification.
- All remaining enumerated requirements remain in scope.
- Build in small verified chunks. Do not describe planned features as working.

## Build sequence

1. **Foundation (complete):** inspect environment; pin compatible dependencies; create Electron/React shell, build commands, Windows CI and feature branch. Check types, lint, build and actual desktop launch.
2. **Native window (complete; hardware checks noted in validation):** floating/resizable window, Always on top, visible-monitor restoration, persisted bounds, tray and close-to-tray behavior.
3. **ChatGPT integration (verified for the tested account):** sandboxed WebContentsView, persistent browser session, supported navigation/sign-in popups, loading/errors/retry/external fallback. The user completed sign-in manually; the signed-in interface was observed again after stopping and relaunching the app on December 6, 2026. Google embedded authentication remains unsupported, and other account/provider policies can differ.
4. **Opacity (implemented; validation in VALIDATION.md):** native 20–100% slider, live changes, percentage/reset, main-process validation, persistence and tray recovery. Windows checks cover native opacity with the embedded view visible, restart restoration and recovery from a hidden window.
5. **Shortcut/settings:** Ctrl+Shift+Space, configuration, persistence, conflict recovery and conversation preservation.
6. **Workspaces:** create/rename/select/confirmed deletion, instructions, notes, attachment references and automation preferences; validated atomic JSON outside the repository.
7. **Imports:** picking/drop, local copies, metadata/removal, bounded responsive text/PDF extraction and image references; distinguish saved files from actual ChatGPT attachments.
8. **Manual context:** labelled predictable assembly, preview/copy, explicit manual attachment instructions and focused context tests.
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
