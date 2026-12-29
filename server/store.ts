import pg from "pg";

export interface Store {
  save(id: string, text: string): Promise<void>;
  load(id: string): Promise<string | null>;
}

export async function openStore(url: string): Promise<Store> {
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  // An idle connection dropped by the database must not crash the server.
  pool.on("error", (err) => console.error("postgres:", err.message));
  await pool.query(`
    CREATE TABLE IF NOT EXISTS briefs (
      id text PRIMARY KEY,
      body text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
  return {
    async save(id, text) {
      await pool.query("INSERT INTO briefs (id, body) VALUES ($1, $2)", [id, text]);
    },
    async load(id) {
      const { rows } = await pool.query("SELECT body FROM briefs WHERE id = $1", [id]);
      return rows[0]?.body ?? null;
    },
  };
}
