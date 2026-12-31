import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sqlPath = path.join(__dirname, "../migrations/addIvyOutboxColumns.sql");
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL missing");
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const sql = fs.readFileSync(sqlPath, "utf8");
  await client.query(sql);
  const r = await client.query(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_name = 'ivy_events' AND column_name LIKE 'outbox%'
    ORDER BY 1
  `);
  console.log("outbox columns:", r.rows.map((x) => x.column_name).join(", "));
  console.log("addIvyOutboxColumns.sql applied OK");
} finally {
  await client.end();
}
