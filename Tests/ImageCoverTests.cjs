const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { createContext, runInContext } = require("node:vm");
const resources = join(__dirname, "../SafariTranslateToolbar/SafariTranslateToolbar Extension/Resources");
const source = name => readFileSync(join(resources, name), "utf8");
const [coverSource, onSource, offSource, resumeSource] = ["image-covers.js", "image-covers-on.js",
    "image-covers-off.js", "image-covers-resume.js"].map(source);
const flag = "__safariTranslateImageCovers";

// A hand-written page stub: only the DOM surface the cover script touches.
function page({ stored = new Map(), storage = "ok" } = {}) {
    const frames = [], listeners = {}, observed = { mutation: null };
    const blocked = () => { if (storage === "blocked") throw Error("storage is blocked"); };
    const sessionStorage = {
        getItem(name) { blocked(); return stored.get(name) ?? null; },
        setItem(name, value) { blocked(); stored.set(name, value); },
        removeItem(name) { blocked(); stored.delete(name); },
    };
    class Node {
        constructor(localName) {
            this.localName = localName; this.children = []; this.parentNode = null;
            this.style = {}; this.attributes = {}; this.rect = { left: 0, top: 0 };
        }
        get parentElement() { return this.parentNode; }
        get isConnected() { return Boolean(this.parentNode); }
        setAttribute(name, value) { this.attributes[name] = value; }
        append(child) { child.remove(); child.parentNode = this; this.children.push(child); }
        after(node) {
            node.remove(); node.parentNode = this.parentNode;
            this.parentNode.children.splice(this.parentNode.children.indexOf(this) + 1, 0, node);
        }
        remove() {
            if (!this.parentNode) return;
            this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
            this.parentNode = null;
        }
        getBoundingClientRect() {
            const { left, top } = this.rect;
            return { left, top, right: left + (this.offsetWidth ?? 0), bottom: top + (this.offsetHeight ?? 0) };
        }
    }
    const root = new Node("html"), body = new Node("body");
    root.parentNode = {}; root.append = Node.prototype.append; root.append(body);
    function image({ left = 0, top = 0, width = 300, height = 200, src = "https://example.test/a.png" } = {}) {
        const node = new Node("img");
        Object.assign(node, { complete: true, naturalWidth: width, naturalHeight: height,
            currentSrc: src, offsetWidth: width, offsetHeight: height, rect: { left, top } });
        return node;
    }
    const stack = [];
    const walk = (node, out = []) => { for (const c of node.children) { out.push(c); walk(c, out); } return out; };
    const document = {
        documentElement: root,
        get images() { return walk(root).filter(n => n.localName === "img"); },
        createElement: name => new Node(name),
        addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
        elementsFromPoint: () => stack,
    };
    const context = createContext({
        document, AbortController, sessionStorage,
        addEventListener(type, fn) { (listeners[`window:${type}`] ??= []).push(fn); },
        requestAnimationFrame: fn => frames.push(fn),
        setInterval: () => 1, clearInterval() {},
        getComputedStyle: node => ({ borderLeftWidth: "0px", borderTopWidth: "0px", borderRightWidth: "0px",
            borderBottomWidth: "0px", paddingLeft: "0px", paddingTop: "0px", paddingRight: "0px",
            paddingBottom: "0px", objectFit: "fill", objectPosition: "50% 50%", borderRadius: "0px",
            visibility: "visible", opacity: "1", position: "static", zIndex: "auto", ...node.computed }),
        MutationObserver: class { constructor(fn) { observed.mutation = fn; } observe() {} disconnect() {} },
        ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    });
    const flush = () => { while (frames.length) frames.shift()(); };
    return {
        body, image, stack, observed, Node, stored,
        // The background script injects the definitions, then one change.
        on() { runInContext(coverSource, context); runInContext(onSource, context); flush(); },
        off() { runInContext(coverSource, context); runInContext(offSource, context); flush(); },
        resume() { runInContext(coverSource, context); runInContext(resumeSource, context); flush(); },
        define() { runInContext(coverSource, context); flush(); },
        fire(type, event = {}) { for (const fn of listeners[type] ?? []) fn(event); flush(); },
        covers: () => walk(root).filter(n => n.localName === "safari-translate-image-cover"),
        flush,
    };
}

test("each sizable loaded picture gets a click-through copy placed over it", () => {
    const p = page(); const picture = p.image({ left: 40, top: 90 }); p.body.append(picture);
    const icon = p.image({ width: 24, height: 24 }); p.body.append(icon);
    const broken = p.image(); broken.naturalWidth = 0; p.body.append(broken);
    p.on();
    const shown = p.covers().filter(c => c.style.display === "block");
    assert.equal(shown.length, 1);
    const [cover] = shown;
    assert.equal(p.body.children[p.body.children.indexOf(picture) + 1], cover);
    assert.match(cover.style.cssText, /pointer-events: none/);
    assert.equal(cover.style.backgroundImage, 'url("https://example.test/a.png")');
    assert.deepEqual([cover.style.left, cover.style.top, cover.style.width, cover.style.height],
        ["40px", "90px", "300px", "200px"]);
    assert.equal(cover.style.opacity, "1");
});

test("the copy fades only while the pointer is over its picture, even beneath another layer", () => {
    const p = page(); const first = p.image(); const second = p.image({ top: 300 });
    p.body.append(first); p.body.append(second); p.on();
    const coverOf = image => p.body.children[p.body.children.indexOf(image) + 1];
    p.stack.push(new p.Node("a"), first);
    p.fire("mousemove", { clientX: 10, clientY: 10 });
    assert.equal(coverOf(first).style.opacity, "0"); assert.equal(coverOf(second).style.opacity, "1");
    p.stack.length = 0; p.stack.push(second);
    p.fire("mousemove", { clientX: 10, clientY: 310 });
    assert.equal(coverOf(first).style.opacity, "1"); assert.equal(coverOf(second).style.opacity, "0");
    p.fire("mouseout", { relatedTarget: null });
    assert.equal(coverOf(second).style.opacity, "1");
});

test("a picture that ignores the pointer responds anywhere inside it, not only at its text", () => {
    const p = page(); const ignored = p.image({ left: 0, top: 0 }); ignored.computed = { pointerEvents: "none" };
    const normal = p.image({ left: 0, top: 300 }); p.body.append(ignored); p.body.append(normal); p.on();
    const coverOf = image => p.body.children[p.body.children.indexOf(image) + 1];
    // The browser reports nothing under the pointer for the ignoring picture.
    p.fire("mousemove", { clientX: 150, clientY: 100 });
    assert.equal(coverOf(ignored).style.opacity, "0"); assert.equal(coverOf(normal).style.opacity, "1");
    // An ordinary picture still needs the browser's hit test, so a layer
    // stacked above it keeps it covered.
    p.fire("mousemove", { clientX: 150, clientY: 400 });
    assert.equal(coverOf(ignored).style.opacity, "1"); assert.equal(coverOf(normal).style.opacity, "1");
    p.stack.push(normal); p.fire("mousemove", { clientX: 150, clientY: 401 });
    assert.equal(coverOf(normal).style.opacity, "0");
    p.stack.length = 0; p.fire("mousemove", { clientX: 900, clientY: 900 });
    assert.equal(coverOf(ignored).style.opacity, "1"); assert.equal(coverOf(normal).style.opacity, "1");
});

test("covers follow a moved picture and ignore mutations they caused", () => {
    const p = page(); const picture = p.image({ left: 10, top: 10 }); p.body.append(picture); p.on();
    const [cover] = p.covers();
    cover.rect = { left: 10, top: 10 }; picture.rect = { left: 10, top: 250 };
    p.observed.mutation([{ type: "childList", addedNodes: [cover], removedNodes: [] }]); p.flush();
    assert.equal(cover.style.top, "10px");
    p.observed.mutation([{ type: "childList", addedNodes: [new p.Node("p")], removedNodes: [] }]); p.flush();
    assert.equal(cover.style.top, "250px");
});

test("pictures inside a picture element keep the copy outside it; object-fit carries over", () => {
    const p = page(); const wrapper = new p.Node("picture"); p.body.append(wrapper);
    const picture = p.image(); picture.computed = { objectFit: "cover", objectPosition: "0% 100%" };
    wrapper.append(picture); p.on();
    const [cover] = p.covers();
    assert.equal(cover.parentNode, p.body);
    assert.equal(cover.style.backgroundSize, "cover"); assert.equal(cover.style.backgroundPosition, "0% 100%");
});

test("restoring the original removes every copy, and enabling again is idempotent", () => {
    const p = page(); p.body.append(p.image()); p.on(); p.on();
    assert.equal(p.covers().length, 1);
    p.off(); assert.equal(p.covers().length, 0);
    p.on(); assert.equal(p.covers().length, 1);
});

test("the next page of a site gets its covers back only while they were left on", () => {
    const first = page(); first.body.append(first.image()); first.on();
    assert.equal(first.stored.get(flag), "1");
    // A new document in the same tab shares the site's session storage.
    const next = page({ stored: first.stored }); next.body.append(next.image());
    next.define(); assert.equal(next.covers().length, 0);
    next.resume(); assert.equal(next.covers().length, 1);
    next.off(); assert.equal(next.stored.has(flag), false);
    const later = page({ stored: next.stored }); later.body.append(later.image());
    later.resume(); assert.equal(later.covers().length, 0);
    // Restoring on a page whose covers never loaded still clears the flag.
    const stale = page({ stored: new Map([[flag, "1"]]) }); stale.off();
    assert.equal(stale.stored.has(flag), false);
});

test("blocked site storage keeps covers working on the page that was clicked", () => {
    const p = page({ storage: "blocked" }); p.body.append(p.image());
    p.resume(); assert.equal(p.covers().length, 0);
    p.on(); assert.equal(p.covers().length, 1);
    p.off(); assert.equal(p.covers().length, 0);
});
