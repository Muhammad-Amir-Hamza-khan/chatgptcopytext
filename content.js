(() => {
const RESPONSE_SELECTOR = '[data-message-author-role="assistant"]';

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

const _resourceCache = new Map();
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
    return (
        0.2126 * toLinear(rgb.r) +
        0.7152 * toLinear(rgb.g) +
        0.0722 * toLinear(rgb.b)
    );
}

function normalizeColorForBackground(
    colorStr,
    bgIsDark,
    fallbackLightInk = "#1f2937",
    fallbackDarkInk = "#e6edf3"
) {
    const rgb = colorToRgba(colorStr);
    if (!rgb || rgb.a < 0.08) {
        return bgIsDark ? fallbackDarkInk : fallbackLightInk;
    }
    const lum = getLuminance(rgb);
    if (!bgIsDark && lum > 0.48) {
        return fallbackLightInk;
    }
    if (bgIsDark && lum < 0.22) {
        return fallbackDarkInk;
    }
    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Number(rgb.a.toFixed(3))})`;
}

function copySvgStyles(source, target, bgIsDark) {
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
                if (
                    !bgIsDark &&
                    rgb &&
                    rgb.a > 0.2 &&
                    getLuminance(rgb) > 0.78 &&
                    (source.tagName === "text" ||
                        source.tagName === "tspan" ||
                        prop === "color")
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
            copySvgStyles(origChildren[i], copyChildren[i], bgIsDark);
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
        image.style.margin = "12px 0";
        targetCanvas.replaceWith(image);
        return true;
    } catch {
        return false;
    }
}

function preserveSvgChart(sourceSvg, targetSvg, bgIsDark) {
    const rect = sourceSvg.getBoundingClientRect();

    // Remove tiny ChatGPT UI icons (avatars, copy icons, badges) unless inside a chart/math.
    if (
        rect.width > 0 &&
        rect.width <= 26 &&
        rect.height > 0 &&
        rect.height <= 26 &&
        !sourceSvg.closest(".katex")
    ) {
        targetSvg.setAttribute("data-rc-remove", "1");
        return;
    }

    if (!targetSvg.getAttribute("xmlns")) {
        targetSvg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    }
    if (!targetSvg.getAttribute("viewBox") && rect.width > 0 && rect.height > 0) {
        targetSvg.setAttribute("viewBox", `0 0 ${rect.width} ${rect.height}`);
    }
    if (rect.width > 0 && rect.height > 0) {
        targetSvg.setAttribute("width", String(Math.round(rect.width)));
        targetSvg.setAttribute("height", String(Math.round(rect.height)));
        targetSvg.style.width = `${Math.round(rect.width)}px`;
    }
    targetSvg.style.maxWidth = "100%";
    targetSvg.style.height = "auto";
    targetSvg.style.display = "block";
    targetSvg.style.margin = "12px 0";

    copySvgStyles(sourceSvg, targetSvg, bgIsDark);
}

async function fetchExternalText(url) {
    const cacheKey = `text:${url}`;
    if (_resourceCache.has(cacheKey)) return _resourceCache.get(cacheKey);

    let result = null;
    try {
        const res = await fetch(url);
        if (res.ok) result = await res.text();
    } catch {
        // Fallback to background worker fetch.
    }

    if (
        !result &&
        typeof chrome !== "undefined" &&
        chrome.runtime &&
        chrome.runtime.sendMessage
    ) {
        try {
            const bgRes = await chrome.runtime.sendMessage({
                action: "FETCH_TEXT",
                url
            });
            if (bgRes && bgRes.ok) result = bgRes.text;
        } catch {
            // Ignore background fetch failures.
        }
    }

    _resourceCache.set(cacheKey, result);
    return result;
}

async function fetchExternalDataUrl(url) {
    const cacheKey = `data:${url}`;
    if (_resourceCache.has(cacheKey)) return _resourceCache.get(cacheKey);

    let result = null;
    try {
        const res = await fetch(url);
        if (res.ok) {
            const blob = await res.blob();
            result = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            });
        }
    } catch {
        // Fallback to background worker fetch.
    }

    if (
        !result &&
        typeof chrome !== "undefined" &&
        chrome.runtime &&
        chrome.runtime.sendMessage
    ) {
        try {
            const bgRes = await chrome.runtime.sendMessage({
                action: "FETCH_DATA_URL",
                url
            });
            if (bgRes && bgRes.ok) result = bgRes.dataUrl;
        } catch {
            // Ignore background fetch failures.
        }
    }

    _resourceCache.set(cacheKey, result);
    return result;
}

function extractKatexBlocksFromCssText(cssText, baseUrl) {
    const chunks = [];
    let i = 0;
    const len = cssText.length;

    while (i < len) {
        const braceOpen = cssText.indexOf("{", i);
        if (braceOpen === -1) break;

        const prelude = cssText.slice(i, braceOpen).trim();
        let depth = 1;
        let j = braceOpen + 1;
        while (j < len && depth > 0) {
            if (cssText[j] === "{") depth++;
            else if (cssText[j] === "}") depth--;
            j++;
        }

        const block = cssText.slice(i, j).trim();
        if (/^@font-face\b/i.test(prelude) && /KaTeX_/i.test(block)) {
            chunks.push(block);
        } else if (
            /^@(media|layer|supports)\b/i.test(prelude) &&
            /\.katex|KaTeX_/i.test(block)
        ) {
            const inner = cssText.slice(braceOpen + 1, j - 1);
            const nested = extractKatexBlocksFromCssText(inner, baseUrl);
            if (nested.css) chunks.push(nested.css);
        } else if (/\.katex/i.test(prelude)) {
            chunks.push(block);
        }

        i = j;
    }

    if (chunks.length === 0) return { css: "", fontUrls: [] };

    let combined = chunks.join("\n");
    const fontUrls = new Set();

    combined = combined.replace(/url\((['"]?)([^'")]+)\1\)/gi, (full, q, rawUrl) => {
        if (rawUrl.startsWith("data:")) return full;
        try {
            const abs = new URL(rawUrl, baseUrl || location.href).href;
            fontUrls.add(abs);
            return `url("${abs}")`;
        } catch {
            return full;
        }
    });

    return { css: combined, fontUrls: [...fontUrls] };
}

async function extractAndInlineKatexCss() {
    const collectedCss = [];
    const allFontUrls = new Set();

    for (const sheet of document.styleSheets) {
        let rulesText = "";
        const baseHref = sheet.href || location.href;

        try {
            const cssRules = sheet.cssRules;
            if (cssRules) {
                const matched = [];
                for (const rule of cssRules) {
                    const t = rule.cssText || "";
                    if (t.includes(".katex") || t.includes("KaTeX_")) {
                        matched.push(t);
                    }
                }
                rulesText = matched.join("\n");
            }
        } catch {
            if (sheet.href) {
                const rawCss = await fetchExternalText(sheet.href);
                if (rawCss && (rawCss.includes(".katex") || rawCss.includes("KaTeX_"))) {
                    rulesText = rawCss;
                }
            }
        }

        if (rulesText) {
            const { css, fontUrls } = extractKatexBlocksFromCssText(rulesText, baseHref);
            if (css) {
                collectedCss.push(css);
                fontUrls.forEach(u => allFontUrls.add(u));
            }
        }
    }

    let finalCss = collectedCss.join("\n");
    if (!finalCss) return { css: "", hasFonts: false };

    const woff2Urls = [...allFontUrls].filter(u => /\.woff2(\?|$)/i.test(u));
    let inlinedCount = 0;

    await Promise.all(
        woff2Urls.map(async url => {
            const dataUrl = await fetchExternalDataUrl(url);
            if (dataUrl) {
                finalCss = finalCss.split(url).join(dataUrl);
                inlinedCount++;
            }
        })
    );

    const hasFonts =
        woff2Urls.length > 0 &&
        inlinedCount === woff2Urls.length &&
        /\.katex\b/.test(finalCss);

    return { css: finalCss, hasFonts };
}

async function normalizeMathElements(root) {
    const katexContainers = [...root.querySelectorAll(".katex-display, .katex")];
    if (katexContainers.length === 0) {
        root.querySelectorAll("math").forEach(mathEl => mathEl.removeAttribute("style"));
        return "";
    }

    const { css: katexCss, hasFonts } = await extractAndInlineKatexCss();

    if (hasFonts && katexCss) {
        root.querySelectorAll(".katex .katex-mathml").forEach(el => {
            el.style.cssText =
                "position:absolute;clip:rect(1px,1px,1px,1px);padding:0;border:0;height:1px;width:1px;overflow:hidden;";
        });
        return katexCss;
    }

    // Fallback: promote semantic MathML (<math>) so equations render cleanly without overlapping glyphs.
    for (const node of katexContainers) {
        if (!node.isConnected) continue;
        const isDisplay =
            node.classList.contains("katex-display") ||
            Boolean(node.closest(".katex-display"));
        const mathEl = node.querySelector(".katex-mathml math, math");
        if (mathEl) {
            const cleanMath = mathEl.cloneNode(true);
            cleanMath.removeAttribute("style");
            if (isDisplay) {
                cleanMath.setAttribute("display", "block");
            }
            node.replaceWith(cleanMath);
        }
    }

    root.querySelectorAll("math").forEach(mathEl => mathEl.removeAttribute("style"));
    return "";
}

function processVisualAndSemanticNodes(source, target, parentBgIsDark = false, insideCode = false) {
    if (
        source.nodeType !== Node.ELEMENT_NODE ||
        target.nodeType !== Node.ELEMENT_NODE
    ) {
        return;
    }

    const tag = source.tagName;

    // Preserve MathML and KaTeX untouched internally; only set clean ink color on container.
    if (
        tag === "MATH" ||
        source.classList.contains("katex") ||
        source.classList.contains("katex-display") ||
        source.classList.contains("katex-mathml")
    ) {
        target.style.color = "#1f2937";
        return;
    }

    // Convert Canvas charts to PNG images.
    if (tag === "CANVAS") {
        preserveCanvasAsImage(source, target);
        return;
    }

    // Preserve SVG charts & diagrams (and drop tiny decorative UI icons).
    if (tag === "svg" || tag === "SVG") {
        preserveSvgChart(source, target, parentBgIsDark);
        return;
    }

    // Strip all original Tailwind layout classes & inline style clutter on normal elements
    // so ChatGPT's external layout wrappers never collide or overlap in standalone/PDF view.
    target.removeAttribute("style");

    const styles = getComputedStyle(source);

    // Hide invisible or decorative aria-hidden overlays.
    if (
        styles.display === "none" ||
        styles.visibility === "hidden" ||
        (source.getAttribute("aria-hidden") === "true" &&
            !source.classList.contains("katex-html") &&
            !source.closest(".katex") &&
            !insideCode)
    ) {
        target.setAttribute("data-rc-remove", "1");
        return;
    }

    const isCodeBlock = insideCode || tag === "PRE" || tag === "CODE";

    // Style <pre> code cards faithfully (preserving light or dark theme from source ChatGPT).
    if (tag === "PRE") {
        const bgRgba = colorToRgba(styles.getPropertyValue("background-color"));
        const innerCode = source.querySelector("code");
        const codeBgRgba = innerCode
            ? colorToRgba(getComputedStyle(innerCode).getPropertyValue("background-color"))
            : null;
        const effectiveBg =
            bgRgba && bgRgba.a > 0.2 ? bgRgba : codeBgRgba && codeBgRgba.a > 0.2 ? codeBgRgba : null;
        const preIsDark = Boolean(effectiveBg && getLuminance(effectiveBg) < 0.35);

        target.className = preIsDark ? "rc-pre rc-pre-dark" : "rc-pre rc-pre-light";

        const originalChildren = source.childNodes;
        const copiedChildren = [...target.childNodes];
        for (let i = 0; i < originalChildren.length; i++) {
            if (copiedChildren[i]) {
                processVisualAndSemanticNodes(
                    originalChildren[i],
                    copiedChildren[i],
                    preIsDark,
                    true
                );
            }
        }
        return;
    }

    // Preserve syntax-highlighting colors, bold, italic inside code blocks.
    if (insideCode) {
        const colorVal = styles.getPropertyValue("color");
        const fw = styles.getPropertyValue("font-weight");
        const fs = styles.getPropertyValue("font-style");

        if (tag === "SPAN") {
            target.style.color = normalizeColorForBackground(
                colorVal,
                parentBgIsDark,
                "#1f2328",
                "#e6edf3"
            );
            if (fw && fw !== "400" && fw !== "normal") {
                target.style.fontWeight = fw;
            }
            if (fs && fs !== "normal") {
                target.style.fontStyle = fs;
            }
        } else if (tag === "DIV" && !source.querySelector("code")) {
            // Code block language label header (e.g. "python", "javascript")
            const txt = (source.textContent || "").trim();
            if (txt && txt.length <= 40) {
                target.className = "rc-code-header";
            } else if (!txt && !source.querySelector("img, svg, canvas")) {
                target.setAttribute("data-rc-remove", "1");
            }
        }

        const originalChildren = source.childNodes;
        const copiedChildren = [...target.childNodes];
        for (let i = 0; i < originalChildren.length; i++) {
            if (copiedChildren[i]) {
                processVisualAndSemanticNodes(
                    originalChildren[i],
                    copiedChildren[i],
                    parentBgIsDark,
                    true
                );
            }
        }
        return;
    }

    // Preserve table cell text alignment (left/center/right).
    if (tag === "TH" || tag === "TD") {
        const ta = styles.getPropertyValue("text-align");
        if (ta && ta !== "start") {
            target.style.textAlign = ta;
        }
    }

    // Preserve explicit inline emphasis & custom accent colors on spans/marks.
    if (tag === "SPAN" || tag === "MARK") {
        const fw = styles.getPropertyValue("font-weight");
        const fs = styles.getPropertyValue("font-style");
        const td = styles.getPropertyValue("text-decoration-line");
        if (fw && Number(fw) >= 600) target.style.fontWeight = fw;
        if (fs && fs !== "normal") target.style.fontStyle = fs;
        if (td && td !== "none") target.style.textDecoration = td;
    }

    if (tag === "MARK") {
        const bg = styles.getPropertyValue("background-color");
        const bgRgba = colorToRgba(bg);
        if (bgRgba && bgRgba.a > 0.2) {
            target.style.backgroundColor = `rgba(${bgRgba.r}, ${bgRgba.g}, ${bgRgba.b}, ${Number(bgRgba.a.toFixed(3))})`;
        }
    }

    // Keep clean class hooks for .katex / .katex-display / .katex-html, strip ChatGPT Tailwind classes elsewhere.
    if (
        !target.classList.contains("katex") &&
        !target.classList.contains("katex-display") &&
        !target.classList.contains("katex-html") &&
        !target.classList.contains("katex-mathml")
    ) {
        target.removeAttribute("class");
    }

    const originalChildren = source.childNodes;
    const copiedChildren = [...target.childNodes];

    for (let i = 0; i < originalChildren.length; i++) {
        if (copiedChildren[i]) {
            processVisualAndSemanticNodes(
                originalChildren[i],
                copiedChildren[i],
                parentBgIsDark,
                isCodeBlock
            );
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
            img.style.display = "block";
            img.style.margin = "12px 0";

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
        '[data-rc-remove="1"], script, noscript, [data-testid*="copy"], ' +
            '[data-testid*="vote"], [aria-label="Copy"], ' +
            '[aria-label="Copy code"], [aria-label*="Read aloud"], ' +
            '[aria-label*="Good response"], [aria-label*="Bad response"]'
    ).forEach(element => element.remove());

    root.querySelectorAll("button").forEach(btn => {
        if (btn.querySelector("img, canvas, table, pre, math")) {
            btn.replaceWith(...btn.childNodes);
        } else {
            btn.remove();
        }
    });

    root.querySelectorAll("*").forEach(el => {
        const cls = typeof el.className === "string" ? el.className : "";
        if (/\bsr-only\b/.test(cls)) {
            el.remove();
        }
    });

    // Remove "ChatGPT said:" if it survived without .sr-only class
    root.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach(h => {
        const t = (h.textContent || "").trim().toLowerCase();
        if (t === "chatgpt said:" || t === "chatgpt said") {
            h.remove();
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
    const directSelectors = [
        RESPONSE_SELECTOR,
        '[data-turn="assistant"]',
        ".agent-turn"
    ];
    for (const selector of directSelectors) {
        const valid = querySelectorAllDeep(selector).filter(
            el => !isInsideChromeOrUser(el) && hasMeaningfulContent(el)
        );
        if (valid.length > 0) {
            return valid[valid.length - 1];
        }
    }

    const byHeading = findByChatGptHeading();
    if (byHeading) return byHeading;

    const fallbackSelectors = [
        '[data-testid*="assistant"]',
        "[data-message-id]",
        ".markdown.prose",
        ".markdown",
        ".prose",
        'main [class*="markdown"]',
        'main [class*="prose"]',
        '[data-testid*="message"]',
        'article[data-testid^="conversation-turn-"]',
        '[data-testid^="conversation-turn-"]',
        "main article",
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

    // Priority 5: Generic logged-out / incognito <main> rich response turn heuristic
    const mainEl = document.querySelector('main, [role="main"]') || document.body;
    if (mainEl) {
        const isDisclaimer = txt =>
            /chatgpt can make mistakes|terms of use|privacy policy|log in|sign up/i.test(
                txt
            ) && txt.length < 240;

        const isValidContentEl = el => {
            if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
            if (isInsideChromeOrUser(el)) return false;
            if (
                el.closest(
                    "form, nav, header, footer, [contenteditable='true'], [role='dialog']"
                )
            ) {
                return false;
            }
            if (el.querySelector("form, textarea, [contenteditable='true']")) {
                return false;
            }
            if (!hasMeaningfulContent(el)) return false;
            const txt = (el.textContent || "").trim();
            if (txt.length < 2 && !el.querySelector("img, canvas, svg, math")) {
                return false;
            }
            if (isDisclaimer(txt)) return false;
            return true;
        };

        const contentLeaves = [
            ...mainEl.querySelectorAll(
                "p, ul, ol, table, pre, math, canvas, img, h1, h2, h3, h4"
            )
        ].filter(isValidContentEl);

        if (contentLeaves.length > 0) {
            let current = contentLeaves[contentLeaves.length - 1];

            while (
                current.parentElement &&
                current.parentElement !== mainEl &&
                current.parentElement !== document.body
            ) {
                const parent = current.parentElement;
                if (
                    parent.querySelector("form, textarea, [contenteditable='true']") ||
                    parent.matches("form, nav, header, footer")
                ) {
                    break;
                }
                const cls = typeof parent.className === "string" ? parent.className : "";
                if (/\b(justify-end|items-end|self-end|ml-auto)\b/.test(cls)) {
                    break;
                }
                const ps = getComputedStyle(parent);
                if (
                    (ps.overflowY === "auto" || ps.overflowY === "scroll") &&
                    parent.children.length >= 2
                ) {
                    break;
                }
                const sizableChildren = [...parent.children].filter(
                    ch =>
                        !ch.matches("form, nav, header, footer") &&
                        hasMeaningfulContent(ch) &&
                        (ch.textContent || "").trim().length >= 15
                );
                if (
                    sizableChildren.length >= 2 &&
                    (current.textContent || "").trim().length >= 30 &&
                    current.querySelector("p, ul, ol, table, pre, math, canvas, img")
                ) {
                    const hasSeparateTurnSibling = sizableChildren.some(ch => {
                        if (ch === current) return false;
                        const cCls = typeof ch.className === "string" ? ch.className : "";
                        return (
                            /\b(justify-end|items-end|self-end|ml-auto)\b/.test(cCls) ||
                            Boolean(ch.querySelector('[data-message-author-role="user"]'))
                        );
                    });
                    if (hasSeparateTurnSibling) {
                        break;
                    }
                }
                current = parent;
            }

            if (hasMeaningfulContent(current)) {
                return current;
            }
        }
    }

    return null;
}

async function captureAnswer() {
    let original = findLatestAssistantElement();

    if (!original) {
        const roles = querySelectorAllDeep("[data-message-author-role]")
            .map(el => el.getAttribute("data-message-author-role"))
            .join(",");
        const turns = querySelectorAllDeep(
            '[data-testid^="conversation-turn-"]'
        ).length;
        const articles = querySelectorAllDeep("article").length;
        const mainEl = document.querySelector('main, [role="main"]');
        const mainLen = mainEl ? (mainEl.textContent || "").trim().length : 0;
        throw new Error(
            `No assistant answer found on ${location.hostname || "this page"} (roles=[${roles || "none"}], turns=${turns}, articles=${articles}, mainLen=${mainLen}). Wait for ChatGPT to finish replying or highlight the answer and try again.`
        );
    }

    // Prefer the clean prose/markdown block inside the turn if it holds all main content,
    // avoiding ChatGPT's outer avatar/action-row grid/flex wrappers.
    const innerMarkdown = original.querySelector(".markdown.prose, .markdown");
    if (
        innerMarkdown &&
        innerMarkdown !== original &&
        hasMeaningfulContent(innerMarkdown)
    ) {
        const extraMediaOutside = [...original.querySelectorAll("img, canvas, svg")].some(
            m => {
                if (innerMarkdown.contains(m)) return false;
                const r = m.getBoundingClientRect();
                return r.width > 36 && r.height > 36;
            }
        );
        if (!extraMediaOutside) {
            original = innerMarkdown;
        }
    }

    const clone = original.cloneNode(true);

    // Strip ChatGPT UI layout wrappers & preserve semantic structure, syntax colors, canvas & SVG charts.
    processVisualAndSemanticNodes(original, clone, false, false);

    // Embed accessible & authenticated images.
    await embedImages(original, clone);

    // Remove buttons, hidden flags, and "ChatGPT said:" headings.
    removeUnwantedControls(clone);

    // Inline KaTeX CSS & woff2 fonts if 100% available, otherwise promote clean native MathML.
    const extraKatexCss = await normalizeMathElements(clone);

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
    font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: 15px;
    line-height: 1.65;
    color: #1f2937;
    background: #ffffff;
    max-width: 820px;
    margin: 28px auto;
    padding: 20px;
    overflow-wrap: break-word;
  }
  h1, h2, h3, h4, h5, h6 {
    color: #111827;
    font-weight: 600;
    line-height: 1.3;
    margin: 1.25em 0 0.5em;
    break-after: avoid;
    page-break-after: avoid;
  }
  h1 { font-size: 1.65em; }
  h2 { font-size: 1.35em; }
  h3 { font-size: 1.15em; }
  h4 { font-size: 1.05em; }
  p {
    margin: 0.7em 0;
  }
  ul, ol {
    margin: 0.7em 0;
    padding-left: 1.65em;
  }
  ul {
    list-style-type: disc;
  }
  ol {
    list-style-type: decimal;
  }
  li {
    margin: 0.35em 0;
  }
  li > p {
    margin: 0.25em 0;
  }
  a {
    color: #1d4ed8;
    text-decoration: underline;
  }
  strong, b {
    font-weight: 600;
    color: #111827;
  }
  em, i {
    font-style: italic;
  }
  hr {
    border: 0;
    border-top: 1px solid #e2e8f0;
    margin: 1.4em 0;
  }
  blockquote {
    border-left: 4px solid #cbd5e1;
    margin: 1em 0;
    padding: 0.25em 0 0.25em 1em;
    color: #334155;
  }
  img, canvas, svg:not(.katex svg) {
    max-width: 100%;
    height: auto;
    display: block;
    margin: 12px 0;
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
    padding: 8px 12px;
    text-align: left;
    vertical-align: top;
    word-break: break-word;
  }
  th {
    background-color: #f1f5f9;
    font-weight: 600;
    color: #0f172a;
  }
  thead {
    display: table-header-group;
  }
  tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  pre, pre.rc-pre {
    border-radius: 8px;
    margin: 14px 0;
    padding: 0;
    overflow-x: visible;
    white-space: normal;
    font-size: 13px;
    line-height: 1.5;
  }
  pre.rc-pre-light, pre:not(.rc-pre-dark) {
    background: #f6f8fa;
    color: #1f2328;
    border: 1px solid #d0d7de;
  }
  pre.rc-pre-dark {
    background: #161b22;
    color: #e6edf3;
    border: 1px solid #30363d;
  }
  pre .rc-code-header {
    padding: 7px 14px;
    font-family: ui-sans-serif, system-ui, sans-serif;
    font-size: 12px;
    font-weight: 600;
    text-transform: lowercase;
    border-bottom: 1px solid rgba(148, 163, 184, 0.25);
  }
  pre.rc-pre-light .rc-code-header {
    background: #eaeef2;
    color: #475569;
  }
  pre.rc-pre-dark .rc-code-header {
    background: #21262d;
    color: #cbd5e1;
  }
  pre code {
    display: block;
    padding: 12px 14px;
    background: transparent;
    color: inherit;
    white-space: pre-wrap;
    word-break: break-word;
  }
  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 0.9em;
  }
  :not(pre) > code {
    background: #f1f5f9;
    color: #0f172a;
    padding: 2px 5px;
    border-radius: 4px;
  }
  math {
    font-family: "Cambria Math", "Latin Modern Math", "STIX Two Math", serif;
    font-size: 1.06em;
  }
  math[display="block"] {
    display: block;
    margin: 14px auto;
    text-align: center;
    font-size: 1.15em;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .katex {
    line-height: 1.2 !important;
    text-indent: 0;
  }
  .katex, .katex * {
    box-sizing: content-box;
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
