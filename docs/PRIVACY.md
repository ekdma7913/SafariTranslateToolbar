# Privacy and permissions

English | [한국어](PRIVACY.ko.md)

## Data collection

None.

This app has no account system, server, network requests, analytics SDK, advertising SDK, crash collector, update tracker, or remote logging. The source does not store the developer's personal name, email address, home-directory path, Apple ID, or notarization password.

The signed app contains the legal signer name and Team ID from Apple's Developer ID certificate. This is public signing information required by Gatekeeper to verify the distributor. The source configuration contains only the Team ID needed for public identity.

## Safari extension permissions

Versions 1.3.0 and 1.4.0 declare three permissions: `nativeMessaging`, `activeTab`,
and `scripting`. Versions 1.2.2 and earlier declare only `nativeMessaging`. Version
1.4.0 adds no permission, but its page scripts now read paragraph text inside the
page, as described below.

- No standing access to any website: no `host_permissions`, no content scripts
- Page access only in the tab whose toolbar button was clicked, starting at that click;
  Safari 27 was observed to keep it while the tab stays on that site
- No collection of tab URLs or titles
- No clipboard permission
- No network requests by the extension

When clicked, `nativeMessaging` sends the fixed local `translate` command and a
random per-click UUID. The app returns that UUID and a state (`translated`,
`original`, or `unknown`) through a native port. It does not send page content,
URLs, cookies, or form input. The extension uses opaque tab/window IDs and loading
events in memory to route the indicator and discard stale replies; no `tabs`,
standing website, storage, or App Group permission is added. State is not persisted.

`activeTab` and `scripting` serve two purposes: [picture covers](TOGGLE.md#picture-covers)
and, since 1.4.0, [paragraphs with inline code](TOGGLE.md#paragraphs-with-inline-code).
Both are scripts bundled with the extension and injected into the clicked tab.
When any page finishes loading, the extension also offers each feature's resume
script. Safari refuses this wherever the button was not clicked, and elsewhere
the script does nothing unless its own mark from the previous page of that site
is set.

### Picture covers

After a click is confirmed as translated, the extension injects `image-covers.js`
and `image-covers-on.js` into that tab; after a confirmed restore it injects
`image-covers-off.js`, which removes everything the others added.
`image-covers-resume.js` restores covers only if they were on when the tab left
the previous page of that site.

- These scripts read the position, size, layout styles, and already-loaded address
  of `<img>` elements, and add a covering element beside each one.
- They do not read page text, form input, or cookies. They return nothing to the
  extension and send nothing anywhere.
- While covers are on, they keep one flag of their own, `__safariTranslateImageCovers`,
  in that tab's session storage for the site, and read nothing else there. The
  page can see this flag, as it can see the cover elements. Safari discards it with
  the tab, and a confirmed restore removes it.
- The cover displays the address the page already loaded. If Safari no longer has
  that picture cached, Safari requests it again from the same site, as the page would.

### Paragraphs with inline code

At the click, before the result is known, the extension injects `inline-code.js`
and `inline-code-prepare.js`; after a confirmed translation, `inline-code-on.js`;
after a confirmed restore, `inline-code-off.js`, which returns every rebuilt
paragraph to its original nodes; and when a page finishes loading,
`inline-code-resume.js`.

- These scripts read page text. They read the text of paragraphs that contain
  `<code>`, `<kbd>`, `<samp>`, or `<var>` (up to 2,000) to tell which ones Safari
  left unchanged, and the text of up to 200 ordinary paragraphs, headings, and
  table cells to count which writing system their letters belong to. They also
  read the page's `lang` attribute and the layout and font styles of those elements.
- That text stays in the page's own memory, for comparison and for putting
  paragraphs back. It is not written to disk and is not sent to the extension, the
  app, or any network. A confirmed restore, or leaving the page, discards it.
- They rearrange those paragraphs inside the page. Rebuilt paragraphs carry the
  attributes `data-safari-translate-code` and `data-safari-translate-kept`, which
  the page can see.
- While translation is on, they keep one mark of their own,
  `__safariTranslateInlineCode`, in that tab's session storage for the site: `1`,
  or the name of the writing system the translation uses, such as `Hangul`. They
  read nothing else there. The page can read this mark, and so can tell that this
  extension is in use and which writing system the translation uses; the
  translated text Safari writes into the page shows the same. Safari discards the
  mark with the tab, a confirmed restore removes it, and each click clears it
  until translation is confirmed again.
- They send the extension one of three fixed words (`pending`, `translated`, or
  `neutral`) so that the toolbar icon can show when the page has settled. The
  extension accepts nothing else from a page and uses the word only to choose the
  icon. A site where the button was clicked can therefore make the icon show an
  hourglass or a check mark on its own pages, by storing the mark or arranging its
  text. It gains no access and no data that way.
- They do not read form input, cookies, the URL, or the title.

`activeTab` would also let an extension read the clicked tab's URL and title or
inject other code. This extension does neither: mocked tests assert no URL/title
access, and the source audit pins the three permissions, forbids
`host_permissions` and content scripts, requires the nine injected files, and
rejects network calls and page diagnostics in them.

## macOS Accessibility permission

Safari does not provide a public extension API for starting its built-in Apple translation. The container app therefore uses macOS Accessibility to find and press the translation command in the current Safari window.

- The target process is fixed to bundle ID `com.apple.Safari`.
- The search is constrained by role to Safari's toolbar, menus, and popovers.
- Traversal stops at `AXWebArea` before enumerating its children; webpage toolbars and menus cannot become translation candidates. Elements with unreadable roles are skipped.
- It checks only the titles, descriptions, help text, and identifiers of translation-related controls.
- It does not read `AXValue`, which could expose page input values.
- It does not write search results to disk or send them over a network.
- It does not read or store webpage content.
- It checks the native menu state after toggling (normally without reopening the
  menu), reports the state, and exits.

Menu dismissal first uses the menu's Accessibility cancel action. Its Escape fallback targets only the Safari process while Safari is frontmost.

macOS TCC manages the permission itself. The app stores one boolean in `UserDefaults` indicating that it already attempted the system permission prompt. This contains no user information and prevents a repeated prompt loop.

If that permission is later missing, an explicit translation attempt shows localized recovery guidance instead of repeatedly requesting the system prompt. macOS 27 installation guidance accounts for the renamed Device Control & Data Access panel (observed in Korean as “기기 제어 및 데이터 접근”).

The optional command-line `--diagnose` mode prints only the app version, macOS major version, and current Accessibility trust status. It does not inspect Safari, request permission, save a report, or transmit data.

## App Sandbox and entitlements

- Container app: App Sandbox disabled because Safari UI automation requires it
- Embedded Safari extension: App Sandbox enabled
- No network, file, App Group, or `get-task-allow` entitlement
- Hardened Runtime enabled for both executable targets

Release checks fail if `AXValue`, network/file/clipboard APIs, extension permissions, or required localization resources change unexpectedly.

## Pre-publication reviews

The v1.4.0 source and Git author/committer metadata passed the source audit on
December 22, 2026, and the executables and text resources in the notarized DMG
contained no home-directory paths, account names, or email addresses. This version
adds no permission. It adds page scripts that read paragraph text inside the page,
one more session-storage mark, and a three-word note from the page to the
extension, all described above. Pre-release builds also wrote diagnostic steps to
an attribute on the page; that was removed, and the audit now rejects page scripts
that write to the page's root element. Safari system logs gathered during
development were never in Git and were deleted. See [1.4.0 validation](TOGGLE.md).

The v1.3.0 source and Git author/committer metadata passed the source audit on
December 21, 2026, and the executables and text resources in the notarized DMG
contained no home-directory paths or personal email addresses. This version adds
the `activeTab` and `scripting` permissions and one session-storage flag, both
described above. See [1.3.0 validation](TOGGLE.md).

The v1.2.2 source and Git author/committer metadata passed the source audit on
November 30, 2026, and the executables and text resources in the notarized DMG
contained no home-directory paths or personal email addresses. No new permissions or
data access were added. See [1.2.2 validation](TOGGLE.md).

The v1.2.1 source, Git author/committer metadata, and notarized DMG contents were
rechecked on September 19, 2026. The review found no unnecessary personal paths,
personal email addresses, credentials, or private keys within its scope. No new
permissions or data access were added. Public Developer ID signing identity remains
visible; only the DMG and checksum are release attachments. See [1.2.1 validation](TOGGLE.md).

The v1.2.0 source and notarized DMG were rechecked on September 19, 2026. No
unnecessary personal paths, email addresses, credentials, or private keys were
found in that review. Public Developer ID signing identity remains visible.
Only the DMG and its checksum are attached to the release; local logs/backups
remain excluded. See [v1.2.0 validation](TOGGLE.md) for runtime scope.

On September 15, 2026, the source, reachable local Git history, notarized DMG,
embedded app/extension, image metadata, and extended attributes were checked.
No unnecessary personal email, home-directory path, credential, or private key
was found within that scope. Git authors and committers use the public GitHub
username and GitHub noreply address. App-icon EXIF contains only pixel dimensions;
no author or location metadata was found. Local build logs and backups are excluded
from Git and release attachments.

The Developer ID signer name and Team ID remain in the signatures. The DMG's
local extended attributes include disk-image checksum metadata; GitHub asset
uploads transfer the file bytes, not those filesystem attributes. This review is
not a guarantee that every possible secret format or runtime issue has been ruled
out. See [validation scope](MACOS27.md) for the remaining manual tests.
