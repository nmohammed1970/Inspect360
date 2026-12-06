import { Client } from "pg";
import fs from "fs";
const env = fs.readFileSync(".env", "utf8");
const line = env.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="));
const url = line.slice("DATABASE_URL=".length).replace(/^"|"$/g, "");
const client = new Client({ connectionString: url });
await client.connect();
const r = await client.query(
  `SELECT public_code, status, approved_at FROM partners WHERE public_code = 'WASHI512D05EC2'`
);
console.log(r.rows);
await client.end();
