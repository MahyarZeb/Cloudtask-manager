// =========================================================
// CloudTask API — Phase 1 placeholder
// The real REST API + D1 integration is added in Phase 3.
// =========================================================

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Health-check route so you can confirm the Worker is running.
    if (url.pathname === "/") {
  // TEMP: verify DB binding is present
  let dbOk = false;
  try {
    const result = await env.DB.prepare("SELECT COUNT(*) AS n FROM tasks").first();
    dbOk = true;
  } catch (e) {
    dbOk = false;
  }
  return new Response(
    JSON.stringify({
      success: true,
      data: {
        service: "cloudtask-api",
        message: "Worker is running. Real API arrives in Phase 3.",
        db_bound: dbOk,
      },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

    return new Response(
      JSON.stringify({ success: false, error: "Not Found" }),
      {
        status: 404,
        headers: { "Content-Type": "application/json" },
      }
    );
  },
};