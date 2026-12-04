(() => {
const RESPONSE_SELECTOR = '[data-message-author-role="assistant"]';

const SKIP_STYLE_PROPS = new Set([
    "width",
    "min-width",
    "max-width",
    "height",
    "min-height",
    "max-height",
    "inline-size",
    "min-inline-size",
    "max-inline-size",
    "block-size",
    "min-block-size",
    "max-block-size",
    "position",
    "inset",
    "inset-block",
    "inset-inline",
    "top",
    "right",
    "bottom",
    "left",
    "z-index",
    "overflow",
    "overflow-x",
    "overflow-y",
    "transform",
    "transition",
    "animation",
    "cursor",
    "user-select",
    "-webkit-user-select",
    "pointer-events",
    "contain",
    "will-change"
]);

const KEEP_TEXT_PROPS = [
    "font-family",
    "font-size",
    "font-weight",
    "font-style",
    "line-height",
    "letter-spacing",
    "text-align",
    "text-decoration-line",
    "text-decoration-style",
    "text-transform",
    "white-space",
    "word-break",
    "color",
    "list-style-type",
    "list-style-position"
];

const SVG_STYLE_PROPS = [
    "fill",
    "fill-opacity",
    "fill-rule",
    "stroke",
    "stroke-width",
    "stroke-opacity",
    "stroke-dasharray",
    "stroke-linecap",
    "stroke-linejoin",
    "opacity",
    "color",
    "font-family",
    "font-size",
    "font-weight",
    "font-style",
    "text-anchor",
    "dominant-baseline"
];

let _colorCtx = null;
function colorToRgba(colorStr) {
    if (!colorStr || typeof colorStr !== "string") return null;
    const trimmed = colorStr.trim();
    if (!trimmed || trimmed === "transparent" || trimmed === "none") {
        return { r: 0, g: 0, b: 0, a: 0 };
    }
    const match = trimmed.match(
        /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)$/i
    );
    if (match) {
        return {
            r: Number(match[1]),
            g: Number(match[2]),
            b: Number(match[3]),
            a: match[4] !== undefined ? Number(match[4]) : 1
        };
    }
    try {
        if (!_colorCtx) {
            const c = document.createElement("canvas");
            c.width = 1;
            c.height = 1;
            _colorCtx = c.getContext("2d", { willReadFrequently: true });
        }
        if (_colorCtx) {
            _colorCtx.clearRect(0, 0, 1, 1);
            _colorCtx.fillStyle = "rgba(0,0,0,0)";
            _colorCtx.fillStyle = trimmed;
            _colorCtx.fillRect(0, 0, 1, 1);
            const data = _colorCtx.getImageData(0, 0, 1, 1).data;
            return {
                r: data[0],
                g: data[1],
                b: data[2],
                a: data[3] / 255
            };
        }
    } catch {
        // Ignore unparseable color strings.
    }
    return null;
}

function getLuminance(rgb) {
    if (!rgb) return 0;
    const toLinear = v => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
}

function normalizeColorForLightPrint(colorStr, fallbackHex = "#1f2937") {
    const rgb = colorToRgba(colorStr);
    if (!rgb) return fallbackHex;
    if (rgb.a < 0.08) return fallbackHex;
    // If color is bright/light (typical dark-mode oklch/rgb text), darken it for white paper PDF.
    if (getLuminance(rgb) > 0.45) {
        return fallbackHex;
    }
    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Number(rgb.a.toFixed(3))})`;
}

function copySvgStyles(source, target) {
    if (
        source.nodeType !== Node.ELEMENT_NODE ||
        target.nodeType !== Node.ELEMENT_NODE
    ) {
        return;
    }

    const styles = getComputedStyle(source);
    for (const prop of SVG_STYLE_PROPS) {
        const val = styles.getPropertyValue(prop);
        if (val) {
            if (prop === "color" || prop === "fill" || prop === "stroke") {
                const rgb = colorToRgba(val);
                // Keep explicit colored strokes/fills; darken near-white text/strokes on white background.
                if (
                    rgb &&
                    rgb.a > 0.2 &&
                    getLuminance(rgb) > 0.8 &&
                    (source.tagName === "text" || source.tagName === "tspan")
                ) {
                    target.style.setProperty(prop, "#1f2937");
                    continue;
                }
            }
            target.style.setProperty(prop, val);
        }
    }

    const origChildren = source.children;
    const copyChildren = target.children;
    for (let i = 0; i < origChildren.length; i++) {
        if (copyChildren[i]) {
            copySvgStyles(origChildren[i], copyChildren[i]);
        }
    }
}

function preserveCanvasAsImage(sourceCanvas, targetCanvas) {
    try {
        if (sourceCanvas.width === 0 || sourceCanvas.height === 0) return false;
        const rect = sourceCanvas.getBoundingClientRect();
        const image = document.createElement("img");
        image.src = sourceCanvas.toDataURL("image/png");
        image.alt = sourceCanvas.getAttribute("aria-label") || "Captured chart";
        image.className = "rc-captured-chart";
        if (rect.width > 0) {
            image.style.width = `${Math.round(rect.width)}px`;
        }
        image.style.maxWidth = "100%";
        image.style.height = "auto";
        image.style.display = "block";
        targetCanvas.replaceWith(image);
        return true;
    } catch {
        return false;
    }
}

function preserveSvgChart(sourceSvg, targetSvg) {
    const rect = sourceSvg.getBoundingClientRect();
    if (!targetSvg.getAttribute("xmlns")) {
        targetSvg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    }
    if (!targetSvg.getAttribute("viewBox") && rect.width > 0 && rect.height > 0) {
        targetSvg.setAttribute("viewBox", `0 0 ${rect.width} ${rect.height}`);
    }
    if (rect.width > 0 && rect.height > 0) {
        if (!targetSvg.getAttribute("width")) {
            targetSvg.setAttribute("width", String(Math.round(rect.width)));
        }
        if (!targetSvg.getAttribute("height")) {
            targetSvg.setAttribute("height", String(Math.round(rect.height)));
        }
        targetSvg.style.width = `${Math.round(rect.width)}px`;
    }
    targetSvg.style.maxWidth = "100%";
    targetSvg.style.height = "auto";
    targetSvg.style.display =
        getComputedStyle(sourceSvg).display === "inline" ? "inline-block" : "block";

    copySvgStyles(sourceSvg, targetSvg);
}

function extractKatexCssFromDocument() {
    const rules = [];
    for (const sheet of document.styleSheets) {
        let cssRules;
        try {
            cssRules = sheet.cssRules;
        } catch {
            // Cross-origin stylesheet without CORS headers.
            continue;
        }
        if (!cssRules) continue;

        for (const rule of cssRules) {
            const text = rule.cssText || "";
            if (
                text.includes(".katex") ||
                text.includes("KaTeX_")
            ) {
                rules.push(text);
            }
        }
    }
    return rules.join("\n");
}

function normalizeMathElements(root) {
    const katexCss = extractKatexCssFromDocument();
    const hasEmbeddedKatexFonts =
        katexCss.includes("KaTeX_") && katexCss.includes("data:");

    // Process KaTeX nodes: if we cannot guarantee KaTeX webfonts offline/in-PDF,
    // promote KaTeX's semantic MathML (<math>) so equations render cleanly and never double up.
    const katexContainers = [
        ...root.querySelectorAll(".katex-display, .katex")
    ];

    for (const node of katexContainers) {
        // Skip nested .katex already handled by .katex-display
        if (!node.isConnected) continue;

        const isDisplay =
            node.classList.contains("katex-display") ||
            Boolean(node.closest(".katex-display"));
        const mathEl = node.querySelector(".katex-mathml math, math");

        if (!hasEmbeddedKatexFonts && mathEl) {
            const cleanMath = mathEl.cloneNode(true);
            cleanMath.removeAttribute("style");
            if (isDisplay) {
                cleanMath.setAttribute("display", "block");
            }
            node.replaceWith(cleanMath);
        }
    }

    // Ensure standalone MathML elements have clean attributes and no broken inline positioning.
    root.querySelectorAll("math").forEach(mathEl => {
        mathEl.removeAttribute("style");
    });

    return hasEmbeddedKatexFonts ? katexCss : "";
}

function copyComputedStyles(source, target, insideCode = false) {
    if (
        source.nodeType !== Node.ELEMENT_NODE ||
        target.nodeType !== Node.ELEMENT_NODE
    ) {
        return;
    }

    const tag = source.tagName;

    // Never mutate internal MathML or KaTeX tree layout with computed pixel styles.
    if (
        tag === "MATH" ||
        source.classList.contains("katex") ||
        source.classList.contains("katex-display") ||
        source.classList.contains("katex-mathml")
    ) {
        return;
    }

    // Convert Canvas charts to PNG images.
    if (tag === "CANVAS") {
        preserveCanvasAsImage(source, target);
        return;
    }

    // Preserve SVG charts & diagrams with vector styling.
    if (tag === "svg" || tag === "SVG") {
        preserveSvgChart(source, target);
        return;
    }

    const isCodeBlock = insideCode || tag === "PRE" || tag === "CODE";
    const styles = getComputedStyle(source);

    for (const prop of KEEP_TEXT_PROPS) {
        const val = styles.getPropertyValue(prop);
        if (!val) continue;

        if (prop === "font-size" && val === "0px") {
            continue;
        }
        if (prop === "color") {
            target.style.setProperty(
                prop,
                normalizeColorForLightPrint(val, isCodeBlock ? "#1f2328" : "#1f2937")
            );
        } else if (prop === "white-space" && tag === "PRE") {
            target.style.setProperty("white-space", "pre-wrap");
        } else {
            target.style.setProperty(prop, val);
        }
    }

    if (tag === "TABLE" || tag === "TH" || tag === "TD") {
        const bg = styles.getPropertyValue("background-color");
        const rgb = colorToRgba(bg);
        if (tag === "TH" && (!rgb || rgb.a === 0 || getLuminance(rgb) < 0.25)) {
            target.style.setProperty("background-color", "#f1f5f9");
        }
    }

    if (tag === "BLOCKQUOTE") {
        target.style.setProperty("border-left", "4px solid #cbd5e1");
        target.style.setProperty("padding-left", "12px");
        target.style.setProperty("margin-left", "0");
    }

    // Ensure elements aren't hidden by animations, gradient text clips, or dark-mode opacity.
    target.style.removeProperty("opacity");
    target.style.removeProperty("visibility");
    target.style.removeProperty("-webkit-text-fill-color");
    target.style.removeProperty("background-clip");
    target.style.removeProperty("-webkit-background-clip");

    // Remove residual layout-breaking inline styles copied from source DOM.
    for (const skipProp of SKIP_STYLE_PROPS) {
        target.style.removeProperty(skipProp);
    }

    const original = source.childNodes;
    const copied = target.childNodes;

    for (let i = 0; i < original.length; i++) {
        if (copied[i]) {
            copyComputedStyles(original[i], copied[i], isCodeBlock);
        }
    }
}

async function fetchImageAsDataUrl(url, credentialsMode) {
    const response = await fetch(url, { credentials: credentialsMode });
    if (!response.ok) return null;

    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) return null;

    return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

function imageToCanvasDataUrl(sourceImg) {
    try {
        if (!sourceImg || !sourceImg.complete || sourceImg.naturalWidth === 0) {
            return null;
        }
        const canvas = document.createElement("canvas");
        canvas.width = sourceImg.naturalWidth;
        canvas.height = sourceImg.naturalHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(sourceImg, 0, 0);
        return canvas.toDataURL("image/png");
    } catch {
        return null;
    }
}

async function embedImages(sourceRoot, cloneRoot) {
    const sourceImages = [...sourceRoot.querySelectorAll("img")];
    const cloneImages = [...cloneRoot.querySelectorAll("img:not(.rc-captured-chart)")];

    await Promise.all(
        cloneImages.map(async (img, index) => {
            const sourceImg = sourceImages[index];
            const src =
                (sourceImg && sourceImg.currentSrc) ||
                img.getAttribute("src") ||
                "";

            img.removeAttribute("srcset");
            img.removeAttribute("loading");
            img.style.maxWidth = "100%";
            img.style.height = "auto";

            if (!src || src.startsWith("data:")) return;

            let absoluteUrl;
            try {
                absoluteUrl = new URL(src, location.href).href;
            } catch {
                return;
            }

            let dataUrl = null;
            try {
                dataUrl = await fetchImageAsDataUrl(absoluteUrl, "include");
            } catch {
                // Retry without credentials for CORS-enabled public CDNs.
            }

            if (!dataUrl) {
                try {
                    dataUrl = await fetchImageAsDataUrl(absoluteUrl, "omit");
                } catch {
                    // Fallback to already-decoded DOM image via canvas.
                }
            }

            if (!dataUrl && sourceImg) {
                dataUrl = imageToCanvasDataUrl(sourceImg);
            }

            if (dataUrl) {
                img.src = dataUrl;
            } else {
                img.src = absoluteUrl;
            }
        })
    );
}

function removeUnwantedControls(root) {
    root.querySelectorAll(
        'script, noscript, [data-testid*="copy"], ' +
            '[data-testid*="vote"], [aria-label="Copy"], ' +
            '[aria-label="Copy code"], [aria-label*="Read aloud"], ' +
            '[aria-label*="Good response"], [aria-label*="Bad response"]'
    ).forEach(element => element.remove());

    // Only remove buttons that do not wrap images, charts, tables, code, or math.
    root.querySelectorAll("button").forEach(btn => {
        if (btn.querySelector("img, canvas, table, pre, math")) {
            btn.replaceWith(...btn.childNodes);
        } else {
            btn.remove();
        }
    });
}

function hasMeaningfulContent(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    if (el.classList && el.classList.contains("sr-only")) return false;
    try {
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") return false;
    } catch {
        // Ignore if detached
    }
    if ((el.textContent || "").trim().length > 0) return true;
    return Boolean(el.querySelector("img, canvas, svg, table, pre, math"));
}

function querySelectorAllDeep(selector, root = document) {
    const results = [];
    const seen = new Set();

    function visit(node) {
        if (!node || typeof node.querySelectorAll !== "function") return;
        let matches = [];
        try {
            matches = node.querySelectorAll(selector);
        } catch {
            return;
        }
        for (const el of matches) {
            if (!seen.has(el)) {
                seen.add(el);
                results.push(el);
            }
        }
        const allElements = node.querySelectorAll("*");
        for (const el of allElements) {
            if (el.shadowRoot) {
                visit(el.shadowRoot);
            }
        }
    }

    visit(root);
    return results;
}

function isInsideChromeOrUser(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return true;
    if (
        el.matches(
            '[data-message-author-role="user"], [data-turn="user"], form, nav, header'
        )
    ) {
        return true;
    }
    if (
        el.closest(
            '[data-message-author-role="user"], [data-turn="user"], form, nav'
        )
    ) {
        return true;
    }
    return false;
}

function isPureUserContainer(el) {
    if (isInsideChromeOrUser(el)) return true;
    const hasUser = Boolean(
        el.querySelector('[data-message-author-role="user"], [data-turn="user"]')
    );
    const hasAssistant = Boolean(
        el.querySelector(
            '[data-message-author-role="assistant"], [data-turn="assistant"], .markdown, .prose'
        )
    );
    return hasUser && !hasAssistant;
}

function findByChatGptHeading() {
    const headings = querySelectorAllDeep(
        'h1, h2, h3, h4, h5, h6, [class*="sr-only"]'
    );
    const matches = [];
    for (const h of headings) {
        const txt = (h.textContent || "").trim().toLowerCase();
        if (txt.startsWith("chatgpt said") || txt === "assistant") {
            const container =
                h.closest(
                    '[data-message-author-role="assistant"], [data-turn="assistant"], [data-testid^="conversation-turn-"], article'
                ) || h.parentElement;
            if (container && hasMeaningfulContent(container)) {
                matches.push(container);
            }
        }
    }
    return matches.length > 0 ? matches[matches.length - 1] : null;
}

function findLatestAssistantElement() {
    // Priority 1: Explicit assistant attributes (do NOT reject if nested cleanly)
    const directSelectors = [
        RESPONSE_SELECTOR,
        '[data-turn="assistant"]',
        '.agent-turn'
    ];
    for (const selector of directSelectors) {
        const valid = querySelectorAllDeep(selector).filter(
            el => !isInsideChromeOrUser(el) && hasMeaningfulContent(el)
        );
        if (valid.length > 0) {
            return valid[valid.length - 1];
        }
    }

    // Priority 2: Accessibility heading ("ChatGPT said:") used in modern ChatGPT DOM
    const byHeading = findByChatGptHeading();
    if (byHeading) return byHeading;

    // Priority 3: Message IDs, markdown/prose blocks, and conversation turns
    const fallbackSelectors = [
        '[data-message-id]',
        '.markdown.prose',
        '.markdown',
        '.prose',
        'article[data-testid^="conversation-turn-"]',
        '[data-testid^="conversation-turn-"]',
        'main article',
        '[role="main"] article'
    ];

    for (const selector of fallbackSelectors) {
        const valid = querySelectorAllDeep(selector).filter(
            el => !isPureUserContainer(el) && hasMeaningfulContent(el)
        );
        if (valid.length > 0) {
            return valid[valid.length - 1];
        }
    }

    // Priority 4: Active text/element selection fallback
    const selection = window.getSelection && window.getSelection();
    if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0);
        const node =
            range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
                ? range.commonAncestorContainer
                : range.commonAncestorContainer.parentElement;
        if (
            node &&
            node !== document.body &&
            node !== document.documentElement &&
            hasMeaningfulContent(node)
        ) {
            return node;
        }
    }

    return null;
}

async function captureAnswer() {
    const original = findLatestAssistantElement();

    if (!original) {
        const roles = querySelectorAllDeep("[data-message-author-role]")
            .map(el => el.getAttribute("data-message-author-role"))
            .join(",");
        const turns = querySelectorAllDeep('[data-testid^="conversation-turn-"]').length;
        const articles = querySelectorAllDeep("article").length;
        throw new Error(
            `No assistant answer found on ${location.hostname || "this page"} (roles=[${roles || "none"}], turns=${turns}, articles=${articles}). Wait for ChatGPT to finish replying or highlight the answer and try again.`
        );
    }

    const clone = original.cloneNode(true);

    // Copy visual styles, canvas charts, and SVG diagrams while keeping clean PDF layout.
    copyComputedStyles(original, clone);

    // Embed accessible & authenticated images before stripping controls.
    await embedImages(original, clone);

    // Strip ChatGPT action buttons & scripts.
    removeUnwantedControls(clone);

    // Normalize mathematical equations (KaTeX -> clean MathML fallback when fonts aren't embedded).
    const extraKatexCss = normalizeMathElements(clone);

    // Remove hidden screen-reader/decorative attributes that may hide content unexpectedly.
    clone.querySelectorAll("script").forEach(el => el.remove());

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Saved ChatGPT Answer</title>
<style>
  @page {
    size: auto;
    margin: 14mm;
  }
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    max-width: 860px;
    margin: 28px auto;
    padding: 20px;
    line-height: 1.65;
    color: #1f2937;
    background: #ffffff;
  }
  h1, h2, h3, h4 {
    color: #111827;
    margin-top: 1.2em;
    margin-bottom: 0.5em;
    break-after: avoid;
    page-break-after: avoid;
  }
  p {
    margin: 0.6em 0;
  }
  ul, ol {
    padding-left: 1.5em;
    margin: 0.6em 0;
  }
  img, svg, canvas {
    max-width: 100%;
    height: auto;
  }
  img, svg, figure {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  table {
    border-collapse: collapse;
    width: 100%;
    margin: 14px 0;
    font-size: 0.92em;
  }
  th, td {
    border: 1px solid #cbd5e1;
    padding: 8px 10px;
    text-align: left;
    vertical-align: top;
    word-break: break-word;
  }
  th {
    background-color: #f1f5f9;
    font-weight: 600;
  }
  thead {
    display: table-header-group;
  }
  tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  pre {
    background: #f6f8fa;
    color: #1f2328;
    border: 1px solid #d0d7de;
    border-radius: 6px;
    padding: 12px 14px;
    margin: 12px 0;
    overflow-x: visible;
    white-space: pre-wrap;
    word-break: break-word;
    font-size: 13px;
    line-height: 1.5;
  }
  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 0.9em;
  }
  :not(pre) > code {
    background: #f1f5f9;
    padding: 2px 5px;
    border-radius: 4px;
    color: #0f172a;
  }
  math {
    font-family: "Cambria Math", "Latin Modern Math", "STIX Two Math", serif;
    font-size: 1.05em;
  }
  math[display="block"] {
    display: block;
    margin: 14px auto;
    text-align: center;
    font-size: 1.15em;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  blockquote {
    border-left: 4px solid #cbd5e1;
    margin: 12px 0;
    padding: 4px 12px;
    color: #334155;
  }
  @media print {
    body {
      margin: 0;
      padding: 0;
      max-width: none;
    }
  }
  ${extraKatexCss}
</style>
</head>
<body>
${clone.outerHTML}
</body>
</html>`;

    return html;
}

if (typeof window !== "undefined") {
    window.__ResponseClonerCaptureAnswer = captureAnswer;
}

if (
    typeof chrome !== "undefined" &&
    chrome.runtime &&
    chrome.runtime.onMessage &&
    !window.__ResponseClonerListenerRegistered
) {
    window.__ResponseClonerListenerRegistered = true;
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message.action === "CAPTURE") {
            captureAnswer()
                .then(html =>
                    sendResponse({
                        success: true,
                        html
                    })
                )
                .catch(error =>
                    sendResponse({
                        success: false,
                        error: error.message
                    })
                );

            return true;
        }
    });
}
})();

