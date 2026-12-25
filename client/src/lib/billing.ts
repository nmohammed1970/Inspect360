import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  parseWholeUnits,
  requiresEnterprise,
  type BillingCycle,
  type CreditKind,
  type ManagedUnitPricingConfig,
  type PackPrice,
  type SubscriptionPrice,
} from "@shared/managedUnitPricing";
import { ApiError, apiRequest, queryClient } from "@/lib/queryClient";

export type { BillingCycle, CreditKind, PackPrice, SubscriptionPrice };

/** Pence to pounds. Whole pounds are shown without pence. */
export function formatGbp(minor: number, currency = "gbp") {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
}

/** Pounds typed by a person to whole pence, or null when it is not an amount. */
export function poundsToMinor(pounds: string): number | null {
  const text = pounds.trim().replace(/,/g, "");
  return /^\d{1,7}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : null;
}

export const minorToPounds = (minor: number) => (minor / 100).toFixed(2);
export const formatCount = (n: number) => n.toLocaleString("en-GB");
export const plural = (n: number, word: string) => `${formatCount(n)} ${word}${n === 1 ? "" : "s"}`;
export const cycleName = (cycle: BillingCycle) => (cycle === "yearly" ? "Annual" : "Monthly");
export const perCycle = (cycle: BillingCycle) => (cycle === "yearly" ? "year" : "month");
/** Included AI inspections in the terms of the billing cycle. Monthly plans receive them every 3 months. */
export function inspectionAllowance(perYear: number, cycle: BillingCycle) {
  if (cycle === "yearly") return { count: perYear, rate: `${formatCount(perYear)}`, period: "a year", note: null };
  const quarterly = perYear / 4;
  if (perYear < 12) return { count: quarterly, rate: formatCount(quarterly), period: "every 3 months", note: null };
  const monthly = Math.round(perYear / 12);
  return {
    count: monthly,
    rate: `${perYear % 12 ? "About " : ""}${formatCount(monthly)}`,
    period: "a month",
    note: `${formatCount(quarterly)} added every 3 months`,
  };
}
export const creditName = (kind: CreditKind) => (kind === "sms" ? "SMS" : "AI inspection");
export const parseCycle = (raw: string | null): BillingCycle => (raw === "yearly" ? "yearly" : "monthly");
/** Database codes such as `proposal_sent` as readable text. */
export const readable = (code: string) => {
  const text = code.replace(/[_.]/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function formatDate(value: string | Date | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export async function postJson<T = any>(url: string, body: unknown = {}, method = "POST"): Promise<T> {
  return (await apiRequest(method, url, body)).json();
}

/** Where Stripe sends people back to. */
export const checkoutUrls = (kind: "checkout" | "topup") => ({
  successUrl: `${window.location.origin}/billing?${kind}=success&session_id={CHECKOUT_SESSION_ID}`,
  cancelUrl: `${window.location.origin}/billing`,
});

/** After anything that can change what the workspace pays for or has left. */
export async function refreshBilling() {
  const billing = { predicate: ({ queryKey }: { queryKey: readonly unknown[] }) => String(queryKey[0]).startsWith("/api/billing/") };
  // A first load still under way would otherwise be reused, showing the state from before the change.
  await queryClient.cancelQueries(billing);
  await queryClient.invalidateQueries(billing);
}

export type PublicPricing = {
  version: string;
  pricing: ManagedUnitPricingConfig;
  creditPacks: {
    inspection: PackPrice[];
    sms: PackPrice[];
    singleInspectionMinor: number;
    anyInspectionQuantity: boolean;
    expiryMonths: number;
  };
};

export const usePublicPricing = () => useQuery<PublicPricing>({ queryKey: ["/api/billing/managed-unit/pricing"] });

export function useDebounced<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** The typed quantity as a usable whole number, or null. */
export function readUnits(text: string): number | null {
  try {
    return parseWholeUnits(text);
  } catch {
    return null;
  }
}

export type LiveQuote =
  | { state: "invalid"; quote: null }
  | { state: "enterprise"; quote: null }
  | { state: "loading"; quote: null }
  | { state: "error"; quote: null; message: string; retry: () => void }
  /** `updating` keeps the last figures on screen, marked as out of date. */
  | { state: "updating" | "ready"; quote: SubscriptionPrice };

/** Prices what has been typed. Every figure comes from the server. */
export function useLiveQuote(text: string, cycle: BillingCycle, pricing: ManagedUnitPricingConfig | undefined): LiveQuote {
  const units = readUnits(text);
  const overLimit = units !== null && Boolean(pricing && requiresEnterprise(units, pricing));
  const askUnits = useDebounced(units);
  const query = useQuery<SubscriptionPrice, ApiError>({
    queryKey: ["/api/billing/managed-unit/quote", askUnits, cycle],
    queryFn: () => postJson("/api/billing/managed-unit/quote", { units: askUnits, cycle }),
    enabled: askUnits !== null && Boolean(pricing) && !requiresEnterprise(askUnits, pricing!),
    placeholderData: keepPreviousData,
  });
  if (units === null) return { state: "invalid", quote: null };
  if (overLimit) return { state: "enterprise", quote: null };
  if (query.isError && askUnits === units) {
    if (query.error.code === "ENTERPRISE_REQUIRED") return { state: "enterprise", quote: null };
    return { state: "error", quote: null, message: query.error.message, retry: () => void query.refetch() };
  }
  if (!query.data) return { state: "loading", quote: null };
  const current = askUnits === units && !query.isPlaceholderData;
  return { state: current ? "ready" : "updating", quote: query.data };
}
