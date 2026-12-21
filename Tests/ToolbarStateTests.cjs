const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");
const source = readFileSync(join(__dirname,
    "../SafariTranslateToolbar/SafariTranslateToolbar Extension/Resources/background.js"), "utf8");
const flush = () => new Promise(setImmediate);

function harness({ response = { ok: true }, scripting = "ok" } = {}) {
    const event = () => ({ listeners: [], addListener(fn) { this.listeners.push(fn); },
        fire(...args) { return Promise.all(this.listeners.map(fn => fn(...args))); } });
    const calls = [], sent = [], ports = [], timers = new Set(), injected = [], order = [];
    const action = { onClicked: event() };
    for (const method of ["setIcon", "setBadgeBackgroundColor", "setBadgeText", "setTitle"]) {
        action[method] = async details => {
            calls.push({ method, ...details });
        };
    }
    const browser = {
        action, i18n: { getMessage: () => "" },
        runtime: {
            onStartup: event(), onInstalled: event(), onMessage: event(),
            connectNative() {
                const port = { onMessage: event(), onDisconnect: event(),
                    disconnect() { this.onDisconnect.fire(); } };
                ports.push(port); return port;
            },
            async sendNativeMessage(app, payload) {
                sent.push({ app, ...payload }); order.push("native"); return response;
            },
        },
        tabs: { onUpdated: event(), onActivated: event(), onRemoved: event(),
            query: async () => [{ id: 1 }, { id: 2 }] },
        windows: { onFocusChanged: event() },
    };
    if (scripting !== "absent") {
        browser.scripting = { executeScript(details) {
            injected.push(details); order.push(details.files[0]);
            if (scripting === "throws") throw Error("no access");
            if (scripting === "hangs") return new Promise(() => {});
            return scripting === "rejects" ? Promise.reject(Error("no access")) : Promise.resolve([]);
        } };
    }
    let sequence = 0;
    runInNewContext(source, { browser, crypto: { randomUUID: () => `request-${++sequence}` },
        setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); } });
    return {
        browser, sent, ports, timers, calls, injected, order,
        // Injections for one feature, as [tabId, file] pairs in JSON: the
        // objects come from the script's own VM realm.
        files(feature) {
            return JSON.stringify(injected.filter(i => i.files[0].startsWith(feature))
                .map(i => [i.target.tabId, ...i.files]));
        },
        async click(tabId = 1) { await action.onClicked.fire({ id: tabId, windowId: 10 }); await flush(); },
        async reply(state, requestID = sent.at(-1).requestID) {
            await ports.at(-1).onMessage.fire({ userInfo: { state, requestID } }); await flush();
        },
        // The page's note that it has stopped changing after a translation.
        async settled(tabId = 1, note = { type: "inline-code", state: "translated" }) {
            await browser.runtime.onMessage.fire(note, { tab: { id: tabId } }); await flush();
        },
        badge(tabId = 1) { return calls.filter(c => c.method === "setBadgeText" && c.tabId === tabId).at(-1)?.text; },
        icon(tabId = 1) { return calls.filter(c => c.method === "setIcon" && c.tabId === tabId).at(-1)?.path; },
        title(tabId = 1) { return calls.filter(c => c.method === "setTitle" && c.tabId === tabId).at(-1)?.title; },
    };
}

test("acknowledgment shows an hourglass; confirmed translation and original use distinct icons", async () => {
    const h = harness(); await h.click();
    assert.equal(h.icon(), "images/toolbar-icon-pending.svg");
    await h.reply("translated"); await h.settled(); assert.equal(h.icon(), "images/toolbar-icon-on.svg");
    assert.equal(h.title(), "Show Original Page");
    await h.click(); await h.reply("original"); assert.equal(h.icon(), "images/toolbar-icon.svg");
    assert.equal(h.timers.size, 0);
});
test("the hourglass stays after a confirmed translation until the page has settled", async () => {
    const h = harness(); await h.click(); await h.reply("translated");
    assert.equal(h.icon(), "images/toolbar-icon-pending.svg");
    // Notes about something else, or from another tab, are not this page settling.
    await h.settled(1, { type: "other", state: "translated" }); await h.settled(1, { type: "inline-code", state: "neutral" });
    await h.settled(2); await h.settled(null);
    assert.equal(h.icon(), "images/toolbar-icon-pending.svg");
    await h.settled(); assert.equal(h.icon(), "images/toolbar-icon-on.svg"); assert.equal(h.timers.size, 0);
    // A page that never says so gets its check mark when the time is up.
    const silent = harness(); await silent.click(); await silent.reply("translated");
    assert.equal(silent.timers.size, 1); [...silent.timers][0](); await flush();
    assert.equal(silent.icon(), "images/toolbar-icon-on.svg");
});
test("a further page of a translated site says what its icon shows", async () => {
    const h = harness(), says = state => h.settled(3, { type: "inline-code", state });
    await h.browser.tabs.onUpdated.fire(3, { status: "loading" }); await h.browser.tabs.onUpdated.fire(3, { status: "complete" });
    await says("pending"); assert.equal(h.icon(3), "images/toolbar-icon-pending.svg");
    await says("translated"); assert.equal(h.icon(3), "images/toolbar-icon-on.svg");
    assert.equal(h.title(3), "Show Original Page");
    // Only those three, and only for the tab that said so.
    await says("anything"); await says(undefined); assert.equal(h.icon(3), "images/toolbar-icon-on.svg");
    assert.equal(h.icon(1), undefined); assert.equal(h.sent.length, 0);
    await says("neutral"); assert.equal(h.icon(3), "images/toolbar-icon.svg");
    // A page that is going away is not listened to, until the next one has loaded.
    await h.browser.tabs.onUpdated.fire(3, { status: "loading" }); await says("translated");
    assert.equal(h.icon(3), "images/toolbar-icon.svg");
    await h.browser.tabs.onUpdated.fire(3, { status: "complete" }); await says("translated");
    assert.equal(h.icon(3), "images/toolbar-icon-on.svg");
    // Nor is one in the middle of a click, or one a click has just turned off.
    await h.click(3); await says("neutral"); assert.equal(h.icon(3), "images/toolbar-icon-pending.svg");
    await h.reply("original"); await says("translated"); assert.equal(h.icon(3), "images/toolbar-icon.svg");
    await h.click(3); await h.reply("unknown"); await says("translated"); assert.equal(h.icon(3), "images/toolbar-icon.svg");
});
test("a page that settles late cannot bring the check mark back", async () => {
    for (const leave of ["click", "navigation", "close"]) {
        const h = harness(); await h.click(); await h.reply("translated");
        if (leave === "click") await h.click();
        else if (leave === "navigation") await h.browser.tabs.onUpdated.fire(1, { status: "loading" });
        else await h.browser.tabs.onRemoved.fire(1);
        const waiting = h.timers.size; await h.settled();
        assert.notEqual(h.icon(), "images/toolbar-icon-on.svg", leave);
        // Only a click leaves a timer, for its own result.
        assert.equal(waiting, leave === "click" ? 1 : 0, leave);
        if (leave !== "click") continue;
        // The click during settling went through, and its own result still counts.
        assert.equal(h.sent.length, 2);
        await h.reply("original"); await h.settled(); assert.equal(h.icon(), "images/toolbar-icon.svg");
    }
});
test("rapid repeated clicks dispatch one native command", async () => {
    const h = harness(); await h.click(); await h.click(); assert.equal(h.sent.length, 1);
});
test("unrelated replies and invalid states cannot change the pending icon", async () => {
    const h = harness(); await h.click(); await h.reply("translated", "other");
    await h.reply("anything"); assert.equal(h.icon(), "images/toolbar-icon-pending.svg");
});
test("navigation resets the icon and discards a late native reply", async () => {
    const h = harness(); await h.click(); const requestID = h.sent[0].requestID;
    await h.browser.tabs.onUpdated.fire(1, { status: "loading" }); await h.reply("translated", requestID);
    assert.equal(h.icon(), "images/toolbar-icon.svg");
});
test("tab and window switches discard a pending result", async () => {
    for (const kind of ["tab", "window"]) {
        const h = harness(); await h.click();
        if (kind === "tab") await h.browser.tabs.onActivated.fire({ tabId: 2, windowId: 10 });
        else await h.browser.windows.onFocusChanged.fire(11);
        await h.reply("translated"); assert.equal(h.icon(), "images/toolbar-icon.svg");
        assert.match(h.title(), /State not confirmed/);
        assert.notEqual(h.icon(2), "images/toolbar-icon-on.svg");
    }
});
test("native rejection, unknown result and timeout never claim success", async () => {
    const rejected = harness({ response: { ok: false } }); await rejected.click();
    assert.equal(rejected.icon(), "images/toolbar-icon.svg");
    assert.match(rejected.title(), /State not confirmed/);
    const h = harness(); await h.click(); await h.reply("unknown"); assert.equal(h.icon(), "images/toolbar-icon.svg");
    await h.click(); for (const timer of [...h.timers]) timer(); await flush();
    assert.equal(h.icon(), "images/toolbar-icon.svg"); assert.match(h.title(), /State not confirmed/);
});
test("disconnected native port clears pending state", async () => {
    const h = harness(); await h.click(); await h.ports[0].onDisconnect.fire(); await flush();
    assert.equal(h.icon(), "images/toolbar-icon.svg"); await h.click(); assert.equal(h.sent.length, 2);
});
test("all states clear legacy badges and never render badge text or colors", async () => {
    const h = harness();
    for (const state of ["translated", "original", "unknown"]) {
        await h.click(); assert.equal(h.badge(), "");
        await h.reply(state); assert.equal(h.badge(), "");
    }
    assert.ok(h.calls.filter(c => c.method === "setBadgeText").every(c => c.text === ""));
    assert.equal(h.calls.filter(c => c.method === "setBadgeBackgroundColor").length, 0);
    assert.equal(h.calls[0].method, "setBadgeText");
});
test("tab metadata is not read or sent to the companion", async () => {
    const h = harness(); const tab = { id: 1, windowId: 10 };
    for (const key of ["url", "title", "favIconUrl"]) {
        Object.defineProperty(tab, key, { get() { throw Error("private tab metadata accessed"); } });
    }
    await h.browser.action.onClicked.fire(tab);
    assert.deepEqual(Object.keys(h.sent[0]).sort(), ["app", "command", "requestID"]);
});
test("closing a tab and browser startup do not retain a stale active icon", async () => {
    const h = harness(); await h.browser.runtime.onStartup.fire(); await flush(); assert.equal(h.badge(), "");
    await h.click(); await h.browser.tabs.onRemoved.fire(1); await h.reply("translated");
    assert.notEqual(h.icon(), "images/toolbar-icon-on.svg");
});
test("background wake-up does not clear browser-managed per-tab state", async () => {
    const h = harness(); await flush(); assert.equal(h.calls.length, 0);
    await h.browser.runtime.onInstalled.fire(); await flush(); assert.equal(h.badge(), "");
});
test("confirmed results cover or uncover pictures only in the clicked tab", async () => {
    const h = harness(); await h.click(7); assert.equal(h.files("image-covers"), "[]");
    await h.reply("translated");
    assert.equal(h.files("image-covers"), '[[7,"image-covers.js"],[7,"image-covers-on.js"]]');
    h.injected.length = 0; await h.click(7); await h.reply("original");
    assert.equal(h.files("image-covers"), '[[7,"image-covers.js"],[7,"image-covers-off.js"]]');
    h.injected.length = 0; await h.click(7); await h.reply("unknown");
    assert.equal(h.files("image-covers"), "[]");
});
test("paragraphs with code are remembered at the click, before Safari is asked to translate", async () => {
    const h = harness(); await h.click(7);
    assert.equal(h.files("inline-code"), '[[7,"inline-code.js"],[7,"inline-code-prepare.js"]]');
    assert.deepEqual(h.order, ["inline-code.js", "inline-code-prepare.js", "native"]);
});
test("a confirmed result retries or restores those paragraphs; an unconfirmed one does neither", async () => {
    const h = harness(); await h.click(7); h.injected.length = 0; await h.reply("translated");
    assert.equal(h.files("inline-code"), '[[7,"inline-code.js"],[7,"inline-code-on.js"]]');
    await h.click(7); h.injected.length = 0; await h.reply("original");
    assert.equal(h.files("inline-code"), '[[7,"inline-code.js"],[7,"inline-code-off.js"]]');
    await h.click(7); h.injected.length = 0; await h.reply("unknown");
    assert.equal(h.injected.length, 0);
});
test("a page that never answers does not hold the translation back", async () => {
    const h = harness({ scripting: "hangs" });
    const clicking = h.browser.action.onClicked.fire({ id: 1, windowId: 10 }); await flush();
    assert.equal(h.sent.length, 0);
    [...h.timers].at(-1)(); await clicking; await flush();
    assert.equal(h.sent.length, 1); assert.equal(h.icon(), "images/toolbar-icon-pending.svg");
    // Only the result timeout is left waiting.
    assert.equal(h.timers.size, 1);
});
test("a tab that navigates away during the click is not sent a translate command", async () => {
    const h = harness({ scripting: "hangs" });
    const clicking = h.browser.action.onClicked.fire({ id: 1, windowId: 10 }); await flush();
    await h.browser.tabs.onUpdated.fire(1, { status: "loading" });
    [...h.timers].at(-1)(); await clicking; await flush();
    assert.equal(h.sent.length, 0); assert.equal(h.icon(), "images/toolbar-icon.svg");
});
test("every loaded page is offered its covers and its retried paragraphs back, without touching the icon", async () => {
    const h = harness(); await h.browser.tabs.onUpdated.fire(3, { status: "complete" }); await flush();
    assert.equal(h.files("image-covers"), '[[3,"image-covers.js"],[3,"image-covers-resume.js"]]');
    assert.equal(h.files("inline-code"), '[[3,"inline-code.js"],[3,"inline-code-resume.js"]]');
    assert.equal(h.calls.length, 0);
    // Nothing is injected while a page is still loading.
    const early = harness(); await early.browser.tabs.onUpdated.fire(3, { status: "loading" }); await flush();
    assert.equal(early.injected.length, 0);
    // Without access to the tab the first file fails and nothing follows.
    const denied = harness({ scripting: "rejects" });
    await denied.browser.tabs.onUpdated.fire(3, { status: "complete" }); await flush();
    assert.equal(JSON.stringify(denied.injected.map(i => i.files[0])), '["image-covers.js","inline-code.js"]');
});
test("discarded results never inject into a tab", async () => {
    const h = harness(); await h.click(); const requestID = h.sent[0].requestID;
    await h.browser.tabs.onActivated.fire({ tabId: 2, windowId: 10 });
    h.injected.length = 0; await h.reply("translated", requestID); assert.equal(h.injected.length, 0);
});
test("failed or unavailable injection leaves the confirmed state intact", async () => {
    for (const scripting of ["rejects", "throws", "absent"]) {
        const h = harness({ scripting }); await h.click(); await h.reply("translated");
        assert.equal(h.icon(), "images/toolbar-icon-on.svg");
        await h.browser.tabs.onUpdated.fire(1, { status: "complete" }); await flush();
        assert.equal(h.icon(), "images/toolbar-icon-on.svg");
        await h.click(); assert.equal(h.sent.length, 2);
    }
});
