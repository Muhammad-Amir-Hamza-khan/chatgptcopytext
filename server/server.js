require("dotenv").config();

const express = require("express");
const cron = require("node-cron");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const { createClient } = require("@supabase/supabase-js");

const app = express();
app.set("trust proxy", 1);

const hasSupabase = Boolean(
    process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
);

const supabase = hasSupabase
    ? createClient(
          process.env.SUPABASE_URL,
          process.env.SUPABASE_SERVICE_ROLE_KEY,
          {
              auth: {
                  persistSession: false
              }
          }
      )
    : null;

// In-memory fallback store when Supabase env vars are not configured.
const memoryShares = new Map();

const BUCKET = "shared-answers";
const TABLE = "shared_answers";
const ROOT_DIR = path.resolve(__dirname, "..");

if (!hasSupabase) {
    console.warn(
        "[AI Studio] SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set — using in-memory share store."
    );
}

// Pure-Node ZIP archive builder (CRC32 + deflate) for Chrome extension download.
const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[i] = c >>> 0;
    }
    return table;
})();

function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function createZipBuffer(entries) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
        const nameBuf = Buffer.from(entry.name, "utf8");
        const dataBuf = Buffer.isBuffer(entry.data)
            ? entry.data
            : Buffer.from(entry.data, "utf8");
        const compressed = zlib.deflateRawSync(dataBuf);
        const crc = crc32(dataBuf);

        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt16LE(0, 6);
        localHeader.writeUInt16LE(8, 8);
        localHeader.writeUInt16LE(0, 10);
        localHeader.writeUInt16LE(0, 12);
        localHeader.writeUInt32LE(crc, 14);
        localHeader.writeUInt32LE(compressed.length, 18);
        localHeader.writeUInt32LE(dataBuf.length, 22);
        localHeader.writeUInt16LE(nameBuf.length, 26);
        localHeader.writeUInt16LE(0, 28);

        localParts.push(localHeader, nameBuf, compressed);

        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(20, 4);
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(0, 8);
        centralHeader.writeUInt16LE(8, 10);
        centralHeader.writeUInt16LE(0, 12);
        centralHeader.writeUInt16LE(0, 14);
        centralHeader.writeUInt32LE(crc, 16);
        centralHeader.writeUInt32LE(compressed.length, 20);
        centralHeader.writeUInt32LE(dataBuf.length, 24);
        centralHeader.writeUInt16LE(nameBuf.length, 28);
        centralHeader.writeUInt16LE(0, 30);
        centralHeader.writeUInt16LE(0, 32);
        centralHeader.writeUInt16LE(0, 34);
        centralHeader.writeUInt16LE(0, 36);
        centralHeader.writeUInt32LE(0, 38);
        centralHeader.writeUInt32LE(offset, 42);

        centralParts.push(centralHeader, nameBuf);
        offset += localHeader.length + nameBuf.length + compressed.length;
    }

    const centralDir = Buffer.concat(centralParts);
    const endRecord = Buffer.alloc(22);
    endRecord.writeUInt32LE(0x06054b50, 0);
    endRecord.writeUInt16LE(0, 4);
    endRecord.writeUInt16LE(0, 6);
    endRecord.writeUInt16LE(entries.length, 8);
    endRecord.writeUInt16LE(entries.length, 10);
    endRecord.writeUInt32LE(centralDir.length, 12);
    endRecord.writeUInt32LE(offset, 16);
    endRecord.writeUInt16LE(0, 20);

    return Buffer.concat([...localParts, centralDir, endRecord]);
}

app.disable("x-powered-by");

app.use((req, res, next) => {
    const origin = req.headers.origin || "";
    const selfOrigin = `${req.protocol}://${req.get("host")}`;

    if (
        origin.startsWith("chrome-extension://") ||
        origin === "http://localhost:3000" ||
        origin === selfOrigin
    ) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader(
            "Access-Control-Allow-Methods",
            "GET, POST, OPTIONS"
        );
        res.setHeader(
            "Access-Control-Allow-Headers",
            "Content-Type"
        );
    }

    if (req.method === "OPTIONS") {
        return res.sendStatus(204);
    }

    next();
});

app.use(
    express.json({
        limit: "15mb",
        type: "application/json"
    })
);

const shareLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false
});

function validHTML(html) {
    return (
        typeof html === "string" &&
        html.length > 0 &&
        html.length <= 12 * 1024 * 1024 &&
        /^<!doctype html/i.test(html.trim())
    );
}

// Serve ResponseCloner web UI and extension client scripts.
app.get("/", (req, res) => {
    res.sendFile(path.join(ROOT_DIR, "popup.html"));
});

app.get("/popup.js", (req, res) => {
    res.sendFile(path.join(ROOT_DIR, "popup.js"));
});

app.get("/content.js", (req, res) => {
    res.sendFile(path.join(ROOT_DIR, "content.js"));
});

app.get("/viewer.html", (req, res) => {
    res.sendFile(path.join(ROOT_DIR, "viewer.html"));
});

app.get("/viewer.js", (req, res) => {
    res.sendFile(path.join(ROOT_DIR, "viewer.js"));
});

// Download Chrome Extension bundle (.zip) configured with current server URL.
app.get("/api/extension.zip", (req, res) => {
    try {
        const baseUrl =
            process.env.PUBLIC_BASE_URL ||
            `${req.protocol}://${req.get("host")}`;

        const manifestRaw = fs.readFileSync(
            path.join(ROOT_DIR, "manifest.json"),
            "utf8"
        );
        const manifest = JSON.parse(manifestRaw);
        const hostPattern = `${baseUrl.replace(/\/$/, "")}/*`;
        if (
            Array.isArray(manifest.host_permissions) &&
            !manifest.host_permissions.includes(hostPattern)
        ) {
            manifest.host_permissions.push(hostPattern);
        }

        const popupJs = fs
            .readFileSync(path.join(ROOT_DIR, "popup.js"), "utf8")
            .replace(
                'const SHARE_API_BASE = "http://localhost:3000";',
                `const SHARE_API_BASE = ${JSON.stringify(baseUrl.replace(/\/$/, ""))};`
            );

        const entries = [
            {
                name: "responsecloner-extension/manifest.json",
                data: JSON.stringify(manifest, null, 4)
            },
            {
                name: "responsecloner-extension/background.js",
                data: fs.readFileSync(path.join(ROOT_DIR, "background.js"))
            },
            {
                name: "responsecloner-extension/content.js",
                data: fs.readFileSync(path.join(ROOT_DIR, "content.js"))
            },
            {
                name: "responsecloner-extension/popup.html",
                data: fs.readFileSync(path.join(ROOT_DIR, "popup.html"))
            },
            {
                name: "responsecloner-extension/popup.js",
                data: popupJs
            },
            {
                name: "responsecloner-extension/viewer.html",
                data: fs.readFileSync(path.join(ROOT_DIR, "viewer.html"))
            },
            {
                name: "responsecloner-extension/viewer.js",
                data: fs.readFileSync(path.join(ROOT_DIR, "viewer.js"))
            }
        ];

        const zipBuffer = createZipBuffer(entries);
        res.set({
            "Content-Type": "application/zip",
            "Content-Disposition":
                'attachment; filename="responsecloner-extension.zip"',
            "Content-Length": String(zipBuffer.length)
        });
        res.send(zipBuffer);
    } catch (error) {
        console.error("Extension zip error:", error.message);
        res.status(500).json({ error: "Could not package extension." });
    }
});

// Create a temporary share.
app.post("/api/share", shareLimiter, async (req, res) => {
    try {
        const html = req.body.html;

        if (!validHTML(html)) {
            return res.status(400).json({
                error: "Invalid HTML document."
            });
        }

        const id = crypto.randomUUID();
        const storagePath = `${id}.html`;
        const expiresAt = new Date(
            Date.now() + 60 * 60 * 1000
        ).toISOString();

        if (supabase) {
            const { error: uploadError } = await supabase.storage
                .from(BUCKET)
                .upload(storagePath, Buffer.from(html, "utf8"), {
                    contentType: "text/html; charset=utf-8",
                    upsert: false
                });

            if (uploadError) throw uploadError;

            const { error: dbError } = await supabase.from(TABLE).insert({
                id,
                storage_path: storagePath,
                expires_at: expiresAt
            });

            if (dbError) {
                await supabase.storage.from(BUCKET).remove([storagePath]);
                throw dbError;
            }
        } else {
            memoryShares.set(id, {
                id,
                storage_path: storagePath,
                expires_at: expiresAt,
                html
            });
        }

        const baseUrl =
            process.env.PUBLIC_BASE_URL ||
            `${req.protocol}://${req.get("host")}`;

        res.json({
            url: `${baseUrl}/s/${id}`,
            expiresAt
        });
    } catch (error) {
        console.error("Share error:", error.message);

        res.status(500).json({
            error: "Could not create share link."
        });
    }
});

// Retrieve a share, only while it is valid.
app.get("/api/share/:id", async (req, res) => {
    try {
        if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) {
            return res.status(400).json({
                error: "Invalid share ID."
            });
        }

        if (supabase) {
            const { data, error } = await supabase
                .from(TABLE)
                .select("*")
                .eq("id", req.params.id)
                .maybeSingle();

            if (error) throw error;

            if (!data) {
                return res.status(404).json({
                    error: "This share has expired or does not exist."
                });
            }

            if (Date.now() >= Date.parse(data.expires_at)) {
                await deleteShare(data);

                return res.status(410).json({
                    error: "This share has expired."
                });
            }

            const { data: file, error: fileError } = await supabase.storage
                .from(BUCKET)
                .download(data.storage_path);

            if (fileError) throw fileError;

            const html = await file.text();

            res.set("Cache-Control", "no-store");

            return res.json({
                html,
                expiresAt: data.expires_at
            });
        }

        const record = memoryShares.get(req.params.id);

        if (!record) {
            return res.status(404).json({
                error: "This share has expired or does not exist."
            });
        }

        if (Date.now() >= Date.parse(record.expires_at)) {
            memoryShares.delete(record.id);

            return res.status(410).json({
                error: "This share has expired."
            });
        }

        res.set("Cache-Control", "no-store");

        return res.json({
            html: record.html,
            expiresAt: record.expires_at
        });
    } catch (error) {
        console.error("Retrieve error:", error.message);

        res.status(500).json({
            error: "Could not retrieve answer."
        });
    }
});

// Delete both the database record and the stored file.
async function deleteShare(record) {
    if (!supabase) {
        memoryShares.delete(record.id);
        return;
    }

    const { error: storageError } = await supabase.storage
        .from(BUCKET)
        .remove([record.storage_path]);

    if (storageError) throw storageError;

    const { error: dbError } = await supabase
        .from(TABLE)
        .delete()
        .eq("id", record.id);

    if (dbError) throw dbError;
}

// Public viewer: show the answer inside a sandboxed iframe.
app.get("/s/:id", (req, res) => {
    const id = req.params.id;

    if (!/^[0-9a-f-]{36}$/i.test(id)) {
        return res.status(400).send("Invalid share link.");
    }

    res.set({
        "Cache-Control": "no-store",
        "Content-Security-Policy":
            "default-src 'self'; script-src 'unsafe-inline'; " +
            "style-src 'unsafe-inline'; frame-src 'self' about:",
        "X-Content-Type-Options": "nosniff"
    });

    res.send(`<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shared ResponseCloner Answer</title>
<style>
body { font-family:Arial; margin:0; color:#222; }
header { padding:15px; background:#f1f5f9; }
iframe { width:100%; height:calc(100vh - 65px); border:0; }
</style>
</head>
<body>
<header>
<strong>ResponseCloner</strong>
<span id="status">Loading answer...</span>
</header>
<iframe id="answer" sandbox></iframe>
<script>
(async () => {
  const status = document.getElementById("status");
  try {
    const response = await fetch("/api/share/${id}", {
      cache: "no-store"
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Unable to load answer.");
    }

    document.getElementById("answer").srcdoc = data.html;
    status.textContent = "Temporary shared answer";
  } catch (error) {
    status.textContent = error.message;
  }
})();
</script>
</body>
</html>`);
});

// Run cleanup every minute.
cron.schedule("* * * * *", async () => {
    try {
        if (!supabase) {
            const now = Date.now();
            for (const [id, record] of memoryShares.entries()) {
                if (now >= Date.parse(record.expires_at)) {
                    memoryShares.delete(id);
                }
            }
            return;
        }

        const { data, error } = await supabase
            .from(TABLE)
            .select("*")
            .lte("expires_at", new Date().toISOString())
            .limit(100);

        if (error) throw error;

        for (const record of data || []) {
            try {
                await deleteShare(record);
            } catch (error) {
                console.error("Cleanup failed:", record.id);
            }
        }
    } catch (error) {
        console.error("Cleanup error:", error.message);
    }
});

const PORT = Number(process.env.PORT) || 3000;

app.listen(PORT, "0.0.0.0", () => {
    console.log(`ResponseCloner server running on http://0.0.0.0:${PORT}`);
});
