import { and, eq, sql, type SQL } from "drizzle-orm";
import { backgroundWork } from "@shared/schema";
import { db } from "./db";
import { BillingError } from "./billing/billingErrors";

export type WorkKind = "inspection_analysis" | "comparison_report" | "ivy_job" | "reapit_job" | "hmo_impact_run";

const HEARTBEAT_MS = 20_000;
const running = new Map<string, { kind: WorkKind; id: string }>();
let stopping = false;
let heartbeat: NodeJS.Timeout | undefined;

/** Thrown between two steps of a job when the server is about to stop. */
export class InterruptedError extends Error {
  constructor() {
    super("The server is restarting");
  }
}

export const isStopping = () => stopping;
export const beginStopping = () => {
  stopping = true;
};
export const runningWork = () => [...running.values()];

export function stopIfRestarting() {
  if (stopping) throw new InterruptedError();
}

/** New AI work would be cut off straight away. */
export function refuseWhileRestarting() {
  if (stopping) throw new BillingError(429, "Inspect360 is being updated. Please try again in a minute.", "RESTARTING");
}

const showAlive = (kind: WorkKind, id: string) =>
  db
    .insert(backgroundWork)
    .values({ kind, workId: id })
    .onConflictDoUpdate({ target: [backgroundWork.kind, backgroundWork.workId], set: { heartbeatAt: sql`now()` } });

/** Keeps a sign of life in the database while the work runs, so interrupted work can be recognised. */
export async function trackWork<T>(kind: WorkKind, id: string, work: () => Promise<T>): Promise<T> {
  const key = `${kind}:${id}`;
  running.set(key, { kind, id });
  heartbeat ??= setInterval(() => {
    for (const item of running.values()) {
      showAlive(item.kind, item.id).catch((error) => console.error("[background] Heartbeat failed:", error.message));
    }
  }, HEARTBEAT_MS).unref();
  try {
    await showAlive(kind, id);
    return await work();
  } finally {
    running.delete(key);
    await db
      .delete(backgroundWork)
      .where(and(eq(backgroundWork.kind, kind), eq(backgroundWork.workId, id)))
      .catch((error) => console.error("[background] Could not clear finished work:", error.message));
  }
}

const STALE = sql.raw("interval '90 seconds'");

/**
 * Matches work that was cut off: its sign of life went quiet, or it never had one and is old
 * (work from before signs of life were recorded).
 */
export function wasCutOff(kind: WorkKind, id: SQL | any, startedAt: SQL | any): SQL {
  return sql`(
    exists (select 1 from background_work b where b.kind = ${kind} and b.work_id = ${id} and b.heartbeat_at < now() - ${STALE})
    or (
      not exists (select 1 from background_work b where b.kind = ${kind} and b.work_id = ${id})
      and coalesce(${startedAt}, 'epoch'::timestamp) < (now() at time zone 'utc') - interval '10 minutes'
    )
  )`;
}

export const clearCutOffWork = () => db.delete(backgroundWork).where(sql`heartbeat_at < now() - interval '10 minutes'`);
