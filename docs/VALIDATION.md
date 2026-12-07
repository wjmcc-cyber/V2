# Validation and remaining checks

## Chunk 1: desktop foundation

Host: Windows 11 x64 (build 26200). Development runtime: Node.js 24.23.0 and npm 11.21.3. Exact application dependencies are recorded in the lockfile.

- Type checking and linting pass.
- Production main, sandboxed preload and React renderer build successfully.
- The native Windows smoke check launches Electron and confirms React rendered, the read-only preload bridge is present, and Node globals are unavailable in the renderer.
- The development command launches successfully; its styled welcome screen was visually inspected on the native Windows desktop. Smoke launches use a separate temporary user-data directory to avoid cache contention with an open development preview.
- At chunk 1, `npm test` discovered zero unit tests; chunk 2 adds focused tests below.
- A clean `npm ci` installation is checked before publishing this chunk.
- Windows CI is included; its remote outcome must be reported separately from local checks.

## Dependency audit

`npm audit --omit=dev` reports zero vulnerabilities in production dependencies. The full audit currently reports 12 findings in development/packaging dependencies (11 moderate, 1 high), inherited from the latest stable electron-builder 26 toolchain. Compatible `npm audit fix` does not resolve them. The high finding is in transitive `tar`; moderate findings include `glob` and `minimatch` and their dependent packaging packages.

Do not use `npm audit fix --force` blindly: npm currently proposes downgrading electron-builder to an older major version. Do not introduce cross-major transitive overrides without packaging compatibility checks. Reassess the packaging toolchain and these findings before installer acceptance in chunk 10. They are not shipped as app production dependencies, but remain a build-tool risk. Keep this work on the feature branch pending review.

## Chunk 2: floating window and tray

- Ten focused tests cover removed-monitor restoration, negative monitor coordinates, small displays, spanning windows, invalid settings, serialized atomic writes, corrupt/oversized settings, write-failure recovery, trusted IPC senders and boolean validation.
- Native Windows lifecycle checks launch four separate Electron processes with isolated synthetic data. They exercise the actual React pin button in both directions, renderer/tray state synchronization, rejected invalid IPC, hide/show without recreating the page, close-to-tray, minimize/restore, maximization, restart restoration, native tray Quit, off-screen recovery and corrupt-settings warnings.
- The visible toolbar was checked on the Windows desktop: clicking Always on top changes the control from Off to On and completes normally. The native getter is also asserted in the automated checks.
- A desktop check exposed Electron's default taskbar-relative floating level losing its topmost flag on this host. The app uses the documented `pop-up-menu` level, the lowest level above the Windows taskbar, for pinning and restores the normal level when unpinned. Restoration reapplies the level after showing/maximizing. See [Electron window levels](https://www.electronjs.org/docs/latest/api/browser-window#winsetalwaysontopflag-level-relativelevel) and its [Windows taskbar reordering implementation](https://github.com/electron/electron/blob/v45.6.1/shell/browser/native_window_views.cc#L1956). Window restoration remains constrained to the display work area.
- Native smoke checks deliberately allow their windows to appear: hiding the child process at startup can change Windows visibility behavior and invalidate visual/lifecycle assertions. They do not use the real application's browser data.
- No new package dependencies were added. The existing packaging-tool audit findings remain pending chunk 10.

## Remaining manual Windows checks

- With the overlay pinned, focus and use another normal application and confirm that the overlay remains above it; unpin and confirm ordinary window stacking. The desktop automation tool timed out while switching applications, so this particular visual focus check is not claimed as completed.
- Inspect the C icon in the Windows tray/hidden-icons area and operate its menu by hand. The native tray object, real menu callbacks and Quit exit are covered by automation; direct desktop interaction with the Windows tray is not claimed as verified.
- Physically disconnect/reconnect a monitor and change display scaling while the app is visible and hidden. Removed-monitor geometry and native startup recovery are tested with synthetic bounds; no physical display reconfiguration is claimed.
- Windows 10 and installer acceptance remain unverified.

## Chunk 3: embedded ChatGPT

- Fifteen focused tests pass, including five new tests for ChatGPT/authentication origins, lookalike external domains, unsafe URLs, test-only loopback scope, and validated browser layout bounds.
- Native fixture checks use a synthetic local site in a sandboxed `WebContentsView`. They exercise internal navigation and Back, sandboxed sign-in-style popups sharing the provider partition, external-link confirmation, HTTP 503 fallback/Retry, view geometry outside the toolbar/footer, and preservation of the existing provider view through hide/show.
- Runtime OS sandboxing is checked through Electron app process metrics. Neither the provider page nor its popup can access Node globals or the app preload bridge. Their session differs from the local UI session.
- Synthetic persistent cookies and local storage survive a real process restart and storage flush. This verifies the browser-storage mechanism, not an actual OpenAI account login.
- On December 5, 2026, the real `https://chatgpt.com/` loaded on Windows 11 in a fresh anonymous native test profile. Its title was “ChatGPT: Chat, Work, Create & Code with AI”; the rendered page showed the ChatGPT composer and Log in control. Runtime sandboxing was true, and Node/app-bridge access were false. The anonymous rendering was visually inspected from a captured provider view. Diagnostic files remain in ignored `.runtime/`, outside tracked source.
- No account credentials were entered or inspected. Actual OpenAI/Google/Microsoft/Apple sign-in, account-specific restrictions and recognition after restart remain manual checks. The app must not describe anonymous-page loading or synthetic cookie persistence as a successful account sign-in test.
- No user-agent spoofing, certificate exception, web-security reduction or separate backend was introduced. The live website probe is separate from deterministic CI checks.
- The existing packaging dependency findings remain unchanged; no new dependencies were added.

## Google sign-in follow-up

- The user's screenshot showed Google's browser/JavaScript rejection inside the sign-in view. The app has JavaScript enabled; Google's [supported-browser guidance](https://support.google.com/accounts/answer/7675428) explicitly lists embedded browsers among unsupported sign-in environments.
- Google account navigation/popups now produce a local restriction warning and Return to ChatGPT action instead of entering that dead end. No browser-identity spoofing, credential/cookie transfer or security relaxation is used.
- Tests cover classification of Google authentication versus lookalike hosts and a native popup attempt that is intercepted before any Google navigation, followed by successful recovery to the synthetic ChatGPT home page.
- Layout measurement no longer depends on an animation frame, which can pause when another window fully covers the overlay. The full native suite passes with the earlier overlay still running; sixteen focused tests, type checking, lint and production build also pass.
- OpenAI's documented optional Password > Add route is provided as a manual alternative for eligible accounts. The agent has not changed account security settings or entered credentials. The actual authentication method used by the user was not inspected; the persistence observation below does not establish email/password or Google OAuth compatibility.

## Account persistence observed on December 6, 2026

- The user completed account sign-in manually. The signed-in ChatGPT profile controls and account-specific sidebar were observed inside Context Overlay.
- The running processes were matched to this project's exact Electron executable, stopped, and the app was relaunched using `npm start` with the existing normal user-data profile. The prior instance was confirmed absent before the successful relaunch.
- The new native window again displayed the signed-in ChatGPT profile controls and account-specific sidebar without requesting another sign-in. Login persistence across that process restart is verified for this account and profile.
- This check used process termination rather than the tray's graceful Quit action. Graceful storage flushing remains covered separately by the synthetic native lifecycle checks. Session expiry and provider-specific sign-in restrictions still apply.
- Only this generic result is recorded in Git; account identifiers, chat contents, credentials and browser storage are excluded.

## Chunk 4: native opacity (December 6, 2026)

- Type checking, lint and the production build pass. All 18 focused tests pass, including numeric/finite opacity validation, range clamping, migration of old settings to 100%, and atomic persistence of a fractional opacity value.
- The native Windows fixture suite passes all four process phases. Actual React slider events produce native window opacity at 20%, 50%, 73% and 100%, while the embedded `WebContentsView` stays visible and correctly placed. Nonnumeric IPC is rejected; finite out-of-range IPC is clamped. Windows opacity assertions allow less than 0.005 native rounding tolerance.
- The toolbar Reset action restores 100%. The real tray menu callback restores 100%, shows a hidden window and synchronizes the displayed percentage. Hide/show and a separate process restart preserve 50% opacity; the restarted percentage reads 50%. Corrupt settings restore 100%. Existing browser-session, pin, bounds and tray lifecycle checks still pass.
- In the normal signed-in app, the real ChatGPT page was visually checked at 100%, 48% and 20%. Content underneath became visible through both the local controls and the ChatGPT browser area. A native slider drag changed the display to 71%; clicking Reset restored the visible window to 100%. The app was left open at full opacity. No chat was sent or account settings changed, and no account screenshots or browser data are committed.
- Opacity uses `BrowserWindow.setOpacity`, rather than CSS transparency. Changes apply immediately; settings writes are debounced during movement and flushed on hide/Quit. Main-process sender and argument validation also covers the new IPC channel. No dependencies were added.
- Direct hand operation of the Windows tray remains a manual check as described above; automated recovery uses the actual native menu callback. Existing hardware, Windows 10 and installer limitations remain unchanged.

## Chunk 5: global shortcut and settings (December 6, 2026)

- Type checking, lint, production build and all 22 focused tests pass. New tests cover shortcut syntax/normalization, conflicting replacements retaining the old callback and saved preference, retry after a conflict, startup conflict recovery, invalid values, native registration exceptions and releasing only the app's own binding.
- The native Windows suite passes all four process phases. It verifies real global registration, the toggle's hide/show/focus and minimized recovery, preservation of the existing remote view and page marker, a deliberately occupied native accelerator, rejected malformed IPC, successful replacement through the actual React settings form, release of the prior binding, restoration in a new process and unregistering on Quit. Synthetic fixture tests use uncommon Ctrl+Alt+Shift+F10/F12 combinations to avoid interfering with the normal app's Ctrl+L.
- Actual Windows key input was checked against the normal signed-in app. A separate temporary blank Electron process with its own profile received Ctrl+L while focused. The overlay disappeared from the visible-window inventory; the next Ctrl+L restored it. The existing signed-in ChatGPT interface and the active Ctrl+L setting were observed afterward. This verifies global input outside the overlay, beyond invoking its toggle directly.
- The settings section was expanded on the native desktop and visually checked: editable shortcut, Save, Ctrl+Shift+Space alternative and Ctrl+L conflict explanation are readable, with the ChatGPT view correctly repositioned below them. It was collapsed afterward; the blank test process was closed and the overlay left visible with Ctrl+L active and 100% opacity.
- Ctrl+L replaces the original Ctrl+Shift+Space default at the user's request. Existing settings migrate to Ctrl+L; successful choices persist atomically alongside opacity/window preferences. Failed registration keeps the previous working shortcut, or shows recovery instructions if no binding is active. No automatic launch after a full Quit is claimed. No dependencies, account messages or account settings changes were introduced; the temporary input target remains under ignored `.runtime/`.
- One initial CI run exposed a test synchronization race after collapsing settings: the DOM had moved while the native child still held the preceding bounds. The geometry check now waits up to its existing deadline for ResizeObserver IPC to place the native view, retaining all position/size/toolbar/footer requirements rather than asserting before layout delivery.

## Chunk 6: local workspaces (December 7, 2026)

- Type checking, lint, production build and all 28 focused tests pass. Six workspace tests cover the ChatGPT-only schema, text/collection limits, validated attachment metadata, detached state snapshots, create/rename/select/restart, default submission off, stale/last-workspace deletion guards, duplicate names, malformed IPC edits, corrupt/oversized file preservation, serialized writes and recovery after a failed atomic replacement.
- The expanded native Windows suite passes five process phases. Actual React forms create and rename a workspace; instructions and notes update through textarea events; future automation preferences are stored. Delete first requires a visible confirmation, Cancel preserves the workspace, and confirmation removes only the selected local record. Selector changes preserve other workspace notes. The remote browser ID, URL and page marker remain unchanged throughout workspace operations, including saved auto-send preferences; no context action is implemented or triggered.
- Native geometry checks verify the editor beside the browser, a full-width scrolling editor with the browser temporarily hidden at a 480-pixel window, and restoration of the same browser afterward. The narrow-width assertion measures the editor's border box, including the Windows scrollbar. Geometry waits for DOM/ResizeObserver delivery as in chunk 5.
- A deliberate save failure in a disposable profile prevents a requested Quit from exiting, restores the hidden window and keeps edits in memory. After the obstruction is removed, Retry saving succeeds. A final edit made immediately before normal Quit survives the following process, alongside its selected workspace, renamed name, instructions and preferences. Corrupt workspace JSON shows read-only recovery and remains byte-for-byte unchanged even on shutdown.
- The normal signed-in app was opened and its workspace selector, Personal editor, saved status, text fields, unchecked preference controls and honest empty-file-reference message were visually inspected. The editor was scrolled, closed and the full ChatGPT layout observed again. No account message, account setting or personal workspace text was entered for this check; account screenshots/browser data are excluded from Git. The app was left open with Personal selected and the editor closed.
- Workspace records are stored only under the app's user-data directory in workspaces.json. Main-process IPC validates senders, IDs, arguments, editable fields and limits. Instructions/notes/preferences enter main-process memory immediately; disk writes are debounced and serialized, with flush on hide and normal Quit. Unreadable data is never overwritten with defaults, and failed saves retain memory changes with a retry warning.
- File importing, provider attachment transfer, context assembly/copy and automatic preparation/submission remain future chunks. Stored metadata does not mean a file was attached to ChatGPT. No dependencies were added; existing packaging/hardware/Windows 10 validation limits remain unchanged.

## Not verified in chunk 1

ChatGPT embedding/sign-in, tray behavior, opacity, global shortcuts, window persistence, workspaces, imports, context transfer and automation are future chunks. No Windows 10 verification, Antigravity editor launch, installer build or installer acceptance is claimed.
