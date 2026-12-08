# Automatic questions from Chrome highlights

This feature is designed for the following flow: finish highlighting page text in an allowed Chrome tab, keep working in that tab, and see ChatGPT respond in Context Overlay. There is no per-question overlay click. It uses the existing signed-in ChatGPT website, not a separate API account.

## One-time setup

1. Open PowerShell in the project folder and run `./browser-host/Setup-ChromeHighlights.ps1`. This registers `com.context_overlay.highlights` for the current Windows user under Chrome's NativeMessagingHosts registry key. It creates a small launcher and manifest under `%LOCALAPPDATA%\ContextOverlay\ChromeHighlights`, uses your installed Node.js, and allows only extension ID **ngkbgeklpjceldddhgklkejfcombglej**. It does not require administrator access or register other browsers. The script must be rerun if you move the project or Node.js installation.
2. In Chrome, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and select this project's **browser-extension** folder. Pin **Context Overlay Highlights** to the toolbar so its status badge is visible. The helper has no site access until you choose a site. The public key in its manifest fixes its identity; it is not a secret.
3. Launch the updated app, sign into ChatGPT, open a conversation with an empty composer, and enable **Automatically ask ChatGPT about browser highlights** in the cog menu once. The app mode defaults to off and saves locally. Use **Always on top** if you want answers to stay visible beside other windows.
4. On a website where you want this behavior, open the Chrome helper and choose **Enable on this site**, then approve Chrome's site-access request. Use **Check app connection** to verify that the Windows helper can reach the running app and whether its ChatGPT composer is recognized. This check does not insert or send a message. This site choice persists. Repeat only for additional sites you choose.

Browser installation and site-access prompts require the user's approval. This repository does not silently install an extension, grant website access or modify the registry at app startup. A managed browser may prevent installation or site access; the helper does not override that policy.

## Everyday use

Highlight 3–8,000 characters of ordinary page text, then release the mouse or finish a keyboard selection. After about 700 ms without another completed selection, the helper passes that selection to the app. The app prepares a short instruction to answer a question or explain a passage, inserts it into an empty ChatGPT composer and uses its Send control. The existing conversation is retained. The app shows the overlay without requesting activation, leaving browser focus in place. It does not navigate to a new chat or add workspace context or files automatically.

Each submitted highlight is a normal message to your existing ChatGPT account and is subject to its usage limits and data practices. It is automatic after enabling: do not select material on enabled sites unless you intend to share it with ChatGPT. The helper excludes input fields, textareas and editable text regions. It observes the active top-level tab only; hidden tabs, screenshots, full-page text, URLs, titles, cookies and clipboard contents are not sent. No selection text is written to the app's settings, logs or browser storage. The browser stores only allowed-site preferences and a generic status.

The helper's **SENT** badge acknowledges submission to the ChatGPT composer; it does not certify the answer's accuracy or that generation has finished. **!** means the action needs attention; open the extension popup for its status. No automatic retry occurs after a failure or uncertain send. A prepared draft may remain if the site's Send control changes or mode is disabled during preparation. Review the existing conversation before selecting again.

The adapter refuses an existing ChatGPT draft, detected staged attachments, an unavailable/sign-in composer and an active response. It compares the prepared text before clicking Send. Repeated requests for the same text are suppressed for 60 seconds after a successful send. Only one request is processed at a time; highlights made while busy are not queued for later submission.

## Pause or remove

- Use **Pause this site** in the Chrome helper to stop observations on that site. You can also revoke its site permission in Chrome.
- Turn off **Automatically ask ChatGPT about browser highlights** in the app to revoke the local connection and stop new submissions. Previously sent messages remain in ChatGPT. The Chrome extension remains installed until you remove it.
- Remove the extension through Chrome and run `./browser-host/Setup-ChromeHighlights.ps1 -Uninstall` to remove this helper's registry entry and generated launcher/manifest. It does not delete conversations, browser sessions or workspace files.

## Boundaries and validation

Chrome internal pages, its PDF viewer, the Chrome Web Store, incognito, selections inside frames, form fields/editors and websites that deny extension access are unsupported. There is no screenshot/OCR fallback or restricted-application bypass. This development setup requires Node.js and an unpacked extension; a packaged installer for the helper has not been validated.

The Chrome observer is tested with simulated browser events for completed/trusted selections, debounce, duplicate suppression, editable regions, focus, pause and size limits. Main-process tests cover validation, authenticated named-pipe messages, duplicate IDs/text, disable and cancellation races. The native Electron fixture separately exercises the helper's actual binary message framing, local pipe, real contenteditable composer, submission, draft protection and preservation of a separate browser-like window's focus. These tests use synthetic text only and do not establish compatibility with a future ChatGPT website revision. Live Chrome installation and a signed-in end-to-end test remain necessary before calling the installed workflow verified.

The app checks the permitted ChatGPT origin and its current readiness before using the website adapter. Browser restrictions and provider sign-in/security checks remain intact. If the website's composer or Send control is unsupported, the action stops with a status instead of silently claiming success.

The adapter recognizes both the desktop composer and ChatGPT's compact `mobile-composer-prompt` textarea. It selects a single visible, editable composer inside a form or an explicitly recognized ChatGPT composer container, ignoring hidden desktop controls and refusing ambiguous layouts. The Windows fixture covers compact submission alongside a hidden desktop editor and preserves an existing compact draft. A fresh anonymous ChatGPT probe confirmed the compact textarea structure on December 8, 2026; this did not submit a live message or verify the signed-in Chrome workflow. After updating this adapter, quit the app from its settings and restart it; the Chrome helper does not need reinstalling.

The adapter also recognizes exact ChatGPT message-box labels when the website changes element IDs, including `plaintext-only` editors. An unlabelled multiline rich textbox additionally requires a provider-specific Send control in its own supported container. Sending requires a single enabled, visible Send control, recognized by its test ID or exact provider labels. It waits up to two seconds for a hidden or mounting composer before preparing a draft; it never retries insertion or sending. An unrelated textbox is not accepted. Signed-in compatibility still requires a live retry after restarting the app.

**Check app connection** returns an **adapter 3** report over the existing authenticated local pipe. If recognition fails, it lists up to eight controls using fixed tag/editor-type tokens and visibility, role, multiline, form and known-label flags, plus an iframe count. It does not return arbitrary attribute values, page text, draft values, HTML, account details or conversation content, and never prepares or sends a message. The synthetic Windows test places throwing getters on editor text/value/HTML to verify that this check does not access those properties. Tests also cover plaintext submission, a known composer container without a form, layout delays, ambiguity, draft preservation and unrelated editors. Composer recognition alone does not verify that the site will accept a submission or generate an answer.

References: [Chrome native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging), [Chrome content scripts and site access](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts).
