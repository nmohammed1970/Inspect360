import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

const FORBIDDEN_SQL = /\b(DROP\s+TABLE|DROP\s+DATABASE|DROP\s+SCHEMA|TRUNCATE)\b/i;
const CONNECT_ATTEMPTS = 20;
const CONNECT_DELAY_MS = 1500;

export function redactSecrets(value) {
  return String(value ?? "").replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[redacted-database-url]");
}

export function parseDatabaseUrl(connectionString) {
  const parsed = new URL(connectionString);
  return {
    user: decodeURIComponent(parsed.username || ""),
    database: decodeURIComponent((parsed.pathname || "").replace(/^\//, "")),
    host: parsed.hostname,
  };
}

export function assertMigrationTarget({ connectionString, expectedDatabase, expectedUser = "creativecloud" }) {
  if (!connectionString) {
    throw new Error("MIGRATION_DATABASE_URL is required");
  }
  if (!expectedDatabase) {
    throw new Error("EXPECTED_DATABASE_NAME is required");
  }

  const parsed = parseDatabaseUrl(connectionString);
  if (parsed.user === "inspect360") {
    throw new Error("Migrations must run as creativecloud, not inspect360");
  }
  if (parsed.user !== expectedUser) {
    throw new Error(`Migration user must be ${expectedUser}`);
  }
  if (parsed.database !== expectedDatabase) {
    throw new Error(`Migration URL database must be ${expectedDatabase}`);
  }
  return parsed;
}

export function assertSafeMigrationSql(sqlText, tag) {
  if (FORBIDDEN_SQL.test(sqlText)) {
    throw new Error(`Refusing migration ${tag}: destructive SQL is not allowed`);
  }
}

export function loadJournal(migrationsFolder) {
  const journalPath = path.join(migrationsFolder, "meta", "_journal.json");
  if (!fs.existsSync(journalPath)) {
    throw new Error("Missing migrations/meta/_journal.json");
  }
  return JSON.parse(fs.readFileSync(journalPath, "utf8"));
}

export function hashMigrationFile(filePath) {
  const query = fs.readFileSync(filePath).toString();
  return crypto.createHash("sha256").update(query).digest("hex");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function connectWithRetry(connectionString) {
  let lastError;
  for (let attempt = 1; attempt <= CONNECT_ATTEMPTS; attempt += 1) {
    const client = new pg.Client({ connectionString });
    try {
      await client.connect();
      return client;
    } catch (error) {
      lastError = error;
      try {
        await client.end();
      } catch {
        // Ignore close errors while retrying.
      }
      console.log(`Waiting for Postgres (${attempt}/${CONNECT_ATTEMPTS})`);
      await sleep(CONNECT_DELAY_MS);
    }
  }
  throw lastError;
}

export async function runMigrations({
  connectionString = process.env.MIGRATION_DATABASE_URL,
  expectedDatabase = process.env.EXPECTED_DATABASE_NAME,
  expectedUser = process.env.EXPECTED_DATABASE_USER || "creativecloud",
  migrationsFolder = path.resolve("migrations"),
} = {}) {
  assertMigrationTarget({ connectionString, expectedDatabase, expectedUser });

  const journal = loadJournal(migrationsFolder);
  for (const entry of journal.entries) {
    const sqlPath = path.join(migrationsFolder, `${entry.tag}.sql`);
    if (!fs.existsSync(sqlPath)) {
      throw new Error(`Missing migration SQL for ${entry.tag}`);
    }
    assertSafeMigrationSql(fs.readFileSync(sqlPath, "utf8"), entry.tag);
  }

  const client = await connectWithRetry(connectionString);
  try {
    const identity = await client.query("select current_database() as db, current_user as usr");
    const currentDatabase = identity.rows[0].db;
    const currentUser = identity.rows[0].usr;
    if (currentDatabase !== expectedDatabase) {
      throw new Error(`Connected database ${currentDatabase} does not match ${expectedDatabase}`);
    }
    if (currentUser !== expectedUser) {
      throw new Error(`Connected user ${currentUser} is not allowed to migrate`);
    }

    const history = await client.query(`
      select created_at
      from drizzle.__drizzle_migrations
      order by created_at desc
      limit 1
    `).catch(() => ({ rows: [], missing: true }));
    const lastApplied = history.rows[0] ? Number(history.rows[0].created_at) : 0;
    if (!history.rows[0]) {
      const existing = await client.query(`
        select 1
        from information_schema.tables
        where table_schema = 'public' and table_name = 'users'
        limit 1
      `);
      if (existing.rows.length > 0) {
        throw new Error("Existing database is not baselined. Mark the current Drizzle baseline as applied before migrate.");
      }
    }
    const pending = journal.entries.filter((entry) => Number(entry.when) > lastApplied);

    if (pending.length === 0) {
      console.log(`No pending migrations for ${expectedDatabase}`);
      return { pending: [] };
    }

    console.log(`Applying ${pending.length} pending migration(s) on ${expectedDatabase}:`);
    for (const entry of pending) {
      console.log(`- ${entry.tag}`);
    }

    const db = drizzle({ client });
    await migrate(db, { migrationsFolder });
    console.log(`Migrations complete for ${expectedDatabase}`);
    return { pending: pending.map((entry) => entry.tag) };
  } finally {
    await client.end();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  runMigrations().catch((error) => {
    console.error(redactSecrets(error instanceof Error ? error.message : error));
    process.exit(1);
  });
}
