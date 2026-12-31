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
const APP_DB_ROLE = "inspect360";
const APPLIED_SQL_TABLE = "inspect360_applied_sql";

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

function quoteIdent(name) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error(`Unsafe SQL identifier: ${name}`);
  }
  return `"${name}"`;
}

function listSqlFiles(folder) {
  if (!fs.existsSync(folder)) return [];
  return fs
    .readdirSync(folder)
    .filter((name) => name.toLowerCase().endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));
}

function isSkippedServerMigration(filename) {
  const lower = filename.toLowerCase();
  return lower.startsWith("rollback") || lower.startsWith("wipe") || lower.startsWith("_");
}

function loadHistoricalServerMigrations(migrationsFolder) {
  const historicalPath = path.join(migrationsFolder, "sql", "historical-server-migrations.json");
  if (!fs.existsSync(historicalPath)) return new Set();
  const parsed = JSON.parse(fs.readFileSync(historicalPath, "utf8"));
  if (!Array.isArray(parsed)) {
    throw new Error("migrations/sql/historical-server-migrations.json must be an array of filenames");
  }
  return new Set(parsed.map((name) => String(name)));
}

function extractCreatedTables(sqlText) {
  const tables = [];
  const pattern = /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_]*))/gi;
  let match;
  while ((match = pattern.exec(sqlText))) {
    tables.push(match[1] || match[2]);
  }
  return [...new Set(tables)];
}

async function ensureAppliedSqlTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS ${APPLIED_SQL_TABLE} (
      filename text PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now(),
      source text NOT NULL DEFAULT 'apply'
    )
  `);
}

async function loadAppliedSql(client) {
  const result = await client.query(`select filename, checksum from ${APPLIED_SQL_TABLE}`);
  return new Map(result.rows.map((row) => [row.filename, row.checksum]));
}

async function recordAppliedSql(client, filename, checksum, source) {
  await client.query(
    `insert into ${APPLIED_SQL_TABLE} (filename, checksum, source)
     values ($1, $2, $3)
     on conflict (filename) do nothing`,
    [filename, checksum, source],
  );
}

async function grantAppRoleOnCreatedTables(client, sqlText) {
  const role = await client.query("select 1 from pg_roles where rolname = $1", [APP_DB_ROLE]);
  if (!role.rows.length) return;
  const tables = extractCreatedTables(sqlText);
  for (const table of tables) {
    await client.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${quoteIdent(table)} TO ${quoteIdent(APP_DB_ROLE)}`,
    );
  }
  if (tables.length) {
    await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${quoteIdent(APP_DB_ROLE)}`);
  }
}

async function applySqlFile(client, filePath, trackingName) {
  const sqlText = fs.readFileSync(filePath, "utf8");
  assertSafeMigrationSql(sqlText, trackingName);
  const checksum = hashMigrationFile(filePath);
  await client.query("BEGIN");
  try {
    await client.query(sqlText);
    await grantAppRoleOnCreatedTables(client, sqlText);
    await recordAppliedSql(client, trackingName, checksum, "apply");
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  return checksum;
}

export async function applyPendingSqlMigrations({
  client,
  expectedDatabase,
  migrationsFolder = path.resolve("migrations"),
  serverMigrationsFolder = path.resolve("server", "migrations"),
} = {}) {
  await ensureAppliedSqlTable(client);
  const applied = await loadAppliedSql(client);
  const historical = loadHistoricalServerMigrations(migrationsFolder);
  const pending = [];

  const sqlFolder = path.join(migrationsFolder, "sql");
  for (const filename of listSqlFiles(sqlFolder)) {
    const trackingName = `sql/${filename}`;
    const filePath = path.join(sqlFolder, filename);
    const checksum = hashMigrationFile(filePath);
    const previous = applied.get(trackingName);
    if (previous) {
      if (previous !== checksum) {
        throw new Error(`Migration ${trackingName} changed after it was applied`);
      }
      continue;
    }
    pending.push({ trackingName, filePath, checksum, action: "apply" });
  }

  for (const filename of listSqlFiles(serverMigrationsFolder)) {
    if (isSkippedServerMigration(filename)) continue;
    const trackingName = `server/${filename}`;
    const filePath = path.join(serverMigrationsFolder, filename);
    const checksum = hashMigrationFile(filePath);
    const previous = applied.get(trackingName);
    if (previous) {
      if (previous !== checksum && !historical.has(filename)) {
        throw new Error(`Migration ${trackingName} changed after it was applied`);
      }
      continue;
    }
    if (historical.has(filename)) {
      pending.push({ trackingName, filePath, checksum, action: "baseline" });
      continue;
    }
    pending.push({ trackingName, filePath, checksum, action: "apply" });
  }

  if (pending.length === 0) {
    console.log(`No pending SQL migrations for ${expectedDatabase}`);
    return { pending: [] };
  }

  console.log(`Checking ${pending.length} SQL migration(s) on ${expectedDatabase}:`);
  const appliedNow = [];
  for (const item of pending) {
    if (item.action === "baseline") {
      await recordAppliedSql(client, item.trackingName, item.checksum, "baseline");
      console.log(`- baseline ${item.trackingName}`);
      continue;
    }
    console.log(`- apply ${item.trackingName}`);
    await applySqlFile(client, item.filePath, item.trackingName);
    appliedNow.push(item.trackingName);
  }

  console.log(`SQL migrations complete for ${expectedDatabase}`);
  return { pending: appliedNow };
}

const SAMPLE_TENANT_STEP = "data/reset-sample-tenant-passwords";

function scryptHex(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

/**
 * Runs once. Every new company used to get a sample tenant with the same well-known password.
 * Gives those still using it a random one; sample tenants whose password was changed are left alone.
 */
export async function resetSampleTenantPasswords(client) {
  await ensureAppliedSqlTable(client);
  if ((await loadAppliedSql(client)).has(SAMPLE_TENANT_STEP)) return 0;
  const { rows } = await client.query(
    `select id, password from users where role = 'tenant' and email like 'joe.bloggs+%@inspect360.demo'`,
  );
  let changed = 0;
  await client.query("BEGIN");
  try {
    for (const row of rows) {
      const [hash, salt] = String(row.password || "").split(".");
      if (!salt || !/^[0-9a-f]{128}$/i.test(hash)) continue;
      const known = await scryptHex("password123", salt);
      if (!crypto.timingSafeEqual(known, Buffer.from(hash, "hex"))) continue;
      const newSalt = crypto.randomBytes(16).toString("hex");
      const newKey = await scryptHex(crypto.randomBytes(32).toString("hex"), newSalt);
      await client.query("update users set password = $1 where id = $2", [`${newKey.toString("hex")}.${newSalt}`, row.id]);
      changed += 1;
    }
    await recordAppliedSql(client, SAMPLE_TENANT_STEP, "1", "apply");
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  console.log(`Sample tenants given a random password: ${changed} of ${rows.length}`);
  return changed;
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
      console.log(`No pending Drizzle migrations for ${expectedDatabase}`);
    } else {
      console.log(`Applying ${pending.length} pending Drizzle migration(s) on ${expectedDatabase}:`);
      for (const entry of pending) {
        console.log(`- ${entry.tag}`);
      }

      const db = drizzle({ client });
      await migrate(db, { migrationsFolder });
      console.log(`Drizzle migrations complete for ${expectedDatabase}`);
    }

    const sqlResult = await applyPendingSqlMigrations({
      client,
      expectedDatabase,
      migrationsFolder,
    });
    await resetSampleTenantPasswords(client);
    return {
      pending: [...pending.map((entry) => entry.tag), ...sqlResult.pending],
    };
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
