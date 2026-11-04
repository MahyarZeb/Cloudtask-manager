/* ============================================================
   CloudTask — Frontend logic
   Author: Mahyar Zeb (23I-2031)

   Talks to the Cloudflare Worker REST API.
   Data is NEVER stored in localStorage — it lives in D1.
   ============================================================ */

// -----------------------------------------------------------------
// CONFIG — replace with Yasim's real deployed Worker URL before
// deploying to Pages. For local dev with `wrangler dev`, keep this.
// -----------------------------------------------------------------
const API_BASE_URL = "http://127.0.0.1:8787";
// 👆 Phase 5: change to e.g. "https://cloudtask-api.YOUR-SUBDOMAIN.workers.dev"

// -----------------------------------------------------------------
// STATE — this is UI state only. Real data lives in D1.
// -----------------------------------------------------------------
const state = {
  tasks: [],          // latest list fetched from the API
  filter: "all",      // "all" | "pending" | "completed"
  search: "",         // search query string
  loading: false,
};

// -----------------------------------------------------------------
// DOM references
// -----------------------------------------------------------------
const $ = (sel) => document.querySelector(sel);
const el = {
  form:        $("#add-task-form"),
  title:       $("#task-title"),
  description: $("#task-description"),
  addBtn:      $("#add-task-btn"),
  search:      $("#search-input"),
  filterBtns:  document.querySelectorAll(".filter-btn"),
  taskList:    $("#task-list"),
  emptyState:  $("#empty-state"),
  loading:     $("#loading"),
  toast:       $("#toast"),
  apiStatus:   $("#api-status"),
  statTotal:   $("#stat-total"),
  statPending: $("#stat-pending"),
  statCompleted: $("#stat-completed"),
};

// -----------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------

/** Show a transient toast. kind = "success" | "error" */
function showToast(message, kind = "success") {
  el.toast.textContent = message;
  el.toast.className = `toast ${kind}`;
  el.toast.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.toast.classList.add("hidden"), 3000);
}

/** Toggle loading/empty states based on state. */
function updateUiStates() {
  el.loading.classList.toggle("hidden", !state.loading);

  const visible = getVisibleTasks();
  const showEmpty = !state.loading && visible.length === 0;
  el.emptyState.classList.toggle("hidden", !showEmpty);
}

/** Escape user-controlled text before injecting into HTML. */
function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/** Format a D1 timestamp for display. */
function formatDate(value) {
  if (!value) return "—";
  // D1 returns SQLite style: "2026-11-04 10:00:00"
  // Convert to ISO-ish for Date parsing.
  const iso = value.includes("T") ? value : value.replace(" ", "T") + "Z";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString();
}

/** Compute stats from the current task list. */
function computeStats(tasks) {
  const total = tasks.length;
  const completed = tasks.filter((t) => t.status === "completed").length;
  const pending = total - completed;
  return { total, pending, completed };
}

/** Render the stats cards. */
function renderStats() {
  const { total, pending, completed } = computeStats(state.tasks);
  el.statTotal.textContent = total;
  el.statPending.textContent = pending;
  el.statCompleted.textContent = completed;
}

/** Apply the current filter + search to state.tasks. */
function getVisibleTasks() {
  const q = state.search.trim().toLowerCase();
  return state.tasks.filter((t) => {
    const matchesFilter =
      state.filter === "all" || t.status === state.filter;
    const matchesSearch =
      !q || t.title.toLowerCase().includes(q);
    return matchesFilter && matchesSearch;
  });
}

/** Render the task list HTML. */
function renderTasks() {
  const visible = getVisibleTasks();

  // Empty string when no tasks — the empty-state div handles messaging.
  if (visible.length === 0) {
    el.taskList.innerHTML = "";
    updateUiStates();
    return;
  }

  el.taskList.innerHTML = visible
    .map((task) => {
      const isCompleted = task.status === "completed";
      return `
        <article class="task-card ${isCompleted ? "is-completed" : ""}"
                 data-id="${task.id}">
          <div class="task-main">
            <div class="task-title">${escapeHtml(task.title)}</div>
            ${
              task.description
                ? `<div class="task-description">${escapeHtml(task.description)}</div>`
                : ""
            }
            <div class="task-meta">
              Created: ${escapeHtml(formatDate(task.created_at))}
              &nbsp;·&nbsp;
              <span class="status-pill ${isCompleted ? "completed" : ""}">
                ${isCompleted ? "Completed" : "Pending"}
              </span>
            </div>
          </div>
          <div class="task-actions">
            <button class="icon-btn"
                    data-action="toggle"
                    title="${isCompleted ? "Mark as pending" : "Mark as completed"}">
              ${isCompleted ? "↩" : "✓"}
            </button>
            <button class="icon-btn danger"
                    data-action="delete"
                    title="Delete task">🗑</button>
          </div>
        </article>
      `;
    })
    .join("");

  updateUiStates();
}

/** Update the API status pill in the header. */
function setApiStatus(kind, text) {
  el.apiStatus.className = `api-status ${kind}`;
  el.apiStatus.textContent = text;
}

// -----------------------------------------------------------------
// API layer — one function per endpoint from the README
// -----------------------------------------------------------------

/**
 * GET /api/tasks
 * Fetches all tasks from D1 via the Worker.
 */
async function apiGetTasks() {
  const res = await fetch(`${API_BASE_URL}/api/tasks`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    throw new Error(body.error || `Failed to load tasks (${res.status})`);
  }
  return body.data || [];
}

/**
 * POST /api/tasks
 * Creates a new task in D1 via the Worker.
 */
async function apiCreateTask({ title, description }) {
  const res = await fetch(`${API_BASE_URL}/api/tasks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, description }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    throw new Error(body.error || `Failed to create task (${res.status})`);
  }
  return body.data;
}

/**
 * PATCH /api/tasks/:id
 * Updates a task's status ("pending" | "completed").
 */
async function apiUpdateStatus(id, status) {
  const res = await fetch(`${API_BASE_URL}/api/tasks/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    throw new Error(body.error || `Failed to update task (${res.status})`);
  }
  return body.data;
}

/**
 * DELETE /api/tasks/:id
 * Deletes a task from D1.
 */
async function apiDeleteTask(id) {
  const res = await fetch(`${API_BASE_URL}/api/tasks/${id}`, {
    method: "DELETE",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    throw new Error(body.error || `Failed to delete task (${res.status})`);
  }
  return true;
}

// -----------------------------------------------------------------
// Orchestration — reload tasks from the Worker and re-render
// -----------------------------------------------------------------

/** Load tasks from the Worker and update the UI. */
async function loadTasks() {
  state.loading = true;
  renderTasks();          // shows loader + hides empty state
  try {
    const tasks = await apiGetTasks();
    state.tasks = tasks;
    setApiStatus("ok", "API: online");
  } catch (err) {
    setApiStatus("error", "API: offline");
    showToast(err.message, "error");
    state.tasks = [];
  } finally {
    state.loading = false;
    renderStats();
    renderTasks();
  }
}

// -----------------------------------------------------------------
// Event handlers
// -----------------------------------------------------------------

// Create task
el.form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = el.title.value.trim();
  const description = el.description.value.trim();

  if (!title) {
    showToast("Please enter a task title.", "error");
    el.title.focus();
    return;
  }

  el.addBtn.disabled = true;
  el.addBtn.textContent = "Adding…";
  try {
    await apiCreateTask({ title, description });
    el.form.reset();
    el.title.focus();
    showToast("Task created.", "success");
    await loadTasks();       // refresh from server
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    el.addBtn.disabled = false;
    el.addBtn.textContent = "+ Add task";
  }
});

// Search
el.search.addEventListener("input", (e) => {
  state.search = e.target.value;
  renderTasks();
});

// Filter buttons
el.filterBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    state.filter = btn.dataset.filter;
    el.filterBtns.forEach((b) =>
      b.classList.toggle("is-active", b === btn)
    );
    renderTasks();
  });
});

// Toggle / Delete — event delegation on the list
el.taskList.addEventListener("click", async (e) => {
  const actionBtn = e.target.closest("button[data-action]");
  if (!actionBtn) return;

  const card = actionBtn.closest(".task-card");
  if (!card) return;

  const id = Number(card.dataset.id);
  const action = actionBtn.dataset.action;

  // Find current status to compute the opposite.
  const task = state.tasks.find((t) => t.id === id);
  if (!task) return;

  if (action === "toggle") {
    const next = task.status === "completed" ? "pending" : "completed";
    actionBtn.disabled = true;
    try {
      await apiUpdateStatus(id, next);
      showToast(`Task marked ${next}.`, "success");
      await loadTasks();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      actionBtn.disabled = false;
    }
  }

  if (action === "delete") {
    if (!confirm(`Delete task "${task.title}"?`)) return;
    actionBtn.disabled = true;
    try {
      await apiDeleteTask(id);
      showToast("Task deleted.", "success");
      await loadTasks();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      actionBtn.disabled = false;
    }
  }
});

// -----------------------------------------------------------------
// Boot
// -----------------------------------------------------------------
loadTasks();