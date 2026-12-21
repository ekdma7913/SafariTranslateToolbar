// Let Safari translate paragraphs it leaves in the original language because
// they mention short pieces of code.
//
// Safari hands <code>, <kbd>, <samp> and <var> to Apple's translation engine as
// pieces that must come back unchanged, and drops the whole paragraph when one
// comes back with so much as a space attached. This script waits for Safari to
// translate what it can, then offers each paragraph that is still unchanged
// once more with plain elements in place of those pieces, checks that every
// piece came back exactly once, and puts the original code back in. Where the
// engine dropped or split a piece, the paragraph is offered a last time with
// numbered tokens it cannot read as words. A paragraph that fails that check
// too gets its original nodes back, as if nothing had run, so the worst case
// is what Safari does on its own.
//
// It runs only where the user clicked the toolbar button (activeTab), and on
// the further pages of that site that Safari goes on to translate by itself.
// It compares and rearranges text inside the page and sends nothing anywhere.
// All it keeps beyond the page is one mark, in the tab's own session storage,
// that translation is on for this site.
//
// This file only defines the steps. inline-code-prepare.js, -on.js, -off.js
// and -resume.js, injected after it, run one of them; if this file could not
// run, they find nothing and do nothing.
(() => {
    const key = "__safariTranslateInlineCode";
    if (globalThis[key]) return;

    // What Safari excludes from translation, as observed in Safari 27.
    const excluded = "code, kbd, samp, var";
    // Never translated, or not ours to rearrange.
    const untouchable = 'pre, [translate="no"], .notranslate, [contenteditable]';
    // A paragraph holding another block is more than one paragraph to Safari.
    const nested = "p, div, ul, ol, li, dl, dt, dd, table, pre, blockquote, section, article, aside,"
        + " header, footer, nav, figure, form, fieldset, details, h1, h2, h3, h4, h5, h6, hr";
    // Rebuilding a paragraph copies its nodes; these would lose state or listeners.
    const fragile = "img, picture, svg, canvas, video, audio, iframe, object, embed, input, button,"
        + " select, textarea, script, style";
    const mark = "data-safari-translate-code";
    // A numbered stand-in the engine copies through unchanged (measured for
    // English to Korean): unlike a word it is never translated or split, and
    // it can be found in the text even when the engine moves it.
    const token = (number) => `\u27e6${number}\u27e7`;
    const tokenPattern = /\u27e6(\d+)\u27e7/g;
    const keptMark = "data-safari-translate-kept";
    const copied = ["font-family", "font-size", "font-weight", "font-style", "color", "background-color",
        "border-radius", "padding-top", "padding-right", "padding-bottom", "padding-left", "white-space"];
    // Ordinary text, to tell which writing system a page nobody clicked on
    // has been translated into.
    const prose = "p, li, h1, h2, h3, h4, h5, h6, dd, dt, td, th, blockquote, figcaption";
    const maximumWitnesses = 200;
    // Languages written in each of them, to recognise a page that is in the
    // translation's writing because it was written that way.
    const natives = { Hangul: "ko", Hiragana: "ja", Katakana: "ja", Han: "zh ja yue", Greek: "el", Thai: "th",
        Cyrillic: "ru uk bg sr mk be kk ky mn tg", Arabic: "ar fa ur ps", Hebrew: "he iw yi", Devanagari: "hi mr ne" };
    const writing = ["Latin", "Cyrillic", "Greek", "Arabic", "Hebrew", "Devanagari", "Thai", "Hangul", "Han",
        "Hiragana", "Katakana"].map((name) => [name, new RegExp(`\\p{Script=${name}}`, "gu")]);
    const maximumBlocks = 2000;
    const quiet = 1500;       // Safari has stopped writing for this long.
    const clickLimit = 20000; // The click was never confirmed as a translation.
    const firstLimit = 10000; // Translation never started: change nothing.
    const lookLimit = 2500;   // Safari may have finished a further page already.
    const retryLimit = 6000;  // Safari never took a rebuilt paragraph.
    const busyLimit = 6000;   // A page that never falls quiet still gets its turn.

    const blocks = new Map();
    let resumed = null;
    let source = null;
    let unproven = false;
    let told = null;
    let phase = "idle";
    let stop = null;
    let early = null;

    function swappable(element) {
        return !element.children.length && Boolean(element.textContent.trim())
            && !element.closest(untouchable) && element.getClientRects().length > 0;
    }

    // The nearest ancestor that starts a line of its own: Safari translates
    // its text as one unit.
    function blockOf(element) {
        for (let node = element.parentElement; node; node = node.parentElement) {
            if (node === document.body || node === document.documentElement) return null;
            const display = getComputedStyle(node).display;
            if (!display.startsWith("inline") && display !== "contents") return node;
        }
        return null;
    }

    // Every paragraph that mentions code and can be rebuilt.
    function candidates() {
        const found = new Set();
        const skipped = new Set();
        for (const element of document.querySelectorAll(excluded)) {
            if (found.size >= maximumBlocks) break;
            if (!swappable(element)) continue;
            const block = blockOf(element);
            if (!block || found.has(block) || skipped.has(block)) continue;
            if (block.querySelector(nested) || block.querySelector(fragile)) skipped.add(block);
            else found.add(block);
        }
        return found;
    }

    // Before translation: remember the text of every paragraph that mentions
    // code, to tell afterwards which ones Safari left alone.
    function prepare() {
        // A click takes over from a further page still being looked at.
        if (resumed) abandon();
        if (phase !== "idle" && phase !== "ready") return;
        blocks.clear();
        for (const block of candidates()) blocks.set(block, { state: "waiting", text: block.textContent });
        source = dominant()[0] ?? null;
        phase = "ready";
        watchFromClick();
    }

    // That translation is on for this site, kept for the tab's next page: "1",
    // or the name of the writing system the translation uses.
    function remember(value) {
        try {
            if (value) sessionStorage.setItem(key, value === true ? "1" : value);
            else sessionStorage.removeItem(key);
        } catch { /* Storage is blocked here; the next page is then left to Safari. */ }
    }

    // After Safari has written a page the user clicked on: note what the
    // translation is written in, when that differs from the original.
    function learn() {
        const [target] = dominant();
        if (target && source && target !== source) remember(target);
    }

    // A further page of a translated site. Safari starts on it the moment it
    // is parsed, before this script can get there, so nothing is known about
    // the page as it was. What Safari left alone is told from the text itself:
    // once Safari has stopped writing, ordinary text is in the writing system
    // of the translation, as learnt on the page the user clicked on, and a
    // paragraph that mentions code and has none of it was left alone. A
    // translation into the same writing system as the original cannot be told
    // apart this way, and is left to Safari.
    function resume() {
        // The same page again, as after a jump within it: the button was reset.
        if (told === "translated" && phase !== "working") return tell(told);
        let target = null;
        try { target = sessionStorage.getItem(key); } catch { /* As above. */ }
        if (!writing.some(([name]) => name === target) || phase !== "idle") return;
        resumed = { looks: 0, target };
        phase = "working";
        tell("pending");
        // Safari may have finished already: look soon even if no text arrives.
        waitForSafari(lookLimit, look);
    }

    function count(text) {
        const counts = new Map();
        for (const [name, pattern] of writing) {
            const letters = text.match(pattern)?.length ?? 0;
            if (letters) counts.set(name, letters);
        }
        return counts;
    }

    // A paragraph's own words, without the code it mentions.
    function wording(node) {
        let text = "";
        for (const child of node.childNodes) {
            if (child.nodeType === 3) text += child.data;
            else if (child.nodeType === 1 && !child.closest(excluded)) text += wording(child);
        }
        return text;
    }

    // The writing system most of the page's ordinary text is in.
    function dominant() {
        const tally = new Map();
        let witnesses = 0;
        for (const element of document.querySelectorAll(prose)) {
            if (witnesses >= maximumWitnesses) break;
            const text = element.textContent;
            if (text.trim().length < 20 || element.closest(untouchable) || element.querySelector(excluded)
                || !element.getClientRects().length) continue;
            witnesses += 1;
            for (const [name, letters] of count(text)) tally.set(name, (tally.get(name) ?? 0) + letters);
        }
        const [name, letters] = [...tally].sort((a, b) => b[1] - a[1])[0] ?? [];
        return letters >= 50 ? [name, letters] : [];
    }

    // Whether the page says it was written in a language of that writing.
    function native(target) {
        const language = (document.documentElement.getAttribute("lang") ?? "").trim().toLowerCase().split(/[-_]/)[0];
        if (!language) return false;
        const others = Object.values(natives).some((list) => list.split(" ").includes(language));
        return target === "Latin" ? !others : (natives[target] ?? "").split(" ").includes(language);
    }

    function untranslated(target) {
        // A translated sentence keeps names and terms as they were, but never
        // goes without the translation's own writing altogether.
        return [...candidates()].filter((block) => {
            const counts = count(wording(block));
            const letters = [...counts.values()].reduce((sum, value) => sum + value, 0);
            return letters >= 10 && (counts.get(target) ?? 0) * 10 < letters;
        });
    }

    function look(active) {
        if (phase !== "working" || !resumed) return;
        resumed.looks += 1;
        const { target } = resumed;
        const [now] = dominant();
        if (now !== target) {
            // Not translated, or not yet: text that arrives is worth another look.
            if (resumed.looks < 3 && (active || resumed.looks === 1)) {
                if (!active) tell("neutral");
                return waitForSafari(firstLimit, look);
            }
            // Plainly in another writing: translation is no longer on in this tab.
            if (now) remember(false);
            abandon();
            return told === "neutral" ? undefined : tell("neutral");
        }
        // The page reads as translated. Unless it says it was written this
        // way, that is what the button shows; otherwise only Safari taking a
        // rebuilt paragraph proves it.
        const claimed = !native(target);
        const found = untranslated(target);
        if (!found.length) {
            abandon();
            return tell(claimed ? "translated" : "neutral");
        }
        resumed = null;
        unproven = !claimed;
        blocks.clear();
        for (const block of found) blocks.set(block, { state: "waiting", text: block.textContent });
        firstPass(true);
    }

    // The page turned out not to need anything: as if it had never been resumed.
    function abandon() {
        stop?.();
        blocks.clear();
        resumed = null;
        unproven = false;
        phase = "idle";
    }

    const addsText = (record) => record.type === "characterData"
        || [...record.addedNodes].some((node) => node.nodeType === 3);
    const everything = { childList: true, characterData: true, subtree: true };

    // Safari often finishes writing a short page before the translation is
    // confirmed, so text arriving has to be noticed from the click onwards.
    function watchFromClick() {
        early?.stop();
        const watch = { seen: false };
        const observer = new MutationObserver((records) => {
            if (!records.some(addsText)) return;
            watch.seen = true;
            watch.stop();
        });
        const timer = setTimeout(() => watch.stop(), clickLimit);
        watch.stop = () => {
            observer.disconnect();
            clearTimeout(timer);
        };
        observer.observe(document.documentElement, everything);
        early = watch;
    }

    // Safari reports a translated page before it has finished writing the text,
    // or after. Call next(true) once text has arrived and then stopped
    // arriving, or next(false) when none arrived at all. started says that
    // text was already seen arriving.
    function waitForSafari(limit, next, started = false) {
        let active = false;
        let quietTimer = 0;
        let busyTimer = 0;
        let limitTimer = 0;
        const arrived = () => {
            if (!active) {
                active = true;
                clearTimeout(limitTimer);
                busyTimer = setTimeout(done, busyLimit);
            }
            clearTimeout(quietTimer);
            quietTimer = setTimeout(done, quiet);
        };
        const observer = new MutationObserver((records) => {
            if (records.some(addsText)) arrived();
        });
        stop = () => {
            observer.disconnect();
            for (const timer of [quietTimer, busyTimer, limitTimer]) clearTimeout(timer);
            stop = null;
        };
        function done() {
            stop();
            next(active);
        }
        observer.observe(document.documentElement, everything);
        limitTimer = setTimeout(done, limit);
        if (started) arrived();
    }

    // Rebuild the paragraph from fresh copies of its original nodes, with a
    // stand-in for each excluded piece, so that Safari sees a new paragraph it
    // may translate freely. The original nodes are kept aside, untouched.
    //
    // First each stand-in is a plain span holding the code's own text, which
    // gives the engine the most natural sentence. If that fails, each is a bare
    // numbered token instead.
    function retry(block, entry, mode) {
        if (!entry.nodes) {
            // Only now are the originals in the page, where they can be measured.
            const originals = [...block.querySelectorAll(excluded)];
            entry.pieces = originals.map((original) => {
                if (!swappable(original)) return null;
                const style = getComputedStyle(original);
                return { original, styles: copied.map((property) => [property, style.getPropertyValue(property)]) };
            });
            entry.codes = entry.pieces.filter(Boolean).map((piece) => piece.original);
            entry.nodes = [...block.childNodes];
        }
        const copy = block.cloneNode(false);
        copy.append(...entry.nodes.map((node) => node.cloneNode(true)));
        let number = 0;
        [...copy.querySelectorAll(excluded)].forEach((element, index) => {
            const piece = entry.pieces[index];
            if (!piece) return;
            number += 1;
            if (mode === "tokens") {
                element.replaceWith(document.createTextNode(token(number)));
                return;
            }
            const stand = document.createElement("span");
            stand.setAttribute(mark, String(number - 1));
            for (const [property, value] of piece.styles) stand.style.setProperty(property, value);
            stand.textContent = piece.original.textContent;
            element.replaceWith(stand);
        });
        block.replaceChildren(...copy.childNodes);
        entry.mode = mode;
        entry.swapped = block.textContent;
        entry.tries = 0;
        entry.state = "retrying";
    }

    function textNodes(node, found = []) {
        for (const child of node.childNodes) {
            if (child.nodeType === 3) found.push(child);
            else if (child.nodeType === 1) textNodes(child, found);
        }
        return found;
    }

    // The engine may drop a piece or split it in two. Only a paragraph where
    // every piece came back exactly once is safe to finish.
    function verified(block, entry) {
        const seen = new Set();
        if (entry.mode === "tokens") {
            for (const match of block.textContent.matchAll(tokenPattern)) {
                const number = Number(match[1]);
                if (number < 1 || number > entry.codes.length || seen.has(number)) return false;
                seen.add(number);
            }
            return seen.size === entry.codes.length;
        }
        for (const stand of block.querySelectorAll(`[${mark}]`)) {
            const index = stand.getAttribute(mark);
            if (seen.has(index)) return false;
            seen.add(index);
        }
        return seen.size === entry.codes.length;
    }

    // Text the engine attached to a piece moves out beside it. Spacing is plain
    // text; a word or particle is marked as not to be translated, because
    // Safari would otherwise take it as new text and strip its spacing.
    function kept(text) {
        if (!text.trim()) return document.createTextNode(text);
        const node = document.createElement("span");
        node.setAttribute("translate", "no");
        node.setAttribute(keptMark, "");
        node.textContent = text;
        return node;
    }

    // Put a copy of each original piece where its token ended up. Safari
    // writes the translation as several text nodes and a token can straddle
    // two of them, so tokens are found in the paragraph's whole text. Every
    // text node that held part of one is rebuilt, its remaining text marked
    // as not to be translated; text changed in place would be translated again.
    function restoreTokens(block, entry) {
        const nodes = textNodes(block);
        const text = nodes.map((node) => node.data).join("");
        const matches = [...text.matchAll(tokenPattern)].map((match) => ({
            start: match.index, end: match.index + match[0].length, code: entry.codes[Number(match[1]) - 1],
        }));
        let from = 0;
        for (const node of nodes) {
            const to = from + node.data.length;
            const touching = matches.filter((match) => match.start < to && match.end > from);
            if (touching.length) {
                const parts = [];
                let at = from;
                for (const match of touching) {
                    if (match.start > at) parts.push(kept(text.slice(at, match.start)));
                    // The code goes where its token starts, not where it ends.
                    if (match.start >= from) parts.push(match.code.cloneNode(true));
                    at = Math.min(match.end, to);
                }
                if (at < to) parts.push(kept(text.slice(at, to)));
                node.replaceWith(...parts);
            }
            from = to;
        }
        entry.state = "fixed";
    }

    // Put a copy of each original piece where its stand-in ended up. The copy
    // is an excluded element again, which Safari leaves alone; writing the
    // original text into the span instead would get it translated a second
    // time, on its own.
    function restore(block, entry) {
        if (entry.mode === "tokens") return restoreTokens(block, entry);
        for (const stand of [...block.querySelectorAll(`[${mark}]`)]) {
            const original = entry.codes[Number(stand.getAttribute(mark))];
            const text = original.textContent;
            const now = stand.textContent;
            const at = now.indexOf(text);
            // A piece translated as a word keeps only the spacing around it.
            const before = at >= 0 ? now.slice(0, at) : /^\s*/.exec(now)[0];
            const after = at >= 0 ? now.slice(at + text.length) : now.trim() ? /\s*$/.exec(now)[0] : "";
            const code = original.cloneNode(true);
            stand.replaceWith(code);
            if (before) code.before(kept(before));
            if (after) code.after(kept(after));
        }
        entry.state = "fixed";
    }

    function revert(block, entry) {
        block.replaceChildren(...entry.nodes);
        entry.state = "reverted";
    }

    // Tells the toolbar button what to show for this page: an hourglass while
    // the page may still change ("pending"), then whether it ended up
    // translated or not. The note says nothing else about the page.
    function tell(state) {
        told = state;
        try {
            Promise.resolve(globalThis.browser?.runtime?.sendMessage({ type: "inline-code", state })).catch(() => {});
        } catch { /* Nobody is listening; the button has its own time limit. */ }
    }

    function finish() {
        // Paragraphs that were never rebuilt need no memory of their text.
        for (const [block, entry] of blocks) {
            if (!entry.nodes) blocks.delete(block);
        }
        phase = "done";
        const taken = [...blocks.values()].some((entry) => entry.state === "fixed");
        if (!unproven || taken) return tell("translated");
        // A further page that only looked translated: Safari took nothing.
        abandon();
        tell("neutral");
    }

    function firstPass(active) {
        if (phase !== "working") return;
        if (!active) return finish();
        let retried = 0;
        for (const [block, entry] of blocks) {
            if (!block.isConnected || block.textContent !== entry.text) continue;
            retry(block, entry, "words");
            retried += 1;
        }
        if (!retried) return finish();
        waitForSafari(retryLimit, secondPass);
    }

    function secondPass(active) {
        if (phase !== "working") return;
        let waiting = 0;
        for (const [block, entry] of blocks) {
            if (entry.state !== "retrying" || !block.isConnected) continue;
            if (block.textContent === entry.swapped) {
                entry.tries += 1;
                if (!active || entry.tries >= 2) revert(block, entry);
                else waiting += 1;
            } else if (verified(block, entry)) restore(block, entry);
            else if (entry.mode === "words") {
                retry(block, entry, "tokens");
                waiting += 1;
            } else revert(block, entry);
        }
        if (!waiting) return finish();
        waitForSafari(retryLimit, secondPass);
    }

    // After a confirmed translation.
    function translated() {
        remember(true);
        if (phase !== "ready") return tell("translated");
        phase = "working";
        early?.stop();
        const seen = Boolean(early?.seen);
        // A page without such paragraphs has nothing to wait for, but the
        // tab's next page may have them.
        if (!blocks.size) {
            finish();
            return waitForSafari(firstLimit, (active) => { if (active) learn(); }, seen);
        }
        waitForSafari(firstLimit, (active) => {
            if (active) learn();
            firstPass(active);
        }, seen);
    }

    // After the original page is confirmed: Safari cannot undo paragraphs it
    // did not build, so give each one its original nodes back.
    function original() {
        stop?.();
        early?.stop();
        for (const [block, entry] of blocks) {
            if (entry.nodes && entry.state !== "reverted" && block.isConnected) revert(block, entry);
        }
        blocks.clear();
        resumed = null;
        unproven = false;
        told = null;
        phase = "idle";
        remember(false);
    }

    globalThis[key] = {
        // A click changes whether translation is on, and Safari may reload the
        // page before the result is known: forget until it is confirmed again.
        prepare() {
            told = null;
            remember(false);
            prepare();
        },
        translated, original, resume,
    };
})();
