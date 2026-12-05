(() => {
    const contentEl = document.getElementById("rc-content");
    const statusEl = document.getElementById("status");
    const savePdfBtn = document.getElementById("savePdfBtn");
    const printBtn = document.getElementById("printBtn");
    const downloadBtn = document.getElementById("downloadBtn");

    let capturedHtml = "";
    let isSavingPdf = false;

    function triggerAnchorDownload(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    function downloadBlob(blob, filename) {
        if (
            typeof chrome !== "undefined" &&
            chrome.downloads &&
            chrome.downloads.download
        ) {
            const blobUrl = URL.createObjectURL(blob);
            return new Promise(resolve => {
                chrome.downloads.download(
                    {
                        url: blobUrl,
                        filename,
                        saveAs: false
                    },
                    () => {
                        if (chrome.runtime && chrome.runtime.lastError) {
                            URL.revokeObjectURL(blobUrl);
                            triggerAnchorDownload(blob, filename);
                        } else {
                            setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
                        }
                        resolve();
                    }
                );
            });
        }
        triggerAnchorDownload(blob, filename);
        return Promise.resolve();
    }

    function base64ToPdfBlob(base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return new Blob([bytes], { type: "application/pdf" });
    }

    async function waitForMediaAndFonts() {
        try {
            if (document.fonts && document.fonts.ready) {
                await Promise.race([
                    document.fonts.ready,
                    new Promise(r => setTimeout(r, 1500))
                ]);
            }
        } catch {
            // Ignore font wait failures.
        }

        const imgs = [...contentEl.querySelectorAll("img")];
        if (imgs.length > 0) {
            await Promise.race([
                Promise.all(
                    imgs.map(img =>
                        img.complete
                            ? Promise.resolve()
                            : new Promise(res => {
                                  img.addEventListener("load", res, { once: true });
                                  img.addEventListener("error", res, { once: true });
                              })
                    )
                ),
                new Promise(r => setTimeout(r, 2000))
            ]);
        }

        await new Promise(r =>
            requestAnimationFrame(() => requestAnimationFrame(r))
        );
    }

    function triggerPrint() {
        if (!capturedHtml) return;
        window.focus();
        window.print();
        statusEl.textContent =
            "Print dialog opened — set Destination to 'Save as PDF' and click Save.";
    }

    async function saveAsPdf() {
        if (!capturedHtml || isSavingPdf) return;
        isSavingPdf = true;
        savePdfBtn.disabled = true;
        statusEl.textContent = "Generating PDF file...";

        try {
            await waitForMediaAndFonts();

            if (
                typeof chrome !== "undefined" &&
                chrome.runtime &&
                chrome.runtime.sendMessage
            ) {
                document.body.classList.add("rc-pdf-rendering");
                await new Promise(r => requestAnimationFrame(r));

                const res = await new Promise(resolve => {
                    chrome.runtime.sendMessage(
                        { action: "SAVE_TAB_AS_PDF" },
                        response => {
                            if (chrome.runtime.lastError) {
                                resolve({
                                    ok: false,
                                    error: chrome.runtime.lastError.message
                                });
                            } else {
                                resolve(response || { ok: false, error: "No response" });
                            }
                        }
                    );
                });

                document.body.classList.remove("rc-pdf-rendering");

                if (res && res.ok && res.pdfBase64) {
                    const pdfBlob = base64ToPdfBlob(res.pdfBase64);
                    const filename = `chatgpt-answer-${Date.now()}.pdf`;
                    await downloadBlob(pdfBlob, filename);
                    statusEl.textContent = `Saved ${filename} to Downloads.`;
                    return;
                }
            }

            triggerPrint();
        } catch {
            document.body.classList.remove("rc-pdf-rendering");
            triggerPrint();
        } finally {
            document.body.classList.remove("rc-pdf-rendering");
            savePdfBtn.disabled = false;
            isSavingPdf = false;
        }
    }

    savePdfBtn.addEventListener("click", saveAsPdf);
    printBtn.addEventListener("click", triggerPrint);

    downloadBtn.addEventListener("click", () => {
        if (!capturedHtml) return;
        const blob = new Blob([capturedHtml], {
            type: "text/html;charset=utf-8"
        });
        const filename = `chatgpt-answer-${Date.now()}.html`;
        downloadBlob(blob, filename).then(() => {
            statusEl.textContent = `Saved ${filename} to Downloads.`;
        });
    });

    const params = new URLSearchParams(location.search);
    const shouldAutoPrint = params.get("autoprint") === "1";

    function scopeCapturedCssForViewer(cssText) {
        return cssText
            .replace(/\bhtml\s*,\s*body\b/gi, "#rc-content")
            .replace(/\bbody\s*\{/gi, "#rc-content {")
            .replace(/\bhtml\s*\{/gi, "#rc-content {");
    }

    function loadHtml(html) {
        if (!html) {
            contentEl.textContent =
                "No captured answer found. Go back to ChatGPT and click Capture latest answer.";
            statusEl.textContent = "Nothing captured yet.";
            return;
        }
        capturedHtml = html;

        const parser = new DOMParser();
        const doc = parser.parseFromString(html, "text/html");

        doc.querySelectorAll("script").forEach(s => s.remove());

        document.querySelectorAll("style.rc-captured-style").forEach(s => s.remove());
        doc.querySelectorAll("style").forEach(styleNode => {
            const injected = document.createElement("style");
            injected.className = "rc-captured-style";
            const rawCss = styleNode.textContent || "";
            injected.textContent =
                styleNode.id === "rc-page-stylesheets"
                    ? rawCss
                    : scopeCapturedCssForViewer(rawCss);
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
            waitForMediaAndFonts().then(() => {
                saveAsPdf();
            });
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
