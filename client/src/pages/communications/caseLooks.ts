import {
  AlertTriangle, ArrowDown, ArrowUp, CircleCheck, CircleDot, CircleEllipsis, ClipboardCheck, Clock, Copy, DoorOpen, Equal, FileText,
  Hammer, Hourglass, Key, MessageSquareWarning, PoundSterling, ShieldAlert, Truck, Wrench, XCircle, type LucideIcon,
} from "lucide-react";
import type { Look } from "@/components/portal/PortalPage";

/** Colours and icons for cases, from Requirements/inspector-portal-handoff. */
export const NAVY = { bg: "#DCE5F0", fg: "#013765", ac: "#5F82B3" };
export const AMBER = { bg: "#FFEBC7", fg: "#8F5200", ac: "#F5B13D" };
export const GREEN = { bg: "#E6F6EC", fg: "#1F6B3A", ac: "#3FA968" };
export const GREY = { bg: "#E3E8EF", fg: "#3E5372", ac: "#A9B8C9" };
export const TEAL = { bg: "#CFF4F1", fg: "#027A74", ac: "#2FCBC3" };
export const RED = { bg: "#FCDDDF", fg: "#B91C22", ac: "#EC6A6F" };
export const VIOLET = { bg: "#E5E2FC", fg: "#433AA8", ac: "#978FE6" };

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  maintenance: Wrench,
  rent_payments: PoundSterling,
  tenancy: Key,
  complaints: MessageSquareWarning,
  health_safety: ShieldAlert,
  access: DoorOpen,
  property_alterations: Hammer,
  documentation: FileText,
  inspections: ClipboardCheck,
  move_in: Truck,
  move_out: Truck,
};
export const categoryIcon = (key?: string | null) => CATEGORY_ICONS[key ?? ""] ?? CircleEllipsis;

type Labelled = Look & { label: string };
const PRIORITIES: Record<string, Labelled> = {
  urgent: { ...RED, icon: AlertTriangle, label: "Urgent" },
  high: { ...RED, icon: ArrowUp, label: "High priority" },
  medium: { ...AMBER, icon: Equal, label: "Medium priority" },
  low: { ...GREY, icon: ArrowDown, label: "Low priority" },
};
const STATUSES: Record<string, Labelled> = {
  new: { ...NAVY, icon: CircleDot, label: "New" },
  triaged: { ...NAVY, icon: CircleDot, label: "Triaged" },
  assigned: { ...NAVY, icon: CircleDot, label: "Assigned" },
  in_progress: { ...NAVY, icon: CircleDot, label: "In progress" },
  awaiting_tenant: { ...AMBER, icon: Clock, label: "Awaiting tenant" },
  awaiting_approval: { ...VIOLET, icon: Hourglass, label: "Awaiting approval" },
  awaiting_third_party: { ...AMBER, icon: Clock, label: "Awaiting third party" },
  resolved: { ...GREEN, icon: CircleCheck, label: "Resolved" },
  closed: { ...GREEN, icon: CircleCheck, label: "Closed" },
  cancelled: { ...GREY, icon: XCircle, label: "Cancelled" },
  duplicate: { ...GREY, icon: Copy, label: "Duplicate" },
};
const unknown = (value: string): Labelled => ({ ...GREY, icon: CircleEllipsis, label: value.replace(/_/g, " ") });
export const priorityLook = (priority: string) => PRIORITIES[priority] ?? unknown(priority);
export const statusLook = (status: string) => STATUSES[status] ?? unknown(status);

export const isOpenStatus = (status: string) => !["resolved", "closed", "cancelled", "duplicate"].includes(status);
