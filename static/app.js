const MAX_POINTS = 30;
let latestProcesses = [];
let alertHistory = [];
let lastNotifAt = {};
let thresholdsInitialized = false;

// Elemen DOM
const connDot = document.getElementById("conn-dot");
const connStatus = document.getElementById("conn-status");
const sysSubtitle = document.getElementById("sys-subtitle");
const alertBanner = document.getElementById("alert-banner");
const toastContainer = document.getElementById("toast-container");

const cpuPercentEl = document.getElementById("cpu-percent");
const cpuBarEl = document.getElementById("cpu-bar");
const cpuCoresEl = document.getElementById("cpu-cores");
const cpuDetailEl = document.getElementById("cpu-detail");
const cpuFreqEl = document.getElementById("cpu-freq");

const ramPercentEl = document.getElementById("ram-percent");
const ramBarEl = document.getElementById("ram-bar");
const ramTotalEl = document.getElementById("ram-total");
const ramDetailEl = document.getElementById("ram-detail");

const procCountEl = document.getElementById("proc-count");
const uptimeTextEl = document.getElementById("uptime-text");
const netIoEl = document.getElementById("net-io");
const lastUpdateEl = document.getElementById("last-update");

const coreGridEl = document.getElementById("core-grid");
const storageListEl = document.getElementById("storage-list");
const alertHistoryEl = document.getElementById("alert-history");
const procTbodyEl = document.getElementById("proc-tbody");
const procSearchEl = document.getElementById("proc-search");
const procSortEl = document.getElementById("proc-sort");

const thForm = document.getElementById("threshold-form");
const thCpuInput = document.getElementById("th-cpu");
const thRamInput = document.getElementById("th-ram");
const thDiskInput = document.getElementById("th-disk");
const btnBrowserNotif = document.getElementById("btn-browser-notif");

// Inisialisasi Grafik Chart.js
const ctx = document.getElementById("usageChart").getContext("2d");
const usageChart = new Chart(ctx, {
  type: "line",
  data: {
    labels: [],
    datasets: [
      {
        label: "CPU (%)",
        data: [],
        borderColor: "#38bdf8",
        backgroundColor: "rgba(56, 189, 248, 0.12)",
        tension: 0.3,
        fill: true,
        pointRadius: 2,
      },
      {
        label: "RAM (%)",
        data: [],
        borderColor: "#a78bfa",
        backgroundColor: "rgba(167, 139, 250, 0.12)",
        tension: 0.3,
        fill: true,
        pointRadius: 2,
      },
    ],
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    scales: {
      y: {
        min: 0,
        max: 100,
        ticks: { color: "#94a3b8", callback: (v) => `${v}%` },
        grid: { color: "rgba(148, 163, 184, 0.12)" },
      },
      x: {
        ticks: { color: "#94a3b8", maxTicksLimit: 8 },
        grid: { display: false },
      },
    },
    plugins: {
      legend: { labels: { color: "#f1f5f9" } },
    },
  },
});

function setBarLevel(barEl, value, warnAt) {
  barEl.style.width = `${Math.min(100, Math.max(0, value))}%`;
  barEl.classList.remove("warn", "danger");
  if (value >= 95) {
    barEl.classList.add("danger");
  } else if (value >= warnAt) {
    barEl.classList.add("warn");
  }
}

function showToast(message, level = "warning") {
  const toast = document.createElement("div");
  toast.className = `toast ${level === "danger" ? "danger" : ""}`;
  toast.textContent = message;
  toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), 5000);
}

function triggerBrowserNotification(message) {
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification("Peringatan Linux OS Monitor", { body: message });
  }
}

function renderProcesses() {
  const keyword = procSearchEl.value.trim().toLowerCase();
  const sortBy = procSortEl.value;

  let list = latestProcesses.filter((p) => {
    if (!keyword) return true;
    return (
      String(p.pid).includes(keyword) ||
      p.name.toLowerCase().includes(keyword) ||
      p.username.toLowerCase().includes(keyword)
    );
  });

  if (sortBy === "mem") {
    list.sort((a, b) => b.memory_percent - a.memory_percent);
  } else if (sortBy === "pid") {
    list.sort((a, b) => a.pid - b.pid);
  } else {
    list.sort((a, b) => b.cpu_percent - a.cpu_percent);
  }

  if (list.length === 0) {
    procTbodyEl.innerHTML =
      '<tr><td colspan="7" class="muted center">Tidak ada proses yang cocok.</td></tr>';
    return;
  }

  procTbodyEl.innerHTML = list
    .map(
      (p) => `
      <tr>
        <td>${p.pid}</td>
        <td><strong>${escapeHtml(p.name)}</strong></td>
        <td>${escapeHtml(p.username)}</td>
        <td><span class="status-pill">${escapeHtml(p.status)}</span></td>
        <td class="num">${p.cpu_percent.toFixed(1)}%</td>
        <td class="num">${p.memory_percent.toFixed(1)}%</td>
        <td class="num">${p.memory_mb.toFixed(1)} MB</td>
      </tr>`
    )
    .join("");
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function handleAlerts(alerts) {
  if (!alerts || alerts.length === 0) {
    alertBanner.classList.add("hidden");
    alertBanner.innerHTML = "";
    return;
  }

  alertBanner.classList.remove("hidden");
  alertBanner.innerHTML = alerts
    .map((a) => `<div><strong>[${a.time}]</strong> ${escapeHtml(a.message)}</div>`)
    .join("");

  const nowMs = Date.now();
  alerts.forEach((a) => {
    const key = `${a.type}:${a.level}`;
    // Cooldown 15 detik agar notifikasi tidak spam setiap 2 detik
    if (!lastNotifAt[key] || nowMs - lastNotifAt[key] > 15000) {
      lastNotifAt[key] = nowMs;
      showToast(a.message, a.level);
      triggerBrowserNotification(a.message);
      alertHistory.unshift(a);
      if (alertHistory.length > 20) alertHistory.pop();
    }
  });

  if (alertHistory.length > 0) {
    alertHistoryEl.innerHTML = alertHistory
      .map(
        (a) =>
          `<li class="${a.level === "danger" ? "danger" : ""}"><strong>[${a.time}]</strong> ${escapeHtml(a.message)}</li>`
      )
      .join("");
  }
}

function updateDashboard(data) {
  const { system, cpu, memory, storage, network, processes, thresholds, alerts } = data;

  sysSubtitle.textContent = `${system.hostname} • ${system.os_name} (Kernel ${system.kernel} ${system.architecture})`;
  lastUpdateEl.textContent = `Update: ${data.timestamp}`;

  // CPU
  cpuPercentEl.textContent = `${cpu.percent}%`;
  cpuCoresEl.textContent = `${system.cpu_cores_logical} Thread (${system.cpu_cores_physical} Core)`;
  cpuDetailEl.textContent = `Load Avg: ${system.load_avg.join(" / ")}`;
  cpuFreqEl.textContent = cpu.freq_mhz ? `${cpu.freq_mhz} MHz` : "Frekuensi N/A";
  setBarLevel(cpuBarEl, cpu.percent, thresholds.cpu_percent);

  // Per Core
  coreGridEl.innerHTML = cpu.per_core
    .map((val, idx) => {
      const cls = val >= 95 ? "danger" : val >= thresholds.cpu_percent ? "warn" : "";
      return `
        <div class="core-item">
          <div class="core-top"><span>Core ${idx}</span><span>${val}%</span></div>
          <div class="progress"><div class="progress-bar ${cls}" style="width:${val}%"></div></div>
        </div>`;
    })
    .join("");

  // RAM
  ramPercentEl.textContent = `${memory.percent}%`;
  ramTotalEl.textContent = `${memory.total_gb} GB`;
  ramDetailEl.textContent = `Terpakai: ${memory.used_gb} GB | Tersedia: ${memory.available_gb} GB | Swap: ${memory.swap_percent}%`;
  setBarLevel(ramBarEl, memory.percent, thresholds.ram_percent);

  // Proses & Uptime & Jaringan
  procCountEl.textContent = data.process_count;
  uptimeTextEl.textContent = `Uptime: ${system.uptime}`;
  netIoEl.textContent = `${network.bytes_sent_mb} / ${network.bytes_recv_mb} MB`;

  // Grafik
  usageChart.data.labels.push(data.timestamp);
  usageChart.data.datasets[0].data.push(cpu.percent);
  usageChart.data.datasets[1].data.push(memory.percent);
  if (usageChart.data.labels.length > MAX_POINTS) {
    usageChart.data.labels.shift();
    usageChart.data.datasets[0].data.shift();
    usageChart.data.datasets[1].data.shift();
  }
  usageChart.update();

  // Penyimpanan
  storageListEl.innerHTML = storage
    .map((d) => {
      const cls = d.percent >= 95 ? "danger" : d.percent >= thresholds.disk_percent ? "warn" : "";
      return `
        <div class="storage-item">
          <div class="storage-top">
            <span>${escapeHtml(d.mountpoint)} (${escapeHtml(d.fstype)})</span>
            <span>${d.percent}%</span>
          </div>
          <div class="progress"><div class="progress-bar ${cls}" style="width:${d.percent}%"></div></div>
          <div class="storage-meta">
            <span>Device: ${escapeHtml(d.device)}</span>
            <span>${d.used_gb} GB / ${d.total_gb} GB (Sisa ${d.free_gb} GB)</span>
          </div>
        </div>`;
    })
    .join("");

  // Sinkronisasi input threshold pertama kali
  if (!thresholdsInitialized) {
    thCpuInput.value = thresholds.cpu_percent;
    thRamInput.value = thresholds.ram_percent;
    thDiskInput.value = thresholds.disk_percent;
    thresholdsInitialized = true;
  }

  // Proses & Notifikasi
  latestProcesses = processes;
  renderProcesses();
  handleAlerts(alerts);
}

// Event Listener Filter & Form
procSearchEl.addEventListener("input", renderProcesses);
procSortEl.addEventListener("change", renderProcesses);

thForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    cpu_percent: Number(thCpuInput.value),
    ram_percent: Number(thRamInput.value),
    disk_percent: Number(thDiskInput.value),
  };
  try {
    const res = await fetch("/api/thresholds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error("Gagal menyimpan batas notifikasi");
    showToast("Batas notifikasi berhasil diperbarui.", "warning");
  } catch (err) {
    showToast(err.message, "danger");
  }
});

btnBrowserNotif.addEventListener("click", async () => {
  if (!("Notification" in window)) {
    showToast("Browser ini tidak mendukung Notification API.", "danger");
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm === "granted") {
    btnBrowserNotif.textContent = "Notifikasi Browser Aktif";
    showToast("Notifikasi browser diaktifkan.");
  } else {
    showToast("Izin notifikasi browser ditolak.", "danger");
  }
});

// Koneksi WebSocket dengan auto-reconnect
function connectWebSocket() {
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  const wsUrl = `${proto}://${window.location.host}/ws/metrics`;
  const ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    connDot.className = "status-dot online";
    connStatus.textContent = "Terhubung (Real-Time)";
  };

  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);
    updateDashboard(data);
  };

  ws.onclose = () => {
    connDot.className = "status-dot offline";
    connStatus.textContent = "Terputus, mencoba ulang...";
    setTimeout(connectWebSocket, 3000);
  };

  ws.onerror = () => {
    ws.close();
  };
}

connectWebSocket();
