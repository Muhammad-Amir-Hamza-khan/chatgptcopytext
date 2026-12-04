
require("dotenv").config();

const express = require("express");
const cron = require("node-cron");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");

const { createClient } = require("@supabase/supabase-js");

const app = express();

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    {
        auth: {
            persistSession: false
        }
    }
);

const BUCKET = "shared-answers";
const TABLE = "shared_answers";

app.disable("x-powered-by");

app.use((req, res, next) => {
    const origin = req.headers.origin || "";

    if (
        origin.startsWith("chrome-extension://") ||
        origin === "http://localhost:3000"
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


app.use(express.json({
    limit: "15mb",
    type: "application/json"
}));

const shareLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false
});

function validHTML(html) {
    return typeof html === "string" &&
        html.length > 0 &&
        html.length <= 12 * 1024 * 1024 &&
        /^<!doctype html/i.test(html.trim());
}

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

        const { error: uploadError } = await supabase
            .storage
            .from(BUCKET)
            .upload(
                storagePath,
                Buffer.from(html, "utf8"),
                {
                    contentType: "text/html; charset=utf-8",
                    upsert: false
                }
            );

        if (uploadError) throw uploadError;

        const { error: dbError } = await supabase
            .from(TABLE)
            .insert({
                id,
                storage_path: storagePath,
                expires_at: expiresAt
            });

        if (dbError) {
            await supabase.storage
                .from(BUCKET)
                .remove([storagePath]);

            throw dbError;
        }

        res.json({
            url: `${process.env.PUBLIC_BASE_URL}/s/${id}`,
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

        const { data: file, error: fileError } =
            await supabase.storage
                .from(BUCKET)
                .download(data.storage_path);

        if (fileError) throw fileError;

        const html = await file.text();

        res.set("Cache-Control", "no-store");

        res.json({
            html,
            expiresAt: data.expires_at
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
    const { error: storageError } = await supabase
        .storage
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
            "style-src 'unsafe-inline'; frame-src 'self'; " +
            "frame-ancestors 'none'",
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

app.listen(process.env.PORT || 3000, () => {
    console.log(
        `ResponseCloner server running on port ${process.env.PORT || 3000}`
    );
});
