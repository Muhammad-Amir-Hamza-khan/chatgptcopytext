(() => {
const RESPONSE_SELECTOR = '[data-message-author-role="assistant"]';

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

function isPageDarkMode() {
    const html = document.documentElement;
    if (
        html.classList.contains("dark") ||
        html.getAttribute("data-theme") === "dark" ||
        document.body.classList.contains("dark")
    ) {
        return true;
    }
    const bg = colorToRgba(getComputedStyle(document.body).backgroundColor);
    if (bg && bg.a > 0.2 && getLuminance(bg) < 0.35) return true;
    const htmlBg = colorToRgba(getComputedStyle(html).backgroundColor);
    return Boolean(htmlBg && htmlBg.a > 0.2 && getLuminance(htmlBg) < 0.35);
}

function findEffectiveDarkBg(el) {
    let cur = el;
    while (cur && cur.nodeType === Node.ELEMENT_NODE) {
        const bg = colorToRgba(getComputedStyle(cur).backgroundColor);
        if (bg && bg.a > 0.3 && getLuminance(bg) < 0.35) {
            return `rgba(${bg.r}, ${bg.g}, ${bg.b}, ${Number(bg.a.toFixed(3))})`;
        }
        cur = cur.parentElement;
    }
    return null;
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

function resolveCssUrls(cssText, baseUrl) {
    const katexFontUrls = new Set();
    const resolved = cssText.replace(
        /url\((['"]?)([^'")]+)\1\)/gi,
        (full, q, rawUrl) => {
            if (!rawUrl || rawUrl.startsWith("data:") || rawUrl.startsWith("#")) {
                return full;
            }
            try {
                const abs = new URL(rawUrl, baseUrl || location.href).href;
                if (/KaTeX_.*\.woff2(\?|$)/i.test(abs)) {
                    katexFontUrls.add(abs);
                }
                return `url("${abs}")`;
            } catch {
                return full;
            }
        }
    );
    return { css: resolved, katexFontUrls: [...katexFontUrls] };
}

async function resolveCssImports(cssText, baseUrl, depth = 0) {
    if (!cssText || depth > 2) return cssText;
    const importRegex = /@import\s+(?:url\(\s*(['"]?)([^'")]+)\1\s*\)|(['"])([^'"]+)\3)\s*([^;]*);/gi;
    const matches = [...cssText.matchAll(importRegex)];
    if (matches.length === 0) return cssText;

    let out = cssText;
    for (const m of matches) {
        const fullStmt = m[0];
        const rawHref = (m[2] || m[4] || "").trim();
        const mediaCond = (m[5] || "").trim();
        if (!rawHref) continue;
        try {
            const absUrl = new URL(rawHref, baseUrl || location.href).href;
            const imported = await fetchExternalText(absUrl);
            if (!imported) continue;
            const nested = await resolveCssImports(imported, absUrl, depth + 1);
            const wrapped = mediaCond ? `@media ${mediaCond} {\n${nested}\n}` : nested;
            out = out.replace(fullStmt, wrapped);
        } catch {
            // Leave unresolvable @import intact.
        }
    }
    return out;
}

async function extractPageStylesheets() {
    const cssParts = [];
    const allKatexFonts = new Set();

    for (const sheet of document.styleSheets) {
        if (sheet.disabled) continue;
        const mediaText =
            sheet.media && sheet.media.mediaText
                ? sheet.media.mediaText.trim()
                : "";
        if (mediaText.toLowerCase() === "print") continue;

        const baseHref = sheet.href || location.href;
        let rawCss = "";

        try {
            const rules = sheet.cssRules;
            if (rules) {
                rawCss = [...rules].map(r => r.cssText).join("\n");
                if (
                    mediaText &&
                    mediaText.toLowerCase() !== "all" &&
                    mediaText.toLowerCase() !== "screen"
                ) {
                    rawCss = `@media ${mediaText} {\n${rawCss}\n}`;
                }
            }
        } catch {
            if (sheet.href) {
                const fetched = await fetchExternalText(sheet.href);
                if (fetched) {
                    rawCss =
                        mediaText &&
                        mediaText.toLowerCase() !== "all" &&
                        mediaText.toLowerCase() !== "screen"
                            ? `@media ${mediaText} {\n${fetched}\n}`
                            : fetched;
                }
            }
        }

        if (!rawCss) continue;

        rawCss = await resolveCssImports(rawCss, baseHref, 0);

        // Disable OS dark-mode media queries so PDF/export always renders in clean light mode.
        rawCss = rawCss.replace(
            /\(\s*prefers-color-scheme\s*:\s*dark\s*\)/gi,
            "(prefers-color-scheme: __rc_disabled__)"
        );

        const { css, katexFontUrls } = resolveCssUrls(rawCss, baseHref);
        cssParts.push(css);
        katexFontUrls.forEach(u => allKatexFonts.add(u));
    }

    let combinedCss = cssParts.join("\n");
    const fontUrlList = [...allKatexFonts];
    let inlinedKatexFonts = 0;

    await Promise.all(
        fontUrlList.map(async url => {
            const dataUrl = await fetchExternalDataUrl(url);
            if (dataUrl) {
                combinedCss = combinedCss.split(url).join(dataUrl);
                inlinedKatexFonts++;
            }
        })
    );

    const hasKatexCss = /\.katex\b/.test(combinedCss);
    const hasCompleteKatexFonts =
        hasKatexCss &&
        (fontUrlList.length === 0 || inlinedKatexFonts === fontUrlList.length);

    return {
        css: combinedCss,
        hasKatexCss,
        hasCompleteKatexFonts
    };
}

function preserveStructuralLayout(sourceRoot, cloneRoot) {
    const srcEls = [sourceRoot, ...sourceRoot.querySelectorAll("*")];
    const dstEls = [cloneRoot, ...cloneRoot.querySelectorAll("*")];

    for (let i = 0; i < srcEls.length; i++) {
        const s = srcEls[i];
        const d = dstEls[i];
        if (!s || !d) continue;
        if (s.closest("svg, pre, .katex, math")) continue;

        const cs = getComputedStyle(s);

        if (cs.display === "none") {
            d.style.display = "none";
            continue;
        }

        if (cs.display === "flex" || cs.display === "inline-flex") {
            d.style.display = cs.display;
            d.style.flexDirection = cs.flexDirection;
            d.style.flexWrap = cs.flexWrap;
            d.style.alignItems = cs.alignItems;
            d.style.justifyContent = cs.justifyContent;
            if (cs.rowGap && cs.rowGap !== "normal") d.style.rowGap = cs.rowGap;
            if (cs.columnGap && cs.columnGap !== "normal") d.style.columnGap = cs.columnGap;

            if (cs.flexDirection === "row" || cs.flexDirection === "row-reverse") {
                const parentW = s.getBoundingClientRect().width;
                const sChildren = [...s.children];
                const dChildren = [...d.children];
                if (parentW > 0 && sChildren.length > 1) {
                    sChildren.forEach((sc, cIdx) => {
                        const dc = dChildren[cIdx];
                        if (!dc) return;
                        const scCs = getComputedStyle(sc);
                        const scW = sc.getBoundingClientRect().width;
                        dc.style.flexShrink = scCs.flexShrink;
                        dc.style.flexGrow = scCs.flexGrow;
                        if (sc.querySelector("img, canvas, svg") && scW > 0 && scW < parentW * 0.85) {
                            dc.style.maxWidth = `${Math.round(scW)}px`;
                        } else if (!sc.querySelector("img, canvas, svg") && (sc.textContent || "").trim().length > 0) {
                            dc.style.minWidth = "0";
                        }
                    });
                }
            }
        } else if (cs.display === "grid" || cs.display === "inline-grid") {
            d.style.display = cs.display;
            d.style.gridAutoFlow = cs.gridAutoFlow;
            if (cs.rowGap && cs.rowGap !== "normal") d.style.rowGap = cs.rowGap;
            if (cs.columnGap && cs.columnGap !== "normal") d.style.columnGap = cs.columnGap;
            if (cs.alignItems) d.style.alignItems = cs.alignItems;
            if (cs.justifyItems) d.style.justifyItems = cs.justifyItems;

            const cols = (cs.gridTemplateColumns || "").trim().split(/\s+/).filter(Boolean);
            if (cols.length > 0 && cols.every(tok => /^[\d.]+px$/i.test(tok))) {
                if (cols.length === 1) {
                    d.style.gridTemplateColumns = "minmax(0, 1fr)";
                } else {
                    d.style.gridTemplateColumns = cols
                        .map(tok => `minmax(0, ${Math.max(1, Math.round(parseFloat(tok)))}fr)`)
                        .join(" ");
                }
            }
        }

        if (
            s !== sourceRoot &&
            !s.matches(".markdown, .prose, [data-message-author-role], article") &&
            s.querySelector("img") &&
            (cs.overflow === "hidden" || (cs.overflowX === "hidden" && cs.overflowY === "hidden")) &&
            !s.querySelector("pre, table") &&
            (s.textContent || "").trim().length < 240
        ) {
            d.style.overflow = "hidden";
            if (cs.borderRadius && cs.borderRadius !== "0px") {
                d.style.borderRadius = cs.borderRadius;
            }
            d.classList.add("rc-media-frame");
        }
    }
}

function preserveCanvases(sourceRoot, cloneRoot, pageIsDark) {
    const sourceCanvases = [...sourceRoot.querySelectorAll("canvas")];
    const cloneCanvases = [...cloneRoot.querySelectorAll("canvas")];

    sourceCanvases.forEach((sourceCanvas, idx) => {
        const targetCanvas = cloneCanvases[idx];
        if (!targetCanvas || sourceCanvas.width === 0 || sourceCanvas.height === 0) {
            return;
        }
        try {
            const rect = sourceCanvas.getBoundingClientRect();
            let dataUrl;
            const darkAncestorBg = pageIsDark ? findEffectiveDarkBg(sourceCanvas) : null;

            if (darkAncestorBg) {
                const temp = document.createElement("canvas");
                temp.width = sourceCanvas.width;
                temp.height = sourceCanvas.height;
                const tctx = temp.getContext("2d");
                if (tctx) {
                    tctx.fillStyle = darkAncestorBg;
                    tctx.fillRect(0, 0, temp.width, temp.height);
                    tctx.drawImage(sourceCanvas, 0, 0);
                    dataUrl = temp.toDataURL("image/png");
                } else {
                    dataUrl = sourceCanvas.toDataURL("image/png");
                }
            } else {
                dataUrl = sourceCanvas.toDataURL("image/png");
            }

            const image = document.createElement("img");
            image.src = dataUrl;
            image.alt = sourceCanvas.getAttribute("aria-label") || "Captured chart";
            image.className = "rc-captured-chart";
            if (rect.width > 0) {
                image.style.width = `${Math.round(rect.width)}px`;
            }
            image.style.maxWidth = "100%";
            image.style.height = "auto";
            image.style.display = "block";
            targetCanvas.replaceWith(image);
        } catch {
            // Leave tainted canvas untouched if unreadable.
        }
    });
}

function preserveSvgChartsAndFlowcharts(sourceRoot, cloneRoot, pageIsDark) {
    const sourceSvgs = [...sourceRoot.querySelectorAll("svg")];
    const cloneSvgs = [...cloneRoot.querySelectorAll("svg")];

    sourceSvgs.forEach((sourceSvg, idx) => {
        const targetSvg = cloneSvgs[idx];
        if (!targetSvg) return;

        // Skip KaTeX math SVGs (handled by KaTeX CSS).
        if (sourceSvg.closest(".katex")) return;

        const rect = sourceSvg.getBoundingClientRect();

        if (!targetSvg.getAttribute("xmlns")) {
            targetSvg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
        }
        if (
            !targetSvg.getAttribute("viewBox") &&
            rect.width > 0 &&
            rect.height > 0
        ) {
            targetSvg.setAttribute("viewBox", `0 0 ${rect.width} ${rect.height}`);
        }
        if (rect.width > 26 && rect.height > 26) {
            if (!targetSvg.getAttribute("width")) {
                targetSvg.setAttribute("width", String(Math.round(rect.width)));
            }
            if (!targetSvg.getAttribute("height")) {
                targetSvg.setAttribute("height", String(Math.round(rect.height)));
            }
            targetSvg.style.maxWidth = "100%";
            targetSvg.style.height = "auto";
        }

        // Preserve computed colors/fills/strokes inside SVG flowcharts & <foreignObject> labels
        // especially when source page was in Dark Mode.
        const srcNodes = [sourceSvg, ...sourceSvg.querySelectorAll("*")];
        const dstNodes = [targetSvg, ...targetSvg.querySelectorAll("*")];

        for (let i = 0; i < srcNodes.length; i++) {
            const s = srcNodes[i];
            const d = dstNodes[i];
            if (!s || !d) continue;

            const cs = getComputedStyle(s);
            const isForeignHtml = Boolean(s.closest("foreignObject"));

            if (isForeignHtml) {
                const bg = colorToRgba(cs.backgroundColor);
                const hasDarkBg = Boolean(bg && bg.a > 0.25 && getLuminance(bg) < 0.35);
                if (bg && bg.a > 0.15) {
                    d.style.backgroundColor = `rgba(${bg.r}, ${bg.g}, ${bg.b}, ${Number(bg.a.toFixed(3))})`;
                }
                const col = colorToRgba(cs.color);
                if (pageIsDark && !hasDarkBg && col && getLuminance(col) > 0.65) {
                    d.style.color = "#1f2937";
                } else if (col) {
                    d.style.color = `rgba(${col.r}, ${col.g}, ${col.b}, ${Number(col.a.toFixed(3))})`;
                }
                if (cs.borderTopWidth && cs.borderTopWidth !== "0px") {
                    d.style.border = `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`;
                }
                if (cs.borderRadius && cs.borderRadius !== "0px") {
                    d.style.borderRadius = cs.borderRadius;
                }
                d.style.fontFamily = cs.fontFamily;
                d.style.fontSize = cs.fontSize;
                d.style.fontWeight = cs.fontWeight;
                d.style.lineHeight = cs.lineHeight;
                d.style.textAlign = cs.textAlign;
                continue;
            }

            // Standard SVG elements (path, rect, circle, text, line, polygon, marker)
            const tag = s.tagName.toLowerCase();
            if (
                tag === "text" ||
                tag === "tspan" ||
                tag === "path" ||
                tag === "line" ||
                tag === "polyline" ||
                tag === "polygon" ||
                tag === "rect" ||
                tag === "circle" ||
                tag === "ellipse"
            ) {
                const fillRgb = colorToRgba(cs.fill);
                const strokeRgb = colorToRgba(cs.stroke);

                if (
                    pageIsDark &&
                    (tag === "text" || tag === "tspan") &&
                    fillRgb &&
                    fillRgb.a > 0.2 &&
                    getLuminance(fillRgb) > 0.72
                ) {
                    // Check if text sits inside a dark-filled node rect/group
                    const parentShape = s.closest("g")?.querySelector("rect, circle, polygon, path");
                    const parentFill = parentShape ? colorToRgba(getComputedStyle(parentShape).fill) : null;
                    const parentIsDark = Boolean(
                        parentFill && parentFill.a > 0.4 && getLuminance(parentFill) < 0.35
                    );
                    if (!parentIsDark) {
                        d.style.fill = "#1f2937";
                    } else {
                        d.style.fill = cs.fill;
                    }
                } else if (cs.fill && cs.fill !== "none") {
                    d.style.fill = cs.fill;
                }

                if (
                    pageIsDark &&
                    strokeRgb &&
                    strokeRgb.a > 0.2 &&
                    getLuminance(strokeRgb) > 0.78 &&
                    (tag === "path" || tag === "line" || tag === "polyline" || tag === "polygon")
                ) {
                    d.style.stroke = "#334155";
                } else if (cs.stroke && cs.stroke !== "none") {
                    d.style.stroke = cs.stroke;
                }

                if (cs.strokeWidth) d.style.strokeWidth = cs.strokeWidth;
                if (tag === "text" || tag === "tspan") {
                    d.style.fontFamily = cs.fontFamily;
                    d.style.fontSize = cs.fontSize;
                    d.style.fontWeight = cs.fontWeight;
                    d.style.textAnchor = cs.textAnchor;
                }
            }
        }
    });
}

function tagAsciiAndCodeBlocks(sourceRoot, cloneRoot) {
    const sourcePres = [...sourceRoot.querySelectorAll("pre")];
    const clonePres = [...cloneRoot.querySelectorAll("pre")];

    sourcePres.forEach((srcPre, idx) => {
        const dstPre = clonePres[idx];
        if (!dstPre) return;

        const txt = srcPre.textContent || "";
        const isBoxDiagram =
            /[┌┐└┘│─├┤┬┴┼╔╗╚╝║═▲▼◄►]/.test(txt) ||
            /(\+[-=]{2,}\+|[-|]{2,}\s*>)/.test(txt);

        if (isBoxDiagram) {
            dstPre.classList.add("rc-ascii-diagram");
        }

        // Preserve dark code blocks accurately on light paper
        const bgRgba = colorToRgba(getComputedStyle(srcPre).backgroundColor);
        const codeEl = srcPre.querySelector("code");
        const codeBg = codeEl
            ? colorToRgba(getComputedStyle(codeEl).backgroundColor)
            : null;
        const effectiveBg =
            bgRgba && bgRgba.a > 0.25 ? bgRgba : codeBg && codeBg.a > 0.25 ? codeBg : null;

        if (effectiveBg && getLuminance(effectiveBg) < 0.35) {
            dstPre.classList.add("rc-dark-code");
            // Snapshot exact token colors so dark code block syntax highlighting remains sharp
            const srcSpans = [...srcPre.querySelectorAll("code span")];
            const dstSpans = [...dstPre.querySelectorAll("code span")];
            srcSpans.forEach((sp, sIdx) => {
                if (dstSpans[sIdx]) {
                    dstSpans[sIdx].style.color = getComputedStyle(sp).color;
                }
            });
        }
    });
}

function normalizeDarkModeInlineColors(sourceRoot, cloneRoot, pageIsDark) {
    if (!pageIsDark) return;
    const srcEls = [sourceRoot, ...sourceRoot.querySelectorAll("*")];
    const dstEls = [cloneRoot, ...cloneRoot.querySelectorAll("*")];

    for (let i = 0; i < srcEls.length; i++) {
        const s = srcEls[i];
        const d = dstEls[i];
        if (!s || !d) continue;
        if (s.closest("svg, pre, .katex")) continue;

        const cs = getComputedStyle(s);
        const bg = colorToRgba(cs.backgroundColor);
        if (bg && bg.a > 0.25 && getLuminance(bg) < 0.35) {
            // Preserve dark card/callout container with its light text
            d.style.backgroundColor = `rgba(${bg.r}, ${bg.g}, ${bg.b}, ${Number(bg.a.toFixed(3))})`;
            d.style.color = cs.color;
            continue;
        }
        const col = colorToRgba(cs.color);
        if (col && col.a > 0.1 && getLuminance(col) > 0.55) {
            d.style.color = "#0d0d0d";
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

            if (sourceImg) {
                const cs = getComputedStyle(sourceImg);
                const rect = sourceImg.getBoundingClientRect();

                if (
                    cs.display === "none" ||
                    cs.visibility === "hidden" ||
                    Number(cs.opacity) === 0
                ) {
                    img.remove();
                    return;
                }

                if (
                    cs.filter &&
                    cs.filter.includes("blur(") &&
                    sourceImg.parentElement &&
                    sourceImg.parentElement.querySelectorAll("img").length > 1
                ) {
                    img.remove();
                    return;
                }

                img.style.maxWidth = "100%";
                if (cs.borderRadius && cs.borderRadius !== "0px") {
                    img.style.borderRadius = cs.borderRadius;
                }

                if (rect.width > 0 && rect.height > 0) {
                    if (rect.width <= 44 && rect.height <= 44) {
                        img.style.width = `${Math.round(rect.width)}px`;
                        img.style.height = `${Math.round(rect.height)}px`;
                        img.style.display =
                            cs.display === "inline" ? "inline-block" : cs.display;
                        if (cs.verticalAlign) {
                            img.style.verticalAlign = cs.verticalAlign;
                        }
                    } else {
                        img.style.width = `${Math.round(rect.width)}px`;
                        img.style.maxWidth = "100%";
                        if (
                            cs.objectFit === "cover" ||
                            cs.objectFit === "contain" ||
                            cs.objectFit === "fill"
                        ) {
                            img.style.aspectRatio = `${Math.round(rect.width)} / ${Math.round(rect.height)}`;
                            img.style.height = "auto";
                            img.style.objectFit = cs.objectFit;
                            if (cs.objectPosition) {
                                img.style.objectPosition = cs.objectPosition;
                            }
                        } else {
                            img.style.height = "auto";
                        }

                        if (cs.position === "absolute") {
                            const parent = sourceImg.parentElement;
                            const parentText = parent
                                ? (parent.textContent || "").trim()
                                : "";
                            if (parent && parentText.length === 0) {
                                img.style.position = "static";
                                img.style.display = "block";
                            } else if (parent && img.parentElement) {
                                const pRect = parent.getBoundingClientRect();
                                if (pRect.width > 0 && pRect.height > 0) {
                                    img.parentElement.style.position = "relative";
                                    img.parentElement.style.width = `${Math.round(pRect.width)}px`;
                                    img.parentElement.style.maxWidth = "100%";
                                    img.parentElement.style.aspectRatio = `${Math.round(pRect.width)} / ${Math.round(pRect.height)}`;
                                }
                            }
                        } else if (cs.display === "block" || cs.display === "inline-block") {
                            img.style.display = cs.display;
                        }
                    }
                }
            }

            const src =
                (sourceImg && sourceImg.currentSrc) ||
                img.getAttribute("src") ||
                "";

            img.removeAttribute("srcset");
            img.removeAttribute("loading");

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
                // Retry without credentials.
            }

            if (!dataUrl) {
                try {
                    dataUrl = await fetchImageAsDataUrl(absoluteUrl, "omit");
                } catch {
                    // Fallback to canvas snapshot.
                }
            }

            if (!dataUrl && sourceImg) {
                dataUrl = imageToCanvasDataUrl(sourceImg);
            }

            if (!dataUrl) {
                dataUrl = await fetchExternalDataUrl(absoluteUrl);
            }

            if (dataUrl) {
                img.src = dataUrl;
            } else {
                img.src = absoluteUrl;
            }
        })
    );
}

function normalizeMathFallback(root, hasCompleteKatexFonts) {
    if (hasCompleteKatexFonts) {
        root.querySelectorAll(".katex .katex-mathml").forEach(el => {
            el.style.cssText =
                "position:absolute;clip:rect(1px,1px,1px,1px);padding:0;border:0;height:1px;width:1px;overflow:hidden;";
        });
        return;
    }

    const katexContainers = [...root.querySelectorAll(".katex-display, .katex")];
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
    root.querySelectorAll("math").forEach(m => m.removeAttribute("style"));
}

function removeUnwantedControls(root) {
    root.querySelectorAll(
        'script, noscript, [data-testid*="copy"], ' +
            '[data-testid*="vote"], [aria-label="Copy"], ' +
            '[aria-label="Copy code"], [aria-label*="Read aloud"], ' +
            '[aria-label*="Good response"], [aria-label*="Bad response"], ' +
            '[aria-label*="Download this image"], [aria-label*="Edit image"]'
    ).forEach(element => element.remove());

    root.querySelectorAll("button").forEach(btn => {
        if (btn.querySelector("img, canvas, table, pre, math, svg.flowchart, svg[id*='mermaid']")) {
            const wrapper = document.createElement("div");
            if (btn.className) wrapper.className = btn.className;
            const inlineStyle = btn.getAttribute("style");
            if (inlineStyle) wrapper.setAttribute("style", inlineStyle);
            wrapper.append(...btn.childNodes);
            btn.replaceWith(wrapper);
        } else {
            btn.remove();
        }
    });

    root.querySelectorAll("*").forEach(el => {
        const cls = typeof el.className === "string" ? el.className : "";
        if (/\bsr-only\b/.test(cls) && !el.closest(".katex")) {
            el.remove();
        }
    });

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

    // Prefer the .markdown/.prose body if it holds all main media, avoiding outer avatar/toolbar columns.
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

    const pageIsDark = isPageDarkMode();
    const clone = original.cloneNode(true);

    // 1. Snapshot flex/grid directions, multi-column proportions, and cropped media frames
    preserveStructuralLayout(original, clone);

    // 2. Preserve Canvas charts & SVG/Mermaid flowcharts (including <foreignObject>)
    preserveCanvases(original, clone, pageIsDark);
    preserveSvgChartsAndFlowcharts(original, clone, pageIsDark);

    // 3. Tag ASCII flowcharts & dark code blocks with syntax token colors
    tagAsciiAndCodeBlocks(original, clone);

    // 4. Normalize any dark-mode inline text colors on light paper
    normalizeDarkModeInlineColors(original, clone, pageIsDark);

    // 5. Embed images as data URLs & lock rendered image sizing/aspect ratios
    await embedImages(original, clone);

    // 6. Strip ChatGPT action buttons, scripts, and "ChatGPT said:" headings (preserving media wrappers as <div>)
    removeUnwantedControls(clone);

    // 7. Extract ChatGPT's actual stylesheets (Tailwind, prose, typography, tables, KaTeX + woff2 fonts)
    const { css: pageCss, hasCompleteKatexFonts } = await extractPageStylesheets();

    // 8. Keep KaTeX intact when fonts loaded, otherwise promote clean native MathML
    normalizeMathFallback(clone, hasCompleteKatexFonts);

    const html = `<!DOCTYPE html>
<html class="light" data-theme="light">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Saved ChatGPT Answer</title>
<style id="rc-fallback-base">
  @layer rc-fallback {
    body {
      font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 15px;
      line-height: 1.65;
      color: #0d0d0d;
      background: #ffffff;
    }
    ul { list-style-type: disc; padding-left: 1.65em; }
    ol { list-style-type: decimal; padding-left: 1.65em; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #d1d5db; padding: 8px 10px; text-align: left; vertical-align: top; }
    math { font-family: "Cambria Math", "Latin Modern Math", "STIX Two Math", serif; font-size: 1.06em; }
    math[display="block"] { display: block; margin: 14px auto; text-align: center; font-size: 1.15em; }
  }
</style>
<style id="rc-page-stylesheets">
${pageCss}
</style>
<style id="rc-print-overrides">
  @page {
    size: auto;
    margin: 14mm;
  }
  html, body {
    display: block !important;
    height: auto !important;
    min-height: 0 !important;
    overflow: visible !important;
    position: static !important;
    background: #ffffff !important;
    color: #0d0d0d !important;
    color-scheme: light !important;
    max-width: 840px !important;
    margin: 24px auto !important;
    padding: 20px !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .rc-answer-root, .rc-answer-root * {
    max-width: 100%;
    box-sizing: border-box;
  }
  .rc-answer-root [class*="overflow-x-auto"],
  .rc-answer-root [class*="overflow-x-scroll"],
  .rc-answer-root [class*="overflow-y-auto"],
  .rc-answer-root [class*="overflow-y-scroll"],
  .rc-answer-root [class*="overflow-auto"] {
    overflow: visible !important;
  }
  .rc-media-frame {
    overflow: hidden !important;
  }
  svg:not(.katex svg), figure, canvas {
    max-width: 100% !important;
    height: auto !important;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  img {
    max-width: 100% !important;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  h1, h2, h3, h4, h5, h6 {
    break-after: avoid;
    page-break-after: avoid;
  }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  pre:not(.rc-ascii-diagram), pre:not(.rc-ascii-diagram) code {
    white-space: pre-wrap !important;
    word-break: break-word !important;
  }
  pre.rc-ascii-diagram, pre.rc-ascii-diagram code {
    white-space: pre !important;
    font-size: 11.5px !important;
    line-height: 1.35 !important;
    overflow-x: auto !important;
  }
  pre.rc-dark-code {
    background: #161b22 !important;
    color: #e6edf3 !important;
    border-radius: 8px !important;
  }
  @media print {
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      max-width: none !important;
    }
  }
</style>
</head>
<body class="light">
<div class="rc-answer-root light">
${clone.outerHTML}
</div>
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
