const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { createContext, runInContext } = require("node:vm");
const resources = join(__dirname, "../SafariTranslateToolbar/SafariTranslateToolbar Extension/Resources");
const source = name => readFileSync(join(resources, name), "utf8");
const [library, prepareSource, onSource, offSource, resumeSource] = ["inline-code.js", "inline-code-prepare.js",
    "inline-code-on.js", "inline-code-off.js", "inline-code-resume.js"].map(source);
const remembered = "__safariTranslateInlineCode";
const mark = "data-safari-translate-code";
const inline = new Set(["code", "kbd", "samp", "var", "span", "strong", "em", "a", "b"]);

// A hand-written page stub: only the DOM surface the script touches.
function page({ storage = new Map() } = {}) {
    const observers = new Set(), timers = new Map(), notes = [], listeners = [];
    let clock = 0, sequence = 0, root = null;
    const connected = node => { for (let n = node; n; n = n.parentNode) if (n === root) return true; return false; };
    const notify = (parent, added) => {
        if (!connected(parent)) return;
        for (const observer of [...observers]) observer.fn([{ type: "childList", addedNodes: added }]);
    };
    const adopt = (parent, nodes) => nodes.map(node => {
        const child = typeof node === "string" ? new Text(node) : node;
        child.remove(); child.parentNode = parent; return child;
    });
    class Node {
        parentNode = null;
        get parentElement() { return this.parentNode; }
        get isConnected() { return connected(this); }
        remove() {
            if (!this.parentNode) return;
            this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1);
            this.parentNode = null;
        }
        insert(offset, nodes) {
            const parent = this.parentNode, added = adopt(parent, nodes);
            parent.childNodes.splice(parent.childNodes.indexOf(this) + offset, 0, ...added);
            notify(parent, added);
        }
        before(...nodes) { this.insert(0, nodes); }
        after(...nodes) { this.insert(1, nodes); }
        replaceWith(...nodes) { this.insert(0, nodes); this.remove(); }
    }
    class Text extends Node {
        nodeType = 3;
        constructor(data) { super(); this.data = data; }
        get textContent() { return this.data; }
        cloneNode() { return new Text(this.data); }
    }
    const matches = (element, selector) => selector.split(",").some(part => {
        const [, tag, cls, name, , value] = /^([a-z0-9]*)(?:\.([\w-]+))?(?:\[([\w-]+)(="([^"]*)")?\])?$/.exec(part.trim());
        return (!tag || element.localName === tag)
            && (!cls || (element.attributes.class ?? "").split(" ").includes(cls))
            && (!name || (name in element.attributes && (value === undefined || element.attributes[name] === value)));
    });
    class Element extends Node {
        nodeType = 1; childNodes = []; attributes = {}; styles = {}; rects = 1;
        constructor(localName) {
            super(); this.localName = localName;
            this.style = { setProperty: (name, value) => { this.styles[name] = value; } };
        }
        get children() { return this.childNodes.filter(n => n.nodeType === 1); }
        get textContent() { return this.childNodes.map(n => n.textContent).join(""); }
        set textContent(value) { this.replaceChildren(value); }
        getAttribute(name) { return this.attributes[name] ?? null; }
        setAttribute(name, value) { this.attributes[name] = String(value); }
        getClientRects() { return Array(this.rects).fill({}); }
        append(...nodes) { const added = adopt(this, nodes); this.childNodes.push(...added); notify(this, added); }
        replaceChildren(...nodes) {
            for (const child of [...this.childNodes]) child.remove();
            this.append(...nodes);
        }
        cloneNode(deep) {
            const copy = new Element(this.localName);
            Object.assign(copy.attributes, this.attributes); Object.assign(copy.styles, this.styles);
            if (deep) copy.append(...this.childNodes.map(n => n.cloneNode(true)));
            return copy;
        }
        descendants(out = []) { for (const c of this.children) { out.push(c); c.descendants(out); } return out; }
        querySelectorAll(selector) { return this.descendants().filter(e => matches(e, selector)); }
        querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
        closest(selector) {
            for (let n = this; n instanceof Element; n = n.parentNode) if (matches(n, selector)) return n;
            return null;
        }
    }
    const el = (name, ...content) => {
        const node = new Element(name);
        const attributes = content[0] && content[0].constructor === Object ? content.shift() : {};
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
        node.append(...content); return node;
    };
    root = new Element("html"); const body = el("body"); root.append(body);
    const document = {
        documentElement: root, body, readyState: "interactive",
        addEventListener(type, fn) { listeners.push(fn); },
        createElement: name => new Element(name), createTextNode: data => new Text(data),
        querySelectorAll: selector => root.querySelectorAll(selector),
    };
    const context = createContext({
        document,
        sessionStorage: { getItem: name => storage.get(name) ?? null, setItem: (name, value) => storage.set(name, value),
            removeItem: name => storage.delete(name) },
        browser: { runtime: { sendMessage(note) { notes.push(JSON.stringify(note)); return Promise.resolve(); } } },
        getComputedStyle: node => ({
            display: node.display ?? (inline.has(node.localName) ? "inline" : "block"),
            getPropertyValue: name => node.computed?.[name] ?? "",
        }),
        MutationObserver: class {
            constructor(fn) { this.fn = fn; }
            observe() { observers.add(this); }
            disconnect() { observers.delete(this); }
        },
        setTimeout(fn, delay) { timers.set(++sequence, { at: clock + delay, fn }); return sequence; },
        clearTimeout(id) { timers.delete(id); },
    });
    const step = file => { runInContext(library, context); runInContext(file, context); };
    return {
        body, el, Text, observers, timers, notes, storage, document,
        prepare: () => step(prepareSource), translated: () => step(onSource), original: () => step(offSource),
        resume: () => step(resumeSource),
        // The page finishes parsing.
        parsed() { document.readyState = "interactive"; for (const fn of listeners.splice(0)) fn(); },
        // Let time pass, running whatever falls due, oldest first.
        wait(ms) {
            const until = clock + ms;
            for (;;) {
                const due = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
                if (!due) break;
                clock = due[1].at; timers.delete(due[0]); due[1].fn();
            }
            clock = until;
        },
        // What Safari does to a paragraph it translates: new text nodes.
        safari(block, change = text => `[${text.trim()}]`) {
            const visit = node => {
                for (const child of [...node.childNodes]) {
                    if (child.nodeType === 3) child.replaceWith(new Text(change(child.data)));
                    else if (!["code", "kbd", "samp", "var"].includes(child.localName) && !(mark in child.attributes)) visit(child);
                }
            };
            visit(block);
        },
        stands: block => block.querySelectorAll(`[${mark}]`),
        shape: block => block.childNodes.map(n => n.nodeType === 3 ? n.data
            : `<${n.localName}${n.attributes.translate === "no" ? " no" : ""}>${n.textContent}</>`).join("|"),
    };
}

// One paragraph Safari translates and one it leaves alone, up to the retry.
function retried(build) {
    const p = page(), { el } = p;
    const fine = el("p", "Plain prose."); const stuck = build(el);
    p.body.append(fine, stuck);
    const nodes = [...stuck.childNodes];
    p.prepare(); p.translated(); p.safari(fine); p.wait(1500);
    return { p, fine, stuck, nodes };
}

test("a paragraph Safari translated is left alone, and nothing runs without a click", () => {
    const p = page(), { el } = p;
    const done = el("p", "Call ", el("code", "_init()"), " first."); p.body.append(done);
    const nodes = [...done.childNodes];
    p.translated(); p.safari(done); p.wait(20000);
    assert.equal(p.observers.size, 0);
    const again = el("p", "Call ", el("code", "run()"), " next."); p.body.append(again);
    p.prepare(); p.translated(); p.safari(again); p.wait(20000);
    assert.equal(again.childNodes[1].localName, "code"); assert.equal(p.stands(again).length, 0);
    assert.equal(done.childNodes[1], nodes[1]);
    assert.equal(p.observers.size, 0); assert.equal(p.timers.size, 0);
});

test("an untranslated paragraph is rebuilt with plain spans once Safari falls quiet", () => {
    const { p, stuck, nodes } = retried(el => el("p", el("code", "_init()"), " runs when you press ",
        el("kbd", "F5"), "."));
    assert.equal(p.shape(stuck), "<span>_init()</>| runs when you press |<span>F5</>|.");
    assert.deepEqual(p.stands(stuck).map(s => s.getAttribute(mark)), ["0", "1"]);
    // The original nodes are set aside whole.
    assert.equal(nodes[0].textContent, "_init()"); assert.equal(nodes[0].parentNode, null);
});

test("the stand-in looks like the code it replaces", () => {
    const { p, stuck } = retried(el => {
        const code = el("code", "dt"); code.computed = { "font-family": "Menlo", "background-color": "rgb(1, 2, 3)" };
        return el("p", code, " is short for delta-time.");
    });
    assert.equal(p.stands(stuck)[0].styles["font-family"], "Menlo");
    assert.equal(p.stands(stuck)[0].styles["background-color"], "rgb(1, 2, 3)");
});

test("after the retry each piece is code again, with attached spacing and particles moved outside", () => {
    const { p, stuck, nodes } = retried(el => el("p", el("code", { class: "hl" }, "_init()"), " runs when you press ",
        el("kbd", "Ctrl+R"), "."));
    const [first, second] = p.stands(stuck);
    p.safari(stuck); first.textContent = "_init() "; second.textContent = "Ctrl+R을 ";
    p.wait(1500);
    assert.equal(p.shape(stuck), "<code>_init()</>| |[runs when you press]|<kbd>Ctrl+R</>|<span no>을 </>|[.]");
    assert.equal(p.stands(stuck).length, 0);
    assert.equal(stuck.childNodes[0].attributes.class, "hl");
    assert.notEqual(stuck.childNodes[0], nodes[0]);
    assert.equal(p.observers.size, 0); assert.equal(p.timers.size, 0);
});

test("a piece the engine translated as a word gets its code back in place", () => {
    const { p, stuck } = retried(el => el("p", "Set your game’s ", el("code", "name"), " and ",
        el("code", "game_id"), "."));
    const [first, second] = p.stands(stuck);
    p.safari(stuck, () => "…"); first.textContent = "이름과 "; second.textContent = " game_id";
    p.wait(1500);
    assert.equal(p.shape(stuck), "…|<code>name</>| |…| |<code>game_id</>|…");
});

// A paragraph whose first retry came back damaged, now waiting with tokens.
function tokenised(damage = "dropped") {
    const made = retried(el => el("p", "Loop with ", el("code", { class: "hl" }, "for"), " until ",
        el("code", "1"), "."));
    const { p, stuck } = made; const [first, second] = p.stands(stuck);
    p.safari(stuck);
    if (damage === "dropped") second.replaceWith(new p.Text("1"));
    else first.after(first.cloneNode(true));
    p.wait(1500);
    return made;
}

test("a dropped or split piece gets one more turn, with numbered tokens in place of the code", () => {
    for (const damage of ["dropped", "split"]) {
        const { p, stuck, nodes } = tokenised(damage);
        assert.equal(stuck.textContent, "Loop with \u27e61\u27e7 until \u27e62\u27e7.", damage);
        assert.equal(p.stands(stuck).length, 0); assert.equal(stuck.querySelectorAll("code").length, 0);
        // The originals are still set aside whole, and Safari is being waited for.
        assert.equal(nodes[1].textContent, "for"); assert.equal(nodes[1].parentNode, null);
        assert.equal(p.observers.size, 1);
    }
});

test("tokens become code again wherever the engine put them, even reordered or cut in two", () => {
    const { p, stuck, nodes } = tokenised();
    // Safari writes its own text nodes; one token straddles two of them.
    stuck.replaceChildren(new p.Text("\u27e62\u27e7\uae4c\uc9c0 \u27e6"), p.el("em", "1\u27e7\ub85c"), new p.Text(" \ubc18\ubcf5."));
    p.wait(1500);
    assert.equal(p.shape(stuck), "<code>1</>|<span no>\uae4c\uc9c0 </>|<code>for</>|<em>\ub85c</>| \ubc18\ubcf5.");
    assert.equal(stuck.childNodes[2].attributes.class, "hl"); assert.notEqual(stuck.childNodes[2], nodes[1]);
    assert.equal(stuck.textContent.includes("\u27e6"), false);
    assert.equal(p.observers.size, 0); assert.equal(p.timers.size, 0);
});

test("a lost, repeated or unknown token puts the original paragraph back untouched", () => {
    for (const [damage, text] of [["lost", "\u27e61\u27e7\ub85c \ubc18\ubcf5."], ["repeated", "\u27e61\u27e7 \u27e62\u27e7 \u27e61\u27e7"],
        ["unknown", "\u27e61\u27e7 \u27e62\u27e7 \u27e63\u27e7"], ["ignored", null]]) {
        const { p, stuck, nodes } = tokenised();
        if (text) { stuck.replaceChildren(new p.Text(text)); p.wait(1500); } else p.wait(6000);
        assert.deepEqual(stuck.childNodes, nodes, damage);
        assert.equal(stuck.textContent, "Loop with for until 1.");
        assert.equal(p.observers.size, 0); assert.equal(p.timers.size, 0);
    }
});

test("a rebuilt paragraph Safari never takes goes back to its original nodes", () => {
    const { p, stuck, nodes } = retried(el => el("p", el("code", "usagi.conf"), " is a file."));
    p.wait(5999); assert.equal(p.stands(stuck).length, 1);
    p.wait(1); assert.deepEqual(stuck.childNodes, nodes);
    assert.equal(p.observers.size, 0); assert.equal(p.timers.size, 0);
});

test("a paragraph still unchanged while others arrive is given one more turn", () => {
    const p = page(), { el } = p;
    const fine = el("p", "Plain prose."), slow = el("p", el("code", "a"), " is slow.");
    const quick = el("p", el("code", "b"), " is quick.");
    p.body.append(fine, slow, quick); const nodes = [...slow.childNodes];
    p.prepare(); p.translated(); p.safari(fine); p.wait(1500);
    p.safari(quick); p.wait(1500);
    assert.equal(p.shape(quick), "<code>b</>|[is quick.]"); assert.equal(p.stands(slow).length, 1);
    p.safari(slow); p.wait(1500);
    assert.equal(p.shape(slow), "<code>a</>|[is slow.]"); assert.notEqual(slow.childNodes[0], nodes[0]);
});

test("text that arrived between the click and the confirmation counts as translation", () => {
    const p = page(), { el } = p;
    const fine = el("p", "Plain prose."), stuck = el("p", el("code", "x"), " moves right.");
    p.body.append(fine, stuck);
    p.prepare(); p.safari(fine); p.wait(2500);
    assert.equal(p.observers.size, 0, "watching stops at the first sign of text");
    p.translated(); p.wait(1499); assert.equal(p.stands(stuck).length, 0);
    p.wait(1); assert.equal(p.stands(stuck).length, 1);
});

test("a click that is never confirmed stops watching the page", () => {
    const p = page(), { el } = p;
    const block = el("p", el("code", "x"), " moves right."); p.body.append(block);
    p.prepare(); assert.equal(p.observers.size, 1);
    p.prepare(); assert.equal(p.observers.size, 1); assert.equal(p.timers.size, 1);
    p.wait(20000); assert.equal(p.observers.size, 0); assert.equal(p.timers.size, 0);
    p.prepare(); p.original(); assert.equal(p.observers.size, 0); assert.equal(p.timers.size, 0);
});

test("nothing is rebuilt when translation never starts", () => {
    const p = page(), { el } = p;
    const block = el("p", el("code", "x"), " moves right."); p.body.append(block);
    const nodes = [...block.childNodes];
    p.prepare(); p.translated(); p.wait(10000);
    // Not even a rebuild that is later undone.
    assert.deepEqual(block.childNodes, nodes); assert.equal(p.stands(block).length, 0);
    assert.equal(p.observers.size, 0); assert.equal(p.timers.size, 0);
});

test("showing the original page returns the original nodes, and the next translation starts over", () => {
    const { p, fine, stuck, nodes } = retried(el => el("p", el("code", "dt"), " is short."));
    p.safari(stuck); p.wait(1500); assert.equal(p.shape(stuck), "<code>dt</>|[is short.]");
    p.prepare(); p.original();
    assert.deepEqual(stuck.childNodes, nodes); assert.equal(stuck.textContent, "dt is short.");
    fine.replaceChildren("Plain prose.");
    p.prepare(); p.translated(); p.safari(fine); p.wait(1500);
    assert.equal(p.stands(stuck).length, 1);
    // Leaving for the original page mid-retry also cleans up.
    p.original(); assert.deepEqual(stuck.childNodes, nodes);
    p.wait(60000); assert.equal(p.observers.size, 0); assert.equal(p.timers.size, 0);
});

test("paragraphs that cannot be rebuilt safely are never touched", () => {
    const p = page(), { el } = p;
    const hidden = el("code", "ghost"); hidden.rects = 0;
    const cases = [
        el("pre", el("code", "function _init() end")),
        el("p", "See ", el("code", "a"), " in ", el("img"), "."),
        el("li", "Run ", el("code", "b"), el("p", "then more")),
        el("p", { translate: "no" }, "Keep ", el("code", "c"), "."),
        el("p", "Highlighted ", el("code", el("span", "d")), "."),
        el("p", "Unseen ", hidden, "."),
        el("p", { contenteditable: "" }, "Editing ", el("code", "e"), "."),
    ];
    const fine = el("p", "Plain prose."); p.body.append(fine, ...cases);
    const before = cases.map(block => [...block.childNodes]);
    p.prepare(); p.translated(); p.safari(fine); p.wait(60000);
    cases.forEach((block, index) => assert.deepEqual(block.childNodes, before[index], p.shape(block)));
});

test("a paragraph is the nearest ancestor that starts its own line", () => {
    const { p, stuck } = retried(el => el("li", "Open ", el("a", el("code", "main.lua")), " now."));
    assert.equal(stuck.localName, "li");
    assert.equal(p.shape(stuck), "Open |<a>main.lua</>| now.");
    assert.equal(p.stands(stuck)[0].parentNode.localName, "a");
});

test("the toolbar button is told once, when the page has stopped changing", () => {
    const settled = ['{"type":"inline-code","state":"translated"}'];
    // Nothing to retry: at once, without waiting for Safari.
    const plain = page(); plain.body.append(plain.el("p", "Plain prose."));
    plain.prepare(); plain.translated();
    assert.deepEqual(plain.notes, settled);
    // It only goes on watching what the translation is written in.
    plain.wait(10000); assert.equal(plain.timers.size, 0); assert.equal(plain.observers.size, 0);
    assert.deepEqual(plain.notes, settled);
    // Never remembered, as when the click could not reach the page in time.
    const late = page(); late.body.append(late.el("p", "Use ", late.el("code", "x"), "."));
    late.translated(); assert.deepEqual(late.notes, settled);
    // A retried paragraph: only after its last turn.
    const { p, stuck } = tokenised();
    assert.deepEqual(p.notes, []);
    stuck.replaceChildren(new p.Text("\u27e62\u27e7 \u27e61\u27e7")); p.wait(1500);
    assert.deepEqual(p.notes, settled);
    // Going back to the original page is not settling.
    p.original(); p.wait(20000); assert.deepEqual(p.notes, settled);
});

// The next page of a site whose previous page was translated. Safari has
// usually translated it before the script gets there: ordinary paragraphs are
// in the translation's writing, and one that mentions code was left alone.
const korean = n => `평범한 문장 ${n}번은 이렇게 한국어로 번역되어 있습니다.`;
function nextPage({ translated = true, on = true, plain = 4 } = {}) {
    const p = page({ storage: new Map(on ? [[remembered, on === true ? "Hangul" : on]] : []) }), { el } = p;
    const prose = Array.from({ length: plain }, (_, n) =>
        el("p", translated ? korean(n) : `Ordinary sentence number ${n}, long enough to count.`));
    const stuck = el("p", "Call ", el("code", "run()"), " to start the game loop.");
    const done = el("p", "게임 루프를 시작하려면 ", el("code", "run()"), "을 호출하세요.");
    p.body.append(...prose, stuck, done);
    return { p, prose, stuck, done, nodes: [...stuck.childNodes], doneNodes: [...done.childNodes] };
}

test("translation is remembered for the tab's next page, and forgotten with the original page", () => {
    const p = page(); p.body.append(p.el("p", "Use ", p.el("code", "x"), "."));
    p.prepare(); assert.equal(p.storage.size, 0);
    p.translated(); assert.equal(p.storage.get(remembered), "1");
    p.original(); assert.equal(p.storage.size, 0);
    // Safari reloads the page to show the original, often before that is
    // confirmed; the click alone has to be enough to forget.
    p.prepare(); p.translated(); assert.equal(p.storage.get(remembered), "1");
    p.prepare(); assert.equal(p.storage.size, 0);
    // Resuming on the next page is not a click.
    const next = nextPage(); next.p.resume(); assert.equal(next.p.storage.get(remembered), "Hangul");
});

test("the page the user clicked on tells what the translation is written in", () => {
    const sentences = el => Array.from({ length: 3 }, (_, n) => el("p", `Ordinary sentence number ${n}, long enough to count.`));
    // With paragraphs to retry, and without any.
    for (const code of [true, false]) {
        const p = page(), prose = sentences(p.el);
        p.body.append(...prose, ...(code ? [p.el("p", "Call ", p.el("code", "run()"), " to start the game loop.")] : []));
        p.prepare(); p.translated(); assert.equal(p.storage.get(remembered), "1");
        for (const [n, block] of prose.entries()) p.safari(block, () => korean(n));
        p.wait(1500); assert.equal(p.storage.get(remembered), "Hangul", String(code));
    }
    // Translated into the same writing: only that translation is on.
    const p = page(), prose = sentences(p.el); p.body.append(...prose);
    p.prepare(); p.translated();
    for (const [n, block] of prose.entries()) p.safari(block, () => `La frase ordinaria ${n} ya fue traducida.`);
    p.wait(1500); assert.equal(p.storage.get(remembered), "1"); assert.equal(p.timers.size, 0);
    // ...which is not enough to go by on the next page.
    const next = nextPage({ on: "1" }); next.p.resume();
    assert.equal(next.p.observers.size, 0); assert.equal(next.p.timers.size, 0);
});

test("on a next page Safari has already translated, only the paragraphs it left alone are retried", () => {
    const { p, stuck, done, doneNodes } = nextPage();
    // Text the page keeps out of translation says nothing about the translation.
    p.body.append(...[1, 2, 3].map(() => p.el("p", { class: "notranslate" },
        "A long passage that the page itself has marked as never to be translated at all.")));
    p.resume();
    assert.equal(p.stands(stuck).length, 0); p.wait(2499); assert.equal(p.stands(stuck).length, 0);
    p.wait(1);
    assert.equal(p.stands(stuck).length, 1); assert.deepEqual(done.childNodes, doneNodes);
    p.safari(stuck); p.wait(1500);
    assert.equal(p.shape(stuck), "[Call]|<code>run()</>|[to start the game loop.]");
    assert.deepEqual(done.childNodes, doneNodes);
    assert.equal(p.observers.size, 0); assert.equal(p.timers.size, 0);
    // Going back to the original page still undoes it.
    p.original(); assert.equal(stuck.textContent, "Call run() to start the game loop.");
});

test("a next page Safari is still writing is looked at once the text has stopped arriving", () => {
    const { p, prose, stuck } = nextPage({ translated: false }); p.resume();
    p.wait(1000); for (const [n, block] of prose.entries()) p.safari(block, () => korean(n));
    p.wait(1499); assert.equal(p.stands(stuck).length, 0);
    p.wait(1); assert.equal(p.stands(stuck).length, 1);
    // Safari starting late, after a first look found nothing, gets another look.
    const late = nextPage({ translated: false }); late.p.resume(); late.p.wait(2500);
    assert.equal(late.p.stands(late.stuck).length, 0); assert.equal(late.p.observers.size, 1);
    late.p.wait(5000); for (const [n, block] of late.prose.entries()) late.p.safari(block, () => korean(n));
    late.p.wait(1500); assert.equal(late.p.stands(late.stuck).length, 1);
});

test("a next page is left alone unless translation was on and its text shows a translation", () => {
    // Translation was not on when the tab left the previous page.
    const off = nextPage({ on: false }); off.p.resume(); off.p.wait(2500);
    assert.deepEqual(off.stuck.childNodes, off.nodes); assert.equal(off.p.timers.size, 0);
    // Nothing is translated and nothing arrives: one more look, then no more.
    const still = nextPage({ translated: false }); still.p.resume(); still.p.wait(12500);
    assert.deepEqual(still.stuck.childNodes, still.nodes);
    assert.equal(still.p.observers.size, 0); assert.equal(still.p.timers.size, 0);
    // Nothing on the page is translated, even though the page changes its own text.
    const { p, prose, stuck, nodes } = nextPage({ translated: false }); p.resume();
    for (let turn = 0; turn < 5; turn += 1) { p.safari(prose[0], text => `${text}!`); p.wait(1500); }
    p.wait(20000);
    assert.deepEqual(stuck.childNodes, nodes); assert.equal(p.observers.size, 0); assert.equal(p.timers.size, 0);
    // ...and a click on that page afterwards works as on any other.
    p.prepare(); p.translated(); for (const block of prose) p.safari(block);
    p.wait(1500); assert.equal(p.stands(stuck).length, 1);
    // Too little ordinary text to tell what the page was translated into.
    const bare = nextPage({ plain: 0 }); bare.p.resume(); bare.p.wait(2500);
    assert.deepEqual(bare.stuck.childNodes, bare.nodes);
});

test("a translated sentence full of names is not taken for one Safari left alone", () => {
    const { p } = nextPage(), { el, body } = p;
    // Mostly Latin letters, but with the translation's own particles.
    const names = el("p", "PowerShell, Terminal, Visual Studio Code에서 ", el("code", "usagi"), "를 실행");
    // Too few words of its own to judge by.
    const terse = el("p", "Lua: ", el("code", "x"), " = ", el("code", "y"), " + 1");
    // The code it mentions is not its wording, however much there is.
    const long = "a_very_long_function_name_that_goes_on_and_on_and_on_and_on()";
    const coded = el("p", el("code", long), ", ", el("code", long), ", ", el("code", long), "를 호출하면 게임이 시작됩니다");
    // Marked by the page as not to be translated.
    const kept = el("p", { translate: "no" }, "Call ", el("code", "run()"), " to start the game loop.");
    body.append(names, terse, coded, kept);
    const before = [names, terse, coded, kept].map(block => [...block.childNodes]);
    p.resume(); p.wait(2500);
    assert.deepEqual([names, terse, coded, kept].map(block => block.childNodes), before);
    // A translation into the same writing as the original cannot be told apart.
    const spanish = nextPage({ translated: false }); spanish.p.resume();
    for (const [n, block] of spanish.prose.entries()) spanish.p.safari(block, () => `La frase ordinaria ${n} ya fue traducida.`);
    spanish.p.wait(1500); assert.deepEqual(spanish.stuck.childNodes, spanish.nodes);
});

test("a click on a next page still being looked at takes over", () => {
    const { p, prose, stuck, done } = nextPage({ translated: false }); p.resume(); p.wait(1000);
    p.prepare(); assert.equal(p.observers.size, 1);
    p.wait(20000); assert.equal(p.stands(stuck).length, 0);
    p.translated(); for (const block of prose) p.safari(block);
    p.wait(1500); assert.equal(p.stands(stuck).length, 1); assert.equal(p.stands(done).length, 1);
});

const says = (...states) => states.map(state => JSON.stringify({ type: "inline-code", state }));

test("a next page shows an hourglass while it is looked at, then that it is translated", () => {
    const { p, stuck } = nextPage(); p.resume();
    assert.deepEqual(p.notes, says("pending"));
    p.wait(2500); assert.equal(p.stands(stuck).length, 1); assert.deepEqual(p.notes, says("pending"));
    p.safari(stuck); p.wait(1500);
    assert.deepEqual(p.notes, says("pending", "translated"));
    // The same page again, as after a jump within it: said again, without another look.
    p.resume(); assert.deepEqual(p.notes, says("pending", "translated", "translated")); assert.equal(p.timers.size, 0);
    // A click starts over.
    p.prepare(); p.resume(); assert.equal(p.notes.length, 3);
    // Nothing to retry: translated all the same, and a click still works as on any page.
    const whole = nextPage(); whole.stuck.remove(); whole.p.resume(); whole.p.wait(2500);
    assert.deepEqual(whole.p.notes, says("pending", "translated"));
    assert.equal(whole.p.timers.size, 0); assert.equal(whole.p.observers.size, 0);
    whole.p.prepare(); assert.equal(whole.p.observers.size, 1);
});

test("a next page that is not translated goes back to the plain icon, and is not looked at again", () => {
    const { p } = nextPage({ translated: false }); p.resume();
    p.wait(2500); assert.deepEqual(p.notes, says("pending", "neutral"));
    // Plainly in another writing after the last look: translation is off in this tab.
    assert.equal(p.storage.get(remembered), "Hangul");
    p.wait(10000); assert.deepEqual(p.notes, says("pending", "neutral")); assert.equal(p.storage.size, 0);
    // Too little text to tell is no reason to forget.
    const bare = nextPage({ plain: 0 }); bare.p.resume(); bare.p.wait(12500);
    assert.deepEqual(bare.p.notes, says("pending", "neutral")); assert.equal(bare.p.storage.get(remembered), "Hangul");
    // Text keeps arriving but never turns into the translation: the hourglass ends.
    const busy = nextPage({ translated: false }); busy.p.resume();
    for (let turn = 0; turn < 5; turn += 1) { busy.p.safari(busy.prose[0], text => `${text}!`); busy.p.wait(1500); }
    assert.deepEqual(busy.p.notes, says("pending", "neutral")); assert.equal(busy.p.timers.size, 0);
});

test("a page written in the translation's own language is not called translated on its looks alone", () => {
    const native = () => { const made = nextPage(); made.p.document.documentElement.setAttribute("lang", "ko-KR"); return made; };
    // Nothing to retry, nothing to prove it.
    const plain = native(); plain.stuck.remove(); plain.p.resume(); plain.p.wait(2500);
    assert.deepEqual(plain.p.notes, says("pending", "neutral")); assert.equal(plain.p.storage.get(remembered), "Hangul");
    // Safari never takes the rebuilt paragraph: put back, and not translated.
    const { p, stuck, nodes } = native(); p.resume(); p.wait(2500);
    assert.equal(p.stands(stuck).length, 1);
    p.wait(6000); assert.deepEqual(stuck.childNodes, nodes);
    assert.deepEqual(p.notes, says("pending", "neutral")); assert.equal(p.timers.size, 0);
    p.prepare(); assert.equal(p.observers.size, 1);
    // Safari takes it: that is proof, whatever the page says about itself.
    const proven = native(); proven.p.resume(); proven.p.wait(2500);
    proven.p.safari(proven.stuck); proven.p.wait(1500);
    assert.deepEqual(proven.p.notes, says("pending", "translated"));
    // A page in another language of the same family says nothing against it.
    const english = nextPage(); english.p.document.documentElement.setAttribute("lang", "en");
    english.stuck.remove(); english.p.resume(); english.p.wait(2500);
    assert.deepEqual(english.p.notes, says("pending", "translated"));
});
