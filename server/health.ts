/** Answers for the deployment's checks: is the program running, and can it reach its database. */
import type { Express, Request, Response } from "express";
import { pool } from "./db";

const DATABASE_LIMIT_MS = 3_000;
/** Anyone can call the check, so one database query serves all callers for a few seconds. */
const REUSE_MS = 5_000;

const version = process.env.APP_VERSION || "dev";
let last: { at: number; ok: boolean } | null = null;
let checking: Promise<boolean> | null = null;

export async function databaseAnswers(from: Pick<typeof pool, "query"> = pool): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      from.query("SELECT 1"),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer in ${DATABASE_LIMIT_MS}ms`)), DATABASE_LIMIT_MS);
      }),
    ]);
    return true;
  } catch (error: any) {
    console.error("[health] database check failed:", error?.message || error);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function databaseHealthy(): Promise<boolean> {
  if (last && Date.now() - last.at < REUSE_MS) return last.ok;
  checking ??= databaseAnswers(pool).then((ok) => {
    last = { at: Date.now(), ok };
    checking = null;
    return ok;
  });
  return checking;
}

export function registerHealthRoutes(app: Express) {
  /** The program is running. A short database fault does not change this answer. */
  app.get("/api/live", (_req: Request, res: Response) => {
    res.status(200).json({ ok: true, service: "inspect360", version });
  });

  /** Ready for people to use: 503 while the database cannot be reached. */
  app.get("/api/health", async (_req: Request, res: Response) => {
    const database = await databaseHealthy();
    res
      .status(database ? 200 : 503)
      .json({ ok: database, service: "inspect360", version, database: database ? "ok" : "unreachable" });
  });
}
