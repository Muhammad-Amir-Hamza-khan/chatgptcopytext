(() => {
    const preview = document.getElementById("preview");
    const statusEl = document.getElementById("status");
    const printBtn = document.getElementById("printBtn");
    const downloadBtn = document.getElementById("downloadBtn");

    let capturedHtml = "";

    function triggerPrint() {
        if (!capturedHtml) return;
        try {
            preview.contentWindow.focus();
            preview.contentWindow.print();
            statusEl.textContent = "Print / Save as PDF dialog opened.";
        } catch {
            window.print();
        }
    }

    function autoSizeFrame() {
        try {
            const doc = preview.contentDocument;
            if (doc && doc.documentElement) {
                preview.style.height = `${Math.max(doc.documentElement.scrollHeight + 40, 600)}px`;
            }
        } catch {
            // Keep default height if inaccessible.
        }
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
            statusEl.textContent = "No captured answer found.";
            return;
        }
        capturedHtml = html;
        preview.onload = () => {
            autoSizeFrame();
            statusEl.textContent = "Ready to Save as PDF.";
            if (shouldAutoPrint) {
                setTimeout(triggerPrint, 250);
            }
        };
        preview.srcdoc = html;
    }

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get(["responseClonerLastHtml"], result => {
            loadHtml(result.responseClonerLastHtml || "");
        });
    } else {
        loadHtml("");
    }
})();
