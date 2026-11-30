// =========================================================
// CloudTask API — Phase 3
// Author: Yasim Malik (23I-3001)
//
// REST API for CloudTask, backed by Cloudflare D1.
// Routes:
//   GET    /api/tasks       → list all tasks
//   POST   /api/tasks       → create a task
//   PATCH  /api/tasks/:id   → update status
//   DELETE /api/tasks/:id   → delete a task
// =========================================================

// ---------------------------------------------------------
// CORS — allow Mahyar's Pages frontend to call this Worker.
// During local dev the frontend runs on http://localhost:3000
// (npx serve) or http://localhost:5500 (python http.server),
// so we allow several localhost variants plus the deployed
// Pages URL in production.
// ---------------------------------------------------------
function corsHeaders(origin) {
  // TODO: Replace this placeholder with the real Pages URL in Phase 5.
  const isAllowed =
    origin === "null" ||
    origin === "https://cloudtask-manager.pages.dev/" || // <-- PASTE IT HERE (No slash at the end)
    /^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(origin);
  return {
    "Access-Control-Allow-Origin": isAllowed ? origin : "",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

// ---------------------------------------------------------
// Response helpers — keep every response shape identical.
// Success: { success: true,  data: ... }
// Failure: { success: false, error: "..." }
// ---------------------------------------------------------
function jsonResponse(data, status = 200, origin = null) {
  return new Response(JSON.stringify({ success: true, data }), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}

function errorResponse(message, status = 400, origin = null) {
  return new Response(JSON.stringify({ success: false, error: message }), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}

// ---------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------
const MAX_TITLE = 120;
const MAX_DESCRIPTION = 500;

function validateTaskInput(body) {
  if (!body || typeof body !== "object") {
    return { ok: false, error: "Request body must be JSON" };
  }
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const description =
    typeof body.description === "string" ? body.description.trim() : "";

  if (!title) return { ok: false, error: "Title is required" };
  if (title.length > MAX_TITLE)
    return { ok: false, error: `Title must be ≤ ${MAX_TITLE} characters` };
  if (description.length > MAX_DESCRIPTION)
    return {
      ok: false,
      error: `Description must be ≤ ${MAX_DESCRIPTION} characters`,
    };

  return { ok: true, title, description };
}

function parseId(param) {
  const id = Number(param);
  if (!Number.isInteger(id) || id <= 0) return null;
  return id;
}

// ---------------------------------------------------------
// Handlers — one per route. Each receives (request, env, origin)
// ---------------------------------------------------------

// GET /api/tasks
async function handleGetTasks(env, origin) {
  const { results } = await env.DB.prepare(
    "SELECT id, title, description, status, created_at, updated_at FROM tasks ORDER BY id DESC"
  ).all();
  return jsonResponse(results, 200, origin);
}

// POST /api/tasks
async function handleCreateTask(request, env, origin) {
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON body", 400, origin);
  }

  const v = validateTaskInput(body);
  if (!v.ok) return errorResponse(v.error, 400, origin);

  const result = await env.DB.prepare(
    "INSERT INTO tasks (title, description) VALUES (?, ?) RETURNING *"
  )
    .bind(v.title, v.description)
    .first();

  return jsonResponse(result, 201, origin);
}

// PATCH /api/tasks/:id — currently only status can be changed
async function handleUpdateTask(request, env, origin, id) {
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON body", 400, origin);
  }

  const status = typeof body.status === "string" ? body.status.trim() : "";
  if (!["pending", "completed"].includes(status)) {
    return errorResponse("Status must be 'pending' or 'completed'", 400, origin);
  }

  // Confirm the task exists first, so we can return a clean 404.
  const existing = await env.DB.prepare(
    "SELECT id FROM tasks WHERE id = ?"
  )
    .bind(id)
    .first();
  if (!existing) return errorResponse("Task not found", 404, origin);

  const updated = await env.DB.prepare(
    "UPDATE tasks SET status = ?, updated_at = datetime('now') WHERE id = ? RETURNING *"
  )
    .bind(status, id)
    .first();

  return jsonResponse(updated, 200, origin);
}

// DELETE /api/tasks/:id
async function handleDeleteTask(env, origin, id) {
  const result = await env.DB.prepare("DELETE FROM tasks WHERE id = ?")
    .bind(id)
    .run();

  if (result.meta.changes === 0) {
    return errorResponse("Task not found", 404, origin);
  }
  return jsonResponse({ id, deleted: true }, 200, origin);
}

// ---------------------------------------------------------
// Router
// ---------------------------------------------------------
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || null;

    // CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    try {
      // Health check
      if (url.pathname === "/" && request.method === "GET") {
        return jsonResponse(
          {
            service: "cloudtask-api",
            message: "Worker is running. See /api/tasks.",
          },
          200,
          origin
        );
      }

      // /api/tasks  (GET, POST)
      if (url.pathname === "/api/tasks") {
        if (request.method === "GET") {
          return await handleGetTasks(env, origin);
        }
        if (request.method === "POST") {
          return await handleCreateTask(request, env, origin);
        }
        return errorResponse("Method not allowed", 405, origin);
      }

      // /api/tasks/:id  (PATCH, DELETE)
      const match = url.pathname.match(/^\/api\/tasks\/([^/]+)$/);
      if (match) {
        const id = parseId(match[1]);
        if (id === null) return errorResponse("Invalid task id", 400, origin);

        if (request.method === "PATCH") {
          return await handleUpdateTask(request, env, origin, id);
        }
        if (request.method === "DELETE") {
          return await handleDeleteTask(env, origin, id);
        }
        return errorResponse("Method not allowed", 405, origin);
      }

      return errorResponse("Not Found", 404, origin);
    } catch (err) {
      // Last-resort catch so the Worker never crashes into a raw 500 HTML page.
      console.error("Unhandled error:", err);
      return errorResponse("Internal Server Error", 500, origin);
    }
  },
};