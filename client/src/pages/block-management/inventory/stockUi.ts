import { useMemo, useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import {
  AlertTriangle, ArrowLeftRight, CircleCheck, CircleDashed, CircleSlash, Clock, Eye, PackageCheck, PackageX, PauseCircle, Send, ShoppingCart, TrendingDown, Undo2, XCircle,
} from "lucide-react";
import { COUNT_STATUSES, ORDER_STATUSES, type StockAction, type StockLevel, type StockSettings, type StockType, type TraceabilityMode } from "@shared/stock";
import { PLAIN_LOOK, type Look } from "@/components/portal/PortalPage";
import { ApiError, apiRequest, queryClient } from "@/lib/queryClient";
import { recall, remember } from "@/lib/stockOffline";

/** Data, wording, colours and formats shared by the External Inventory screens. */

export const API = "/api/block-management/inventory";
export const HOME = "/block-management/inventory";

export type StockContext = {
  role: string;
  userId: string;
  actions: StockAction[];
  settings: Partial<StockSettings> & { allowSelfApproval: boolean };
  pools: Array<{ id: string; name: string; currency: string; status: string; clientContactId: string | null; clientName: string | null; blockIds: string[] }>;
  locations: Array<{ id: string; code: string; name: string; path: string; type: string; poolId: string; blockId: string | null; parentId: string | null; stockable: boolean; status: string }>;
  items: Array<{
    id: string; sku: string; name: string; category: string; baseUnit: string; precision: number; stockType: StockType; traceability: TraceabilityMode; expiryRequired: boolean;
    purchaseUnit: string | null; purchaseQty: number | null; safetyCheck: boolean; supplierId: string | null; estimatedUnitCost?: number | null; status: string;
  }>;
  blocks: Array<{ id: string; name: string }>;
  suppliers: Array<{ id: string; name: string }>;
  clients: Array<{ id: string; name: string }>;
  people: Array<{ id: string; name: string; role: string }>;
  categories: string[];
};

export type StockRow = {
  key: string; itemId: string; locationId: string; sku: string; name: string; category: string; stockType: StockType; baseUnit: string; itemStatus: string; photoUrl: string | null;
  poolId: string; poolName: string; currency: string; blockId: string | null; path: string; storeName: string; storeStatus: string;
  onHand: number; usable: number; quarantined: number; reserved: number; free: number; inTransit: number; ordered: number; inbound: number; unmet: number; position: number; suggested: number;
  reorderLevel: number | null; targetLevel: number | null; level: StockLevel; needsOrder: boolean; allReserved: boolean; critical: boolean;
  supplierId: string | null; supplierName: string | null; leadTimeDays: number | null; nextEta: string | null; openOrder: { id: string; number: number; status: string } | null;
  valueMinor?: number; unvaluedQty?: number;
};
export type StockWarning = {
  id: string; kind: string; severity: string; title: string; detail: string | null; facts: Record<string, any>; itemId: string | null; locationId: string | null; blockId: string | null; workOrderId: string | null; recordId: string | null;
  sku: string | null; itemName: string | null; path: string | null; blockName: string | null; assigneeName: string | null; dueAt: string | null; openedAt: string; snoozed: boolean; supplierName: string | null; leadTimeDays: number | null;
  openOrder: { id: string; number: number; status: string } | null;
};

// ---- Reading ----

/** `keep` saves the last answer on this device, for reading without a connection. */
export function useStock<T = any>(path: string | null, options: { keep?: boolean } = {}) {
  const query = useQuery<{ data: T; savedAt: number | null }>({
    queryKey: [`${API}${path}`],
    enabled: path !== null,
    networkMode: "always",
    staleTime: 0,
    queryFn: async () => {
      try {
        const data = (await (await apiRequest("GET", `${API}${path}`)).json()) as T;
        if (options.keep) remember(path!, data);
        return { data, savedAt: null };
      } catch (error) {
        const kept = options.keep && !(error instanceof ApiError) ? recall<T>(path!) : null;
        if (kept) return kept;
        throw error;
      }
    },
  });
  return { ...query, data: query.data?.data, savedAt: query.data?.savedAt ?? null };
}

export function useStockContext() {
  const query = useStock<StockContext>("/context", { keep: true });
  const ctx = query.data;
  return useMemo(() => {
    const items = new Map(ctx?.items.map((i) => [i.id, i]));
    const stores = new Map(ctx?.locations.map((l) => [l.id, l]));
    return {
      query,
      ctx,
      can: (action: StockAction) => !!ctx?.actions.includes(action),
      item: (id: string | null | undefined) => (id ? items.get(id) : undefined),
      store: (id: string | null | undefined) => (id ? stores.get(id) : undefined),
      pool: (id: string | null | undefined) => ctx?.pools.find((p) => p.id === id),
      itemOptions: (ctx?.items ?? []).filter((i) => i.status === "active").map((i) => ({ value: i.id, label: i.name, hint: i.sku })),
      storeOptions: (ctx?.locations ?? []).filter((l) => l.stockable && l.status === "active").map((l) => ({ value: l.id, label: l.path, hint: l.code })),
    };
  }, [query, ctx]);
}
export type Stock = ReturnType<typeof useStockContext>;

export const refreshStock = () => void queryClient.invalidateQueries({ predicate: ({ queryKey }) => String(queryKey[0]).startsWith(API) });

const newId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""));

/**
 * One change to stock. The same reference is sent until the server has answered, so a retry after a
 * lost connection can't post twice.
 */
export function useStockCommand<R = any>(onDone: (result: R) => void) {
  const operation = useRef(newId());
  return useMutation<R, Error, { path: string; body?: Record<string, unknown>; method?: "POST" | "PUT" }>({
    networkMode: "always",
    mutationFn: async ({ path, body, method = "POST" }) => {
      try {
        return (await (await apiRequest(method, `${API}${path}`, { operationId: operation.current, ...body })).json()) as R;
      } catch (error) {
        if (!(error instanceof ApiError)) throw new Error("We couldn't reach the server. Try again: it won't be recorded twice.");
        if (error.code === "OPERATION_REUSED") throw new Error("Your first attempt went through. Close this and check the figures.");
        throw error;
      }
    },
    onSuccess: (result) => {
      operation.current = newId();
      refreshStock();
      onDone(result);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) refreshStock();
    },
  });
}

/** Downloads a file with the person's own session. */
export async function saveFile(path: string, name: string) {
  const response = await apiRequest("GET", `${API}${path}`);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** Filters kept in the address, so links, Back and refresh all work. */
export function useFilters() {
  const search = useSearch();
  const [path, navigate] = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  return {
    get: (key: string) => params.get(key) ?? "",
    set: (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(window.location.search);
      if (!("page" in changes)) next.delete("page");
      for (const [key, value] of Object.entries(changes)) {
        if (value && value !== "all") next.set(key, value);
        else next.delete(key);
      }
      const text = next.toString();
      navigate(`${path}${text ? `?${text}` : ""}`, { replace: true });
    },
    query: (keys: string[]) => {
      const out = new URLSearchParams();
      for (const key of keys) if (params.get(key)) out.set(key, params.get(key)!);
      return out.toString();
    },
  };
}

// ---- Formats ----

export const num = (value: number | null | undefined) => (value === null || value === undefined ? "–" : value.toLocaleString("en-GB", { maximumFractionDigits: 3 }));
export const signed = (value: number) => (value > 0 ? `+${num(value)}` : num(value));
export const unit = (value: number | null | undefined, name: string) => `${num(value)}${name && name !== "each" ? ` ${name}` : ""}`;
export const cash = (minor: number | null | undefined, currency = "GBP") => (minor === null || minor === undefined ? "Unknown" : new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(minor / 100));
export const price = (value: number | null | undefined, currency = "GBP") => (value === null || value === undefined ? "Unknown" : new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 4 }).format(value));
export const day = (value: string | Date | number | null | undefined) => (value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Not set");
export const moment = (value: string | Date | number) => new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const age = (value: string) => {
  const days = Math.floor((Date.now() - +new Date(value)) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "1 day" : `${days} days`;
};
export const isoDay = (value: string | Date | null | undefined) => (value ? new Date(value).toISOString().slice(0, 10) : "");

// ---- Colours ----

export const GREEN = { bg: "#E6F6EC", fg: "#1F6B3A", ac: "#3FA968" };
export const AMBER = { bg: "#FFEBC7", fg: "#8F5200", ac: "#F5B13D" };
export const RED = { bg: "#FCDDDF", fg: "#B91C22", ac: "#EC6A6F" };
export const NAVY = { bg: "#DCE5F0", fg: "#013765", ac: "#5F82B3" };
export const TEAL = { bg: "#CFF4F1", fg: "#027A74", ac: "#2FCBC3" };
export const GREY = { bg: "#E3E8EF", fg: "#3E5372", ac: "#A9B8C9" };
export type LabelledLook = Look & { label: string };

export const LEVEL_LOOK: Record<StockLevel, LabelledLook> = {
  out: { ...RED, icon: PackageX, label: "Out of stock" },
  low: { ...AMBER, icon: TrendingDown, label: "Low stock" },
  healthy: { ...GREEN, icon: CircleCheck, label: "Healthy" },
  unmonitored: { ...GREY, icon: CircleDashed, label: "Not monitored" },
};
export const levelLook = (row: Pick<StockRow, "level" | "allReserved">): LabelledLook => (row.allReserved ? { ...LEVEL_LOOK.out, label: "All reserved" } : LEVEL_LOOK[row.level]);

const STATUS_LOOK: Record<string, Look> = {
  draft: { ...GREY, icon: CircleDashed }, submitted: { ...AMBER, icon: Clock }, approved: { ...NAVY, icon: CircleCheck }, ordered: { ...TEAL, icon: ShoppingCart }, part_received: { ...TEAL, icon: PackageCheck }, received: { ...GREEN, icon: PackageCheck },
  rejected: { ...RED, icon: XCircle }, cancelled: { ...GREY, icon: CircleSlash }, closed: { ...GREY, icon: CircleCheck },
  scheduled: { ...GREY, icon: Clock }, counting: { ...TEAL, icon: Eye }, review: { ...AMBER, icon: Clock }, posted: { ...GREEN, icon: CircleCheck }, stale: { ...RED, icon: Undo2 },
  requested: { ...AMBER, icon: Clock }, dispatched: { ...TEAL, icon: Send }, pending: { ...AMBER, icon: Clock }, open: { ...AMBER, icon: Clock }, fulfilled: { ...GREEN, icon: CircleCheck },
};
export const TRANSFER_STATUSES: Record<string, string> = { requested: "Requested", dispatched: "On its way", part_received: "Part received", received: "Received", cancelled: "Cancelled" };
export const ADJUSTMENT_STATUSES: Record<string, string> = { pending: "Awaiting approval", posted: "Posted", rejected: "Rejected" };
const look = (status: string, labels: Record<string, string>): LabelledLook => ({ ...(STATUS_LOOK[status] ?? { ...PLAIN_LOOK, icon: ArrowLeftRight }), label: labels[status] ?? status.replace(/_/g, " ") });
export const orderLook = (status: string) => look(status, ORDER_STATUSES);
export const countLook = (status: string) => look(status, COUNT_STATUSES);
export const transferLook = (status: string) => look(status, TRANSFER_STATUSES);
export const adjustmentLook = (status: string) => look(status, ADJUSTMENT_STATUSES);
export const SEVERITY_LOOK: Record<string, LabelledLook> = {
  urgent: { ...RED, icon: AlertTriangle, label: "Urgent" },
  high: { ...AMBER, icon: AlertTriangle, label: "High" },
  medium: { ...GREY, icon: PauseCircle, label: "Normal" },
};

/** Where a warning is dealt with. */
export function warningHref(w: Pick<StockWarning, "kind" | "workOrderId" | "recordId" | "itemId" | "locationId">) {
  if (w.workOrderId && w.kind !== "expired_reserved") return `/maintenance/work-orders/${w.workOrderId}`;
  if (w.kind === "inbound_overdue") return `${HOME}/replenishment?order=${w.recordId}`;
  if (w.kind === "transfer_overdue") return `${HOME}/movements?tab=transfers`;
  if (w.kind === "count_due" || w.kind === "count_stale") return `${HOME}/stocktakes`;
  if (w.itemId) return `${HOME}/items/${w.itemId}`;
  return w.locationId ? `${HOME}/locations/${w.locationId}` : HOME;
}
