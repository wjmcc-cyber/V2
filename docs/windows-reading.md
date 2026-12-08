# Read selected text and active app windows

Windows app reading is separate from the Chrome extension. It uses Windows UI Automation to read a completed selection in an explicitly allowed foreground app. It inserts that text into the existing ChatGPT conversation, then clicks Send. The overlay appears without activating; no overlay click is needed for each question. The normal draft, attachment, response-in-progress and exact-text checks still apply. Browser and Windows requests share one submission gate so they cannot overwrite each other.

## Setup once

1. Restart the updated Context Overlay app, then open the overlay cog.
2. Under **Read chosen Windows apps**, choose **Choose installed app…** and select the installed app's `.exe` or a direct desktop/Start menu `.lnk` shortcut. The app can be closed. A shortcut resolves to its target executable; it is not launched and its arguments are not executed. For an already open app, **Refresh open apps → Allow this app** is also available.
3. Adding an app saves its permission and enables both **Automatically answer selections in allowed apps** and **active-window OCR with Ctrl+Alt+O**. Context Overlay then waits for an allowed app to become foreground; it does not launch that app. Permission and mode settings survive an overlay restart. Opening a previously allowed app needs no new permission click. Cancelling the picker changes nothing, and choosing an app already allowed does not add a duplicate.
4. These mode switches apply to the whole allowed list. They still default off before any app is added, and can be paused independently afterward. An explicit pause remains in effect until you enable reading again or add an app. If the OCR shortcut is already registered by another application, settings show an error; text selections can still work. The allowed list exposes each full executable path on hover; up to 20 executable paths can be allowed. Context Overlay itself cannot be allowed.
5. Close settings, return to an allowed app, and finish selecting text. The reader waits for the mouse/selection modifiers to be released and for the selection to settle for about 700 ms. Text between 3 and 8,000 characters can be sent automatically. Keep the ChatGPT composer empty before a new question.

For nonselectable text, keep the allowed app foreground and press **Ctrl+Alt+O**. Windows renders that window into an in-memory image, and local Windows OCR extracts its text. The image is not saved or uploaded. The recognized text is sent automatically to ChatGPT. This reads the active window, not an arbitrarily selected region or all monitors. Do not change windows while OCR runs; a changed foreground window cancels the request. OCR reads text, not the meaning of diagrams or photographs, and recognition mistakes are possible.

## Permission and pause behavior

An app permission covers that executable's windows, including editable documents. Unlike the Chrome helper's website permissions, allowing a browser executable here covers its windows across websites. Allow only apps whose selections you intend to share. The picker reads process names and executable paths, not window titles or document contents. Actual selected text is read only after the helper checks that the foreground executable is allowed. Focused password fields are excluded. Windows reading never simulates Copy and does not read or alter the clipboard.

Turn off **Automatically answer selections in allowed apps** or remove an app to revoke reading. Disabling kills the reader/OCR processes and unregisters this feature's OCR shortcut. Generation checks cancel stale work before sending. Previously sent ChatGPT messages remain. Failed, busy and uncertain submissions are not automatically queued or retried; a prepared draft can remain and must be reviewed or cleared before trying again. Duplicate selections are suppressed; returning to a window with an unchanged selection does not repeatedly resend it.

Captured images and selected/OCR text are not stored in settings or content logs. The helper communicates through anonymous stdin/stdout pipes, not a network service. Only selected or OCR text is sent to the existing ChatGPT website; the account's normal usage limits and data practices apply. OCR can include any text visible within the allowed app window. A password field must not be focused when OCR starts.

## Compatibility

This feature requires Windows PowerShell and the built-in .NET UI Automation assemblies. OCR additionally requires the Windows OCR runtime and a supported installed user language. It runs without administrator access, execution-policy overrides or new service installation. It does not override protected-app capture/accessibility restrictions or read elevated/secure desktops. Some apps do not expose their selections through UI Automation; some render black or incomplete images through the permitted window-capture API. There is no fallback that captures unrelated windows or the full desktop. Status errors are shown in the cog settings.

The helper files are included as `windows-helper` resources for packaging. The unpacked development app reads them from the project directory. A changed executable path requires removing the old app entry and allowing the new one.

## Validation

`npm run test:windows-setup` compiles a temporary native app but keeps it closed. It exercises the installed-app picker through the actual settings button, direct shortcut resolution, automatic mode enabling, cancellation, duplicate permissions, saved settings, helper readiness and shortcut registration. It uses an isolated test shortcut so a running personal overlay's Ctrl+Alt+O is unaffected.

`npm run test:windows-reading` continues by launching the native fixture and verifying real UI Automation selection delivery, app-picker metadata, password exclusion, local Windows OCR, automatic ChatGPT fixture submission, foreground focus preservation and disable/shortcut cleanup. It never opens a user's documents or submits test text to a live account. The underlying selection/OCR fixture passed locally on December 8, 2026; the later repeat after adding closed-app setup encountered a foreground-focus failure and is not recorded as a pass. Individual third-party apps still need their own acceptance check; this does not establish universal compatibility.

Focused tests cover old-setting migration, strict permission validation, exact executable matching, disabled OCR, stale permission removal and cancelling configuration during asynchronous app validation. The existing browser/native lifecycle checks remain separate. CI compiles the Windows helper and runs policy and closed-app setup tests; the full native OCR check requires an interactive Windows desktop with OCR languages installed.

References: [Microsoft UI Automation selected ranges](https://learn.microsoft.com/en-us/windows/win32/api/uiautomationclient/nf-uiautomationclient-iuiautomationtextpattern-getselection), [Windows OCR](https://learn.microsoft.com/en-us/uwp/api/windows.media.ocr.ocrengine.recognizeasync).
