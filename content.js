
const RESPONSE_SELECTOR =
    '[data-message-author-role="assistant"]';

function copyComputedStyles(source, target) {
    if (
        source.nodeType !== Node.ELEMENT_NODE ||
        target.nodeType !== Node.ELEMENT_NODE
    ) return;

    const styles = getComputedStyle(source);

    for (const property of styles) {
        target.style.setProperty(
            property,
            styles.getPropertyValue(property)
        );
    }

    // Preserve canvas charts as PNG images.
    if (source.tagName === "CANVAS") {
        try {
            const image = document.createElement("img");
            image.src = source.toDataURL("image/png");
            image.style.cssText = target.style.cssText;
            target.replaceWith(image);
            return;
        } catch {
            // Tainted canvases cannot be exported this way.
        }
    }

    const original = source.childNodes;
    const copied = target.childNodes;

    for (let i = 0; i < original.length; i++) {
        if (copied[i]) {
            copyComputedStyles(original[i], copied[i]);
        }
    }
}

async function embedImages(root) {
    const images = [...root.querySelectorAll("img")];

    await Promise.all(images.map(async img => {
        const src = img.getAttribute("src");

        if (!src || src.startsWith("data:")) return;

        try {
            const response = await fetch(
                new URL(src, location.href).href,
                { credentials: "omit" }
            );

            if (!response.ok) return;

            const blob = await response.blob();

            if (!blob.type.startsWith("image/")) return;

            const reader = new FileReader();

            const dataUrl = await new Promise((resolve, reject) => {
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            });

            img.src = dataUrl;
            img.removeAttribute("srcset");
        } catch {
            // Cross-origin or protected image:
            // retain the original URL as a fallback.
        }
    }));
}

function removeUnwantedControls(root) {
    root.querySelectorAll(
        'button, [data-testid*="copy"], ' +
        '[data-testid*="vote"], [aria-label="Copy"]'
    ).forEach(element => element.remove());
}

async function captureAnswer() {
    const answers = document.querySelectorAll(
        RESPONSE_SELECTOR
    );

    const original = answers[answers.length - 1];

    if (!original) {
        throw new Error("No assistant answer found.");
    }

    const clone = original.cloneNode(true);

    // Copy computed visual styles.
    copyComputedStyles(original, clone);

    // Remove controls but retain answer content.
    removeUnwantedControls(clone);

    // Embed accessible images.
    await embedImages(clone);

    // Remove hidden interactive controls.
    clone.querySelectorAll(
        '[aria-hidden="true"], script'
    ).forEach(el => {
        if (el.tagName === "SCRIPT") el.remove();
    });

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Saved ChatGPT Answer</title>
<style>
  body {
    font-family: Arial, sans-serif;
    max-width: 1000px;
    margin: 35px auto;
    padding: 20px;
    line-height: 1.6;
    color: #202124;
  }
  img, svg, canvas {
    max-width: 100%;
    height: auto;
  }
  table {
    border-collapse: collapse;
    max-width: 100%;
  }
  pre {
    overflow-x: auto;
    white-space: pre-wrap;
  }
  code {
    font-family: monospace;
  }
  @media print {
    body { margin: 0; }
    pre, table, img {
      break-inside: avoid;
    }
  }
</style>
</head>
<body>
${clone.outerHTML}
</body>
</html>`;

    return html;
}

chrome.runtime.onMessage.addListener(
    (message, sender, sendResponse) => {
        if (message.action === "CAPTURE") {
            captureAnswer()
                .then(html => sendResponse({
                    success: true,
                    html
                }))
                .catch(error => sendResponse({
                    success: false,
                    error: error.message
                }));

            return true;
        }
    }
);
