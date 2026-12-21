// Removes the picture covers added by image-covers.js once the tab shows the
// original page again. A file is injected instead of a function because some
// Safari versions do not run injected functions reliably.
globalThis.__safariTranslateImageCovers?.disable();
