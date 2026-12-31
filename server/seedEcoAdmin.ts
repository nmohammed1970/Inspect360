import "dotenv/config";
import { fileURLToPath } from 'url';
import { resolve } from 'path';
import { db } from "./db";
import { adminUsers } from "@shared/schema";
import { validateNewPassword } from "@shared/passwordPolicy";
import { hashPassword } from "./auth";

/**
 * Creates the platform admin, or sets their password again if they already exist.
 * Does NOT seed currencies or subscription plans.
 *
 * The details come from private settings (ADMIN_SEED_*), never from this file.
 */
async function seedEcoAdmin() {
  const email = (process.env.ADMIN_SEED_EMAIL || "").toLowerCase().trim();
  const firstName = (process.env.ADMIN_SEED_FIRST_NAME || "Platform").trim();
  const lastName = (process.env.ADMIN_SEED_LAST_NAME || "Admin").trim();
  if (!email || !process.env.ADMIN_SEED_PASSWORD) {
    throw new Error("Set ADMIN_SEED_EMAIL and ADMIN_SEED_PASSWORD in your private settings first.");
  }
  const check = validateNewPassword(process.env.ADMIN_SEED_PASSWORD);
  if (!check.ok) throw new Error(`ADMIN_SEED_PASSWORD: ${check.message}`);

  const password = await hashPassword(check.password);
  await db
    .insert(adminUsers)
    .values({ email, password, firstName, lastName })
    .onConflictDoUpdate({ target: adminUsers.email, set: { password } });
  console.log("Platform admin is ready.");
}

// Export the function so it can be called from server startup
export { seedEcoAdmin };

// If run directly (not imported), execute and exit
// This check ensures the file only runs when executed directly via npm run seed:plans
// and NOT when imported by index.ts
// Note: This script only seeds the admin user, not currencies or plans
const __filename = fileURLToPath(import.meta.url);
const mainModulePath = process.argv[1] ? resolve(process.argv[1]) : '';
const currentFilePath = resolve(__filename);

// Check if this file is being run directly (not imported)
// Normalize paths for comparison (handle .js vs .ts, and different path separators)
const normalizePath = (path: string) => path.replace(/\\/g, '/').replace(/\.(js|ts)$/, '').toLowerCase();
const isMainModule = mainModulePath && normalizePath(mainModulePath) === normalizePath(currentFilePath);

// Only execute and exit if this file is the main entry point
// When imported by index.ts, this block should NOT execute
if (isMainModule) {
  seedEcoAdmin()
    .then(() => {
      console.log("🎉 Done!");
      process.exit(0);
    })
    .catch((error) => {
      console.error("💥 Fatal error:", error);
      process.exit(1);
    });
}
