import { randomBytes } from "node:crypto";
import path from "node:path";
import express from "express";
import { checkBrief } from "../shared/check";
import type { Store } from "./store";

const MAX_BODY = "100kb";
const SHARES_PER_HOUR = 20;

export function createApp(store: Store | null, clientDir?: string) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((_req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:",
    });
    next();
  });
  app.use("/api", express.text({ type: () => true, limit: MAX_BODY }));

  const shares = new Map<string, number>();
  setInterval(() => shares.clear(), 3_600_000).unref();

  const bodyOf = (req: express.Request) => (typeof req.body === "string" ? req.body : "");

  app.get("/api/status", (_req, res) => {
    res.json({ sharing: store !== null });
  });

  app.post("/api/check", (req, res) => {
    const text = bodyOf(req);
    if (!text.trim()) return void res.status(400).json({ error: "Send the brief as the request body." });
    res.json(checkBrief(text));
  });

  app.post("/api/briefs", async (req, res) => {
    if (!store) return void res.status(503).json({ error: "Sharing is off because no database is connected." });
    const text = bodyOf(req);
    if (!text.trim()) return void res.status(400).json({ error: "There is nothing to share yet." });
    if (checkBrief(text).findings.some((f) => f.rule === "secret")) {
      return void res.status(422).json({ error: "Remove the key from the brief before sharing it." });
    }
    const ip = req.ip ?? "unknown";
    const used = shares.get(ip) ?? 0;
    if (used >= SHARES_PER_HOUR) return void res.status(429).json({ error: "Too many links this hour. Try again later." });
    shares.set(ip, used + 1);
    const id = randomBytes(9).toString("base64url");
    await store.save(id, text);
    res.status(201).json({ id });
  });

  app.get("/api/briefs/:id", async (req, res) => {
    const text = store && (await store.load(req.params.id));
    if (!text) return void res.status(404).json({ error: "No brief at this link." });
    res.json({ text });
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Unknown endpoint." });
  });

  if (clientDir) {
    app.use(express.static(clientDir));
    app.get(["/", "/b/:id"], (_req, res) => res.sendFile(path.join(clientDir, "index.html")));
  }

  const onError: express.ErrorRequestHandler = (err, _req, res, _next) => {
    if (err.type === "entity.too.large") return void res.status(413).json({ error: "Briefs are limited to 100 KB." });
    console.error(err);
    res.status(500).json({ error: "Something failed on the server. Try again." });
  };
  app.use(onError);
  return app;
}
