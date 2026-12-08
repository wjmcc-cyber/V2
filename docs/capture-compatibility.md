# Windows screen-capture privacy

Open the white cog, then enable **Exclude overlay from supported screen captures**. It defaults to off and saves locally. The checkbox shows the requested preference; **Electron setting for overlay** reports isContentProtected(), not proof that a particular recorder excludes the window. If an app window cannot accept the setting, an error and Retry action remain available. The app stays usable. Turning the setting off requests normal capture behavior for every tracked window.

The Electron main process uses BrowserWindow.setContentProtection(enabled) on the overlay before its first show, and on app-created sign-in popups before they are shown. Changes also apply to existing popups. The settings panel, cog and embedded provider are native child views in the same overlay window. No extra native module or process-hiding mechanism is used. The app keeps its normal identity, tray, window controls, opacity, shortcut and Quit behavior.

On Windows, Electron maps the API to SetWindowDisplayAffinity with WDA_EXCLUDEFROMCAPTURE. Windows 10 version 2004 introduced that value; earlier releases use WDA_MONITOR behavior. This is an API availability fact, not a claim that this Electron runtime supports every Windows version. Windows 11 x64 remains this project's primary tested platform; Windows 10 acceptance remains untested. Exclusion is best effort for supported capture paths, is not a security guarantee and cannot stop a camera. Changing the flag does not prove that a capture already in progress is protected. The control does not establish compatibility with Respondus or any restricted application.

References: [Electron API](https://www.electronjs.org/docs/latest/api/browser-window#winsetcontentprotectionenable), [Microsoft API and limitations](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity).

## Capture observations

Local test date: December 7, 2026. Windows 11 Pro 25H2, build 26200.9974, x64, 150% display scaling. Context Overlay 0.1.0, Electron 45.6.1, Chromium 156.0.8078.129. No signed-in profile or personal message was used. The provider view displayed synthetic sample text, alongside the real settings panel and cog.

Tool: Electron desktopCapturer.getSources from the same pinned Electron/Chromium runtime. Mode: primary screen thumbnail at physical-pixel resolution, cropped to the synthetic window interior. This is an actual Windows screen capture, distinct from webContents.capturePage or a mocked flag. A plain synthetic backdrop is placed behind the overlay. Only cropped sample frames and sanitized metadata are kept in ignored .runtime/capture-privacy. The opt-in npm run probe:capture command reproduces this setup using a disposable app profile. It is excluded from CI because interactive capture support depends on the desktop session.

All six final images were inspected. With exclusion off, the embedded sample, real settings and cog appeared at each opacity. With exclusion on, the crop contained only the synthetic grey backdrop at each opacity; all three native-view regions had zero pixels differing from that backdrop by more than eight per channel. The overlay and provider view still reported locally visible. The harness keeps its backdrop above ordinary windows and does not save unexpected enabled-mode frames, so an interrupted comparison is explicitly inconclusive.

| Capture tool / mode | Opacity | Exclusion off | Exclusion on |
| --- | --- | --- | --- |
| Electron desktopCapturer / primary screen | 20% | Embedded sample, settings and cog visible | Overlay excluded; only grey backdrop captured |
| Electron desktopCapturer / primary screen | 50% | Embedded sample, settings and cog visible | Overlay excluded; only grey backdrop captured |
| Electron desktopCapturer / primary screen | 100% | Embedded sample, settings and cog visible | Overlay excluded; only grey backdrop captured |

Other combinations are **untested**: Snipping Tool, Print Screen, OBS, Teams/Zoom/browser screen sharing, individual-window capture, sign-in popup capture, native file/permission dialogs, external-browser windows, multi-monitor capture, other display scaling, Windows 10 and restricted environments. External-browser windows are not managed by this app. Native dialogs are not independently configured or verified. No claim of universal exclusion follows from the observed screen-capture route.

## Functional checks

Unit checks cover old-settings migration to off, strict booleans, persisted preference, multiple/new windows, setter failures, silent mismatches, retry and closed-window cleanup. The native suite separately checks the actual checkbox/IPC and native getter at 20%, 50% and 100% opacity, retained provider identity, show/hide, tray opacity recovery, startup restoration, existing-popup updates and a newly created popup's protected state at its first show. These native state checks establish application behavior; the image comparison establishes only the capture combination above.
