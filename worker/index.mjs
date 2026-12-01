const PLAN_PATH = "/api/planner";
const query = {
  read: "SELECT state_json, revision FROM training_plans WHERE user_id = ?",
  insert: "INSERT INTO training_plans (user_id, state_json) VALUES (?, ?) ON CONFLICT(user_id) DO NOTHING",
  update: "UPDATE training_plans SET state_json = ?, revision = revision + 1 WHERE user_id = ? AND revision = ?",
};
const responseHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

function json(body, status = 200) {
  return Response.json(body, { status, headers: responseHeaders });
}

function getState(row) {
  return cleanState(row ? JSON.parse(row.state_json) : null);
}

function applyChange(state, change) {
  const { kind, key, value } = change ?? {};
  if (kind === "days" && Array.isArray(value) && value.length === 2
      && new Set(value).size === 2 && value.every(day => Number.isInteger(day) && day >= 0 && day <= 6)) {
    state.days = [...value].sort((a, b) => a - b);
    return state;
  }
  if (kind === "terrain" && ["outdoor", "treadmill"].includes(value)) {
    state.terrain = value;
    return state;
  }
  if (kind === "easier" && Number.isInteger(key) && key >= 0 && key <= LAST_WEEK && typeof value === "boolean") {
    state.easier = state.easier.filter(week => week !== key);
    if (value) state.easier.push(key);
    return state;
  }
  if ((kind === "completed" || kind === "adjustments") && typeof key === "string" && isWorkoutKey(key)
      && (value === null || modes.includes(value))) {
    if (kind === "adjustments" && key.endsWith(":race")) return null;
    if (kind === "completed" && value === "rest") return null;
    if (value === null) delete state[kind][key];
    else state[kind][key] = value;
    return state;
  }
  return null;
}

async function handlePlanner(request, db, userId) {
  if (request.method === "GET") {
    const row = await db.prepare(query.read).bind(userId).first();
    return json({ state: getState(row), saved: Boolean(row) });
  }
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const origin = request.headers.get("Origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("Sec-Fetch-Site") === "cross-site") {
    return json({ error: "Invalid request origin." }, 403);
  }
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") {
    return json({ error: "Expected JSON." }, 415);
  }
  const body = await request.text();
  if (body.length > 16_000) return json({ error: "Request too large." }, 413);
  let change;
  try {
    change = JSON.parse(body);
  } catch {
    return json({ error: "Invalid JSON." }, 400);
  }

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = await db.prepare(query.read).bind(userId).first();
    if (row && change?.kind === "import") {
      return json({ state: getState(row), saved: true, error: "Your account already has a saved plan." }, 409);
    }
    const next = change?.kind === "import" && change.value && typeof change.value === "object"
      ? cleanState(change.value)
      : applyChange(getState(row), change);
    if (!next) return json({ error: "Invalid plan change." }, 400);
    const payload = JSON.stringify(next);
    const result = row
      ? await db.prepare(query.update).bind(payload, userId, row.revision).run()
      : await db.prepare(query.insert).bind(userId, payload).run();
    if (result.meta.changes === 1) return json({ state: next, saved: true });
  }
  return json({ error: "Another device updated your plan. Try again." }, 409);
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === PLAN_PATH) {
      const userId = request.headers.get("oai-authenticated-user-id");
      if (!userId) return json({ error: "Sign in with ChatGPT to access your training plan." }, 401);
      try {
        return await handlePlanner(request, env.DB, userId);
      } catch (error) {
        console.error("Planner storage operation failed", error.name);
        return json({ error: "Training records are temporarily unavailable." }, 503);
      }
    }

    const asset = Object.hasOwn(assets, path) ? assets[path] : null;
    if (!asset) return new Response("Not found", { status: 404 });
    if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    const body = request.method === "HEAD" ? null : asset.binary ? Uint8Array.from(atob(asset.body), ch => ch.charCodeAt(0)) : asset.body;
    return new Response(body, { headers: { ...responseHeaders, "Content-Type": asset.type } });
  },
};
