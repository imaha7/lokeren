const http = require("http");
const path = require("path");
const { spawn } = require("child_process");

const port = Number(process.env.SYNC_WORKER_PORT || 8787);
const secret = process.env.SYNC_WEBHOOK_SECRET || "";

http.createServer((req, res) => {
  if (req.url !== "/sync" || req.method !== "POST") {
    res.writeHead(404);
    return res.end("Not found");
  }
  const authorization = req.headers.authorization || "";
  if (!secret || authorization !== `Bearer ${secret}`) {
    res.writeHead(401);
    return res.end("Unauthorized");
  }

  const child = spawn(process.execPath, [path.join(__dirname, "sync.js")], {
    cwd: __dirname,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.on("data", chunk => output += chunk);
  child.stderr.on("data", chunk => output += chunk);
  child.on("exit", code => {
    console.log(`Sinkronisasi worker selesai (${code}): ${output.trim()}`);
  });

  res.writeHead(202, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ started: true }));
}).listen(port, () => {
  console.log(`Sinkronisasi worker berjalan pada port ${port}`);
});
