const demoJobs = [
  { id: 9239, title: "Distributor Sales Executive (DSE)", company: "Indosat Ooredoo Hutchison", location: "Kab. Tegal, Jawa Tengah", salary: "0", quota: "0", reward: "0", priority: true, url: "https://loker.staffinc.co/MENAP" },
  { id: 11318, title: "Sales Relationship Officer", company: "CT Corp", location: "Kab. Indragiri Hulu, Riau", salary: "0", quota: "0", reward: "0", priority: true, url: "https://loker.staffinc.co/CMZ6M" },
  { id: 11254, title: "ZYN Connector", company: "Staffinc Group", location: "Kota Denpasar, Bali", salary: "0", quota: "0", reward: "0", priority: true, url: "https://loker.staffinc.co/GARMW" }
];

let jobs = [...demoJobs];

const list = document.querySelector("#job-list");
const emptyState = document.querySelector("#empty-state");
const count = document.querySelector("#job-count");
const count2 = document.querySelector("#job-count-main");
const search = document.querySelector("#search");
const locationFilter = document.querySelector("#location-filter");
const dialog = document.querySelector("#job-dialog");

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char]));
}

function initials(company) {
  return company.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join("").toUpperCase();
}

function locationIcon() {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-5 7-12a7 7 0 1 0-14 0c0 7 7 12 7 12Z"/><circle cx="12" cy="9" r="2"/></svg>';
}

function render(items) {
  count.textContent = items.length;
  count2.textContent = items.length;
  emptyState.hidden = items.length > 0;
  list.hidden = items.length === 0;
  list.innerHTML = items.map(job => `
    <a class="job-card" href="${escapeHtml(job.url || `https://affiliate.staffinc.co/partners/job-posts/${job.id}`)}" target="_blank" rel="noopener" aria-label="Buka lowongan ${escapeHtml(job.title)}">
      <div class="job-card-top">
        <div class="company-logo">${escapeHtml(initials(job.company || "LO"))}</div>
        ${job.priority ? '<span class="priority">PRIORITAS ↑</span>' : '<span></span>'}
      </div>
      <h3>${escapeHtml(job.title)}</h3>
      <p class="company">${escapeHtml(job.company)}</p>
      <div class="location">${locationIcon()}<span>${escapeHtml(job.location)}</span></div>
    </a>
  `).join("");
}

function applyFilters() {
  const term = search.value.trim().toLowerCase();
  const location = locationFilter.value;
  render(jobs.filter(job => {
    const searchable = `${job.title} ${job.company} ${job.location}`.toLowerCase();
    return (!term || searchable.includes(term)) && (!location || job.location === location);
  }));
}

function populateLocations() {
  const locations = [...new Set(jobs.map(job => job.location))].sort();
  locationFilter.innerHTML = '<option value="">Semua lokasi</option>' + locations.map(location => `<option value="${escapeHtml(location)}">${escapeHtml(location)}</option>`).join("");
}

async function loadJobs() {
  try {
    const response = await fetch("/api/jobs");
    if (!response.ok) throw new Error("Data tidak tersedia");
    const result = await response.json();
    if (Array.isArray(result.jobs) && result.jobs.length) {
      jobs = result.jobs;
      populateLocations();
      render(jobs);
      showToast(result.source === "staffinc-browser-snapshot" ? "Data dari halaman Staffinc berhasil dimuat" : "Menampilkan data demo");
      return;
    }
  } catch {
    showToast("Koneksi data belum aktif, menampilkan contoh");
  }
  populateLocations();
  render(jobs);
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2600);
}

document.querySelector("#search-button").addEventListener("click", applyFilters);
search.addEventListener("keydown", event => { if (event.key === "Enter") applyFilters(); });
search.addEventListener("input", applyFilters);
locationFilter.addEventListener("change", applyFilters);
document.querySelector("#reset-filter").addEventListener("click", () => {
  search.value = "";
  locationFilter.value = "";
  applyFilters();
});
loadJobs();
