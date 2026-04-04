const CALENDAR_SERVER_URL = "http://localhost:5678";

// ── Check server status ──────────────────────────────────────────────────────
async function checkServer() {
  const dot = document.getElementById("serverDot");
  const status = document.getElementById("serverStatus");
  try {
    const res = await fetch(`${CALENDAR_SERVER_URL}/health`, {
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok) {
      dot.classList.remove("offline");
      status.textContent = "Calendar sync active";
    } else {
      throw new Error();
    }
  } catch {
    dot.classList.add("offline");
    status.textContent = "Calendar server offline";
  }
}

// ── Load and render assignments ──────────────────────────────────────────────
function renderAssignments(tasks, lastScan, syncedIds) {
  const content = document.getElementById("content");

  if (!tasks || tasks.length === 0) {
    content.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">✅</div>
        <div class="empty-title">All clear!</div>
        <div class="empty-sub">No pending submissions found.<br/>Open your portal to run a fresh scan.</div>
      </div>
    `;
    return;
  }

  const total = tasks.length;
  const synced = tasks.filter(
    (t) => t.alreadySynced || syncedIds.includes(t.id),
  ).length;
  const pending = total - synced;

  content.innerHTML = `
    <div class="summary">
      <div class="pill pill-red">
        <div class="pill-number">${total}</div>
        <div class="pill-label">Pending</div>
      </div>
      <div class="pill pill-green">
        <div class="pill-number">${synced}</div>
        <div class="pill-label">In Calendar</div>
      </div>
      <div class="pill pill-navy">
        <div class="pill-number">${pending}</div>
        <div class="pill-label">Not Synced</div>
      </div>
    </div>
    <div class="section-label">Assignments</div>
    <div class="assignment-list" id="list"></div>
  `;

  const list = document.getElementById("list");
  tasks.forEach((task, i) => {
    const isSynced = task.alreadySynced || syncedIds.includes(task.id);
    const card = document.createElement("div");
    card.className = `assignment-card ${isSynced ? "synced" : ""}`;
    card.style.animationDelay = `${i * 60}ms`;
    card.innerHTML = `
      <div class="card-subject">${task.subject || "Subject"}</div>
      <div class="card-name">${task.assignmentName || task.text}</div>
      <div class="card-meta">
        <span class="card-deadline">📅 ${task.deadline || task.date}</span>
        <span class="card-badge ${isSynced ? "badge-synced" : "badge-pending"}">
          ${isSynced ? "✓ In Calendar" : "⏳ Pending"}
        </span>
      </div>
    `;
    list.appendChild(card);
  });
}

// ── Load data from chrome.storage ───────────────────────────────────────────
function loadData() {
  chrome.storage.local.get(
    ["pendingTasks", "lastScanTime", "syncedAssignmentIds"],
    (result) => {
      try {
        const tasks = result.pendingTasks || [];
        const lastScan = result.lastScanTime || "";
        const syncedIds = result.syncedAssignmentIds || [];

        if (lastScan) {
          document.getElementById("lastScan").textContent = lastScan;
        }

        renderAssignments(tasks, lastScan, syncedIds);
      } catch (err) {
        document.getElementById("content").innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">⚠️</div>
          <div class="empty-title">Display error</div>
          <div class="empty-sub">${err.message}</div>
        </div>`;
      }
    },
  );
}

// ── Buttons ──────────────────────────────────────────────────────────────────
document.getElementById("openPortal").addEventListener("click", () => {
  chrome.tabs.create({ url: "https://horizon.ucp.edu.pk" }); // update URL if needed
});

document.getElementById("clearData").addEventListener("click", () => {
  if (
    confirm(
      "Clear all sync data? Assignments will be re-added to Calendar on next scan.",
    )
  ) {
    chrome.storage.local.remove(
      ["syncedAssignmentIds", "pendingTasks", "lastScanTime"],
      () => {
        loadData();
      },
    );
  }
});

// ── Init ─────────────────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  checkServer();
  loadData();
});
