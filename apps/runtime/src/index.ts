import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { healthRouter } from "./routes/health.js";
import { runsRouter } from "./routes/runs.js";
import { documentsRouter } from "./routes/documents.js";
import { publishRouter } from "./routes/publish.js";
import { collaboratorsRouter } from "./routes/collaborators.js";
import { accessRouter } from "./routes/access.js";
import { secretsRouter } from "./routes/secrets.js";
import { loadRecentRunsFromDb, recoverInterruptedRuns } from "./store/runStore.js";

const app = new Hono();

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------

app.use("*", logger());

app.use(
  "*",
  cors({
    origin: [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
    ],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Accept", "Authorization"],
    exposeHeaders: ["Content-Type"],
  })
);

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

app.route("/", healthRouter);
app.route("/", runsRouter);
app.route("/", documentsRouter);
app.route("/", publishRouter);
app.route("/", collaboratorsRouter);
app.route("/", accessRouter);
app.route("/", secretsRouter);

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

const PORT = Number(process.env["PORT"] ?? 8787);

// Mark in-flight runs from a previous process as interrupted, then load recent runs,
// all before accepting requests.
try {
  const n = await recoverInterruptedRuns();
  if (n > 0) console.log(`⚠ Marked ${n} in-flight run(s) as interrupted`);
  await loadRecentRunsFromDb();
  console.log("✅ Loaded recent runs from DB");
} catch (err) {
  console.warn("⚠ Could not recover/load runs from DB:", err);
}

serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(`\n🔌 Livewire runtime listening on http://localhost:${info.port}\n`);
});
