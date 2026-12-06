# Context Overlay

A personal Windows desktop app for ChatGPT and reusable project context.

## Current status

Chunks 1–2 of 10: the desktop foundation and native floating-window controls. The window supports Always on top, tray hide/show/quit, and saved size, position and maximized state. ChatGPT embedding, login, opacity, shortcuts, workspaces, imports and context transfer are not implemented yet.

**ChatGPT only:** use your existing ChatGPT account once sign-in is implemented. There are no other providers, custom provider URLs, API keys, included subscriptions, backend services, telemetry or analytics.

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

`test` runs focused tests for monitor placement, atomic settings persistence and IPC validation. `test:smoke` must follow `build`: it launches real Electron processes using isolated temporary data to check the toolbar, native pin, tray actions, close-to-tray, minimize/restore, restart persistence, off-screen recovery, corrupt-settings warnings and Node isolation. `start` opens the production build. Use the tray's Quit action or press Ctrl+C in the development terminal to stop development; closing the window hides it to the tray.

## Window and tray controls

- Drag the Windows title bar or app header, and resize from the window edges. The normal minimum size is 480 × 400; a smaller display work area takes precedence so the window remains reachable.
- Toggle **Always on top** in the toolbar or tray menu to keep the overlay above normal application windows. It defaults to off and is saved across restarts.
- **Hide to tray** or the title-bar close button hides the existing window without resetting its page. Minimize uses the normal Windows taskbar behavior.
- Right-click the mint C tray icon for **Show overlay / Hide overlay**, **Always on top**, and **Quit Context Overlay**. Double-click the tray icon to restore and focus the window. Windows may place this icon under the taskbar's hidden-icons arrow.
- **Quit Context Overlay** saves settings and exits. If tray creation fails, Hide is disabled and closing quits safely instead.
- Size, position and maximized state are saved. If monitors or display scaling change, the window is fitted inside an available display work area.
- Launching another copy brings the existing overlay forward instead of opening another window.

The tray's opacity recovery action will arrive with chunk 4's native opacity control.

`dist:win` is configured to produce an unsigned x64 NSIS installer in `release/`. Packaging acceptance belongs to chunk 10; an installer is not claimed as verified until that check runs. Installation may show an unsigned-app warning.

## Architecture and data

- `src/main/`: trusted Electron lifecycle and native window.
- `src/preload/`: sandbox-compatible, typed bridge for app identity and a small set of window controls.
- `src/renderer/`: local React interface with a content security policy.
- `src/shared/`: TypeScript contracts.
- `docs/`: requirements, decisions and progress.
- `.github/workflows/`: Windows validation.

Node integration is disabled, context isolation and sandboxing are enabled, navigation and popups from the local UI are denied, and permissions are denied by default. The future ChatGPT view will be separate from the trusted app UI and will not receive the preload bridge.

Electron's user-data directory is `%APPDATA%\Context Overlay`. Window preferences are written atomically to `window.json` there. Runtime sessions, future workspaces and copied imports also belong outside this repository. This build has no workspace persistence or imported files. Native IPC accepts only the exact trusted local page's main frame, validates arguments, and exposes no arbitrary filesystem or IPC access. Logs must never include credentials, cookies, prompts or document contents.

## Troubleshooting

- **Node or npm not found:** install Node.js 24 LTS and reopen the terminal.
- **PowerShell blocks npm.ps1:** use `npm.cmd` as shown above.
- **Port 5173 is occupied:** stop the conflicting development server and retry; a fixed loopback origin is deliberate.
- **Blank window or build error:** run `npm.cmd ci`, then `npm.cmd run build`, and inspect the terminal error.
- **ChatGPT is missing:** this is expected through chunk 2. Embedding and real sign-in testing are scheduled for chunk 3.
- **The app disappeared after closing:** check the tray or its hidden-icons arrow; choose Show overlay. Launching the app again also restores the existing window.
- **Window settings could not be saved:** check free disk space and access to `%APPDATA%\Context Overlay`; the app displays a warning when persistence fails.

## Toolchain decisions

Exact package versions are pinned in `package.json` and `package-lock.json`. Electron provides the native desktop runtime; React and React DOM render the interface; TypeScript checks contracts; Vite bundles the renderer; electron-vite coordinates main/preload/renderer builds; electron-builder creates the Windows installer; ESLint, its JavaScript rules and typescript-eslint check code; the three `@types` packages provide Node and React declarations. Node's built-in test runner avoids a separate test dependency.

Compatibility was checked against npm package metadata and official [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security), [electron-vite setup](https://electron-vite.org/guide/), [Vite prerequisites](https://vite.dev/guide/), and [electron-builder documentation](https://www.electron.build/). npm metadata is authoritative for the selected electron-vite 6 / Vite 8 versions where the guide still describes an older release.
