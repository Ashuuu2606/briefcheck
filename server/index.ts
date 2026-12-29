import path from "node:path";
import { createApp } from "./app";
import { openStore } from "./store";

const { DATABASE_URL, PORT = "3000" } = process.env;

const store = DATABASE_URL
  ? await openStore(DATABASE_URL).catch((err) => {
      console.error("Sharing is off, the database is unreachable:", err.message);
      return null;
    })
  : null;

createApp(store, path.resolve("dist/client")).listen(Number(PORT), "0.0.0.0", () => {
  console.log(`Briefcheck on port ${PORT}, sharing ${store ? "on" : "off"}`);
});
