import {
  BookOpen,
  Box,
  Building2,
  ClipboardList,
  Handshake,
  Info,
  Lightbulb,
  MessageSquarePlus,
  ShieldCheck,
  Tags,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";

export type AdminNavItem = {
  title: string;
  url: string;
  icon: LucideIcon;
  /** What you do on the page, shown in the page search. */
  hint: string;
  /** Other words someone might type when looking for this page. */
  keywords?: string;
};

export type AdminNavGroup = { label: string; items: AdminNavItem[] };

/** The admin menu and the page search both read this list, so they can't drift apart. */
export const ADMIN_NAV: AdminNavGroup[] = [
  {
    label: "Customers",
    items: [
      { title: "Customer accounts", url: "/admin/dashboard", icon: Building2, hint: "Credits, trials, modules and pricing for each company", keywords: "instances organisations organizations dashboard trial credits disable" },
      { title: "Enterprise", url: "/admin/enterprise", icon: ShieldCheck, hint: "Enquiries from larger portfolios and their contracts", keywords: "sales contracts enquiries" },
      { title: "Partner programme", url: "/admin/partner-programme", icon: Handshake, hint: "Partners, commission and payouts", keywords: "referral commission payout ledger" },
    ],
  },
  {
    label: "Billing",
    items: [
      { title: "Billing catalogue", url: "/admin/billing-pricing", icon: Tags, hint: "Plans, prices and add-ons", keywords: "catalog pricing plans tiers" },
      { title: "Billing operations", url: "/admin/billing-operations", icon: ClipboardList, hint: "Problems to review, invoices, margin and audit", keywords: "invoices reconcile costs margin ai limits audit" },
    ],
  },
  {
    label: "Product setup",
    items: [
      { title: "Modules", url: "/admin/modules", icon: Box, hint: "The modules a company can have switched on" },
      { title: "Inspection templates", url: "/admin/templates", icon: ClipboardList, hint: "Built-in templates and the companies using them" },
      { title: "Extensive inspections", url: "/admin/extensive", icon: Info, hint: "Extensive inspection types and pricing", keywords: "extensive" },
      { title: "Knowledge base", url: "/admin/knowledge-base", icon: BookOpen, hint: "Documents the assistant answers from", keywords: "help articles documents" },
    ],
  },
  {
    label: "Support",
    items: [
      { title: "Feedback inbox", url: "/admin/feedback", icon: MessageSquarePlus, hint: "Bugs and messages sent by customers", keywords: "bugs support cases" },
      { title: "Feature requests", url: "/admin/feedback/feature-requests", icon: Lightbulb, hint: "What customers are asking for", keywords: "ideas" },
    ],
  },
  {
    label: "Team",
    items: [
      { title: "Admin team", url: "/admin/team", icon: Users, hint: "Who can sign in to this admin portal", keywords: "users staff access" },
      { title: "Feedback team", url: "/admin/feedback/team", icon: UserCog, hint: "Who handles customer feedback", keywords: "members assign" },
    ],
  },
];

/** The menu entry for the page at `location`: the longest address that matches. */
export function activeAdminUrl(location: string): string {
  const path = location.split("?")[0];
  let best = "";
  for (const group of ADMIN_NAV) {
    for (const item of group.items) {
      if ((path === item.url || path.startsWith(item.url + "/")) && item.url.length > best.length) best = item.url;
    }
  }
  return best;
}
