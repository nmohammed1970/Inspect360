import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import pg from "pg";
import { fileURLToPath } from "url";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sqlPath = path.resolve(__dirname, "../migrations/addIvyContaboAll.sql");
const sql = fs
  .readFileSync(sqlPath, "utf8")
  // Local DBs may not have the Contabo app role; skip GRANTs here.
  .split("\n")
  .filter((line) => !/^\s*GRANT\b/i.test(line))
  .join("\n");

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query(sql);
  const enabled = await client.query(
    `UPDATE organizations
     SET ivy_enabled = true, updated_at = NOW()
     WHERE id IN (
       SELECT organization_id FROM users
       WHERE email ILIKE '%washi51214%' OR username ILIKE '%washi51214%'
       LIMIT 5
     )
     RETURNING id, name, ivy_enabled`,
  );
  console.log("IVY migration applied. Enabled orgs:", enabled.rows);
} finally {
  await client.end();
}
