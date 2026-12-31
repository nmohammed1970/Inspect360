import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertMigrationTarget,
  connectWithRetry,
  hashMigrationFile,
  loadJournal,
  redactSecrets,
} from "./migrate.mjs";

export async function markBaselineApplied({
  connectionString = process.env.MIGRATION_DATABASE_URL,
  expectedDatabase = process.env.EXPECTED_DATABASE_NAME,
  expectedUser = process.env.EXPECTED_DATABASE_USER || "creativecloud",
  migrationsFolder = path.resolve("migrations"),
} = {}) {
  assertMigrationTarget({ connectionString, expectedDatabase, expectedUser });

  const journal = loadJournal(migrationsFolder);
  if (journal.entries.length !== 1) {
    throw new Error("Baseline mark expects exactly one journal entry");
  }

  const baseline = journal.entries[0];
  const sqlPath = path.join(migrationsFolder, `${baseline.tag}.sql`);
  const hash = hashMigrationFile(sqlPath);

  const client = await connectWithRetry(connectionString);
  try {
    const identity = await client.query("select current_database() as db, current_user as usr");
    if (identity.rows[0].db !== expectedDatabase) {
      throw new Error(`Connected database ${identity.rows[0].db} does not match ${expectedDatabase}`);
    }
    if (identity.rows[0].usr !== expectedUser) {
      throw new Error(`Connected user ${identity.rows[0].usr} is not allowed to mark baseline`);
    }

    await client.query("CREATE SCHEMA IF NOT EXISTS drizzle");
    await client.query(`
      CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at bigint
      )
    `);

    const existing = await client.query(
      "select id, hash, created_at from drizzle.__drizzle_migrations order by created_at desc",
    );
    if (existing.rows.some((row) => Number(row.created_at) === Number(baseline.when))) {
      console.log(`Baseline already marked on ${expectedDatabase}`);
      return { hash, tag: baseline.tag, inserted: false };
    }
    if (existing.rows.length > 0) {
      throw new Error(`Refusing to mark baseline on ${expectedDatabase}: migration history is not empty`);
    }

    await client.query(
      'insert into drizzle.__drizzle_migrations ("hash", "created_at") values ($1, $2)',
      [hash, baseline.when],
    );
    console.log(`Marked baseline ${baseline.tag} as applied on ${expectedDatabase}`);
    return { hash, tag: baseline.tag, inserted: true };
  } finally {
    await client.end();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  markBaselineApplied().catch((error) => {
    console.error(redactSecrets(error instanceof Error ? error.message : error));
    process.exit(1);
  });
}
