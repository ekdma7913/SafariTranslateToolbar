# Translation toggle

[KO](TOGGLE.ko.md) | [EN](TOGGLE.md)

## Behavior

- An enabled native View Original command selects restoration; otherwise the
  app selects a translation language. The icon never decides the action.
- After invoking the command, the app reads the closed native menu for up to four
  seconds and accepts only a value that changed from the one read before the
  command, so the menu does not visibly open a second time. If that does not
  confirm, it reopens the menu briefly as before. Only the
  expected translated state shows a circled checkmark. Pending requests use an
  hourglass; original and unconfirmed states use the default icon, with distinct
  tooltip text. Version 1.2.1 removes all text badges, including legacy badges left
  by 1.2.0, so small overlapping letters cannot obscure the toolbar icon. The SVGs
  use monochrome paths, not embedded text or font glyphs.
- An opaque UUID associates each app response with its click. Tab loading, closing,
  or switching during a request invalidates the response. Rapid clicks are ignored.
- The indicator is the last confirmed result, not continuous monitoring. Safari-menu
  changes made outside this extension are checked on the next click. Browser
  startup/update and navigation clear old indicators; background suspension alone
  does not. A slow translation can finish after the confirmation timeout.
- Keep the same Safari tab/window in front until completion. Native Accessibility
  actions target Safari's focused page; the extension does not read page URLs to
  identify a tab, and discarding feedback cannot undo an already issued command.

## Picture covers

Added in 1.3.0. Versions 1.2.2 and earlier do not cover pictures.

Safari draws translated picture text inside each `<img>`, in a browser-internal
layer that page styles and extension scripts cannot reach, and offers no setting to
show it only on hover. On a local test page, `user-select: none` and
`pointer-events: none` on the picture did not stop Safari from drawing it, while a
copy of the picture laid over the original stayed untranslated. The extension
therefore covers pictures instead of changing Safari's overlay.

- When a click is confirmed as translated, the extension injects `image-covers.js`
  and then `image-covers-on.js` into that tab with `scripting.executeScript` under
  `activeTab`. Each loaded
  `<img>` at least 48 px on both sides (up to 1,500) gets a sibling element showing
  the same picture from the address the page already loaded.
- The cover fades out while the pointer is on the picture. It never takes pointer
  input, so links and clicks on the picture keep working.
- Hover uses the browser's hit test at the pointer and picks the topmost covered
  picture there, including one beneath a link or caption layer. A picture with
  `pointer-events: none` is invisible to that test except over Safari's translated
  text, so such pictures are matched by position instead.
- Covers follow pictures that load, move, or resize later. A confirmed restore
  injects `image-covers-off.js`, which removes the covers and listeners.
- Safari keeps translating while a tab moves through one site, and was observed to
  keep the extension's access there, but each page is a new document without
  covers. While covers are on, the script keeps one flag in that tab's session
  storage for the site. When any page finishes loading, the extension offers
  `image-covers-resume.js`, which restores covers only if the flag is set. Safari
  refuses the offer in tabs where the button was not clicked. A confirmed restore
  clears the flag.
- A failed or unavailable injection is ignored. Translation and the toolbar
  indicator do not depend on it.

Limitations:

- Covers appear only after confirmation, which took 1.1–2.9 seconds in the 1.2.2
  measurements, so translated picture text can show briefly first. This follows from
  the design and was not timed.
- Only the top document is handled; pictures inside frames stay uncovered. So do
  pictures under 48 px, CSS backgrounds, canvases, and video.
- On a page reached through a link, covers return when the page finishes loading,
  so translated picture text can show until then.
- Translating or restoring from Safari's own menu neither adds nor removes covers
  or the flag; the next button click reconciles them. Leftover covers show the same
  picture as the original.
- Safari tints the toolbar icon, blue by default, while the extension has access to
  the page: after any click, whatever the result, until the tab leaves the site.
  This is Safari's own indicator and the extension cannot turn it off. The icon's
  shape, not its color, shows the translation state.
- Position matching ignores what is stacked above a `pointer-events: none` picture.

Pre-release validation on December 21, 2026 (macOS 27.3, Safari 27, Apple Silicon): nine Swift
and twenty JavaScript tests, the source audit, and a Developer ID signed universal
build with the signed-app check passed. Three mocked tests cover injection only into
the clicked tab, never for discarded results, and tolerance of failed injection; six
run the cover script against a hand-written DOM stub, not a browser. A notarized
build of the same scripts, then labeled 1.2.2 (7) and not packaged as a DMG, replaced
the installed 1.2.2, which was backed up. The maintainer reported by eye, without
screenshots, that covering and hover reveal worked through the real button, and that
`pointer-events: none` pictures responded anywhere after position matching was added.

An unnotarized Developer ID build of the same source, installed first, did not
appear in Safari's extension list; Safari logged `Computing the code signing
dictionary failed` for it. The notarized build appeared. No other cause was ruled out.

Not recorded or not tested: which sites were checked, the restore path on its own,
whether Safari asked to allow website access, pictures in frames, Safari versions
before 27, Intel hardware, and the manual-test gaps listed below.

## Validation

Run `./scripts/source-audit.sh`, `./scripts/test.sh` (Xcode plus Node.js 18+),
an unsigned universal Xcode build, and `git diff --check`.
Swift tests cover original-command matching, toggle decisions, confirmation, and
web-content pruning. Mocked JavaScript tests cover reply correlation, timeouts,
failed delivery, rapid clicks, navigation, tab/window changes, background lifecycle,
badge-free rendering, absence of URL/title access, picture-cover injection, and the
cover script's placement and hover handling against a DOM stub.

### 1.3.0 picture covers

Version 1.3.0 (8) was signed and notarized on December 21, 2026, on macOS 27.3 with
Safari 27 and Apple Silicon. Nine Swift and twenty-three JavaScript tests, source
audit, signed app/DMG checks, and Gatekeeper passed, and the extension resources in
the DMG matched the source files. The notarized app replaced the pre-release build
in Applications. Safari turned the extension off after the update to 1.3.0, and the
maintainer turned it back on.

With a notarized 1.3.0 build of the same scripts, made before the icon change, the
maintainer reported by eye, without screenshots, on English Wikipedia:

- After translating with the button and following a link to another article, the
  toolbar icon stayed tinted, pictures were covered, and translated text showed
  only under the pointer.
- One click on that page restored the original and removed the covers, and they
  did not return on later links.
- Tabs and sites where the button had not been clicked showed no access request or
  warning.

The released build differs from that one only in its icons: the app icon and the
default toolbar icon show a globe. The built app icon was checked as an image; how
the icons look in Safari was not separately recorded.

Earlier the same evening, with the first 1.3.0 build, the maintainer reported
pages that were translated but not covered, and “translation unavailable” alerts.
The first was traced to navigation within a site and fixed as above. The alerts
were not explained: the system log shows the app presenting an alert on 11 of 16
clicks, the pages involved were not recorded, and the app code that shows the alert
is unchanged from 1.2.2. The limitations and untested cases listed under
[picture covers](#picture-covers) still apply. See
[1.3.0 release notes](RELEASE_NOTES_1.3.0.md).

DMG SHA-256: `23e6befa27ccdd8ae14efaa95d8bf599cd19aa7b5bb344935c11d8beca2b96ad`.

### 1.2.2 closed-menu confirmation

The toggle, icons, and native messaging protocol are unchanged. A Swift test asserts
that a closed-menu read may confirm only a change from the value read before the
command. On November 30, 2026, on macOS 27 with Safari 27 and Apple Silicon, a
locally signed build of the same confirmation code toggled `https://example.com`
eight times (translate and restore alternately). Every result was confirmed from
the closed menu 1.1–2.9 seconds after the command, and the menu was never reopened.
Version 1.2.2 (7) was signed and notarized the same day. Nine Swift and eleven
JavaScript tests, source audit, signed app/DMG checks, and Gatekeeper passed. The
notarized app then replaced 1.2.1 in Applications, with the previous app backed up;
Accessibility trust and extension registration remained intact. Two clicks of the
real toolbar button translated an English page and restored it. A window-list
monitor recorded one Safari menu appearance per click, and the checkmark and
default icons were confirmed by eye, not by screenshot. The manual-test gaps listed
below still apply. See [1.2.2 release notes](RELEASE_NOTES_1.2.2.md).

DMG SHA-256: `4377f6ef35f6ce5ec446e3c8db2b1568b325d04e6840261caabb2ee94b8af4ca`.

### 1.2.1 icon-only update

The toggle and native messaging protocol are unchanged. Tests assert that every
state clears badge text, no badge color call is made, pending/translated/original
icons differ, and unconfirmed states retain their explanatory tooltip.
On September 19, 2026, version 1.2.1 (6) was signed, notarized, and installed on
macOS 27.0, Safari 27, Apple Silicon, with the previous 1.2.0 app backed up.
Accessibility trust remained intact. Eight Swift and eleven JavaScript tests,
source audit, universal builds, signed app/DMG checks, and Gatekeeper passed.
Installed JavaScript and icons matched the source files.

On `https://example.com`, the real button restored Korean to English, then
translated English back to Korean. Screenshots confirmed the default icon and
circled checkmark without text badges, with matching tooltips. The pending tooltip
was observed, but the brief hourglass state could not be captured; its rendering
is covered by mocked tests, not visual confirmation. The manual-test gaps listed
below still apply. See [1.2.1 release notes](RELEASE_NOTES_1.2.1.md).

DMG SHA-256: `51d4068f1eaae26bd34b8cad63754fc818bd41c34a790961110ddf32f406226d`.

### 1.2.0 validation history

On September 19, 2026, version 1.2.0 (5) was signed, notarized, and installed on
macOS 27.0 (26A428), Safari 27, Apple Silicon. The existing 1.1.1 installation was
backed up; Accessibility trust and extension enablement remained intact.
Eight Swift and eleven JavaScript tests, source audit, unsigned universal build,
signed app/DMG checks, and Gatekeeper passed.

On `https://example.com`, the real extension button completed English → Korean →
English → Korean. The `ON` badge and original-page tooltip appeared only after
confirmation and cleared on restoration. A new tab stayed neutral; returning to
the translated tab retained its indicator. Reload returned the page and indicator
to the original/neutral state. Native-port delivery was exercised end to end.
Safari rendered the badge in its own color rather than the requested blue.

Permission denial/reset, multiple profiles, English system UI, older macOS, Intel
hardware runtime, and slow/failing network translations still need manual tests.
This report records validation for v1.2.0; older release assets remain unchanged.

DMG SHA-256: `512a35481dc4e5c7740959b5990de51eeed9872e76126a81d5e93e34d9dc1f15`.

## References

- [Apple native messaging](https://developer.apple.com/documentation/safariservices/messaging-between-the-app-and-javascript-in-a-safari-web-extension)
- [Toolbar icon API](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/action/setIcon)
