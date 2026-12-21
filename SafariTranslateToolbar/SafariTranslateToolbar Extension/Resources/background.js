// Only opaque tab IDs and per-click tokens live in memory. No tabs permission,
// URL/title access, extension storage, or background polling is needed. The
// only page access is the page scripts below, where the user clicked.
const nativeApp = "com.team95788x96a7.safari-translate-toolbar";
const states = new Map();
const renders = new Map();
let pending = null;
const message = (key, fallback) => browser.i18n.getMessage(key) || fallback;

function render(tabId, state) {
    const revision = {};
    states.set(tabId, revision);
    // Serialize writes so a slow earlier render cannot overwrite a newer state.
    const update = (renders.get(tabId) || Promise.resolve()).then(async () => {
        const translated = state === "translated";
        const path = translated ? "images/toolbar-icon-on.svg"
            : state === "pending" ? "images/toolbar-icon-pending.svg" : "images/toolbar-icon.svg";
        const title = state === "translated"
            ? message("action_original", "Show Original Page")
            : state === "pending" ? message("action_pending", "Changing translation…")
            : state === "unknown" ? message("action_unknown", "State not confirmed — click to toggle translation")
            : message("action_title", "Toggle Apple Translation / Original Page");
        for (const [method, details] of [
            // Clear badges left by 1.2.0 before drawing the new icon. Safari's
            // tiny text badges can overlap the glyph and look corrupted.
            ["setBadgeText", { text: "" }],
            ["setIcon", { path }],
            ["setTitle", { title }],
        ]) {
            if (states.get(tabId) !== revision) return;
            try { await browser.action[method]?.({ tabId, ...details }); }
            catch { /* The tab may have closed; continue other supported updates. */ }
        }
    });
    renders.set(tabId, update);
    update.finally(() => {
        if (renders.get(tabId) === update) renders.delete(tabId);
    });
    return update;
}

// Page scripts, by what just happened in the tab. activeTab limits them to
// where the user clicked; an unconfirmed result runs none, and a failure here
// (a page Safari protects, or access not granted) must not affect the
// translation state.
//
// Picture covers: Safari covers pictures with translated text, so after a
// confirmed result the pictures are covered or uncovered to show that text
// only under the pointer.
//
// Inline code: Safari leaves a paragraph untranslated when the translation
// engine alters a piece of code in it. The paragraphs are remembered at the
// click, retried once translation is confirmed, and put back with the
// original page. Safari goes on translating the further pages of a site by
// itself, so those are offered the same once they have loaded.
const pageScripts = new Map([
    ["clicked", [["inline-code.js", "inline-code-prepare.js"]]],
    ["translated", [["image-covers.js", "image-covers-on.js"], ["inline-code.js", "inline-code-on.js"]]],
    ["original", [["image-covers.js", "image-covers-off.js"], ["inline-code.js", "inline-code-off.js"]]],
    ["loaded", [["image-covers.js", "image-covers-resume.js"], ["inline-code.js", "inline-code-resume.js"]]],
]);
function updatePage(tabId, event) {
    return Promise.all((pageScripts.get(event) ?? []).map((files) => {
        // One file per call, in order: the first defines a feature and the
        // second applies the change. If the first cannot run, the second is
        // not attempted.
        let done = Promise.resolve();
        for (const file of files) {
            done = done.then(() => browser.scripting.executeScript({ target: { tabId }, files: [file] }));
        }
        // Injection may be unavailable; translation itself still worked.
        return done.then(() => true, () => false);
    }));
}

// The page goes on changing for a few seconds after Safari confirms the
// translation, while paragraphs are retried. The hourglass stays until the
// page says it has settled, so that the check mark means the page is done.
// A page that cannot be reached, or never answers, gets the check mark anyway.
//
// A further page of a translated site, which Safari translates by itself, has
// nothing to confirm it. There the page says what to show: an hourglass while
// it looks, then whether its text ended up translated. A page that is going
// away, or that a click has just changed, is not listened to.
const settling = new Map();
const muted = new Set();
function settle(tabId, hold = settling.get(tabId)) {
    if (!hold || settling.get(tabId) !== hold) return;
    forget(tabId);
    void render(tabId, "translated");
}
function forget(tabId) {
    clearTimeout(settling.get(tabId)?.timer);
    settling.delete(tabId);
}
browser.runtime.onMessage.addListener((note, sender) => {
    const tabId = sender?.tab?.id;
    if (note?.type !== "inline-code" || !Number.isInteger(tabId)) return;
    // A click in progress decides the icon by itself.
    if (pending?.tabId === tabId) return;
    if (settling.has(tabId)) {
        if (note.state === "translated") settle(tabId);
    } else if (!muted.has(tabId) && ["pending", "translated", "neutral"].includes(note.state)) {
        void render(tabId, note.state);
    }
});

function finish(request, state) {
    if (pending !== request) return;
    pending = null;
    clearTimeout(request.timer);
    try { request.port?.disconnect(); } catch { /* Already disconnected. */ }
    const { tabId } = request;
    if (state !== "translated") {
        muted.add(tabId);
        void render(tabId, state);
        void updatePage(tabId, state);
        return;
    }
    const hold = {};
    hold.timer = setTimeout(() => settle(tabId, hold), 15000);
    settling.set(tabId, hold);
    void updatePage(tabId, state).then((ran) => {
        if (!ran.every(Boolean)) settle(tabId, hold);
    });
}

browser.action.onClicked.addListener(async (tab) => {
    // Safari UI automation targets one foreground page; don't queue rapid clicks.
    if (pending || !Number.isInteger(tab?.id)) return;
    const request = { tabId: tab.id, windowId: tab.windowId, requestID: crypto.randomUUID() };
    pending = request;
    // A click while the page is still settling starts over from here.
    forget(tab.id);
    void render(tab.id, "pending");
    request.timer = setTimeout(() => finish(request, "unknown"), 12000);
    // The page has to be remembered before Safari starts rewriting it, but a
    // page that cannot be reached, or is slow to answer, must not hold the
    // translation back.
    let patience;
    await Promise.race([updatePage(tab.id, "clicked"),
        new Promise((resolve) => { patience = setTimeout(resolve, 500); })]);
    clearTimeout(patience);
    if (pending !== request) return;
    try {
        const port = browser.runtime.connectNative(nativeApp);
        request.port = port;
        port.onMessage.addListener((envelope) => {
            const payload = envelope?.userInfo ?? envelope;
            if (payload?.requestID !== request.requestID ||
                !["translated", "original", "unknown"].includes(payload?.state)) return;
            finish(request, payload.state);
        });
        port.onDisconnect.addListener(() => finish(request, "unknown"));
        const response = await browser.runtime.sendNativeMessage(nativeApp, {
            command: "translate", requestID: request.requestID,
        });
        // An open-app acknowledgment is not evidence that translation succeeded.
        if (!response?.ok) finish(request, "unknown");
    } catch {
        finish(request, "unknown");
    }
});

browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
    // Safari keeps translating, and keeps activeTab access, while a tab moves
    // through one site, but the new page has had nothing done to it. Offer
    // that on every page: this fails quietly wherever the button was not
    // clicked, and does nothing unless translation was on when the tab left.
    if (changeInfo.status === "complete") {
        muted.delete(tabId);
        void updatePage(tabId, "loaded");
    }
    if (changeInfo.status !== "loading") return;
    if (pending?.tabId === tabId) finish(pending, "unknown");
    forget(tabId);
    muted.add(tabId);
    void render(tabId, "neutral");
});
browser.tabs.onActivated.addListener(({ tabId, windowId }) => {
    if (pending && pending.windowId === windowId && pending.tabId !== tabId) {
        finish(pending, "unknown");
    }
});
browser.windows.onFocusChanged.addListener((windowId) => {
    if (pending && windowId !== pending.windowId) finish(pending, "unknown");
});
browser.tabs.onRemoved.addListener((tabId) => {
    if (pending?.tabId === tabId) finish(pending, "unknown");
    forget(tabId);
    muted.add(tabId);
    states.delete(tabId);
});

// Safari owns each tab's last confirmed icon across background suspension.
// Reset only on browser startup/update, not every background-script wake-up.
function resetIndicators() {
    return browser.tabs.query({}).then((tabs) => {
        for (const tab of tabs) {
            if (!states.has(tab.id)) void render(tab.id, "neutral");
        }
    }).catch(() => {});
}
browser.runtime.onStartup.addListener(resetIndicators);
browser.runtime.onInstalled.addListener(resetIndicators);
