(async function () {
  console.log(
    "Portal Scanner Extension: Loaded and waiting for subjects to appear...",
  );

  // ── Google Calendar Sync Config ──────────────────────────────────────────
  const CALENDAR_SERVER_URL = "http://localhost:5678";
  // ────────────────────────────────────────────────────────────────────────

  // Clear dismissal flag on login page
  if (document.querySelector('input[type="password"]')) {
    sessionStorage.removeItem("portal_scanner_dismissed");
  }

  let scanStarted = false;

  function checkAndStart() {
    if (scanStarted) return;
    const subjectHeaders = document.querySelectorAll(".card-header.bg-primary");
    if (subjectHeaders.length === 0) return;
    scanStarted = true;
    clearInterval(checkInterval);
    console.log(
      "Portal Scanner: Found subjects, scanning for pending submissions...",
    );
    runScanner(subjectHeaders);
  }

  const checkInterval = setInterval(checkAndStart, 1000);

  // ── Duplicate Prevention Helpers ─────────────────────────────────────────

  function getSyncedIds() {
    return new Promise((resolve) => {
      chrome.storage.local.get(["syncedAssignmentIds"], (result) => {
        resolve(result.syncedAssignmentIds || []);
      });
    });
  }

  function saveSyncedIds(ids) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ syncedAssignmentIds: ids }, resolve);
    });
  }

  // Stable unique key per assignment — same assignment always gets same key
  function getAssignmentKey(subjectName, assignmentName, dueDate) {
    return `${subjectName}__${assignmentName}__${dueDate}`
      .toLowerCase()
      .replace(/\s+/g, "_");
  }

  // ── Save pending tasks for popup display ─────────────────────────────────

  function savePendingForPopup(tasks) {
    chrome.storage.local.set({
      pendingTasks: tasks,
      lastScanTime: new Date().toLocaleString(),
    });
  }

  // ── Calendar Sync Helper ─────────────────────────────────────────────────

  async function syncToGoogleCalendar(tasks, showToast) {
    if (tasks.length === 0) return;

    let serverAvailable = false;
    try {
      const health = await fetch(`${CALENDAR_SERVER_URL}/health`, {
        signal: AbortSignal.timeout(2000),
      });
      serverAvailable = health.ok;
    } catch (_) {
      serverAvailable = false;
    }

    if (!serverAvailable) {
      showToast(
        `📅 <b>Google Calendar Sync:</b><br/>` +
          `Local bridge server is not running.<br/>` +
          `<span style="font-size:11px;">Run <code style="background:#ffffff22;padding:2px 5px;border-radius:3px;">python calendar_server.py</code> to enable sync.</span>`,
        false,
      );
      return;
    }

    try {
      showToast(
        `📅 Syncing ${tasks.length} new event(s) to Google Calendar...`,
      );

      const response = await fetch(`${CALENDAR_SERVER_URL}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tasks }),
      });

      const result = await response.json();

      if (response.ok) {
        showToast(
          `✅ <b>Google Calendar Synced!</b><br/>` +
            `Added <b>${result.added}</b> new event(s) with reminders 📅`,
          false,
        );
      } else {
        showToast(
          `⚠️ Calendar sync error: ${result.error || "Unknown error"}`,
          true,
        );
      }
    } catch (err) {
      console.error("Calendar sync failed:", err);
      showToast(`⚠️ Could not sync to Google Calendar.`, true);
    }
  }

  // ── Main Scanner ─────────────────────────────────────────────────────────

  async function runScanner(subjectHeaders) {
    if (sessionStorage.getItem("portal_scanner_dismissed") === "true") {
      console.log("Portal Scanner: Dismissed for this session. Skipping scan.");
      return;
    }

    let allPendingTasks = []; // all pending tasks (for popup display)
    let newTasksToSync = []; // only NEW ones not yet in Google Calendar
    let pendingCount = 0;

    // Load already-synced assignment IDs
    const syncedIds = await getSyncedIds();
    console.log(
      `Portal Scanner: ${syncedIds.length} assignments already synced.`,
    );

    // Build notification container
    const notifyContainer = document.createElement("div");
    notifyContainer.style.cssText = `
            position:fixed; bottom:20px; right:20px; z-index:999999;
            font-family:'Galano21',Roboto,sans-serif;
            display:flex; flex-direction:column; align-items:flex-end;
            max-width:380px;
        `;
    document.body.appendChild(notifyContainer);

    // Dismiss button
    const dismissBtn = document.createElement("div");
    dismissBtn.innerHTML = "✕ Dismiss All Notifications";
    dismissBtn.style.cssText = `
            background:rgba(17,43,79,0.9); backdrop-filter:blur(4px);
            color:white; padding:8px 16px; border-radius:20px; cursor:pointer;
            font-size:12px; margin-bottom:12px; font-weight:600;
            transition:all 0.3s ease; border:1px solid rgba(255,255,255,0.2);
            box-shadow:0 4px 6px -1px rgba(0,0,0,0.2);
        `;
    dismissBtn.onmouseover = () => {
      dismissBtn.style.background = "#991B1E";
      dismissBtn.style.transform = "scale(1.05)";
    };
    dismissBtn.onmouseout = () => {
      dismissBtn.style.background = "rgba(17,43,79,0.9)";
      dismissBtn.style.transform = "scale(1)";
    };
    dismissBtn.onclick = () => {
      sessionStorage.setItem("portal_scanner_dismissed", "true");
      notifyContainer.style.opacity = "0";
      setTimeout(() => notifyContainer.remove(), 400);
      document
        .querySelectorAll(".portal-scanner-badge")
        .forEach((b) => b.remove());
      document.querySelectorAll(".portal-scanner-highlight").forEach((h) => {
        h.style.border = "";
        h.style.boxShadow = "";
        h.classList.remove("portal-scanner-highlight");
      });
    };
    notifyContainer.appendChild(dismissBtn);

    function showToast(message, isAlert = false) {
      const toast = document.createElement("div");
      toast.style.cssText = `
                background:${isAlert ? "#991B1E" : "#112B4F"};
                color:white; padding:15px 25px; margin-bottom:10px;
                border-radius:8px; box-shadow:0 10px 15px -3px rgba(0,0,0,0.3);
                font-size:14px; font-weight:bold; transition:opacity 0.4s ease;
                line-height:1.5;
            `;
      toast.innerHTML = message;
      notifyContainer.appendChild(toast);
      if (!isAlert) {
        setTimeout(() => {
          toast.style.opacity = "0";
          setTimeout(() => toast.remove(), 400);
        }, 5000);
      }
      return toast;
    }

    const checkingToast = showToast(
      `Background Scan: Checking ${subjectHeaders.length} subjects for pending uploads... ⏳`,
    );

    const scanPromises = Array.from(subjectHeaders).map(async (header) => {
      const subjectName = header.textContent.trim();

      let linkElement = header.closest("a");
      if (!linkElement) {
        const parentCard = header.closest(".card") || header.parentElement;
        if (parentCard) linkElement = parentCard.querySelector("a");
      }
      if (!linkElement || !linkElement.href) return;

      try {
        const response = await fetch(linkElement.href);
        const htmlText = await response.text();
        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlText, "text/html");

        const submissionLink = Array.from(doc.querySelectorAll("a")).find(
          (a) => {
            const href = a.getAttribute("href") || "";
            return (
              a.textContent.trim().toLowerCase() === "submission" ||
              href.includes("/submission/")
            );
          },
        );

        if (submissionLink) {
          let submissionUrl = submissionLink.getAttribute("href");
          if (submissionUrl.startsWith("/"))
            submissionUrl = window.location.origin + submissionUrl;

          const subResponse = await fetch(submissionUrl);
          const subHtml = await subResponse.text();
          const subDoc = parser.parseFromString(subHtml, "text/html");

          const rows = subDoc.querySelectorAll("tbody tr");
          let subjectHasPending = false;
          let pendingAssignments = [];

          rows.forEach((row) => {
            const actionColumn = row.querySelector(".upload_submission");
            if (
              actionColumn &&
              actionColumn.textContent.trim().toLowerCase() === "upload"
            ) {
              subjectHasPending = true;
              pendingCount++;

              const assignmentName =
                row
                  .querySelector(".rec_submission_title")
                  ?.textContent.trim() ||
                row.querySelectorAll("td")[1]?.textContent.trim() ||
                "Assignment";

              let dueDateStr =
                row
                  .querySelector(".rec_submission_due_date")
                  ?.textContent.trim() || "";
              if (!dueDateStr) {
                const tds = Array.from(row.querySelectorAll("td"));
                const dateTd = tds.find(
                  (td) =>
                    /\d{2,4}[-/]\d{1,2}[-/]\d{1,2}/.test(td.textContent) ||
                    /\d{1,2}:\d{2}/.test(td.textContent),
                );
                if (dateTd) dueDateStr = dateTd.textContent.trim();
              }

              let taskDate = new Date().toISOString().split("T")[0];
              let taskTime = "23:59";
              let displayDeadline = "No deadline specified";

              if (dueDateStr) {
                displayDeadline = dueDateStr;
                const parts = dueDateStr.replace(/\s+/g, " ").trim().split(" ");
                if (parts.length >= 1) taskDate = parts[0];
                if (parts.length >= 2) {
                  const timeParts = parts[1].split(":");
                  if (timeParts.length >= 2)
                    taskTime = `${timeParts[0]}:${timeParts[1]}`;
                }
              }

              pendingAssignments.push({
                name: assignmentName,
                deadline: displayDeadline,
              });

              // Stable key — same assignment always produces same key
              const assignmentKey = getAssignmentKey(
                subjectName,
                assignmentName,
                dueDateStr,
              );
              const isAlreadySynced = syncedIds.includes(assignmentKey);

              const task = {
                id: assignmentKey,
                text: `${subjectName} - ${assignmentName}`,
                subject: subjectName,
                assignmentName: assignmentName,
                date: taskDate,
                time: taskTime,
                deadline: displayDeadline,
                priority: "High",
                done: false,
                isPortal: true,
                category: "Academics",
                alreadySynced: isAlreadySynced,
              };

              allPendingTasks.push(task);

              if (!isAlreadySynced) {
                newTasksToSync.push(task);
                console.log(`Portal Scanner: New → ${assignmentKey}`);
              } else {
                console.log(
                  `Portal Scanner: Already synced, skipping → ${assignmentKey}`,
                );
              }
            }
          });

          if (subjectHasPending) {
            const badge = document.createElement("span");
            badge.style.cssText = `
                            background-color:#991B1E; color:white;
                            padding:4px 10px; border-radius:20px;
                            font-size:12px; font-weight:bold;
                            margin-left:10px; display:inline-block;
                        `;
            badge.innerHTML =
              pendingAssignments.length === 1
                ? "🚨 Pending Upload"
                : `🚨 ${pendingAssignments.length} Pending Uploads`;
            badge.className = "portal-scanner-badge";
            header.appendChild(badge);
            header.style.border = "2px solid #991B1E";
            header.style.boxShadow = "0 0 10px rgba(153,27,30,0.4)";
            header.classList.add("portal-scanner-highlight");

            const toastDetails = pendingAssignments
              .map((p) => `• ${p.name} (Due: ${p.deadline})`)
              .join("<br/>");
            showToast(
              `🚨 Pending submission for:<br/>` +
                `<b style="font-size:16px;">${subjectName}</b><br/>` +
                `<div style="font-size:12px;margin-top:5px;">${toastDetails}</div>`,
              true,
            );
          }
        }
      } catch (error) {
        console.error(`Error scanning subject: ${subjectName}`, error);
      }
    });

    await Promise.all(scanPromises);
    checkingToast.remove();

    // Save all pending tasks for popup to display
    savePendingForPopup(allPendingTasks);

    if (pendingCount === 0) {
      showToast("✅ Scanned all subjects: No pending submissions found!");
    } else {
      showToast(
        `⚠️ Scan Complete: Found <b style="font-size:18px;">${pendingCount}</b> pending submission(s)!`,
        true,
      );
    }

    // ── Sync only NEW assignments ────────────────────────────────────────
    if (newTasksToSync.length > 0) {
      await syncToGoogleCalendar(newTasksToSync, showToast);
      // Mark these as synced so they're skipped next time
      const updatedIds = [...syncedIds, ...newTasksToSync.map((t) => t.id)];
      await saveSyncedIds(updatedIds);
      console.log(
        `Portal Scanner: Saved ${newTasksToSync.length} new synced IDs.`,
      );
    } else if (pendingCount > 0) {
      showToast(
        `📅 All ${pendingCount} assignment(s) already in Google Calendar — no duplicates added.`,
        false,
      );
    }
  }
})();
