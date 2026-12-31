const http = require("http");
const fs = require("fs");
const path = require("path");
const https = require("https");
const crypto = require("crypto");
const { spawn } = require("child_process");

function loadEnvFile() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator < 1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile();

const port = Number(process.env.PORT || 3000);
const sourceUrl = process.env.JOBS_API_URL || "https://affiliate.staffinc.co/partners/dashboard";
const root = __dirname;
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
};
const adminSessions = new Map();
const adminUsername = process.env.ADMIN_USERNAME || "superadmin";
const adminPassword = process.env.ADMIN_PASSWORD || "";
const cookieName = "lokeren_admin";
global.syncInProgress = false;
global.syncState = {
  running: false,
  lastStatus: null,
  lastMessage: "",
  finishedAt: null
};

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

function isAdmin(req) {
  const token = parseCookies(req)[cookieName];
  const session = token && adminSessions.get(token);
  return Boolean(session && session.expiresAt > Date.now());
}

function secureCookie(value, maxAge = 3600) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${cookieName}=${encodeURIComponent(value)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

function json(res, status, value) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(value));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 8192) {
        reject(new Error("Payload terlalu besar"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolve(JSON.parse(body || "{}")); }
      catch { reject(new Error("JSON tidak valid")); }
    });
  });
}

function adminHtml() {
  return fs.readFileSync(path.join(root, "admin.html"), "utf8");
}

function sendFile(req, res) {
  const requested = req.url === "/" ? "/index.html" : req.url.split("?")[0];
  const file = path.join(root, requested);
  if (!file.startsWith(root + path.sep)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(file, (error, content) => {
    if (error) {
      res.writeHead(404);
      return res.end("Not found");
    }
    res.writeHead(200, { "Content-Type": mime[path.extname(file)] || "application/octet-stream" });
    res.end(content);
  });
}

function extractJobs(html) {
  const jobs = [];
  const jsonMatch = html.match(/<script[^>]+type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/i);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[1]);
      const queue = [parsed];
      while (queue.length) {
        const value = queue.pop();
        if (!value || typeof value !== "object") continue;
        if (Array.isArray(value)) queue.push(...value);
        else {
          const title = value.title || value.position || value.job_title || value.name;
          const company = value.company || value.company_name || value.brand || "Staffinc";
          const location = value.location || value.city || value.area || "";
          if (title && location) jobs.push({
            id: value.id || jobs.length + 1,
            title,
            company,
            location,
            salary: value.salary || value.pelamar || "-",
            quota: value.quota || value.kuota || "-",
            reward: value.reward || value.diterima || "-",
            priority: Boolean(value.priority)
          });
          queue.push(...Object.values(value));
        }
      }
    } catch {}
  }
  return jobs;
}

function fetchLiveJobs() {
  return new Promise(resolve => {
    const headers = {};
    if (process.env.JOBS_SESSION_COOKIE) headers.Cookie = process.env.JOBS_SESSION_COOKIE;
    const request = https.get(sourceUrl, { headers }, response => {
      if (response.statusCode >= 300 && response.statusCode < 400) {
        response.resume();
        resolve({ jobs: [], source: "demo", reason: "dashboard_requires_login" });
        return;
      }
      let html = "";
      response.setEncoding("utf8");
      response.on("data", chunk => html += chunk);
      response.on("end", () => resolve({ jobs: extractJobs(html), source: "live" }));
    });
    request.on("error", () => resolve({ jobs: [], source: "demo", reason: "source_unavailable" }));
  });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  if (url.pathname === "/admin" || url.pathname === "/admin/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(adminHtml());
  }

  if (url.pathname === "/api/admin/status") {
    return json(res, 200, {
      authenticated: isAdmin(req),
      syncConfigured: fs.existsSync(path.join(root, "staffinc-auth.json")),
      sync: global.syncState
    });
  }

  if (url.pathname === "/api/admin/login" && req.method === "POST") {
    if (!adminPassword) return json(res, 503, { error: "ADMIN_PASSWORD belum dikonfigurasi." });
    try {
      const body = await readJson(req);
      const usernameMatches = constantTimeMatches(body.username, adminUsername);
      const passwordMatches = constantTimeMatches(body.password, adminPassword);
      if (!usernameMatches || !passwordMatches) return json(res, 401, { error: "Username atau password salah." });
      const token = crypto.randomBytes(32).toString("hex");
      adminSessions.set(token, { expiresAt: Date.now() + 60 * 60 * 1000 });
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Set-Cookie": secureCookie(token),
        "Cache-Control": "no-store"
      });
      return res.end(JSON.stringify({ authenticated: true }));
    } catch (error) {
      return json(res, 400, { error: error.message });
    }
  }

  if (url.pathname === "/api/admin/logout" && req.method === "POST") {
    const token = parseCookies(req)[cookieName];
    adminSessions.delete(token);
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Set-Cookie": secureCookie("", 0),
      "Cache-Control": "no-store"
    });
    return res.end(JSON.stringify({ authenticated: false }));
  }

  if (url.pathname === "/api/admin/sync" && req.method === "POST") {
    if (!isAdmin(req)) return json(res, 401, { error: "Unauthorized" });
    if (global.syncInProgress) return json(res, 409, { error: "Sinkronisasi masih berjalan." });
    global.syncInProgress = true;
    global.syncState = {
      running: true,
      lastStatus: "running",
      lastMessage: "Sinkronisasi sedang berjalan...",
      finishedAt: null
    };
    const child = spawn(process.execPath, [path.join(root, "sync.js")], {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let output = "";
    child.stdout.on("data", chunk => output += chunk);
    child.stderr.on("data", chunk => output += chunk);
    child.on("exit", code => {
      global.syncInProgress = false;
      const success = code === 0;
      global.syncState = {
        running: false,
        lastStatus: success ? "success" : "failed",
        lastMessage: success
          ? "Sinkronisasi berhasil. Data lowongan telah diperbarui."
          : "Sinkronisasi gagal. Periksa sesi login atau coba kembali.",
        finishedAt: new Date().toISOString()
      };
      console.log(`Admin sync exited ${code}: ${output.trim()}`);
    });
    return json(res, 202, { started: true, message: "Sinkronisasi dimulai." });
  }

  if (req.url === "/api/jobs") {
    let result;
    try {
      const snapshot = JSON.parse(fs.readFileSync(path.join(root, "jobs.json"), "utf8"));
      result = snapshot;
    } catch {
      result = await fetchLiveJobs();
    }
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(JSON.stringify(result));
  }
  sendFile(req, res);
}).listen(port, () => console.log(`Lokeren berjalan di http://localhost:${port}`));
