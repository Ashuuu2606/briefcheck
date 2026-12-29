import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createApp } from "../server/app";
import { openStore, type Store } from "../server/store";

let server: Server;
let base: string;

function memoryStore(): Store {
  const rows = new Map<string, string>();
  return {
    save: async (id, text) => void rows.set(id, text),
    load: async (id) => rows.get(id) ?? null,
  };
}

// Set TEST_DATABASE_URL to run the same tests against Postgres.
beforeAll(async () => {
  const url = process.env.TEST_DATABASE_URL;
  const app = createApp(url ? await openStore(url) : memoryStore());
  await new Promise<void>((ready) => { server = app.listen(0, () => ready()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => { server.close(); });

const post = (path: string, body: string) => fetch(base + path, { method: "POST", body });

it("checks a brief sent by curl", async () => {
  const res = await fetch(`${base}/check`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "Push after every step.\nNever push without asking.",
  });
  expect(await res.json()).toMatchObject({ verdict: "fix-first", counts: { blocker: 1 } });
});

it("saves a brief and returns it unchanged", async () => {
  const text = "Ünïcode, 'quotes' and\n<script>tags</script>";
  const res = await post("/briefs", text);
  expect(res.status).toBe(201);
  const { id } = await res.json();
  expect(await (await fetch(`${base}/briefs/${id}`)).json()).toEqual({ text });
});

it("refuses keys, empty bodies, large bodies and unknown links", async () => {
  expect((await post("/briefs", "ghp_" + "a".repeat(36))).status).toBe(422);
  expect((await post("/briefs", " ")).status).toBe(400);
  expect((await post("/check", "a".repeat(200_000))).status).toBe(413);
  expect((await fetch(`${base}/briefs/nope`)).status).toBe(404);
});

it("limits how many links one address can create", async () => {
  const codes = [];
  for (let i = 0; i < 21; i++) codes.push((await post("/briefs", "hello")).status);
  expect(codes.at(-1)).toBe(429);
});
