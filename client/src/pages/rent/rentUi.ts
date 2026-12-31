import { AlarmClock, CalendarCheck, CalendarClock, CircleCheck, Clock, Eye, Link2, ListChecks, MessageSquareWarning, Pause, Phone, Scale, Send, UserCheck } from "lucide-react";
import { formatGbpMinor } from "@shared/rentSchema";
import { PLAIN_LOOK, type Look } from "@/components/portal/PortalPage";

/** Wording, colours and formats shared by the rent page and its drawers. */

export const money = (minor: number | null | undefined) => formatGbpMinor(Number(minor) || 0);

/** Rent dates are whole days stored in UTC, so they must not shift with the reader's time zone. */
export function day(value: string | Date | null | undefined) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "Not set";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
export function monthsAgo(value: string | Date | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  const now = new Date();
  const months = (now.getUTCFullYear() - date.getUTCFullYear()) * 12 + now.getUTCMonth() - date.getUTCMonth();
  return months <= 0 ? "this month" : months === 1 ? "1 month ago" : `${months} months ago`;
}
export const moment = (value: string | Date) =>
  new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const sentence = (value: string) => {
  const words = value.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const NAVY = { bg: "#DCE5F0", fg: "#013765", ac: "#5F82B3" };
const GREEN = { bg: "#E6F6EC", fg: "#1F6B3A", ac: "#3FA968" };
const AMBER = { bg: "#FFEBC7", fg: "#8F5200", ac: "#F5B13D" };
const RED = { bg: "#FCDDDF", fg: "#B91C22", ac: "#EC6A6F" };
const TEAL = { bg: "#CFF4F1", fg: "#027A74", ac: "#2FCBC3" };
const GREY = { bg: "#E3E8EF", fg: "#3E5372", ac: "#A9B8C9" };
const VIOLET = { bg: "#E5E2FC", fg: "#433AA8", ac: "#978FE6" };

type Status = Look & { label: string };

export const ROLL_STATUS: Record<string, Status> = {
  paid: { ...GREEN, icon: CircleCheck, label: "Up to date" },
  part_paid: { ...AMBER, icon: Clock, label: "Part paid" },
  overdue: { ...RED, icon: AlarmClock, label: "Overdue" },
  scheduled: { ...GREY, icon: CalendarClock, label: "Upcoming" },
};
export const CASE_STATUS: Record<string, Status> = {
  review_required: { ...AMBER, icon: Eye, label: "Review required" },
  contact_scheduled: { ...NAVY, icon: Phone, label: "Contact scheduled" },
  reminder_sent: { ...NAVY, icon: Send, label: "Reminder sent" },
  plan_active: { ...TEAL, icon: CalendarCheck, label: "Payment plan active" },
  disputed: { ...RED, icon: MessageSquareWarning, label: "Disputed" },
  on_hold: { ...GREY, icon: Pause, label: "On hold" },
  escalated: { ...RED, icon: Scale, label: "Escalated" },
  resolved: { ...GREEN, icon: CircleCheck, label: "Resolved" },
};
const OTHER_STATUS: Record<string, Status> = {
  ...ROLL_STATUS,
  paid: { ...GREEN, icon: CircleCheck, label: "Paid" },
  due: { ...NAVY, icon: CalendarClock, label: "Due" },
  pending: { ...AMBER, icon: Clock, label: "Pending" },
  confirmed: { ...GREEN, icon: CircleCheck, label: "Confirmed" },
  failed: { ...RED, icon: AlarmClock, label: "Failed" },
  allocated: { ...TEAL, icon: CircleCheck, label: "Allocated" },
  partial: { ...AMBER, icon: Clock, label: "Partly allocated" },
  unallocated: { ...GREY, icon: Clock, label: "Unallocated" },
  unmatched: { ...GREY, icon: Link2, label: "Unmatched" },
  suggested: { ...AMBER, icon: Link2, label: "Suggested" },
  eligibility_check: { ...VIOLET, icon: ListChecks, label: "Eligibility check" },
  awaiting_approval: { ...AMBER, icon: Clock, label: "Awaiting approval" },
  manual_review: { ...TEAL, icon: UserCheck, label: "Manual review" },
  approved: { ...GREEN, icon: CircleCheck, label: "Approved" },
  effective: { ...GREEN, icon: CircleCheck, label: "Effective" },
};
export const statusLook = (status: string): Status =>
  OTHER_STATUS[status] ?? { ...PLAIN_LOOK, icon: Clock, label: sentence(status || "unknown") };

export type RentAccount = {
  id: string;
  propertyId: string;
  propertyName: string | null;
  unitLabel: string | null;
  tenantName: string;
  payerReference: string | null;
  monthlyRentMinor: number;
  collectedMinor: number;
  arrearsMinor: number;
  upcomingMinor: number;
  oldestDueDate: string | null;
};
export const accountLabel = (account: RentAccount) => `${account.tenantName} · ${account.propertyName || "Unnamed property"}`;

export function rollStatus(account: RentAccount) {
  if (account.arrearsMinor > 0) return account.collectedMinor > 0 ? "part_paid" : "overdue";
  if (account.upcomingMinor > 0 && account.collectedMinor <= 0) return "scheduled";
  return "paid";
}

export type LedgerCharge = {
  id: string;
  dueDate: string;
  status: string;
  amountMinor: number;
  allocatedMinor: number;
  type?: string;
};
export type Ledger = {
  account: { id: string; payerReference?: string | null; unappliedCreditMinor?: number | null };
  tenant?: { name?: string | null } | null;
  property?: { name?: string | null; address?: string | null } | null;
  charges: LedgerCharge[];
  receipts: Array<{ id: string; receivedAt: string; reference?: string | null; amountMinor: number; status?: string }>;
  balances: { arrearsMinor?: number | null; upcomingMinor?: number | null; oldestDueDate?: string | null };
};
