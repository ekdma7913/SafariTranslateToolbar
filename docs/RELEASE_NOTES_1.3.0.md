# Safari Translate Toolbar 1.3.0

[KO](RELEASE_NOTES_1.3.0.ko.md) | [EN](RELEASE_NOTES_1.3.0.md)

- Keep Safari's translated picture text out of the way. After a translation is confirmed, each picture in that tab is covered with a clean copy, and the translated text shows only while the pointer is on the picture. Restoring the original removes the covers.
- Links and clicks on pictures keep working. Pictures that load, move, or resize later are covered too, and pictures that ignore the pointer still respond anywhere inside them.
- Two permissions are added for this: `activeTab` and `scripting`. They give access only to the tab whose toolbar button you clicked, from that click. There is still no standing access to websites and no content script, and the script reads no page text and sends nothing anywhere.
- Translated picture text can show for one to three seconds after the click, until the translation is confirmed. Pictures inside frames, pictures under 48 px, CSS backgrounds, canvases, and video are not covered. Translating from Safari's own menu does not add covers.
- The toggle, icons, and confirmation are unchanged from 1.2.2. Retain macOS 13+ and universal Apple Silicon/Intel binaries. Build 8 is Developer ID signed and Apple notarized.

Nine Swift and twenty JavaScript tests, source audit, signed app/DMG checks, and Gatekeeper passed. Before release, on Korean macOS 27.3 / Safari 27, a notarized build of the same scripts was used through the real toolbar button; covering and hover reveal were confirmed by eye.

Download the DMG from this release and replace the app in Applications. Existing installations do not auto-update. After updating, restart Safari and check that the extension is still enabled in Safari Settings > Extensions.

Pictures in frames, Safari versions before 27, Intel hardware, permission denial/reset, multiple profiles, English system UI, and slow/failing translations still need manual checks. See [picture covers](TOGGLE.md#picture-covers) and [privacy](PRIVACY.md).
