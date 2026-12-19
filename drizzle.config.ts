import "dotenv/config";
import { defineConfig } from "drizzle-kit";

const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;

if (!url) {
  throw new Error("MIGRATION_DATABASE_URL or DATABASE_URL must be set for Drizzle Kit");
}

export default defineConfig({
  out: "./migrations",
  schema: ["./shared/schema.ts", "./shared/blockManagementSchema.ts"],
  dialect: "postgresql",
  dbCredentials: {
    url,
  },
});
