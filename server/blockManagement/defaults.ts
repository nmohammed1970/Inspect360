import { randomBytes } from "crypto";

/** Opaque staff QR token for asset scan (no DB dependency). */
export function newQrToken() {
  return randomBytes(16).toString("hex");
}

/** Default mobilisation template workstreams (cloned into plans; evidence not copied). */
export const DEFAULT_MOBILISATION_WORKSTREAMS = [
  {
    key: "handover_docs",
    title: "O&M / as-built",
    items: [
      { title: "O&M manuals / as-built drawings", severity: "critical", required: true },
      { title: "Keys, access matrices and emergency contacts", severity: "high", required: true },
    ],
  },
  {
    key: "fire_safety",
    title: "Fire strategy & FRA",
    items: [
      { title: "Fire strategy and FRA", severity: "critical", required: true },
      { title: "Fire door schedule baseline", severity: "high", required: true },
    ],
  },
  {
    key: "assets",
    title: "Asset register & QR",
    items: [
      { title: "Asset register complete with QR labels", severity: "high", required: true },
    ],
  },
  {
    key: "insurance",
    title: "Insurance & contracts",
    items: [
      { title: "Buildings insurance and key contracts linked", severity: "critical", required: true },
    ],
  },
  {
    key: "compliance",
    title: "Compliance baseline",
    items: [
      { title: "Block compliance schedule agreed", severity: "critical", required: true },
    ],
  },
  {
    key: "ppm",
    title: "PPM setup",
    items: [
      { title: "PPM plans configured for plant", severity: "high", required: true },
    ],
  },
  {
    key: "portal",
    title: "Portal invitations",
    items: [
      { title: "Stakeholder portal invites issued", severity: "normal", required: false },
    ],
  },
] as const;

export function addRecurrence(date: Date, recurrence: string): Date {
  const next = new Date(date);
  switch (recurrence) {
    case "daily":
      next.setDate(next.getDate() + 1);
      break;
    case "weekly":
      next.setDate(next.getDate() + 7);
      break;
    case "quarterly":
      next.setMonth(next.getMonth() + 3);
      break;
    case "yearly":
      next.setFullYear(next.getFullYear() + 1);
      break;
    case "monthly":
    default:
      next.setMonth(next.getMonth() + 1);
      break;
  }
  return next;
}
