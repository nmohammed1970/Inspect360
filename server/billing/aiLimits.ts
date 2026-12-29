import { AsyncLocalStorage, AsyncResource } from "node:async_hooks";
import type { RequestHandler } from "express";
import type { Multer } from "multer";
import { and, desc, eq, like, sql } from "drizzle-orm";
import { db } from "../db";
import { aiUsageCounters } from "@shared/billingCatalogSchema";
import { organizations } from "@shared/schema";
import { BillingError } from "./billingErrors";
import { raiseBillingException } from "./billingExceptions";
import * as catalog from "./catalogService";
import { alertOwners } from "./ownerAlerts";
import type { DbExecutor } from "./orgLock";

/** Starting values. Admins change them in Billing operations. */
const LIMIT_DEFAULTS = {
  /** One request is about one inspection point, one chat message or one document. */
  companyDailyRequests: 2_000,
  overallDailyRequests: 20_000,
  analysesPerInspection: 3,
};
export type AiLimits = typeof LIMIT_DEFAULTS;
type LimitName = keyof AiLimits;
const LIMIT_NAMES = Object.keys(LIMIT_DEFAULTS) as LimitName[];
const configKey = (name: LimitName) => `ai_limit_${name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`;

/** An alert goes out when this share of a daily limit is used. */
const CLOSE_TO_LIMIT = 0.8;
const OVERALL = "all";
const companyScope = (organizationId: string) => `org:${organizationId}`;
const today = () => new Date().toISOString().slice(0, 10);

export class AiLimitError extends BillingError {
  constructor(message: string) {
    super(429, message, "AI_LIMIT_REACHED");
  }
}

type AiContext = { organizationId: string | null; limitError?: AiLimitError };
const context = new AsyncLocalStorage<AiContext>();

/** For work that no signed-in person started, such as an incoming email. */
export function runAiFor<T>(organizationId: string, work: () => Promise<T>): Promise<T> {
  return context.run({ organizationId }, work);
}

/**
 * Remembers which company a request belongs to, so every AI request it leads to counts for that
 * company, including work that carries on after the reply. When a limit stopped the AI, the person
 * sees that reason instead of the route's general failure message.
 */
export const aiRequestContext: RequestHandler = (req: any, res, next) => {
  const store: AiContext = { organizationId: req.user?.organizationId ?? null };
  const json = res.json.bind(res);
  res.json = (body) => {
    const limit = store.limitError;
    if (!limit || res.statusCode < 500) return json(body);
    res.status(limit.status);
    return json({ message: limit.message, code: limit.code });
  };
  context.run(store, next);
};

/** File uploads finish on the network's own schedule and lose the company; this hands it back. */
export function keepAiContext(upload: Multer): Multer {
  const keep =
    (method: "single" | "array" | "fields" | "any" | "none") =>
    (...args: any[]): RequestHandler => {
      const handler = (upload[method] as (...a: any[]) => RequestHandler).apply(upload, args);
      return (req, res, next) => handler(req, res, AsyncResource.bind(next));
    };
  return { single: keep("single"), array: keep("array"), fields: keep("fields"), any: keep("any"), none: keep("none") } as Multer;
}

export async function getAiLimits(): Promise<AiLimits> {
  const limits = { ...LIMIT_DEFAULTS };
  await Promise.all(
    LIMIT_NAMES.map(async (name) => {
      const value = Number(await catalog.getConfigValue(configKey(name), String(LIMIT_DEFAULTS[name])));
      if (Number.isInteger(value) && value >= 0) limits[name] = value;
    }),
  );
  return limits;
}

export async function updateAiLimits(input: Partial<Record<LimitName, unknown>>, actorId: string): Promise<AiLimits> {
  const before = await getAiLimits();
  const next = { ...before };
  for (const name of LIMIT_NAMES) {
    if (input[name] === undefined) continue;
    const value = input[name];
    // 0 switches AI off for the day; an inspection can always be analysed once.
    const min = name === "analysesPerInspection" ? 1 : 0;
    if (!Number.isInteger(value) || (value as number) < min || (value as number) > 1_000_000) {
      throw new BillingError(400, `Use whole numbers between ${min} and 1,000,000`);
    }
    next[name] = value as number;
  }
  for (const name of LIMIT_NAMES) await catalog.setConfigValue(configKey(name), String(next[name]));
  await catalog.writeBillingAudit({ actorType: "admin", actorId, action: "ai_limits.updated", before, after: next });
  return next;
}

/** Adds to a counter unless that would pass the limit. Returns the new count, or null when refused. */
export async function takeFromAiCounter(
  scope: string,
  period: string,
  amount: number,
  limit: number,
  executor: DbExecutor = db,
): Promise<number | null> {
  if (amount > limit) return null;
  const [row] = await executor
    .insert(aiUsageCounters)
    .values({ scope, period, used: amount })
    .onConflictDoUpdate({
      target: [aiUsageCounters.scope, aiUsageCounters.period],
      set: { used: sql`${aiUsageCounters.used} + ${amount}`, updatedAt: new Date() },
      setWhere: sql`${aiUsageCounters.used} + ${amount} <= ${limit}`,
    })
    .returning({ used: aiUsageCounters.used });
  return row?.used ?? null;
}

export async function giveBackToAiCounter(scope: string, period: string, amount: number) {
  await db
    .update(aiUsageCounters)
    .set({ used: sql`greatest(${aiUsageCounters.used} - ${amount}, 0)`, updatedAt: new Date() })
    .where(and(eq(aiUsageCounters.scope, scope), eq(aiUsageCounters.period, period)));
}

class Refused extends Error {
  constructor(readonly by: "company" | "overall") {
    super(by);
  }
}

/**
 * Called before every AI request. Throws AiLimitError when today's limit is used up. A fault in the
 * counting itself never stops the product.
 */
export async function countAiRequest(weight = 1): Promise<void> {
  const store = context.getStore();
  const organizationId = store?.organizationId ?? null;
  const day = today();
  try {
    const limits = await getAiLimits();
    const used = await db.transaction(async (tx) => {
      const take = async (scope: string, limit: number, by: "company" | "overall") => {
        const count = await takeFromAiCounter(scope, day, weight, limit, tx);
        if (count === null) throw new Refused(by);
        return count;
      };
      const company = organizationId
        ? await take(companyScope(organizationId), limits.companyDailyRequests, "company")
        : null;
      return { company, overall: await take(OVERALL, limits.overallDailyRequests, "overall") };
    });
    const justPassed = (count: number, limit: number) =>
      count >= limit * CLOSE_TO_LIMIT && count - weight < limit * CLOSE_TO_LIMIT;
    if (organizationId && used.company !== null && justPassed(used.company, limits.companyDailyRequests)) {
      await tellAboutLimit("close", limits.companyDailyRequests, day, organizationId);
    }
    if (justPassed(used.overall, limits.overallDailyRequests)) {
      await tellAboutLimit("close", limits.overallDailyRequests, day);
    }
  } catch (error) {
    if (!(error instanceof Refused)) {
      console.error("[ai-limits] request not counted:", error);
      return;
    }
    const limitError = new AiLimitError(
      error.by === "company"
        ? "Your company has reached today's AI limit. AI will work again after midnight (UTC). Everything else works as normal."
        : "AI is paused for the rest of today. It will work again after midnight (UTC). Everything else works as normal.",
    );
    if (store) store.limitError = limitError;
    const limits = await getAiLimits().catch(() => LIMIT_DEFAULTS);
    if (error.by === "company") await tellAboutLimit("reached", limits.companyDailyRequests, day, organizationId!);
    else await tellAboutLimit("reached", limits.overallDailyRequests, day);
    throw limitError;
  }
}

/** One entry a day in the admin review list, and a notice for the owners when it is their company. */
async function tellAboutLimit(state: "close" | "reached", limit: number, day: string, organizationId?: string) {
  const amount = `${limit.toLocaleString("en-GB")} AI requests`;
  try {
    await raiseBillingException({
      organizationId,
      type: `ai_limit_${state}`,
      dedupeKey: `ai_limit_${state}:${organizationId ?? OVERALL}:${day}`,
      message: `${organizationId ? "A company" : "All companies together"} ${
        state === "close" ? `used 80% of the daily limit of ${amount}` : `reached the daily limit of ${amount}, so AI stopped`
      } on ${day}.`,
      details: { limit, day },
    });
    if (!organizationId) return;
    await alertOwners(organizationId, {
      type: `ai_limit_${state}`,
      title: state === "close" ? "Close to today's AI limit" : "Today's AI limit is reached",
      message:
        state === "close"
          ? `Your company has used 80% of today's ${amount}. The count starts again at midnight (UTC).`
          : `Your company has used today's ${amount}. AI will work again after midnight (UTC).`,
    });
  } catch (error) {
    console.error("[ai-limits] alert failed:", error);
  }
}

/** Today's use for the admin page, busiest companies first. */
export async function getAiUsageToday() {
  const day = today();
  const [limits, [overall], companies] = await Promise.all([
    getAiLimits(),
    db
      .select({ used: aiUsageCounters.used })
      .from(aiUsageCounters)
      .where(and(eq(aiUsageCounters.scope, OVERALL), eq(aiUsageCounters.period, day))),
    db
      .select({ organizationId: organizations.id, name: organizations.name, used: aiUsageCounters.used })
      .from(aiUsageCounters)
      .innerJoin(organizations, eq(aiUsageCounters.scope, sql`'org:' || ${organizations.id}`))
      .where(and(eq(aiUsageCounters.period, day), like(aiUsageCounters.scope, "org:%")))
      .orderBy(desc(aiUsageCounters.used))
      .limit(20),
  ]);
  return { day, limits, overallUsed: overall?.used ?? 0, companies };
}
