/**
 * BM Screens 12–13 — Documents / Golden Thread + Client Reporting.
 * Run: npx tsx server/migrations/addBmDocumentsPacksScreens1213.ts
 */
import "dotenv/config";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { pool } from "../db";

const __dirname = dirname(fileURLToPath(import.meta.url));

async function run() {
  try {
    const sql = readFileSync(join(__dirname, "addBmDocumentsPacksScreens1213.sql"), "utf8");
    await pool.query(sql);
    console.log("addBmDocumentsPacksScreens1213 migration applied");
    await pool.end();
    process.exit(0);
  } catch (e: any) {
    console.error("Migration failed:", e.message);
    process.exit(1);
  }
}

run();
