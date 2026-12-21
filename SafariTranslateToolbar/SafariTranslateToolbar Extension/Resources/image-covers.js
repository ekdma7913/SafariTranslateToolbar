// Keep Safari's translated image text out of the way until the
// pointer rests on a picture.
//
// Safari draws translated text inside each <img>, where neither page styles nor
// extension scripts can reach it. This script therefore lays a copy of the
// picture over the original and fades the copy out while the pointer is on it.
// It runs only where the user clicked the toolbar button (activeTab), reuses
// the image address the page already loaded, reads no page text, and sends
// nothing anywhere.
//
// This file only defines the covers. image-covers-on.js, -off.js and
// -resume.js, injected after it, apply a change; if this file could not run,
// they find nothing and do nothing.
(() => {
    const key = "__safariTranslateImageCovers";
    if (globalThis[key]) return;

    const tagName = "safari-translate-image-cover";
    const minimumSide = 48; // Icons and spacers are not worth covering.
    const maximumImages = 1500;
    const covers = new Map();
    let abort = null;
    let mutations = null;
    let resizes = null;
    let interval = 0;
    let syncQueued = false;
    let revealQueued = false;
    let pointer = null;
    let revealed = new Set();

    const px = (value) => Number.parseFloat(value) || 0;

    function createCover() {
        const cover = document.createElement(tagName);
        cover.setAttribute("aria-hidden", "true");
        // The cover never takes pointer input, so links and clicks on the
        // picture keep working.
        cover.style.cssText = "all: initial; position: absolute; display: none;"
            + " left: 0; top: 0; margin: 0; pointer-events: none;"
            + " background-repeat: no-repeat; transition: opacity .12s;";
        return cover;
    }

    function backgroundSize(objectFit, image, width, height) {
        switch (objectFit) {
        case "cover": return "cover";
        case "contain": return "contain";
        case "none": return "auto";
        case "scale-down":
            return image.naturalWidth <= width && image.naturalHeight <= height
                ? "auto" : "contain";
        default: return "100% 100%";
        }
    }

    function sync() {
        syncQueued = false;
        if (!abort) return;

        for (const image of document.images) {
            if (covers.size >= maximumImages) break;
            if (covers.has(image)) continue;
            covers.set(image, {
                cover: createCover(), left: 0, top: 0, opacity: "1", untargetable: false,
            });
            resizes.observe(image);
        }

        // Read which pictures can currently show translated text.
        const candidates = [];
        for (const [image, entry] of covers) {
            if (!image.isConnected) {
                entry.cover.remove();
                resizes.unobserve(image);
                covers.delete(image);
                revealed.delete(image);
                continue;
            }
            const source = image.currentSrc;
            const usable = image.complete && image.naturalWidth > 0 && Boolean(source)
                && image.offsetWidth >= minimumSide && image.offsetHeight >= minimumSide;
            candidates.push({ image, entry, source, usable });
        }

        // Attach each cover beside its picture so it shares the picture's
        // clipping and stacking; a page-level layer would float above menus.
        const live = [];
        for (const candidate of candidates) {
            const { image, entry, usable } = candidate;
            if (!usable) {
                entry.cover.style.display = "none";
                continue;
            }
            const anchor = image.parentElement?.localName === "picture"
                ? image.parentElement : image;
            if (entry.cover.parentNode !== anchor.parentNode) anchor.after(entry.cover);
            entry.cover.style.display = "block";
            live.push(candidate);
        }

        // Read all geometry before writing any of it, to lay out only once.
        for (const item of live) {
            const style = getComputedStyle(item.image);
            const left = px(style.borderLeftWidth) + px(style.paddingLeft);
            const top = px(style.borderTopWidth) + px(style.paddingTop);
            const right = px(style.borderRightWidth) + px(style.paddingRight);
            const bottom = px(style.borderBottomWidth) + px(style.paddingBottom);
            const imageRect = item.image.getBoundingClientRect();
            const coverRect = item.entry.cover.getBoundingClientRect();
            item.width = Math.max(0, item.image.offsetWidth - left - right);
            item.height = Math.max(0, item.image.offsetHeight - top - bottom);
            // The containing block is unknown, so shift by the measured error.
            item.deltaLeft = imageRect.left + left - coverRect.left;
            item.deltaTop = imageRect.top + top - coverRect.top;
            item.size = backgroundSize(style.objectFit, item.image, item.width, item.height);
            item.position = style.objectPosition;
            item.radius = style.borderRadius;
            item.visibility = style.visibility;
            item.opacity = style.opacity;
            item.untargetable = style.pointerEvents === "none";
            item.zIndex = style.position !== "static" && style.zIndex !== "auto"
                ? style.zIndex : "auto";
        }

        for (const item of live) {
            const { image, entry } = item;
            const style = entry.cover.style;
            entry.left += item.deltaLeft;
            entry.top += item.deltaTop;
            entry.opacity = item.opacity;
            entry.untargetable = item.untargetable;
            style.left = `${entry.left}px`;
            style.top = `${entry.top}px`;
            style.width = `${item.width}px`;
            style.height = `${item.height}px`;
            style.backgroundImage = `url(${JSON.stringify(item.source)})`;
            style.backgroundSize = item.size;
            style.backgroundPosition = item.position;
            style.borderRadius = item.radius;
            style.visibility = item.visibility;
            style.zIndex = item.zIndex;
            style.opacity = revealed.has(image) ? "0" : entry.opacity;
        }

        updateReveal();
    }

    // Hit-test the pointer instead of listening on each picture: pages often
    // put a link or caption layer above a picture, which would swallow hover.
    function updateReveal() {
        revealQueued = false;
        if (!abort) return;
        const next = new Set();
        if (pointer) {
            for (const element of document.elementsFromPoint(pointer.x, pointer.y)) {
                if (covers.has(element)) {
                    next.add(element);
                    break;
                }
            }
            // The browser never reports a picture with pointer-events: none,
            // except over Safari's own translated text inside it, so such a
            // picture would respond only at that hidden text. Test these by
            // position instead; other pictures keep the exact hit test, which
            // knows what is stacked above them.
            for (const [image, entry] of covers) {
                if (!entry.untargetable || entry.cover.style.display !== "block") continue;
                const rect = image.getBoundingClientRect();
                if (pointer.x >= rect.left && pointer.x < rect.right
                    && pointer.y >= rect.top && pointer.y < rect.bottom) next.add(image);
            }
        }
        for (const image of revealed) {
            const entry = covers.get(image);
            if (entry && !next.has(image)) entry.cover.style.opacity = entry.opacity;
        }
        for (const image of next) {
            if (!revealed.has(image)) covers.get(image).cover.style.opacity = "0";
        }
        revealed = next;
    }

    function queueSync() {
        if (syncQueued || !abort) return;
        syncQueued = true;
        requestAnimationFrame(sync);
    }

    function queueReveal() {
        if (revealQueued || !abort) return;
        revealQueued = true;
        requestAnimationFrame(updateReveal);
    }

    function enable() {
        if (abort) {
            queueSync();
            return;
        }
        abort = new AbortController();
        const options = { capture: true, passive: true, signal: abort.signal };
        document.addEventListener("mousemove", (event) => {
            pointer = { x: event.clientX, y: event.clientY };
            queueReveal();
        }, options);
        document.addEventListener("mouseout", (event) => {
            if (event.relatedTarget) return; // Still inside the page.
            pointer = null;
            queueReveal();
        }, options);
        document.addEventListener("scroll", queueReveal, options);
        document.addEventListener("load", queueSync, options);
        addEventListener("resize", queueSync, options);

        mutations = new MutationObserver((records) => {
            // Our own covers must not retrigger the work that inserted them.
            const foreign = records.some((record) => record.type !== "childList"
                || [...record.addedNodes, ...record.removedNodes]
                    .some((node) => node.localName !== tagName));
            if (foreign) queueSync();
        });
        mutations.observe(document.documentElement, {
            childList: true, subtree: true,
            attributes: true, attributeFilter: ["src", "srcset", "sizes"],
        });
        resizes = new ResizeObserver(queueSync);
        // Content above a picture can move it without any event reaching us.
        interval = setInterval(queueSync, 1000);
        queueSync();
    }

    function disable() {
        if (!abort) return;
        abort.abort();
        abort = null;
        mutations.disconnect();
        resizes.disconnect();
        clearInterval(interval);
        for (const entry of covers.values()) entry.cover.remove();
        covers.clear();
        pointer = null;
        revealed = new Set();
    }

    // Safari keeps translating as a tab moves through one site, but every page
    // is a new document without covers. A flag in this tab's session storage
    // for the site lets the next page restore them. It holds no page data.
    function remember(on) {
        try {
            if (on) sessionStorage.setItem(key, "1");
            else sessionStorage.removeItem(key);
        } catch { /* Storage is blocked here; covers then last for this page only. */ }
    }

    function resume() {
        let remembered = false;
        try { remembered = sessionStorage.getItem(key) === "1"; } catch { /* As above. */ }
        if (remembered) enable();
    }

    globalThis[key] = {
        enable() { remember(true); enable(); },
        disable() { remember(false); disable(); },
        resume,
    };
})();
