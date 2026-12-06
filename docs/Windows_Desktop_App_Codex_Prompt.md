# Aim & Audience

Act as my senior pair-programmer and product-minded Windows desktop developer. Build a complete, runnable personal AI overlay application and publish its source code to a new PUBLIC GitHub repository under my authenticated personal account.

Use https://getmemorai.com/ only as a reference for the core idea: a floating desktop window that gives me access to my existing AI services and reusable project context. Create an original app with its own name, interface and code. Use **Context Overlay** as the working name and **context-overlay-windows** as the default repository name.

This is for my personal use. I do not want to monetize it. Prioritize a working application, straightforward setup and maintainable code. Implement the application in the workspace; do not stop at advice, a mockup or a plan.

# Background & Boundaries

## Platform and defaults

- Build an installable Windows desktop application. Target Windows 11 x64; support Windows 10 x64 if the selected runtime still supports it, and document the verified requirements.
- Assume Antigravity is my primary editor and runtime. Provide exact PowerShell commands that work from its terminal, plus a local Windows terminal fallback.
- Prefer **Electron + TypeScript + React + Vite**. Electron fits because this app needs native window controls and embedded browser sessions. Use one maintained packaging tool to produce an unsigned Windows installer for personal use.
- Check current official documentation and choose mutually compatible stable versions. Pin dependencies with a lockfile. Keep dependencies minimal and justify each added dependency in one sentence.
- Use local JSON persistence with atomic writes for the prototype. Keep settings, workspace data, imported files and browser sessions in the application's Windows user-data directory, outside the source repository.
- No separate backend, hosted database, app registration, payment system, subscription management, licence checks, telemetry or analytics.
- I will sign into AI providers with my own accounts. Do not require an AI API key or imply that this app includes paid AI subscriptions. Online AI services still require an internet connection.
- Implement only the features enumerated below. Do not import additional features or roadmap items from the reference website. Opacity control and a documented Windows capture-exclusion option are explicitly required.

## 1. Floating Windows overlay

- Create a real desktop window that can stay above normal application windows, with a visible Always on top toggle.
- Make it draggable and resizable, with usable minimum dimensions and normal minimize/close controls.
- Persist its size and position. Restore it within the visible display area if monitor configuration changes.
- Provide a Windows tray icon with Show/Hide, Restore opacity to 100%, and Quit actions. Closing the overlay may hide it to the tray; clearly document that behaviour.
- Use a compact toolbar containing the provider selector, workspace selector, New chat button, Always on top toggle, opacity control and Settings button.
- Make the AI conversation the main content area. Keep workspace editing in a drawer or separate settings surface that does not overlap the embedded browser incorrectly.

## 2. Opacity control — required

- Include an immediately accessible slider from **20% to 100%**, with a numeric percentage and a Reset to 100% button. Default to 100% on first launch.
- Changes must take effect live while dragging the slider.
- Apply opacity to the **actual native desktop window**, including the displayed AI page. For Electron, use `BrowserWindow.setOpacity()` through validated main-process IPC; changing only a React element's CSS is insufficient.
- Persist the setting across hiding, reopening and restarting the application.
- Keep the overlay interactive at every permitted opacity level.
- Clamp and validate values in the main process. The tray's Restore opacity action must recover a readable window even when the slider is difficult to see.
- Verify this on Windows with the embedded provider view visible. Do not claim native opacity works based solely on browser-preview testing.

## 3. Global keyboard shortcut

- Default to **Ctrl+Shift+Space** to show or hide the overlay while another application has focus.
- Make the shortcut configurable and persist the chosen combination.
- Detect registration conflicts, show a clear error and retain the last working shortcut.
- Showing an existing conversation must not reset it or resend context.

## 4. AI providers and existing accounts

- Include ChatGPT, Claude, Gemini and user-defined HTTPS provider URLs.
- Load the real provider website in an Electron `WebContentsView`, with a secure, persistent browser session. Keep the trusted local app UI separate from remote provider content.
- Use persistent session partitions so login survives restarts and provider sessions remain isolated from each other. Workspaces may share the same account for a given provider.
- Support ordinary provider navigation and sign-in popups without exposing native app privileges to remote content.
- Validate custom URLs and handle loading failures with Retry and Open in browser actions.
- Some providers may restrict embedded sign-in or automated interaction. Investigate actual behaviour and use supported flows. If embedding is blocked, explain the limitation and provide Open in browser; do not pretend that external-browser mode supports the overlay's automated context features.

## 5. Named context workspaces

- Create, rename, select and delete named workspaces. Confirm workspace deletion and preserve unrelated provider conversations.
- Each workspace stores its provider/custom URL, reusable instruction text, reference notes, imported-file references and automatic-context preferences.
- Show the selected workspace clearly and save edits locally.
- Assemble a readable context message with labelled instructions, notes and selected attachment content in a predictable order.
- Treat reusable instructions as text supplied in a normal chat message. Do not claim they override a provider's system instructions.

## 6. File imports

- Support a file picker and drag-and-drop for plain text, Markdown, PDFs and common image formats.
- Copy imported files into the local application-data directory; store only metadata and references in workspace JSON. Show filenames, types, sizes and a Remove action.
- Read text and Markdown locally. Extract selectable PDF text using a maintained library; report unreadable, encrypted or oversized files clearly.
- Keep images as image attachments for providers that support them. Use the provider's normal attachment flow where it can be implemented reliably; otherwise let me attach the file manually using the provider interface.
- Make the difference between a file saved in a workspace and a file actually attached to a provider conversation visible.
- Never silently omit an attachment or send only its filename while reporting that its contents were sent.
- Set reasonable documented file-size limits and keep imports responsive.

## 7. Context loading and optional Auto Send

- Add a Preview context action and separate toggles for automatically loading context into a new conversation and automatically submitting it.
- Default automatic submission to off. When disabled, prepare the context for review without submitting it.
- When enabled, submit the prepared context once after a new conversation is ready. Prevent duplicate submissions during page loads, retries, navigation and repeated show/hide actions.
- Use small provider-specific adapters for starting a new chat, locating the composer, inserting text and sending. Detect whether each action is supported.
- Report unsupported automation or failures honestly. Provide a manual Copy context button and a clear instruction to paste it into the provider's composer. This button copies text only.
- For custom providers, default to manual context transfer unless a compatible adapter has actually been implemented.
- Make provider loading, context preparation, successful submission and failures visible in the app.

## 8. Fresh conversations with saved context

- New chat starts a fresh conversation with the selected provider while retaining account login and the selected workspace.
- Restore the workspace's prepared context according to its automatic-context settings.
- Preserve existing provider conversations and local workspace data.
- A fresh conversation must not be described as increasing provider limits or bypassing rate limits.

## 9. Local storage and application security

- Keep workspace content, attachments, preferences and browser-session data on my PC. Interactions with AI services go directly to those services.
- Disable Node integration in remote content, enable context isolation and sandbox remote views. Expose only a small, typed, validated IPC bridge to the trusted local UI.
- Validate IPC senders, file access, URLs and external-navigation requests. Keep privileged app APIs unavailable to provider pages and their subframes.
- Maintain a suitable content security policy for the local UI. Do not weaken certificate validation or browser security to make a provider load.
- Keep logs free of credentials, cookies, prompt contents and imported documents. Separate provider-owned data practices from what this application stores locally.
- Ensure private runtime data never enters Git history.

## 10. Windows screen-capture privacy — required

I supplied a screenshot describing an operating-system window flag used to exclude an overlay from screen captures. Include the applicable Windows mechanism as a privacy option for ordinary screen sharing and recording. Explain its limits accurately; do not promise universal invisibility or compatibility with restricted applications.

- Add a clearly labelled **Exclude overlay from supported screen captures** toggle in Settings. Default it to off, persist the preference, and show its current state. Keep it separate from opacity, Always on top and Show/Hide.
- Implement the setting in the Electron main process with `BrowserWindow.setContentProtection(enabled)`, reached through the trusted UI's typed, validated IPC bridge. On Windows, Electron maps this to `SetWindowDisplayAffinity` with `WDA_EXCLUDEFROMCAPTURE`. Use Electron's existing API; a separate native module is unnecessary for this requirement.
- The screenshot also mentions macOS `NSWindow.sharingType` and `NSWindowSharingNone`. Those identifiers are background context, not Windows implementation instructions. Do not add a macOS build.
- Apply the saved setting to app-owned `BrowserWindow` instances before first showing them, including any app-created settings or sign-in windows. Ensure the embedded provider content is covered in the actual window configuration. Handle newly created windows and window recreation consistently.
- Keep the overlay visible and interactive on my own screen when exclusion is enabled. Its normal process identity, tray controls, window management and Quit action must remain intact.
- Use `isContentProtected()` to report Electron's setting state, not as proof that every recorder excludes the window. If setting application fails, report that accurately and keep the app usable.
- Document that `WDA_EXCLUDEFROMCAPTURE` is supported starting with Windows 10 version 2004; older Windows versions behave differently. Keep the project's separate runtime support requirements explicit.
- Explain that exclusion is best effort: Windows applies it to supported capture paths, it is not a security guarantee, and it does not stop an external camera. A setting change is not immediate proof that captured frames are protected.
- Do not describe this control as a way to hide a running application, bypass a proctor, override another application's restrictions or defeat every recording tool. No process cloaking, code injection, security-service modification or recorder tampering belongs in this implementation.
- On an actual supported Windows machine, compare capture exclusion off and on using non-sensitive sample content and an available ordinary capture tool. Inspect the resulting screenshot or recording. Record the Windows build, app/runtime version, capture tool/version, capture mode and observed result in `docs/capture-compatibility.md`. Mark untested combinations as untested, including native dialogs and external-browser windows.
- Test privacy and opacity together at 20%, 50% and 100%. Confirm the toggle, startup restoration, embedded view, show/hide and tray recovery remain usable. Never claim the feature works based only on a browser preview or a mocked method call.

Use these official references, checking the documentation for the versions actually selected:

- [Electron BrowserWindow: setContentProtection and isContentProtected](https://www.electronjs.org/docs/latest/api/browser-window#winsetcontentprotectionenable)
- [Microsoft: SetWindowDisplayAffinity](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity)

## 11. Everyday productivity and LockDown Browser compatibility

I use Respondus LockDown Browser for some of my work and would like to use this assistant while working. Distinguish normal desktop multitasking from a restricted session. Treat simultaneous use with LockDown Browser as configuration-dependent and unverified unless a supported, institution-approved configuration is actually demonstrated.

- During ordinary desktop work, the app must remain available while I use other allowed applications. Keep idle resource use modest, retain workspace state, and let me show or hide the overlay with its normal shortcut and tray controls.
- Document in `docs/restricted-environments.md` that capture exclusion controls window capture; it does not grant permission to run another process, restore blocked shortcuts, bypass application restrictions or establish LockDown Browser compatibility.
- Check Respondus's current official documentation for supported allowed-application or accessibility arrangements. Identify the relevant configuration and any institution/IT involvement needed. Do not assume that a custom Electron overlay or an AI provider is an allowed application merely because some other desktop programs can be allowed.
- Support simultaneous use only through an actually supported configuration explicitly permitted for the relevant session. Instructor permission alone does not establish technical compatibility. Leave this integration unsupported if no supported arrangement can be verified, and state that limit plainly in the README.
- If a restricted session requires other applications to close, the user must be able to use **Quit** to exit this application fully, including its tray process, provider views and background tasks. Save local edits and unregister global shortcuts during normal shutdown. Distinguish closing to tray from quitting.
- Do not add process renaming, application impersonation, forced relaunch loops, injection, privileged hooks, anti-detection behaviour, or changes to LockDown Browser/Respondus Monitor to keep the app running through restrictions.
- Do not claim to inspect, monitor or control LockDown Browser unless an official supported integration has actually been implemented. No automatic restricted-session detection is required for this version.
- Validate ordinary multitasking on Windows. Describe any permitted restricted-session checks that remain necessary without experimenting during a live assessment or promising an unsupported result.

Reference: [Respondus LockDown Browser: application and resource restrictions](https://web.respondus.com/he/lockdownbrowser/). Respondus documents that application access is controlled by the assessment configuration; do not infer blanket approval or compatibility for this app.

# Clarity & Call to Action

## Implementation workflow

1. Inspect the workspace, applicable instructions, Git status, available tools and host operating system. Preserve existing user work.
2. Ask at most three questions, and only about genuinely blocking missing information. Otherwise state the defaults above and proceed. A GitHub sign-in blocker must not stop independent implementation work.
3. Establish the clean branch workflow described below, then implement the native window, opacity, shortcut and one real provider first. Continue through the remaining enumerated features, including capture privacy and honest restricted-environment documentation.
4. Add focused tests for context assembly, persistence, opacity validation and duplicate-send prevention. Review capture-setting persistence and full Quit behaviour; verify actual capture outcomes manually on Windows. Run type checks, linting, tests and the production build; fix failures you can resolve.
5. Build the Windows installer on Windows or through a Windows GitHub Actions runner, and retain the installer as a downloadable build artifact. A hosted Linux/browser environment may preview the local UI, but it cannot establish native Windows behaviour. Identify any Windows checks that remain manual.
6. Finish repository publication and report the real repository URL, branch state, validation results and installer location. Never invent a successful push, test result or downloadable installer.

## Repository files and run commands

Use a consistent structure such as `src/main/`, `src/preload/`, `src/renderer/`, `src/shared/`, `tests/`, `docs/` and `.github/workflows/`.

Include complete source files, `README.md`, `.gitignore`, `.env.example`, `package.json`, a lockfile, build configuration and a Windows CI workflow. No environment variables should be necessary for normal use; say so in `.env.example` instead of inventing credentials.

Implement and document these package commands:

```powershell
npm ci
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
npm run dist:win
```

The README must explain prerequisites, Antigravity setup, local Windows setup, provider sign-in, workspace use, opacity controls, capture-exclusion controls and limitations, data location, packaging, known provider limitations and the distinction between closing to tray and fully quitting. Link `docs/capture-compatibility.md` and `docs/restricted-environments.md`; clearly state that LockDown Browser compatibility is not guaranteed. Include a short architecture explanation and useful troubleshooting.

## PUBLIC GitHub repository — required action

I explicitly authorize you to create a **new public repository** for this project under my authenticated personal GitHub account and push this project's source. Public visibility is intentional. Publish only project source, configuration and synthetic examples; keep my runtime data and account information private.

- Prefer an available GitHub integration; use GitHub CLI when appropriate. Check repository state and authentication first. Derive the owner from the authenticated account; do not invent a username.
- Use `context-overlay-windows` unless it is unavailable. If that name already exists, do not overwrite it; choose an unused variant and report the name.
- For a fresh project, initialize `main` with a small scaffolding/documentation commit, then create `feature/windows-overlay` for implementation. Keep `main` stable.
- Commit the completed feature after checks. Fast-forward this new project's `main` only once the implementation passes the checks available to you; push both branches. If unresolved validation failures remain, push the feature branch and open a draft PR describing them instead of merging broken work.
- If a Windows runner is needed to establish whether packaging works, first publish the scaffold on `main` and the implementation on the feature branch, run Windows CI, and merge only after it passes. Keep the scaffold on `main` if CI remains blocked or fails.
- Create the actual public remote and push the commits. Merely printing commands does not complete this requirement when authenticated tools are available.
- Before publication, inspect the staged changes and tracked history. Exclude `.env` files except `.env.example`, credentials, cookies, browser profiles, workspace data, imported personal files, logs, `node_modules/` and generated installers/build output. Commit the lockfile.
- Never change an unrelated repository's visibility, replace its remote, force-push or discard existing work.
- If authentication is missing, finish the application and local commits, then provide the minimum sign-in step needed to finish publication. Do not ask me to paste a GitHub token into chat.

Use these commands where appropriate, adapting to the observed repository state rather than running them blindly:

```powershell
git status --short --branch
git remote -v
gh auth status

# Fresh project only; create the scaffold files before this first commit.
git init -b main
git add README.md .gitignore .env.example
git commit -m "chore: initialize Windows overlay project"
git switch -c feature/windows-overlay

# After implementation, validation and staged-file review.
git add <explicit-project-paths>
git diff --cached --stat
git diff --cached --check
git commit -m "feat: build personal Windows AI overlay with opacity control"

# For a validated new project.
git switch main
git merge --ff-only feature/windows-overlay
gh repo create context-overlay-windows --public --source . --remote origin --description "Personal Windows AI overlay with workspaces and opacity control"
git push -u origin main
git push -u origin feature/windows-overlay
gh repo view --json url,visibility,defaultBranchRef
```

Replace `<explicit-project-paths>` with reviewed real project paths. If a connector creates the remote instead, add the actual returned remote URL with `git remote add origin <actual-url>` only when no remote exists. If authentication, naming or merge state differs, adapt safely and explain the remaining step.

## Manual acceptance checks

1. Launch the desktop app; move and resize it; verify Always on top and tray controls while another application is active.
2. Change opacity through 20%, 50% and 100% with a real provider page visible. Verify live whole-window changes, restart persistence and tray recovery to 100%.
3. Show/hide the overlay with the global shortcut from another app; change the shortcut and verify conflict handling.
4. Open each provider and a custom HTTPS URL; verify supported sign-in persistence and honest handling of blocked embedding.
5. Create a workspace, import supported files, edit its context and restart. Verify saved data and distinguish stored files from provider attachments.
6. Preview context, try manual transfer and supported automatic submission, then start a new chat. Verify context restoration and that repeated overlay toggles never duplicate a submission.
7. On a supported Windows machine, record capture results with exclusion off and on, including the embedded provider view. Check combined opacity/privacy settings, restart restoration and newly created app windows. Report tested and untested capture combinations accurately.
8. Confirm the overlay works while ordinary permitted applications have focus. Save edits and choose Quit; verify the tray icon, app processes and global shortcuts are gone, then relaunch and confirm local state is restored. Document restricted-session compatibility separately without claiming an unverified integration.

## Response format

Keep explanations concise and use these sections in this order:

1. **Assumptions** — no more than five bullets.
2. **Defaults I chose** — stack, supported Windows versions, data location and packaging.
3. **Quick Questions** — zero to three genuinely blocking questions; proceed using stated defaults where possible.
4. **Plan** — no more than seven ordered implementation steps.
5. **Build** — implement complete runnable files; identify their paths and explain the resulting behaviour.
6. **Antigravity Run Instructions** — exact PowerShell commands; Path A for Antigravity and Path B for a local Windows terminal. Explain any hosted-environment limitation briefly.
7. **Verify** — checks actually run, their results and the eight manual checks above. Separate API setting state from observed capture results and mark restricted-session compatibility unverified unless demonstrated through a supported, permitted setup.
8. **GitHub Sync Steps** — actual public repository URL and state, relevant commands, commit message suggestion, push commands and any blocker. If conflicts occur, explain how to resolve them without losing work.
9. **Next Iteration Options** — three concrete refinements within this specification, such as provider reliability, accessibility or performance; do not expand the feature scope.

Complete all unblocked implementation work. Distinguish working features from provider-dependent limitations and Windows checks that still need to run.

Begin with concise assumptions. Ask only genuinely blocking questions, then proceed with all independent implementation work.

