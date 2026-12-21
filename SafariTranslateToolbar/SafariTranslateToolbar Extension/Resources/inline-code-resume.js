// On a newly loaded page, only if the previous page of this site was
// translated: Safari translates such a page by itself, so the paragraphs it
// leaves untranslated because of the code they mention are retried here too.
globalThis.__safariTranslateInlineCode?.resume();
