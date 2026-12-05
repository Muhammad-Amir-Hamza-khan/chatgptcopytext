(() => {
    const SHARE_API_BASE = "http://localhost:3000";

    const captureBtn = document.getElementById("capture");
    const downloadBtn = document.getElementById("download");
    const printBtn = document.getElementById("print");
    const shareBtn = document.getElementById("share");
    const statusEl = document.getElementById("status");

    let capturedHtml = "";
    let activeWindowId = undefined;
    let webPreviewIframe = null;

    const isExtension =
        typeof chrome !== "undefined" &&
        Boolean(chrome.tabs) &&
        Boolean(chrome.runtime) &&
        Boolean(chrome.runtime.id);

    function setStatusText(text) {
        statusEl.textContent = text;
    }

    function setShareSuccess(url, expiresAt) {
        statusEl.textContent = "";
        const label = document.createTextNode("Shared link (1 hour): ");
        const link = document.createElement("a");
        link.href = url;
        link.textContent = url;
        link.target = "_self";
        const expiry = document.createTextNode(
            ` (expires ${new Date(expiresAt).toLocaleTimeString()})`
        );
        statusEl.appendChild(label);
        statusEl.appendChild(link);
        statusEl.appendChild(expiry);
    }

    function enableActions() {
        downloadBtn.disabled = false;
        printBtn.disabled = false;
        shareBtn.disabled = false;
    }

    function createSamplePictureDataUrl() {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="140" viewBox="0 0 320 140">
          <defs>
            <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#dbeafe"/>
              <stop offset="100%" stop-color="#eff6ff"/>
            </linearGradient>
          </defs>
          <rect width="320" height="140" rx="8" fill="url(#sky)"/>
          <circle cx="265" cy="36" r="18" fill="#facc15"/>
          <path d="M0 115 L75 62 L145 102 L215 48 L320 115 L320 140 L0 140 Z" fill="#166534"/>
          <path d="M0 124 L95 82 L175 118 L245 76 L320 124 L320 140 L0 140 Z" fill="#15803d" opacity="0.85"/>
          <text x="16" y="28" font-family="Arial, sans-serif" font-size="13" font-weight="bold" fill="#1e3a8a">Sample Embedded Image</text>
        </svg>`;
        return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    }

    function drawSampleCanvasChart(canvas) {
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);

        const data = [
            { label: "Q1", value: 64, color: "#1d4ed8" },
            { label: "Q2", value: 78, color: "#15803d" },
            { label: "Q3", value: 86, color: "#0f766e" },
            { label: "Q4", value: 94, color: "#166534" }
        ];

        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(42, 20);
        ctx.lineTo(42, h - 32);
        ctx.lineTo(w - 16, h - 32);
        ctx.stroke();

        ctx.fillStyle = "#1e293b";
        ctx.font = "bold 12px Arial, sans-serif";
        ctx.fillText("Canvas Chart: Model Accuracy (%)", 48, 16);

        const barWidth = 44;
        const gap = 36;
        data.forEach((item, idx) => {
            const x = 64 + idx * (barWidth + gap);
            const barH = ((h - 62) * item.value) / 100;
            const y = h - 32 - barH;

            ctx.fillStyle = item.color;
            ctx.fillRect(x, y, barWidth, barH);

            ctx.fillStyle = "#0f172a";
            ctx.font = "bold 11px Arial, sans-serif";
            ctx.fillText(`${item.value}%`, x + 10, y - 5);
            ctx.fillText(item.label, x + 14, h - 14);
        });
    }

    function buildRichSampleContent(container) {
        container.textContent = "";

        const h3 = document.createElement("h3");
        h3.style.margin = "0 0 8px";
        h3.textContent = "Complete Analysis (Text, Image, Charts, Table, Math & Code)";
        container.appendChild(h3);

        const p1 = document.createElement("p");
        p1.style.margin = "0 0 10px";
        p1.textContent =
            "Below is a complete multi-modal response including formatted prose, an embedded picture, canvas and SVG charts, a structured table, mathematical equations, and syntax-highlighted code.";
        container.appendChild(p1);

        // 1. Embedded Picture
        const img = document.createElement("img");
        img.src = createSamplePictureDataUrl();
        img.alt = "Sample landscape graphic";
        img.style.borderRadius = "6px";
        img.style.border = "1px solid #cbd5e1";
        img.style.marginBottom = "12px";
        container.appendChild(img);

        // 2. Canvas Chart
        const canvas = document.createElement("canvas");
        canvas.width = 400;
        canvas.height = 175;
        canvas.style.border = "1px solid #e2e8f0";
        canvas.style.borderRadius = "6px";
        canvas.style.marginBottom = "12px";
        canvas.style.display = "block";
        drawSampleCanvasChart(canvas);
        container.appendChild(canvas);

        // 3. SVG Chart
        const svgWrap = document.createElement("div");
        svgWrap.style.marginBottom = "12px";
        svgWrap.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="110" viewBox="0 0 400 110" style="border:1px solid #e2e8f0;border-radius:6px;background:#fff;">
          <text x="14" y="20" font-family="Arial, sans-serif" font-size="12" font-weight="bold" fill="#1e293b">SVG Trend Line: Latency Reduction (ms)</text>
          <polyline fill="none" stroke="#166534" stroke-width="3" points="25,85 115,68 205,52 295,38 375,26"/>
          <circle cx="25" cy="85" r="4" fill="#166534"/>
          <circle cx="115" cy="68" r="4" fill="#166534"/>
          <circle cx="205" cy="52" r="4" fill="#166534"/>
          <circle cx="295" cy="38" r="4" fill="#166534"/>
          <circle cx="375" cy="26" r="4" fill="#166534"/>
        </svg>`;
        container.appendChild(svgWrap);

        // 4. Table
        const table = document.createElement("table");
        table.style.borderCollapse = "collapse";
        table.style.width = "100%";
        table.style.marginBottom = "12px";
        table.innerHTML = `
          <thead>
            <tr>
              <th style="border:1px solid #cbd5e1;padding:6px 8px;background:#f1f5f9;">Metric</th>
              <th style="border:1px solid #cbd5e1;padding:6px 8px;background:#f1f5f9;">Baseline</th>
              <th style="border:1px solid #cbd5e1;padding:6px 8px;background:#f1f5f9;">Optimized</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="border:1px solid #cbd5e1;padding:6px 8px;">Accuracy</td>
              <td style="border:1px solid #cbd5e1;padding:6px 8px;">78.4%</td>
              <td style="border:1px solid #cbd5e1;padding:6px 8px;">94.2%</td>
            </tr>
            <tr>
              <td style="border:1px solid #cbd5e1;padding:6px 8px;">P95 Latency</td>
              <td style="border:1px solid #cbd5e1;padding:6px 8px;">420 ms</td>
              <td style="border:1px solid #cbd5e1;padding:6px 8px;">135 ms</td>
            </tr>
          </tbody>`;
        container.appendChild(table);

        // 5. Mathematical Equations (KaTeX-like wrapper containing MathML)
        const mathIntro = document.createElement("p");
        mathIntro.style.margin = "8px 0 4px";
        mathIntro.textContent = "Mathematical Equations (Quadratic Formula & Gaussian Integral):";
        container.appendChild(mathIntro);

        const mathBlock = document.createElement("div");
        mathBlock.innerHTML = `
          <math xmlns="http://www.w3.org/1998/Math/MathML" display="block">
            <mi>x</mi><mo>=</mo>
            <mfrac>
              <mrow><mo>-</mo><mi>b</mi><mo>±</mo><msqrt><mrow><msup><mi>b</mi><mn>2</mn></msup><mo>-</mo><mn>4</mn><mi>a</mi><mi>c</mi></mrow></msqrt></mrow>
              <mrow><mn>2</mn><mi>a</mi></mrow>
            </mfrac>
          </math>
          <math xmlns="http://www.w3.org/1998/Math/MathML" display="block">
            <msubsup><mo>∫</mo><mrow><mo>-</mo><mi>∞</mi></mrow><mi>∞</mi></msubsup>
            <msup><mi>e</mi><mrow><mo>-</mo><msup><mi>x</mi><mn>2</mn></msup></mrow></msup>
            <mspace width="0.2em"/><mi>d</mi><mi>x</mi>
            <mo>=</mo>
            <msqrt><mi>π</mi></msqrt>
          </math>`;
        container.appendChild(mathBlock);

        // 6. Code Block with simulated ChatGPT Copy button (stripped on capture)
        const codeWrap = document.createElement("div");
        codeWrap.style.marginTop = "10px";
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.textContent = "Copy code";
        copyBtn.setAttribute("aria-label", "Copy code");
        copyBtn.style.width = "auto";
        copyBtn.style.padding = "4px 8px";
        copyBtn.style.margin = "0 0 4px";
        copyBtn.style.fontSize = "11px";
        copyBtn.style.background = "#475569";

        const pre = document.createElement("pre");
        pre.style.background = "#f6f8fa";
        pre.style.border = "1px solid #d0d7de";
        pre.style.borderRadius = "6px";
        pre.style.padding = "10px";
        pre.style.margin = "0";
        const code = document.createElement("code");
        code.innerHTML = `<span style="color:#cf222e;font-weight:bold;">def</span> <span style="color:#8250df;">gaussian_area</span>(sigma: <span style="color:#0550ae;">float</span>) -> <span style="color:#0550ae;">float</span>:\n    <span style="color:#0a3069;">"""Compute integral of exp(-x^2 / (2*sigma^2))."""</span>\n    <span style="color:#cf222e;font-weight:bold;">return</span> sigma * (<span style="color:#0550ae;">2</span> * <span style="color:#953800;">3.14159265</span>) ** <span style="color:#0550ae;">0.5</span>`;
        pre.appendChild(code);

        codeWrap.appendChild(copyBtn);
        codeWrap.appendChild(pre);
        container.appendChild(codeWrap);
    }

    function ensureWebPreviewWorkspace() {
        if (isExtension) return Promise.resolve();

        document.body.style.width = "min(840px, calc(100% - 36px))";
        document.body.style.margin = "20px auto";

        // Extension download banner
        const extBar = document.createElement("div");
        extBar.style.marginTop = "14px";
        extBar.style.padding = "12px";
        extBar.style.background = "#ffffff";
        extBar.style.border = "1px solid #cbd5e1";
        extBar.style.borderRadius = "8px";
        extBar.style.fontSize = "12px";

        const extTitle = document.createElement("strong");
        extTitle.textContent = "Use directly on ChatGPT (Chrome Extension): ";

        const extLink = document.createElement("a");
        extLink.href = "/api/extension.zip";
        extLink.download = "responsecloner-extension.zip";
        extLink.textContent = "Download Extension (.zip)";
        extLink.style.color = "#166534";
        extLink.style.fontWeight = "bold";

        const extSteps = document.createElement("div");
        extSteps.style.marginTop = "4px";
        extSteps.style.color = "#475569";
        extSteps.textContent =
            "Unzip -> open chrome://extensions -> enable Developer mode -> Load unpacked -> open chatgpt.com and click ResponseCloner -> Capture latest answer -> Print / Save as PDF.";

        extBar.appendChild(extTitle);
        extBar.appendChild(extLink);
        extBar.appendChild(extSteps);
        document.body.appendChild(extBar);

        // Source answer workspace
        const wrapper = document.createElement("div");
        wrapper.style.marginTop = "18px";
        wrapper.style.paddingTop = "14px";
        wrapper.style.borderTop = "1px solid #cbd5e1";

        const headerRow = document.createElement("div");
        headerRow.style.display = "flex";
        headerRow.style.justifyContent = "space-between";
        headerRow.style.alignItems = "center";
        headerRow.style.gap = "8px";
        headerRow.style.marginBottom = "8px";

        const heading = document.createElement("strong");
        heading.textContent = "Answer Source (editable or paste HTML):";
        heading.style.fontSize = "13px";

        const btnGroup = document.createElement("div");
        btnGroup.style.display = "flex";
        btnGroup.style.gap = "6px";

        const pasteBtn = document.createElement("button");
        pasteBtn.type = "button";
        pasteBtn.className = "secondary";
        pasteBtn.textContent = "Paste HTML";
        pasteBtn.style.width = "auto";
        pasteBtn.style.padding = "6px 10px";
        pasteBtn.style.margin = "0";
        pasteBtn.style.fontSize = "12px";

        const resetBtn = document.createElement("button");
        resetBtn.type = "button";
        resetBtn.className = "secondary";
        resetBtn.textContent = "Load Sample";
        resetBtn.style.width = "auto";
        resetBtn.style.padding = "6px 10px";
        resetBtn.style.margin = "0";
        resetBtn.style.fontSize = "12px";

        btnGroup.appendChild(pasteBtn);
        btnGroup.appendChild(resetBtn);
        headerRow.appendChild(heading);
        headerRow.appendChild(btnGroup);

        const pastePanel = document.createElement("div");
        pastePanel.style.display = "none";
        pastePanel.style.marginBottom = "10px";

        const textarea = document.createElement("textarea");
        textarea.placeholder =
            "Paste copied outerHTML of a ChatGPT assistant message here...";
        textarea.style.width = "100%";
        textarea.style.height = "110px";
        textarea.style.boxSizing = "border-box";
        textarea.style.padding = "8px";
        textarea.style.borderRadius = "6px";
        textarea.style.border = "1px solid #cbd5e1";
        textarea.style.fontFamily = "monospace";
        textarea.style.fontSize = "12px";

        const applyHtmlBtn = document.createElement("button");
        applyHtmlBtn.type = "button";
        applyHtmlBtn.textContent = "Apply Pasted HTML";
        applyHtmlBtn.style.width = "auto";
        applyHtmlBtn.style.padding = "7px 12px";
        applyHtmlBtn.style.marginTop = "6px";
        applyHtmlBtn.style.fontSize = "12px";

        pastePanel.appendChild(textarea);
        pastePanel.appendChild(applyHtmlBtn);

        const answerBox = document.createElement("div");
        answerBox.setAttribute("data-message-author-role", "assistant");
        answerBox.setAttribute("contenteditable", "true");
        answerBox.style.background = "#ffffff";
        answerBox.style.border = "1px solid #cbd5e1";
        answerBox.style.borderRadius = "8px";
        answerBox.style.padding = "16px";
        answerBox.style.fontSize = "14px";
        answerBox.style.lineHeight = "1.6";
        answerBox.style.color = "#202124";

        buildRichSampleContent(answerBox);

        pasteBtn.addEventListener("click", () => {
            pastePanel.style.display =
                pastePanel.style.display === "none" ? "block" : "none";
        });

        applyHtmlBtn.addEventListener("click", () => {
            const raw = textarea.value.trim();
            if (!raw) return;
            answerBox.innerHTML = raw;
            pastePanel.style.display = "none";
            setStatusText("HTML loaded into source box. Click Capture latest answer.");
        });

        resetBtn.addEventListener("click", () => {
            buildRichSampleContent(answerBox);
            setStatusText("Rich sample answer loaded.");
        });

        // Captured PDF preview frame
        const previewHeading = document.createElement("strong");
        previewHeading.textContent = "Captured PDF Preview:";
        previewHeading.style.display = "none";
        previewHeading.style.marginTop = "16px";
        previewHeading.style.marginBottom = "6px";
        previewHeading.style.fontSize = "13px";

        webPreviewIframe = document.createElement("iframe");
        webPreviewIframe.setAttribute("sandbox", "allow-same-origin allow-modals");
        webPreviewIframe.style.display = "none";
        webPreviewIframe.style.width = "100%";
        webPreviewIframe.style.height = "460px";
        webPreviewIframe.style.background = "#ffffff";
        webPreviewIframe.style.border = "1px solid #cbd5e1";
        webPreviewIframe.style.borderRadius = "8px";
        webPreviewIframe.dataset.headingId = "rc-preview-heading";
        previewHeading.id = "rc-preview-heading";

        wrapper.appendChild(headerRow);
        wrapper.appendChild(pastePanel);
        wrapper.appendChild(answerBox);
        wrapper.appendChild(previewHeading);
        wrapper.appendChild(webPreviewIframe);
        document.body.appendChild(wrapper);

        return new Promise((resolve, reject) => {
            if (typeof window.__ResponseClonerCaptureAnswer === "function") {
                resolve();
                return;
            }
            const script = document.createElement("script");
            script.src = "/content.js";
            script.onload = () => resolve();
            script.onerror = () =>
                reject(new Error("Could not load capture script."));
            document.body.appendChild(script);
        });
    }

    const readyPromise = ensureWebPreviewWorkspace();

    captureBtn.addEventListener("click", async () => {
        captureBtn.disabled = true;
        setStatusText("Capturing answer...");

        try {
            await readyPromise;

            if (isExtension) {
                const [tab] = await chrome.tabs.query({
                    active: true,
                    currentWindow: true
                });

                if (!tab || !tab.id) {
                    throw new Error("No active tab found.");
                }

                activeWindowId = tab.windowId;

                if (
                    tab.url &&
                    /^(chrome|edge|about|chrome-extension):/i.test(tab.url)
                ) {
                    throw new Error(
                        "Please open a ChatGPT tab (chatgpt.com) before capturing."
                    );
                }

                let results;
                try {
                    await chrome.scripting.executeScript({
                        target: { tabId: tab.id, allFrames: true },
                        files: ["content.js"]
                    });
                    results = await chrome.scripting.executeScript({
                        target: { tabId: tab.id, allFrames: true },
                        func: async () => {
                            if (
                                typeof window.__ResponseClonerCaptureAnswer !==
                                "function"
                            ) {
                                return null;
                            }
                            try {
                                const html =
                                    await window.__ResponseClonerCaptureAnswer();
                                return { success: true, html };
                            } catch (e) {
                                return {
                                    success: false,
                                    error: e && e.message ? e.message : String(e)
                                };
                            }
                        }
                    });
                } catch {
                    await chrome.scripting.executeScript({
                        target: { tabId: tab.id },
                        files: ["content.js"]
                    });
                    results = await chrome.scripting.executeScript({
                        target: { tabId: tab.id },
                        func: async () => {
                            if (
                                typeof window.__ResponseClonerCaptureAnswer !==
                                "function"
                            ) {
                                return null;
                            }
                            try {
                                const html =
                                    await window.__ResponseClonerCaptureAnswer();
                                return { success: true, html };
                            } catch (e) {
                                return {
                                    success: false,
                                    error: e && e.message ? e.message : String(e)
                                };
                            }
                        }
                    });
                }

                const match = (results || []).find(
                    r => r && r.result && r.result.success
                );

                if (!match) {
                    const errEntry = (results || []).find(
                        r => r && r.result && r.result.error
                    );
                    throw new Error(
                        (errEntry && errEntry.result.error) ||
                            "No assistant answer found on this page."
                    );
                }

                capturedHtml = match.result.html;
            } else {
                if (
                    typeof window.__ResponseClonerCaptureAnswer !== "function"
                ) {
                    throw new Error("Capture helper is not available.");
                }
                capturedHtml = await window.__ResponseClonerCaptureAnswer();

                if (webPreviewIframe) {
                    const heading = document.getElementById("rc-preview-heading");
                    if (heading) heading.style.display = "block";
                    webPreviewIframe.style.display = "block";
                    webPreviewIframe.srcdoc = capturedHtml;
                }
            }

            if (isExtension && chrome.runtime && chrome.runtime.sendMessage) {
                try {
                    chrome.runtime.sendMessage({
                        action: "SET_LAST_HTML",
                        html: capturedHtml
                    });
                } catch {
                    // Ignore background cache errors.
                }
            }

            enableActions();
            const kb = Math.max(1, Math.round(capturedHtml.length / 1024));
            let snippet = "";
            try {
                const parsed = new DOMParser().parseFromString(
                    capturedHtml,
                    "text/html"
                );
                const rawText = (parsed.body && parsed.body.textContent
                    ? parsed.body.textContent
                    : ""
                )
                    .replace(/\s+/g, " ")
                    .trim();
                snippet = rawText ? ` — "${rawText.slice(0, 60)}${rawText.length > 60 ? "..." : ""}"` : "";
            } catch {
                snippet = "";
            }
            setStatusText(
                `Answer captured (${kb} KB${snippet}). Choose Download HTML, Print / Save as PDF, or Share.`
            );
        } catch (error) {
            setStatusText(`Capture failed: ${error.message}`);
        } finally {
            captureBtn.disabled = false;
        }
    });

    function triggerAnchorDownload(blob, filename) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        setStatusText("HTML downloaded.");
    }

    downloadBtn.addEventListener("click", () => {
        if (!capturedHtml) return;

        const filename = `chatgpt-answer-${Date.now()}.html`;
        const blob = new Blob([capturedHtml], {
            type: "text/html;charset=utf-8"
        });

        if (
            isExtension &&
            chrome.downloads &&
            chrome.downloads.download &&
            capturedHtml.length < 1500000
        ) {
            const reader = new FileReader();
            reader.onload = () => {
                chrome.downloads.download(
                    {
                        url: reader.result,
                        filename,
                        saveAs: false
                    },
                    () => {
                        if (chrome.runtime.lastError) {
                            triggerAnchorDownload(blob, filename);
                        } else {
                            setStatusText("HTML downloaded.");
                        }
                    }
                );
            };
            reader.readAsDataURL(blob);
            return;
        }

        triggerAnchorDownload(blob, filename);
    });

    printBtn.addEventListener("click", () => {
        if (!capturedHtml) return;

        if (isExtension && chrome.storage && chrome.storage.local) {
            const openViewer = () => {
                const createOpts = {
                    url: chrome.runtime.getURL("viewer.html?autoprint=1")
                };
                if (typeof activeWindowId === "number") {
                    createOpts.windowId = activeWindowId;
                }
                chrome.tabs.create(createOpts);
                setStatusText("Opening PDF preview & saving PDF...");
            };

            chrome.storage.local.set(
                { responseClonerLastHtml: capturedHtml },
                () => {
                    openViewer();
                }
            );
            return;
        }

        if (webPreviewIframe && webPreviewIframe.contentWindow) {
            try {
                webPreviewIframe.contentWindow.focus();
                webPreviewIframe.contentWindow.print();
                setStatusText(
                    "Print dialog opened (set Destination to 'Save as PDF'). If blocked inside embedded preview, install the Chrome Extension above to save PDF directly."
                );
                return;
            } catch {
                // Fallback to hidden iframe if preview frame failed.
            }
        }

        const iframe = document.createElement("iframe");
        iframe.style.position = "fixed";
        iframe.style.right = "0";
        iframe.style.bottom = "0";
        iframe.style.width = "0";
        iframe.style.height = "0";
        iframe.style.border = "0";
        iframe.srcdoc = capturedHtml;

        iframe.onload = () => {
            try {
                iframe.contentWindow.focus();
                iframe.contentWindow.print();
                setStatusText(
                    "Print dialog opened (set Destination to 'Save as PDF')."
                );
            } catch {
                setStatusText(
                    "Print dialog blocked by embedded preview — install the Chrome Extension above to save PDF directly."
                );
            } finally {
                setTimeout(() => iframe.remove(), 1000);
            }
        };

        document.body.appendChild(iframe);
    });

    shareBtn.addEventListener("click", async () => {
        if (!capturedHtml) return;

        shareBtn.disabled = true;
        setStatusText("Creating temporary share link...");

        try {
            const endpoint = isExtension
                ? `${SHARE_API_BASE}/api/share`
                : "/api/share";

            const response = await fetch(endpoint, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ html: capturedHtml })
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || "Could not create share link.");
            }

            setShareSuccess(data.url, data.expiresAt);
        } catch (error) {
            setStatusText(`Share failed: ${error.message}`);
        } finally {
            shareBtn.disabled = false;
        }
    });
})();
