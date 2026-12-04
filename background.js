chrome.runtime.onInstalled.addListener(() => {
    chrome.storage.local.set({
        responseClonerInstalled: true
    });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !message.url) return;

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
