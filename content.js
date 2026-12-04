(() => {
const RESPONSE_SELECTOR = '[data-message-author-role="assistant"]';

const SKIP_STYLE_PROPS = new Set([
    "position",
    "inset",
    "inset-block",
    "inset-inline",
    "top",
    "right",
    "bottom",
    "left",
    "z-index",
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

const KEEP_LAYOUT_AND_TEXT_PROPS = [
    // Display, Flex & Grid layout
    "display",
    "box-sizing",
    "flex-direction",
    "flex-wrap",
    "justify-content",
    "align-items",
    "align-content",
    "align-self",
    "flex-grow",
    "flex-shrink",
    "flex-basis",
    "gap",
    "row-gap",
    "column-gap",
    "grid-template-columns",
    "grid-template-rows",
    "grid-column",
    "grid-row",
    "vertical-align",
    // Spacing
    "margin-top",
    "margin-right",
    "margin-bottom",
    "margin-left",
    "padding-top",
    "padding-right",
    "padding-bottom",
    "padding-left",
    // Borders & Radii
    "border-top-width",
    "border-top-style",
    "border-top-color",
    "border-right-width",
    "border-right-style",
    "border-right-color",
    "border-bottom-width",
    "border-bottom-style",
    "border-bottom-color",
    "border-left-width",
    "border-left-style",
    "border-left-color",
    "border-top-left-radius",
    "border-top-right-radius",
    "border-bottom-right-radius",
    "border-bottom-left-radius",
    "border-collapse",
    "border-spacing",
    "box-shadow",
    // Typography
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
    "overflow-wrap",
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

function normalizeColorForBackground(colorStr, bgIsDark, fallbackLightInk = "#1f2937", fallbackDarkInk = "#f1f5f9") {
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

function normalizeBorderColor(colorStr, bgIsDark) {
    const rgb = colorToRgba(colorStr);
    if (!rgb || rgb.a < 0.05) return colorStr;
    const lum = getLuminance(rgb);
    if (!bgIsDark && lum > 0.88) {
        return "rgba(203, 213, 225, 0.9)";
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
        targetCanvas.replaceWith(image);
        return true;
    } catch {
        return false;
    }
}

function preserveSvgChart(sourceSvg, targetSvg, bgIsDark) {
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
        if (
            /^@font-face\b/i.test(prelude) &&
            /KaTeX_/i.test(block)
        ) {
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

    let inlinedCount = 0;
    await Promise.all(
        [...allFontUrls].map(async url => {
            if (!/\.woff2?(\?|$)/i.test(url)) return;
            const dataUrl = await fetchExternalDataUrl(url);
            if (dataUrl) {
                finalCss = finalCss.split(url).join(dataUrl);
                inlinedCount++;
            }
        })
    );

    const hasFonts =
        inlinedCount >= Math.min(2, Math.max(1, allFontUrls.size)) &&
        inlinedCount > 0 &&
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
        // KaTeX fonts & CSS are embedded: keep exact ChatGPT KaTeX visual rendering and ensure .katex-mathml stays hidden.
        root.querySelectorAll(".katex .katex-mathml").forEach(el => {
            el.style.cssText =
                "position:absolute;clip:rect(1px,1px,1px,1px);padding:0;border:0;height:1px;width:1px;overflow:hidden;";
        });
        return katexCss;
    }

    // Fallback when KaTeX webfonts cannot be fetched: promote clean semantic MathML so equations never scramble or double up.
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

function copyComputedStyles(source, target, parentBgIsDark = false, insideCode = false) {
    if (
        source.nodeType !== Node.ELEMENT_NODE ||
        target.nodeType !== Node.ELEMENT_NODE
    ) {
        return;
    }

    const tag = source.tagName;

    // Never overwrite internal MathML or KaTeX tree layout with pixel styles; only normalize base ink color.
    if (
        tag === "MATH" ||
        source.classList.contains("katex") ||
        source.classList.contains("katex-display") ||
        source.classList.contains("katex-mathml")
    ) {
        const mathColor = getComputedStyle(source).getPropertyValue("color");
        target.style.color = normalizeColorForBackground(mathColor, parentBgIsDark);
        return;
    }

    // Convert Canvas charts to PNG images.
    if (tag === "CANVAS") {
        preserveCanvasAsImage(source, target);
        return;
    }

    // Preserve SVG charts & diagrams with vector styling.
    if (tag === "svg" || tag === "SVG") {
        preserveSvgChart(source, target, parentBgIsDark);
        return;
    }

    const isCodeBlock = insideCode || tag === "PRE" || tag === "CODE";
    const styles = getComputedStyle(source);

    // Skip decorative non-content overlays that would overlap prose when flattened.
    if (
        source.getAttribute("aria-hidden") === "true" &&
        !source.classList.contains("katex-html") &&
        !source.closest(".katex") &&
        !isCodeBlock
    ) {
        target.setAttribute("data-rc-remove", "1");
        return;
    }

    // Determine effective background (preserving dark code blocks/headers/cards while keeping transparent prose on white paper).
    let currentBgIsDark = parentBgIsDark;
    const bgStr = styles.getPropertyValue("background-color");
    const bgRgba = colorToRgba(bgStr);
    const isOuterRoot =
        source.matches &&
        (source.matches(RESPONSE_SELECTOR) ||
            source.matches('[data-turn="assistant"]') ||
            source.matches(".agent-turn"));

    if (!isOuterRoot && bgRgba && bgRgba.a > 0.25) {
        const bgLum = getLuminance(bgRgba);
        target.style.setProperty(
            "background-color",
            `rgba(${bgRgba.r}, ${bgRgba.g}, ${bgRgba.b}, ${Number(bgRgba.a.toFixed(3))})`
        );
        currentBgIsDark = bgLum < 0.35;
    } else {
        target.style.removeProperty("background-color");
    }

    const bgImage = styles.getPropertyValue("background-image");
    if (bgImage && bgImage !== "none") {
        target.style.setProperty("background-image", bgImage);
    }

    const fontSizePx = parseFloat(styles.getPropertyValue("font-size")) || 15;

    // Copy layout, spacing, borders, and typography faithfully without overlap-causing values.
    for (const prop of KEEP_LAYOUT_AND_TEXT_PROPS) {
        const val = styles.getPropertyValue(prop);
        if (!val) continue;

        if (prop === "font-size" && val === "0px") {
            continue;
        }
        if (prop === "line-height") {
            const lhPx = parseFloat(val);
            if (!Number.isNaN(lhPx) && lhPx < fontSizePx * 1.18) {
                target.style.setProperty("line-height", "1.45");
                continue;
            }
        }
        if (prop.startsWith("margin-") && parseFloat(val) < 0) {
            target.style.setProperty(prop, "0px");
            continue;
        }
        if (prop === "white-space") {
            if (tag === "PRE") {
                target.style.setProperty("white-space", "pre-wrap");
            } else if (val === "nowrap" || val === "pre") {
                target.style.setProperty("white-space", isCodeBlock ? "pre-wrap" : "normal");
            } else {
                target.style.setProperty(prop, val);
            }
            continue;
        }
        if (prop.endsWith("-color") && prop.startsWith("border-")) {
            target.style.setProperty(prop, normalizeBorderColor(val, currentBgIsDark));
            continue;
        }
        if (prop === "display" && val === "none") {
            target.style.setProperty(prop, val);
            continue;
        }
        target.style.setProperty(prop, val);
    }

    // Normalize text color against current container background (keeps dark code block syntax colors!).
    const textColor = styles.getPropertyValue("color");
    target.style.setProperty(
        "color",
        normalizeColorForBackground(
            textColor,
            currentBgIsDark,
            isCodeBlock ? "#1f2328" : "#1f2937",
            "#ececec"
        )
    );

    // Handle dimensions safely: never lock text elements to tiny fixed pixel heights/widths.
    if (tag === "HR") {
        target.style.width = "100%";
        target.style.height = "0";
    } else if (tag === "TABLE") {
        target.style.width = "100%";
        target.style.maxWidth = "100%";
    } else if (tag === "PRE") {
        target.style.width = "100%";
        target.style.maxWidth = "100%";
        target.style.overflowX = "visible";
    } else {
        target.style.removeProperty("width");
        target.style.removeProperty("height");
        target.style.maxWidth = "100%";
        target.style.minWidth = "0";
    }

    const displayVal = styles.getPropertyValue("display");
    if (displayVal === "flex" || displayVal === "inline-flex") {
        if (styles.getPropertyValue("flex-direction").startsWith("row")) {
            target.style.flexWrap = "wrap";
        }
    }

    // Ensure overflow never clips wide tables or code in PDF print.
    target.style.overflow = "visible";
    target.style.overflowX = "visible";
    target.style.overflowY = "visible";

    // Ensure elements aren't hidden by animations or gradient text clips.
    target.style.removeProperty("opacity");
    target.style.removeProperty("visibility");
    target.style.removeProperty("-webkit-text-fill-color");
    target.style.removeProperty("background-clip");
    target.style.removeProperty("-webkit-background-clip");

    for (const skipProp of SKIP_STYLE_PROPS) {
        target.style.removeProperty(skipProp);
    }

    const original = source.childNodes;
    const copied = [...target.childNodes];

    for (let i = 0; i < original.length; i++) {
        if (copied[i]) {
            copyComputedStyles(original[i], copied[i], currentBgIsDark, isCodeBlock);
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
        '[data-rc-remove="1"], script, noscript, [data-testid*="copy"], ' +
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

    // Remove ChatGPT screen-reader-only "ChatGPT said:" label from exported document.
    root.querySelectorAll(".sr-only").forEach(el => {
        const t = (el.textContent || "").trim().toLowerCase();
        if (t.startsWith("chatgpt said")) {
            el.remove();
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

        // Find the last substantial content leaf (paragraph, list, table, code, math, canvas, image, heading)
        const contentLeaves = [
            ...mainEl.querySelectorAll(
                "p, ul, ol, table, pre, math, canvas, img, h1, h2, h3, h4"
            )
        ].filter(isValidContentEl);

        if (contentLeaves.length > 0) {
            let current = contentLeaves[contentLeaves.length - 1];

            // Walk up to the turn container (stop before wrapping the whole thread or <form>)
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
                // Stop if parent is the scrollable conversation thread containing multiple distinct turn blocks
                const ps = getComputedStyle(parent);
                if (
                    (ps.overflowY === "auto" || ps.overflowY === "scroll") &&
                    parent.children.length >= 2
                ) {
                    break;
                }
                // Stop if parent has multiple sizable children and current already captures a rich multi-element turn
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
                    // Check if a sibling looks like a separate prompt/turn (e.g. user bubble or earlier turn)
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
    const original = findLatestAssistantElement();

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

    const clone = original.cloneNode(true);

    // Copy layout, spacing, flex/grid, borders, dark-code surfaces, canvas charts, and SVG diagrams.
    copyComputedStyles(original, clone, false, false);

    // Embed accessible & authenticated images before stripping controls.
    await embedImages(original, clone);

    // Strip ChatGPT action buttons & scripts.
    removeUnwantedControls(clone);

    // Inline KaTeX CSS & woff2 fonts when accessible, or promote clean MathML fallback.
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
    max-width: 820px;
    margin: 28px auto;
    padding: 20px;
    line-height: 1.65;
    color: #1f2937;
    background: #ffffff;
  }
  img, canvas, svg:not(.katex svg) {
    max-width: 100%;
    height: auto;
  }
  .katex, .katex * {
    box-sizing: content-box;
  }
  img, svg, figure {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  h1, h2, h3, h4 {
    break-after: avoid;
    page-break-after: avoid;
  }
  table {
    border-collapse: collapse;
    width: 100%;
  }
  th, td {
    border: 1px solid #cbd5e1;
    padding: 8px 10px;
    text-align: left;
    vertical-align: top;
    word-break: break-word;
  }
  thead {
    display: table-header-group;
  }
  tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  pre {
    white-space: pre-wrap;
    word-break: break-word;
    overflow-x: visible;
  }
  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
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
