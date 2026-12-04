(() => {
    const contentEl = document.getElementById("rc-content");
    const statusEl = document.getElementById("status");
    const printBtn = document.getElementById("printBtn");
    const downloadBtn = document.getElementById("downloadBtn");

    let capturedHtml = "";

    function triggerPrint() {
        if (!capturedHtml) return;
        window.focus();
        window.print();
        statusEl.textContent = "Print / Save as PDF dialog opened.";
    }

    printBtn.addEventListener("click", triggerPrint);

    downloadBtn.addEventListener("click", () => {
        if (!capturedHtml) return;
        const blob = new Blob([capturedHtml], {
            type: "text/html;charset=utf-8"
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `chatgpt-answer-${Date.now()}.html`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        statusEl.textContent = "HTML downloaded.";
    });

    const params = new URLSearchParams(location.search);
    const shouldAutoPrint = params.get("autoprint") === "1";

    function loadHtml(html) {
        if (!html) {
            contentEl.textContent = "No captured answer found. Go back to ChatGPT and click Capture latest answer.";
            statusEl.textContent = "Nothing captured yet.";
            return;
        }
        capturedHtml = html;

        const parser = new DOMParser();
        const doc = parser.parseFromString(html, "text/html");

        // Strip any scripts defensively.
        doc.querySelectorAll("script").forEach(s => s.remove());

        // Inject captured <style> rules (excluding body reset overrides that would affect toolbar).
        document.querySelectorAll("style.rc-captured-style").forEach(s => s.remove());
        doc.querySelectorAll("style").forEach(styleNode => {
            const injected = document.createElement("style");
            injected.className = "rc-captured-style";
            injected.textContent = (styleNode.textContent || "").replace(
                /\bbody\s*\{/gi,
                "#rc-content {"
            );
            document.head.appendChild(injected);
        });

        contentEl.textContent = "";
        const fragment = document.createDocumentFragment();
        for (const child of [...doc.body.childNodes]) {
            fragment.appendChild(document.importNode(child, true));
        }
        contentEl.appendChild(fragment);

        statusEl.textContent = "Ready to Save as PDF.";
        if (shouldAutoPrint) {
            setTimeout(triggerPrint, 300);
        }
    }

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get(["responseClonerLastHtml"], result => {
            const stored = result && result.responseClonerLastHtml;
            if (stored) {
                loadHtml(stored);
                return;
            }
            if (chrome.runtime && chrome.runtime.sendMessage) {
                chrome.runtime.sendMessage({ action: "GET_LAST_HTML" }, res => {
                    loadHtml((res && res.html) || "");
                });
            } else {
                loadHtml("");
            }
        });
    } else {
        loadHtml("");
    }
})();
