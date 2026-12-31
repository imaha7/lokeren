const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = __dirname;
const statePath = path.join(root, "staffinc-auth.json");
const outputPath = path.join(root, "jobs.json");
const loginMode = process.argv.includes("--login");
const watchMode = process.argv.includes("--watch");
const intervalMinutes = Number(process.env.SYNC_INTERVAL_MINUTES || 1);

function parseNumber(value) {
  return (value || "").replace(/\s+/g, " ").trim();
}

async function saveAuthenticatedSession() {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("https://affiliate.staffinc.co/partners/login");

  console.log("Login Staffinc di browser yang terbuka. Skrip akan menyimpan sesi setelah halaman lowongan terbuka.");
  while (!page.url().includes("/partners/promoted") || page.url().includes("/partners/login")) {
    await page.waitForTimeout(1000);
  }
  await context.storageState({ path: statePath });
  await browser.close();
  console.log(`Sesi tersimpan ke ${statePath}`);
}

async function syncJobs() {
  if (!fs.existsSync(statePath)) {
    throw new Error("Sesi belum tersedia. Jalankan npm run sync:login terlebih dahulu.");
  }

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ storageState: statePath });
  const page = await context.newPage();
  const jobs = [];

  try {
    await page.goto("https://affiliate.staffinc.co/partners/promoted", {
      waitUntil: "domcontentloaded",
      timeout: 60000
    });

    if (page.url().includes("/partners/login")) {
      throw new Error("Sesi Staffinc kedaluwarsa. Jalankan npm run sync:login lagi.");
    }

    await page.waitForSelector('a[href*="/partners/job-posts/"]', { timeout: 30000 });
    const cards = await page.locator('a[href*="/partners/job-posts/"]').evaluateAll(elements =>
      elements.map(element => ({
        id: Number(element.href.match(/\/job-posts\/(\d+)/)?.[1]),
        title: element.querySelector("h6")?.textContent?.trim() || "",
        text: element.innerText,
        detailUrl: element.href
      }))
    );

    for (const card of cards) {
      if (!card.id || !card.title) continue;
      const detail = await context.newPage();
      await detail.goto(card.detailUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
      const data = await detail.evaluate(() => {
        const text = document.body.innerText;
        const affiliate = [...document.querySelectorAll("a[href]")]
          .map(link => link.href)
          .find(href => href.includes("loker.staffinc.co/")) || "";
        const company = document.querySelector("main h5")?.nextElementSibling?.textContent?.trim() || "";
        const location = document.querySelector("main h5")?.nextElementSibling?.nextElementSibling?.textContent?.trim() || "";
        const stats = [...document.querySelectorAll("main")].flatMap(element => [...element.querySelectorAll("*")])
          .map(element => element.textContent?.trim())
          .filter(Boolean);
        return { affiliate, company, location, text, stats };
      });
      await detail.close();

      const lines = card.text.split("\n").map(parseNumber);
      const stats = lines.filter(Boolean);
      jobs.push({
        id: card.id,
        title: card.title,
        company: data.company || card.text.split("\n")[1]?.trim() || "",
        location: data.location || card.text.split("\n")[2]?.trim() || "",
        salary: stats.find(value => value.includes("Rp")) || "0",
        quota: "0",
        reward: "0",
        priority: card.text.includes("Prioritas"),
        url: data.affiliate
      });
    }

    const uniqueJobs = [...new Map(jobs.map(job => [job.id, job])).values()];
    const output = {
      source: "staffinc-authenticated-sync",
      capturedAt: new Date().toISOString(),
      jobs: uniqueJobs
    };

    const temporaryPath = `${outputPath}.tmp`;
    fs.writeFileSync(temporaryPath, JSON.stringify(output, null, 2));
    fs.renameSync(temporaryPath, outputPath);
    console.log(`Sinkronisasi selesai: ${uniqueJobs.length} lowongan diperbarui.`);
  } finally {
    await browser.close();
  }
}

if (loginMode) {
  saveAuthenticatedSession().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
} else if (watchMode) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await syncJobs();
    } catch (error) {
      console.error(error.message);
    } finally {
      running = false;
    }
  };
  run();
  setInterval(run, intervalMinutes * 60 * 1000);
  console.log(`Sinkronisasi otomatis aktif setiap ${intervalMinutes} menit.`);
} else {
  syncJobs().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
