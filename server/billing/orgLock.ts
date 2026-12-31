import { sql } from "drizzle-orm";
import { db } from "../db";

export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Either the pool or an open transaction. */
export type DbExecutor = typeof db | DbTransaction;

/**
 * Each locked job holds a database connection, some of them while Stripe responds, and may need a
 * second one for a read or an audit row. Capping them leaves connections for everything else;
 * without a cap, enough webhooks at once would wait for each other forever.
 */
const MAX_LOCKED_JOBS = 4;
let runningJobs = 0;
const waitingJobs: Array<() => void> = [];

async function takePlace(): Promise<void> {
  if (runningJobs < MAX_LOCKED_JOBS) {
    runningJobs += 1;
    return;
  }
  await new Promise<void>((resolve) => waitingJobs.push(resolve));
}

/** Hands the place straight to the next job in line, so the count never exceeds the cap. */
function leavePlace(): void {
  const next = waitingJobs.shift();
  if (next) next();
  else runningJobs -= 1;
}

/**
 * Serialises billing state changes for one organisation, across processes. Webhooks, confirmations
 * and the scheduler all take this lock, and read provider state inside it, so a slower request can
 * never overwrite newer state. Changes made inside must use the supplied transaction. Never nest it.
 */
export async function withOrgBillingLock<T>(
  organizationId: string,
  work: (tx: DbTransaction) => Promise<T>,
): Promise<T> {
  await takePlace();
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`billing:${organizationId}`}, 0))`);
      return work(tx);
    });
  } finally {
    leavePlace();
  }
}
