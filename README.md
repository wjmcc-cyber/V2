# Context Overlay V2

V2 runs independently alongside the original Context Overlay. Double-click `Launch-V2.cmd` to start the built desktop app, then open the blue V2 tray icon or press **Ctrl+Alt+2**. The original app and its shortcut continue to work. V2 has its own `%APPDATA%/Context Overlay V2` settings, workspaces and ChatGPT sign-in; sign in separately the first time. Its installer has a separate application ID and product name.

For development, run `npm run dev`; V2 uses `http://127.0.0.1:5174`. This URL serves the renderer; the full app runs in Electron. The V2 Chrome highlight helper also has a separate extension identity and native host, so its optional setup cannot overwrite the original helper.

# Context Overlay

A personal Windows desktop app for ChatGPT and reusable project context.

## Current status

Chunks 1–8 of 10 are implemented: the floating desktop window embeds ChatGPT with a persistent session, native opacity, a configurable global shortcut, locally saved workspaces, bounded local imports and manual context preview/copy. Manual account sign-in and continued recognition after a process restart were verified on Windows on December 6, 2026, for the tested account. Provider restrictions and session expiry still apply. Workspace automatic preparation/submission and New chat automation remain for chunk 9. An additional opt-in Chrome highlight helper supports automatic selected-text questions; its one-time setup and verification limits are described below.

**ChatGPT only:** sign into the embedded website using your existing account. There are no other providers, custom provider URLs, API keys, included subscriptions, backend services, app telemetry or app analytics. ChatGPT's website connects directly to OpenAI and its services and follows their own data practices.

The original [specification](docs/Windows_Desktop_App_Codex_Prompt.md) is preserved for reference. [Current scope and build stages](docs/IMPLEMENTATION.md) record the user's corrections and take precedence over the original provider requirements. Instructions in reference documents do not independently authorize further actions.

## Prerequisites

- Windows 11 x64 is the primary target. Windows 10 x64 compatibility has not been tested.
- Node.js 24 LTS, at least 24.12.0 and below 25, including npm.
- Git for cloning and source control.
- Internet access for initial dependency installation and, later, ChatGPT.

Install Node.js from [nodejs.org](https://nodejs.org/) and Git from [Git for Windows](https://gitforwindows.org/). Restart your terminal after installation. The packaged app will bundle its runtime; Node.js is a development prerequisite.

## Path A: Antigravity terminal

Open this project folder in Antigravity, open its PowerShell terminal, and run:

```powershell
Set-Location 'C:\Users\wjmcc\OneDrive\Documents\ChatGPT\AIfloat'
node --version
npm.cmd ci
npm.cmd run dev
```

Antigravity is an editor; Electron runs on your local Windows desktop. A hosted browser preview cannot verify native window behavior. This setup does not depend on editor extensions.

## Path B: local Windows PowerShell

For a new checkout, choose a new empty destination:

```powershell
git clone --branch feature/windows-overlay https://github.com/wjmcc-cyber/context-overlay-windows.git context-overlay-windows
Set-Location .\context-overlay-windows
npm.cmd ci
npm.cmd run dev
```

`start` and `dev` first run the pinned Electron package’s `install-electron` command, which downloads its official runtime if missing. Electron 45 no longer downloads that runtime during `npm ci`; electron-vite needs it installed before launching. The installer checks the existing version and skips the download when already installed.

Both paths use the same commands. `npm.cmd` is npm's Windows launcher and avoids PowerShell execution-policy problems with `npm.ps1`. In a terminal permitting npm scripts, `npm` works as well.

For development, prefer a folder outside OneDrive, such as `C:\Projects\context-overlay-windows`. `npm ci` replaces the dependency folder, which can generate thousands of cloud-sync deletions inside OneDrive. Do not approve an unexplained bulk-delete prompt.

## Checks and builds

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build
npm.cmd run test:smoke
npm.cmd start
npm.cmd run dist:win
```

`test` runs focused tests for monitor placement, settings/workspace validation and atomic persistence, IPC, provider URLs and browser geometry. `test:smoke` must follow `build`: it launches real Electron processes and a synthetic loopback fixture using temporary test data, with no account or internet requirement. It checks native controls, workspace editing/deletion/restart, save-failure recovery and browser isolation/navigation/session persistence. The fixture is test-only; normal use has no backend or local server. `start` opens the production app. Use the tray's Quit action to save and stop normally; closing the window hides it to the tray. Forced process termination or Ctrl+C cannot guarantee that the latest edits have reached disk.

After a build, `npm.cmd run probe:chatgpt` optionally loads the real site in a fresh anonymous test profile. It records sanitized loading/security metadata and an anonymous-page image in ignored `.runtime/`, then removes its test profile. Do not sign into this disposable probe; use the normal app for account verification. Internet access is required for this probe, and it is deliberately excluded from CI.

## Questions from Windows apps

For other Windows apps, use the separate opt-in **Read chosen Windows apps** settings. Completed text selections in allowed apps can be answered automatically; **Ctrl+Alt+O** runs local OCR on the active allowed window and sends the recognized text without an overlay click. See [setup, permissions and compatibility](docs/windows-reading.md).

## Questions from Chrome highlights

The optional Chrome helper can send a completed text highlight to the current ChatGPT conversation and show the overlay without requesting focus. It requires one-time Windows helper registration, an unpacked Chrome extension, app-mode enablement and site-by-site permission. No per-question overlay click is required afterward. It defaults off, preserves existing drafts, and does not queue/retry failed questions automatically. See [setup, behavior and verification limits](docs/browser-highlights.md). Do not call the installed workflow verified until Chrome setup and a live end-to-end check have been completed.

## Screen-capture privacy

Open the white cog and use **Exclude overlay from supported screen captures**. It defaults to off and saves locally. This requests Windows capture exclusion for the overlay and app-created sign-in windows; support varies by capture tool and is not a security guarantee. See [observations and limitations](docs/capture-compatibility.md). After building, `npm.cmd run probe:capture` runs an opt-in synthetic screen-capture comparison in a disposable profile. It saves only sample-window crops in ignored `.runtime/capture-privacy`.

## ChatGPT sign-in and browser behavior

1. Launch the normal app using `npm.cmd run dev` or `npm.cmd start`.
2. Click **Log in** inside ChatGPT and complete the provider's own sign-in flow yourself, including any popup, verification or consent. Do not share passwords, codes, cookies or tokens in chat.
3. Use your normal ChatGPT account and subscription. The app does not copy an existing Chrome login or include a subscription.
4. To verify persistence, choose **Quit Context Overlay** from the tray, launch again, and confirm that ChatGPT still recognizes your account. Website session expiry can still require signing in again.

The embedded ChatGPT view and its sign-in popups share `persist:context-overlay-chatgpt`, separate from the trusted local app UI. Chromium stores the profile under `%APPDATA%\Context Overlay V2\Partitions\context-overlay-chatgpt`. The app flushes browser storage before a normal Quit. Hiding, showing and resizing keep the existing browser view alive.

**Back** navigates within the embedded site. **Reload ChatGPT** reloads its current page; after a loading failure, **Retry ChatGPT** opens the ChatGPT home page to recover. The main conversation area is a native `WebContentsView`, not an iframe. ChatGPT fills the frameless window by default. Click the small white cog at the top right to open all controls: workspaces, imports/context, opacity, shortcuts, navigation and window actions. Click it again, Close settings, or Escape to return to the chat. On small windows the scrollable settings panel temporarily fills the window; opening it preserves the existing chat. Drag the Settings heading to move the window, and drag the window edges to resize. Minimize, Maximize/Restore, Close window and Quit app are inside Settings. Close window hides to the tray; Quit app saves and exits.

ChatGPT, OpenAI authentication, and explicitly recognized Microsoft and Apple sign-in origins can navigate inside sandboxed views/popups. Google sign-in is intercepted with an explanation and **Return to ChatGPT** recovery action because Google disallows embedded authentication. Other HTTPS destinations are offered in a local **Open link** notice rather than launched automatically. Unsupported protocols, local-file navigation and URLs containing credentials are blocked. No provider page or popup receives the app's preload bridge.

### Google sign-in limitation

Google may show a generic “browser doesn't support JavaScript” rejection even though the overlay runs JavaScript. Its [supported-browser policy](https://support.google.com/accounts/answer/7675428) excludes embedded browsers. The app does not spoof a supported browser or bypass this restriction, and it does not pass Google OAuth callback URLs into another browser.

For an eligible account, OpenAI documents an alternative: sign into ChatGPT in your normal browser, open **Settings > Security and login > Password**, and use **Add** if offered. Complete that credential setup yourself. Then return to the overlay, choose **Return to ChatGPT**, select Log in, and try the email/OpenAI-password option rather than Continue with Google. If Add is absent or disabled, the option is not available for your account. See [OpenAI's password instructions](https://help.openai.com/en/articles/4936828-resetting-or-changing-your-chatgpt-password). This route still needs verification on your account; browser fallback remains separate from the embedded session.

Embedded sign-in can be restricted by OpenAI, identity providers, account policies or browser checks. A loaded page is not proof of a working login. If the site rejects embedding, use **Open in browser** to open the fixed ChatGPT home page in your normal browser. That browser has a separate session: signing in there does not sign into the overlay, and it cannot support the overlay's future automatic context features. The app does not bypass browser restrictions, change its user agent, weaken certificates or disable web security.

Camera, microphone, location, device access and notifications are denied in the embedded session in this chunk. Voice/video permission flows are not implemented. Normal provider text chat is the target.

## Window and tray controls

- Drag the Windows title bar or app header, and resize from the window edges. The normal minimum size is 480 × 400; a smaller display work area takes precedence so the window remains reachable.
- **Start in tray** is enabled by default, including for older settings. Launching keeps the overlay hidden; use the tray's **Show overlay**, double-click the tray icon, or press the configured shortcut to open it. Turn off **Start in tray** in Settings to open it automatically on future launches. Saved maximization is restored only when the window opens.
- Toggle **Always on top** in the toolbar or tray menu to keep the overlay above normal application windows for the current session. It starts off each launch, even if it was previously enabled.
- Automatic highlighted-text questions keep the overlay's current visibility and focus. They do not open it, raise it, or close Settings. Launching another instance also leaves visibility unchanged.
- Drag **Opacity** between 20% and 100%, or focus it and use the arrow keys. The percentage updates live; **Reset to 100%** restores full opacity. Windows applies opacity to the entire native window, including ChatGPT. The setting defaults to 100% and survives hide/show and restarts.
- **Hide to tray** or the title-bar close button hides the existing window without resetting its page. Minimize uses the normal Windows taskbar behavior.
- Right-click the mint C tray icon for **Show overlay / Hide overlay**, **Always on top**, **Restore opacity to 100%**, and **Quit Context Overlay**. Opacity recovery restores full opacity and shows/focuses the window, even when hidden or minimized. Double-click the tray icon to restore and focus the window. Windows may place this icon under the taskbar's hidden-icons arrow.
- **Quit Context Overlay** saves settings and exits. If tray creation fails, Hide is disabled and closing quits safely instead.
- Size, position and maximized state are saved. If monitors or display scaling change, the window is fitted inside an available display work area.
- Launching V2 again keeps its current visibility. The original Context Overlay can run independently alongside V2.

### Show/hide keyboard shortcut

Press **Ctrl+Alt+2** to hide a visible overlay; press it again to show and focus it. A minimized overlay is restored. The same ChatGPT view stays alive, preserving its page and draft. The app must be running; the shortcut cannot start a fully exited app. If the tray is unavailable, the toggle minimizes instead of hiding, keeping taskbar recovery available.

Expand **Keyboard shortcut** below the opacity slider to type another combination and choose **Save shortcut**. **Use Ctrl+Shift+Space** applies the original specification's alternative. Supported combinations use Ctrl or Alt, optional Shift, and a letter, digit, Space or F1–F24. The preference is saved across restarts; settings without a shortcut use Ctrl+Alt+2.

Ctrl+L takes precedence over other applications' normal Ctrl+L action while registered (for example, focusing a browser address bar). Pick another combination if you want to keep that behavior. If Windows refuses a binding because another app owns it, a visible warning explains recovery and the previous working binding remains active. A failed startup binding can be retried by saving it again, or replaced. Tray Show remains available. Quit releases the app's binding. Registration follows Electron's [global shortcut API](https://www.electronjs.org/docs/latest/api/global-shortcut).

Opacity changes pass through validated main-process IPC to Electron's [native window opacity API](https://www.electronjs.org/docs/latest/api/browser-window#winsetopacityopacity-windows-macos). Finite values are clamped to 20–100%; nonnumeric/nonfinite inputs are rejected. Disk writes are debounced while dragging and flushed on hide or Quit. Older settings without opacity migrate to 100%.

`dist:win` is configured to produce an unsigned x64 NSIS installer in `release/`. Packaging acceptance belongs to chunk 10; an installer is not claimed as verified until that check runs. Installation may show an unsigned-app warning.

## Workspaces

Choose a workspace in the toolbar and select **Edit workspaces**. The editor sits beside ChatGPT; on narrow windows it temporarily occupies the content area. Closing the editor restores the same browser view. Switching workspaces does not start a new chat or change the ChatGPT account.

- **Personal** is created on first launch. Use **New workspace name → Create workspace** to add another, or **Workspace name → Rename** to change a name. Names are unique, case-insensitive, and limited to 80 characters; the maximum is 50 workspaces.
- Instructions (up to 50,000 characters), reference notes (up to 100,000 characters) and future context preferences save locally as you type. Rename and Create require their buttons. The selected workspace is saved too. Check **Saved on this computer** before relying on a saved edit.
- **Delete workspace…** opens a confirmation with Cancel. The last workspace cannot be deleted. Deletion removes that workspace's record and cleans its unshared imported copies after metadata is saved. It does not delete ChatGPT conversations, source files or other workspaces. If saving/cleanup fails, copies are retained and a notice explains the result.
- Automatic preparation and submission preferences are stored but inactive until chunk 9; both start off. Manual Preview context and Copy context are available. Workspace context is not automatically inserted, attached or sent. The separate opt-in Chrome highlight mode can submit selected-text questions. Imported files remain local references until you use the provider's own attachment flow.

Data is saved to `%APPDATA%\Context Overlay V2\workspaces.json`, outside Git, using serialized same-directory temporary writes and atomic replacement. The file is limited to 8 MiB. Attachment references use opaque IDs and validated metadata, not renderer-supplied filesystem paths.

If saving fails, edits remain in memory and **Retry saving** is available. A normal Quit retries saving; if workspace changes still cannot be saved, the app stays open and shows the error. If the existing JSON is unreadable, malformed or oversized, it remains untouched and workspace editing is disabled. Quit, back up that file, resolve the file problem, then restart. Do not delete personal data as a first troubleshooting step.

## File imports

1. Select a workspace, open **Edit workspaces** and scroll to **Saved files**.
2. Choose **Import files…**, or drag files from Windows into the outlined drop zone. Drops outside this zone are not workspace imports. Supported extensions: `.txt`, `.md`, `.markdown`, `.pdf`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`.
3. Review the filename, MIME type, byte size, extraction result and warnings. **View extracted text** displays a local preview of up to 20,000 characters, with the full extracted character count. **Include extracted text in context** controls the combined preview. Images instead use **List for manual attachment in context**; image bytes are never copied as text.
4. **Show saved file** reveals the independent copy in Explorer. To attach it, use ChatGPT's own Add files / + control and pick that copy or your original. The app does not upload or report successful provider attachments. Images retain their original bytes and require manual attachment; copying text later will not attach them.
5. **Remove file** removes its workspace reference and deletes unshared owned copies after the metadata save succeeds. Your source remains untouched. Workspace deletion uses the same cleanup rules. Cleanup failures show a notice; unused copies can remain after a failed save, crash or blocked deletion, so check the imports folder before removing data manually.

| Limit | Value |
| --- | --- |
| Files per batch / total batch size | 10 / 50 MiB |
| Text or Markdown file | 2 MiB |
| PDF file / pages extracted | 20 MiB / 200 pages |
| Image file | 10 MiB |
| Files / total bytes per workspace | 100 / 100 MiB |
| Extracted text per file | 200,000 characters |
| Extraction worker deadline / JS heap | 20 seconds / 192 MiB old generation + 32 MiB young generation |

Text supports strict UTF-8 and BOM-marked UTF-16, with normalized line endings. Mozilla PDF.js extracts selectable text; there is no OCR, password prompt or PDF script execution feature. Encrypted, malformed, empty and text/page-limit documents retain their original copies with a visible warning, no usable text and selection off. Content is not silently truncated and marked complete. Oversized files, unsupported extensions, nonlocal/UNC paths, folders, symbolic links and mismatched PDF/image signatures are rejected before being added. Signature checks identify the expected format; they are not a full image-integrity scan.

Copies live under `%APPDATA%\Context Overlay V2\imports\<opaque-ID>\original\<filename>`; extracted text is in the same ID folder's `text.txt`. Workspace JSON stores metadata and opaque IDs, never source paths or extracted text. Import processing is serialized and asynchronous; text/PDF parsing runs in a resource-limited worker so the UI remains available. Library diagnostics are suppressed instead of logging document content. Quit cancels unfinished imports, cleans partial copies, then flushes workspace metadata; completed imports remain saved. Switching workspaces does not redirect an in-progress import to a different workspace.

## Manual context preview and copying

1. Select a workspace and open **Edit workspaces**. Edit its instructions/notes and select the desired imported text in Saved files.
2. In **Context for ChatGPT**, choose **Preview context**. Review the full message: workspace heading and ordinary-user-context notice, reusable instructions, reference notes, then selected text/Markdown/PDF content in the same order as Saved files. Empty sections are labelled. Unselected filenames and contents are excluded.
3. Check the separate manual-attachment list. Selected images are named with an explicit notice that image bytes are absent. Missing/unreadable selected text, an empty workspace or an oversized combined message disables copying. Re-import or deselect unavailable text and preview again; attach originals manually where appropriate.
4. Choose **Copy context**. Only the exact reviewed text snapshot is written to the system clipboard; a status reports the text character count and remaining manual attachments. Then paste into ChatGPT yourself, use its Add files / + control for actual images/files, review, and send yourself.

The full combined preview is limited to 500,000 UTF-16 code units (the app's displayed character count), including labels. It includes complete available extracted text up to each file's 200,000-character import limit; it does not reuse the 20,000-character individual preview truncation. Over-budget context is blocked rather than silently shortened. This is a local size bound, not a token estimate or a promise about ChatGPT's model/usage limits.

Any workspace edit, selection change, imported-file change or workspace switch invalidates the preview for copying. Preview again to refresh it. Copy accepts only the current main-process preview token, not arbitrary renderer text; the clipboard receives the exact text reviewed even if a renderer response object is changed. Preparing a preview does not touch the clipboard. Closing the preview or exiting releases the cached snapshot. Context is assembled in memory and is not saved to logs or another context file.

Instructions are ordinary user-message text and do not override ChatGPT system instructions. File text is labelled reference material. Copy context neither creates a chat nor pastes, uploads, attaches or submits anything. Repeated show/hide retains the existing page and never submits context. The app uses Electron's main-process [clipboard API](https://www.electronjs.org/docs/latest/api/clipboard) through trusted, argument-validated IPC.

## Architecture and data

- `src/main/`: trusted Electron lifecycle, native window, remote-view policy and isolated ChatGPT view.
- `src/preload/`: sandbox-compatible, typed bridge for app identity and a small set of window controls.
- `src/renderer/`: local React interface with a content security policy.
- `src/shared/`: TypeScript contracts.
- `docs/`: requirements, decisions and progress.
- `.github/workflows/`: Windows validation.

Node integration is disabled, context isolation and sandboxing are enabled, navigation and popups from the local UI are denied, and permissions are denied by default. The ChatGPT view is separate from the trusted app UI and receives no preload bridge.

Electron's user-data directory is `%APPDATA%\Context Overlay`. Window preferences are written atomically to `window.json`, workspace records to `workspaces.json`, and imported copies/text to `imports/`. Browser sessions also remain outside this repository. Native IPC accepts only the exact trusted local page's main frame, validates arguments, and exposes no arbitrary filesystem or IPC access. Logs must never include credentials, cookies, prompts or document contents.

## Troubleshooting

- **Node or npm not found:** install Node.js 24 LTS and reopen the terminal.
- **PowerShell blocks npm.ps1:** use `npm.cmd` as shown above.
- **Port 5174 is occupied:** stop the conflicting development server and retry; a fixed loopback origin is deliberate.
- **Blank window or build error:** run `npm.cmd ci`, then `npm.cmd run build`, and inspect the terminal error.
- **ChatGPT fails to load:** check your connection, use Retry ChatGPT, or Open in browser. A service/browser restriction is a provider-dependent limitation; no account login is claimed as verified just because the page loaded.
- **The app disappeared after closing:** check the tray or its hidden-icons arrow; choose Show overlay. Launching the app again also restores the existing window.
- **Window settings could not be saved:** check free disk space and access to `%APPDATA%\Context Overlay`; the app displays a warning when persistence fails.

## Toolchain decisions

Exact package versions are pinned in `package.json` and `package-lock.json`. Electron provides the native desktop runtime; React and React DOM render the interface; TypeScript checks contracts; Vite bundles the renderer; electron-vite coordinates main/preload/renderer builds; electron-builder creates the Windows installer; ESLint, its JavaScript rules and typescript-eslint check code; the three `@types` packages provide Node and React declarations. Node's built-in test runner avoids a separate test dependency.

`pdfjs-dist` 6.5.438 adds Mozilla-maintained local PDF text extraction; its optional `@napi-rs/canvas` dependency supplies the Node compatibility primitives used by the legacy build. Parsing runs in a dedicated Node worker; the package requires Node >=22.13 or >=24, compatible with the chosen runtime. PDF.js's own bundled font/CMap resources are loaded locally. Packaging of these worker/assets/native optional dependencies must still be checked in chunk 10. Drop handling follows Electron's [webUtils guidance](https://www.electronjs.org/docs/latest/api/web-utils); the preload accepts actual disk-backed Files without returning their source paths to web content. See [PDF.js](https://mozilla.github.io/pdf.js/) for the parser.

Compatibility was checked against npm package metadata and official [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security), [electron-vite setup](https://electron-vite.org/guide/), [Vite prerequisites](https://vite.dev/guide/), and [electron-builder documentation](https://www.electron.build/). npm metadata is authoritative for the selected electron-vite 6 / Vite 8 versions where the guide still describes an older release.
