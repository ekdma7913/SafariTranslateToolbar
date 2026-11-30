# Safari Translate Toolbar 1.2.2

[KO](RELEASE_NOTES_1.2.2.ko.md) | [EN](RELEASE_NOTES_1.2.2.md)

- Stop Safari's View menu from visibly opening a second time after each click. The app now reads the closed menu to confirm the result and reopens it only if that does not confirm within four seconds.
- A closed-menu value is accepted only when it differs from the value read before the command, so an outdated value cannot be reported as confirmed.
- The checkmark or default icon can appear one to three seconds after the click, slightly later than in 1.2.1; the hourglass stays visible until then.
- The fallback through the address-bar translation button still confirms through the open menu.
- Add no permissions, page-content access, or data collection. Retain macOS 13+ and universal Apple Silicon/Intel binaries. Build 7 is Developer ID signed and Apple notarized.

Nine Swift and eleven JavaScript tests, source audit, signed app/DMG checks, and Gatekeeper passed. On Korean macOS 27 / Safari 27, a locally signed build of the same confirmation code toggled `https://example.com` eight times; every result was confirmed from the closed menu, 1.1–2.9 seconds after the command. With the notarized app installed, two real toolbar-button clicks translated and restored a page, and Safari's menu appeared once per click.

Download the DMG from this release and replace the app in Applications. Existing installations do not auto-update.

The icon is the last confirmed result, not a continuous monitor. Keep the same tab/window in front until completion. Permission denial/reset, multiple profiles, English system UI, older macOS, Intel hardware, and slow/failing translations still need manual checks. See [validation details](TOGGLE.md).
