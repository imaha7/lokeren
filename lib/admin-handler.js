const crypto = require("crypto");

const cookieName = "lokeren_admin";
const sessionSecret = process.env.ADMIN_SESSION_SECRET || "";
const username = process.env.ADMIN_USERNAME || "";
const password = process.env.ADMIN_PASSWORD || "";

function send(res, status, value, headers = {}) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  Object.entries(headers).forEach(([key, headerValue]) => res.setHeader(key, headerValue));
  res.status(status).json(value);
}

function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || "").split(";").filter(Boolean).map(part => {
    const index = part.indexOf("=");
    return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1))];
  }));
}

function constantTimeMatches(value, expected) {
  const left = Buffer.from(String(value));
  const right = Buffer.from(String(expected));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function sign(value) {
  return crypto.createHmac("sha256", sessionSecret).update(value).digest("base64url");
}

function createSession() {
  const expiresAt = Date.now() + 60 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ expiresAt })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function authenticated(req) {
  if (!sessionSecret) return false;
  const token = parseCookies(req)[cookieName];
  if (!token) return false;
  const [payload, signature] = token.split(".");
  const expectedSignature = sign(payload || "");
  if (!payload || !signature || signature.length !== expectedSignature.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return data.expiresAt > Date.now();
  } catch {
    return false;
  }
}

function cookie(value, maxAge = 3600) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${cookieName}=${encodeURIComponent(value)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  let body = "";
  for await (const chunk of req) body += chunk;
  if (body.length > 8192) throw new Error("Payload terlalu besar");
  return JSON.parse(body || "{}");
}

module.exports = async (req, res) => {
  const action = req.query.action || "";

  if (action === "status") {
    return send(res, 200, {
      authenticated: authenticated(req),
      syncConfigured: Boolean(process.env.SYNC_WEBHOOK_URL),
      sync: {
        running: false,
        lastStatus: process.env.SYNC_WEBHOOK_URL ? "ready" : "not-configured",
        lastMessage: process.env.SYNC_WEBHOOK_URL
          ? "Sinkronisasi eksternal siap digunakan."
          : "SYNC_WEBHOOK_URL belum dikonfigurasi.",
        finishedAt: null
      }
    });
  }

  if (action === "login" && req.method === "POST") {
    if (!username || !password || !sessionSecret) {
      return send(res, 503, { error: "Konfigurasi admin belum lengkap." });
    }
    try {
      const body = await readJson(req);
      if (!constantTimeMatches(body.username, username) || !constantTimeMatches(body.password, password)) {
        return send(res, 401, { error: "Username atau password salah." });
      }
      return send(res, 200, { authenticated: true }, { "Set-Cookie": cookie(createSession()) });
    } catch (error) {
      return send(res, 400, { error: error.message });
    }
  }

  if (action === "logout" && req.method === "POST") {
    return send(res, 200, { authenticated: false }, { "Set-Cookie": cookie("", 0) });
  }

  if (action === "sync" && req.method === "POST") {
    if (!authenticated(req)) return send(res, 401, { error: "Unauthorized" });
    if (!process.env.SYNC_WEBHOOK_URL) return send(res, 503, { error: "SYNC_WEBHOOK_URL belum dikonfigurasi." });
    try {
      const response = await fetch(process.env.SYNC_WEBHOOK_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${process.env.SYNC_WEBHOOK_SECRET || ""}`
        },
        body: JSON.stringify({ source: "lokeren-admin" })
      });
      if (!response.ok) throw new Error(`Worker merespons HTTP ${response.status}`);
      return send(res, 202, { started: true, message: "Permintaan sinkronisasi berhasil dikirim." });
    } catch (error) {
      return send(res, 502, { error: `Sinkronisasi gagal: ${error.message}` });
    }
  }

  return send(res, 404, { error: "Endpoint admin tidak ditemukan." });
};
