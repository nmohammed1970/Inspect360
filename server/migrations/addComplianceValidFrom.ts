/**
 * Add compliance_documents.valid_from and backfill from created_at.
 * Run: npx tsx server/migrations/addComplianceValidFrom.ts
 */
import "dotenv/config";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { pool } from "../db";

const __dirname = dirname(fileURLToPath(import.meta.url));

async function run() {
  try {
    const sql = readFileSync(join(__dirname, "addComplianceValidFrom.sql"), "utf8");
    await pool.query(sql);
    console.log("compliance_documents.valid_from migration applied");
    await pool.end();
    process.exit(0);
  } catch (e: any) {
    console.error("Migration failed:", e.message);
    process.exit(1);
  }
}

run();
