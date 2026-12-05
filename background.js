let lastCapturedHtml = "";

function debuggerAttach(target, version) {
    return new Promise((resolve, reject) => {
        chrome.debugger.attach(target, version, () => {
            if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
            } else {
                resolve();
            }
        });
    });
}

function debuggerDetach(target) {
    return new Promise(resolve => {
        chrome.debugger.detach(target, () => {
            void chrome.runtime.lastError;
            resolve();
        });
    });
}

function debuggerSend(target, method, params) {
    return new Promise((resolve, reject) => {
        chrome.debugger.sendCommand(target, method, params || {}, result => {
            if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
            } else {
                resolve(result);
            }
        });
    });
}

async function generateTabPdfBase64(tabId) {
    const target = { tabId };
    let attachedByUs = false;

    try {
        try {
            await debuggerAttach(target, "1.3");
            attachedByUs = true;
        } catch (attachErr) {
            if (!/already attached/i.test(attachErr.message || "")) {
                throw attachErr;
            }
        }

        await debuggerSend(target, "Page.enable");
        const result = await debuggerSend(target, "Page.printToPDF", {
            landscape: false,
            displayHeaderFooter: false,
            printBackground: true,
            preferCSSPageSize: true
        });

        if (!result || !result.data) {
            throw new Error("PDF generator returned empty output.");
        }

        return result.data;
    } finally {
        if (attachedByUs) {
            await debuggerDetach(target);
        }
    }
}

chrome.runtime.onInstalled.addListener(() => {
    chrome.storage.local.set({
        responseClonerInstalled: true
    });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message) return;

    if (message.action === "SET_LAST_HTML") {
        lastCapturedHtml = typeof message.html === "string" ? message.html : "";
        sendResponse({ ok: true });
        return;
    }

    if (message.action === "GET_LAST_HTML") {
        sendResponse({ ok: true, html: lastCapturedHtml });
        return;
    }

    if (message.action === "SAVE_TAB_AS_PDF") {
        const tabId =
            typeof message.tabId === "number"
                ? message.tabId
                : sender && sender.tab && sender.tab.id;

        if (typeof tabId !== "number") {
            sendResponse({ ok: false, error: "No active viewer tab ID found." });
            return;
        }

        generateTabPdfBase64(tabId)
            .then(pdfBase64 => sendResponse({ ok: true, pdfBase64 }))
            .catch(err => sendResponse({ ok: false, error: err.message }));
        return true;
    }

    if (!message.url) return;

    if (message.action === "FETCH_TEXT") {
        fetch(message.url)
            .then(res => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.text();
            })
            .then(text => sendResponse({ ok: true, text }))
            .catch(err => sendResponse({ ok: false, error: err.message }));
        return true;
    }

    if (message.action === "FETCH_DATA_URL") {
        fetch(message.url)
            .then(res => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.blob();
            })
            .then(blob => {
                const reader = new FileReader();
                reader.onload = () => sendResponse({ ok: true, dataUrl: reader.result });
                reader.onerror = () => sendResponse({ ok: false, error: "Read failed" });
                reader.readAsDataURL(blob);
            })
            .catch(err => sendResponse({ ok: false, error: err.message }));
        return true;
    }
});
