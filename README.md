# Context Overlay

A personal Windows desktop app for ChatGPT and reusable project context.

## Current status

Chunks 1–6 of 10 are implemented: the floating desktop window embeds ChatGPT with a persistent session, native opacity, a configurable global shortcut and locally saved named workspaces. Manual account sign-in and continued recognition after a process restart were verified on Windows on December 6, 2026, for the tested account. Provider restrictions and session expiry still apply. File imports, context transfer and automatic preparation/submission are not implemented yet.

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

Both paths use the same commands. `npm.cmd` is npm's Windows launcher and avoids PowerShell execution-policy problems with `npm.ps1`. In a terminal permitting npm scripts, `npm` works as well.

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

## ChatGPT sign-in and browser behavior

1. Launch the normal app using `npm.cmd run dev` or `npm.cmd start`.
2. Click **Log in** inside ChatGPT and complete the provider's own sign-in flow yourself, including any popup, verification or consent. Do not share passwords, codes, cookies or tokens in chat.
3. Use your normal ChatGPT account and subscription. The app does not copy an existing Chrome login or include a subscription.
4. To verify persistence, choose **Quit Context Overlay** from the tray, launch again, and confirm that ChatGPT still recognizes your account. Website session expiry can still require signing in again.

The embedded ChatGPT view and its sign-in popups share `persist:context-overlay-chatgpt`, separate from the trusted local app UI. Chromium stores the profile under `%APPDATA%\Context Overlay\Partitions\context-overlay-chatgpt`. The app flushes browser storage before a normal Quit. Hiding, showing and resizing keep the existing browser view alive.

**Back** navigates within the embedded site. **Reload ChatGPT** reloads its current page; after a loading failure, **Retry ChatGPT** opens the ChatGPT home page to recover. The main conversation area is a native `WebContentsView`, not an iframe. The toolbar, notices and footer stay outside its measured bounds.

ChatGPT, OpenAI authentication, and explicitly recognized Microsoft and Apple sign-in origins can navigate inside sandboxed views/popups. Google sign-in is intercepted with an explanation and **Return to ChatGPT** recovery action because Google disallows embedded authentication. Other HTTPS destinations are offered in a local **Open link** notice rather than launched automatically. Unsupported protocols, local-file navigation and URLs containing credentials are blocked. No provider page or popup receives the app's preload bridge.

### Google sign-in limitation

Google may show a generic “browser doesn't support JavaScript” rejection even though the overlay runs JavaScript. Its [supported-browser policy](https://support.google.com/accounts/answer/7675428) excludes embedded browsers. The app does not spoof a supported browser or bypass this restriction, and it does not pass Google OAuth callback URLs into another browser.

For an eligible account, OpenAI documents an alternative: sign into ChatGPT in your normal browser, open **Settings > Security and login > Password**, and use **Add** if offered. Complete that credential setup yourself. Then return to the overlay, choose **Return to ChatGPT**, select Log in, and try the email/OpenAI-password option rather than Continue with Google. If Add is absent or disabled, the option is not available for your account. See [OpenAI's password instructions](https://help.openai.com/en/articles/4936828-resetting-or-changing-your-chatgpt-password). This route still needs verification on your account; browser fallback remains separate from the embedded session.

Embedded sign-in can be restricted by OpenAI, identity providers, account policies or browser checks. A loaded page is not proof of a working login. If the site rejects embedding, use **Open in browser** to open the fixed ChatGPT home page in your normal browser. That browser has a separate session: signing in there does not sign into the overlay, and it cannot support the overlay's future automatic context features. The app does not bypass browser restrictions, change its user agent, weaken certificates or disable web security.

Camera, microphone, location, device access and notifications are denied in the embedded session in this chunk. Voice/video permission flows are not implemented. Normal provider text chat is the target.

## Window and tray controls

- Drag the Windows title bar or app header, and resize from the window edges. The normal minimum size is 480 × 400; a smaller display work area takes precedence so the window remains reachable.
- Toggle **Always on top** in the toolbar or tray menu to keep the overlay above normal application windows. It defaults to off and is saved across restarts.
- Drag **Opacity** between 20% and 100%, or focus it and use the arrow keys. The percentage updates live; **Reset to 100%** restores full opacity. Windows applies opacity to the entire native window, including ChatGPT. The setting defaults to 100% and survives hide/show and restarts.
- **Hide to tray** or the title-bar close button hides the existing window without resetting its page. Minimize uses the normal Windows taskbar behavior.
- Right-click the mint C tray icon for **Show overlay / Hide overlay**, **Always on top**, **Restore opacity to 100%**, and **Quit Context Overlay**. Opacity recovery restores full opacity and shows/focuses the window, even when hidden or minimized. Double-click the tray icon to restore and focus the window. Windows may place this icon under the taskbar's hidden-icons arrow.
- **Quit Context Overlay** saves settings and exits. If tray creation fails, Hide is disabled and closing quits safely instead.
- Size, position and maximized state are saved. If monitors or display scaling change, the window is fitted inside an available display work area.
- Launching another copy brings the existing overlay forward instead of opening another window.

### Show/hide keyboard shortcut

Press **Ctrl+L** to hide a visible overlay; press it again to show and focus it. A minimized overlay is restored. The same ChatGPT view stays alive, preserving its page and draft. The app must be running; the shortcut cannot start a fully exited app. If the tray is unavailable, the toggle minimizes instead of hiding, keeping taskbar recovery available.

Expand **Keyboard shortcut** below the opacity slider to type another combination and choose **Save shortcut**. **Use Ctrl+Shift+Space** applies the original specification's alternative. Supported combinations use Ctrl or Alt, optional Shift, and a letter, digit, Space or F1–F24. The preference is saved across restarts; old settings migrate to Ctrl+L.

Ctrl+L takes precedence over other applications' normal Ctrl+L action while registered (for example, focusing a browser address bar). Pick another combination if you want to keep that behavior. If Windows refuses a binding because another app owns it, a visible warning explains recovery and the previous working binding remains active. A failed startup binding can be retried by saving it again, or replaced. Tray Show and launching the app again remain available. Quit releases the app's binding. Registration follows Electron's [global shortcut API](https://www.electronjs.org/docs/latest/api/global-shortcut).

Opacity changes pass through validated main-process IPC to Electron's [native window opacity API](https://www.electronjs.org/docs/latest/api/browser-window#winsetopacityopacity-windows-macos). Finite values are clamped to 20–100%; nonnumeric/nonfinite inputs are rejected. Disk writes are debounced while dragging and flushed on hide or Quit. Older settings without opacity migrate to 100%.

`dist:win` is configured to produce an unsigned x64 NSIS installer in `release/`. Packaging acceptance belongs to chunk 10; an installer is not claimed as verified until that check runs. Installation may show an unsigned-app warning.

## Workspaces

Choose a workspace in the toolbar and select **Edit workspaces**. The editor sits beside ChatGPT; on narrow windows it temporarily occupies the content area. Closing the editor restores the same browser view. Switching workspaces does not start a new chat or change the ChatGPT account.

- **Personal** is created on first launch. Use **New workspace name → Create workspace** to add another, or **Workspace name → Rename** to change a name. Names are unique, case-insensitive, and limited to 80 characters; the maximum is 50 workspaces.
- Instructions (up to 50,000 characters), reference notes (up to 100,000 characters) and future context preferences save locally as you type. Rename and Create require their buttons. The selected workspace is saved too. Check **Saved on this computer** before relying on a saved edit.
- **Delete workspace…** opens a confirmation with Cancel. The last workspace cannot be deleted. Deletion removes only that workspace's local record and file references; it does not delete ChatGPT conversations or modify other workspaces. File cleanup belongs to chunk 7.
- Automatic preparation and submission preferences are stored but inactive until chunk 9; both start off. No workspace text is sent to ChatGPT in this build. File references are displayed as local references, not as provider attachments. Adding/importing files arrives in chunk 7; preview/copy arrives in chunk 8.

Data is saved to `%APPDATA%\Context Overlay\workspaces.json`, outside Git, using serialized same-directory temporary writes and atomic replacement. The file is limited to 8 MiB. Attachment references use opaque IDs and validated metadata, not renderer-supplied filesystem paths.

If saving fails, edits remain in memory and **Retry saving** is available. A normal Quit retries saving; if workspace changes still cannot be saved, the app stays open and shows the error. If the existing JSON is unreadable, malformed or oversized, it remains untouched and workspace editing is disabled. Quit, back up that file, resolve the file problem, then restart. Do not delete personal data as a first troubleshooting step.

## Architecture and data

- `src/main/`: trusted Electron lifecycle, native window, remote-view policy and isolated ChatGPT view.
- `src/preload/`: sandbox-compatible, typed bridge for app identity and a small set of window controls.
- `src/renderer/`: local React interface with a content security policy.
- `src/shared/`: TypeScript contracts.
- `docs/`: requirements, decisions and progress.
- `.github/workflows/`: Windows validation.

Node integration is disabled, context isolation and sandboxing are enabled, navigation and popups from the local UI are denied, and permissions are denied by default. The ChatGPT view is separate from the trusted app UI and receives no preload bridge.

Electron's user-data directory is `%APPDATA%\Context Overlay`. Window preferences are written atomically to `window.json` and workspace records to `workspaces.json`. Browser sessions and future copied imports also belong outside this repository. This build has no imported files. Native IPC accepts only the exact trusted local page's main frame, validates arguments, and exposes no arbitrary filesystem or IPC access. Logs must never include credentials, cookies, prompts or document contents.

## Troubleshooting

- **Node or npm not found:** install Node.js 24 LTS and reopen the terminal.
- **PowerShell blocks npm.ps1:** use `npm.cmd` as shown above.
- **Port 5173 is occupied:** stop the conflicting development server and retry; a fixed loopback origin is deliberate.
- **Blank window or build error:** run `npm.cmd ci`, then `npm.cmd run build`, and inspect the terminal error.
- **ChatGPT fails to load:** check your connection, use Retry ChatGPT, or Open in browser. A service/browser restriction is a provider-dependent limitation; no account login is claimed as verified just because the page loaded.
- **The app disappeared after closing:** check the tray or its hidden-icons arrow; choose Show overlay. Launching the app again also restores the existing window.
- **Window settings could not be saved:** check free disk space and access to `%APPDATA%\Context Overlay`; the app displays a warning when persistence fails.

## Toolchain decisions

Exact package versions are pinned in `package.json` and `package-lock.json`. Electron provides the native desktop runtime; React and React DOM render the interface; TypeScript checks contracts; Vite bundles the renderer; electron-vite coordinates main/preload/renderer builds; electron-builder creates the Windows installer; ESLint, its JavaScript rules and typescript-eslint check code; the three `@types` packages provide Node and React declarations. Node's built-in test runner avoids a separate test dependency.

Compatibility was checked against npm package metadata and official [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security), [electron-vite setup](https://electron-vite.org/guide/), [Vite prerequisites](https://vite.dev/guide/), and [electron-builder documentation](https://www.electron.build/). npm metadata is authoritative for the selected electron-vite 6 / Vite 8 versions where the guide still describes an older release.
