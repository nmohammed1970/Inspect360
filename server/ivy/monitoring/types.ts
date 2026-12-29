import type { MonitorCandidate } from "../monitorService";

export type FindingModule =
  | "properties"
  | "blocks"
  | "tenancies"
  | "inspections"
  | "comparisons"
  | "compliance"
  | "hmo"
  | "maintenance"
  | "work_orders"
  | "finance"
  | "rent"
  | "assets"
  | "inventory"
  | "communications"
  | "messages"
  | "documents"
  | "block_management"
  | "contacts"
  | "team"
  | "community"
  | "feedback"
  | "billing"
  | "partner"
  | "workspace";

export type ScanModules = {
  rentals: boolean;
  tenancies: boolean;
  compliance: boolean;
  maintenance: boolean;
  hmo: boolean;
  communications: boolean;
  blockManagement: boolean;
  inventory: boolean;
};

export type ScanContext = {
  organizationId: string;
  now: Date;
  staleDays: number;
  modules: ScanModules;
  propertyName: Map<string, string>;
  propertyBlock: Map<string, string | null>;
};

export type FindingInput = {
  recordType: string;
  recordId: string;
  alertKind: string;
  module: FindingModule;
  severity: string;
  title: string;
  reason: string;
  recommendedAction: string;
  href: string;
  status?: string | null;
  relatedLabel?: string | null;
  dueAt?: Date | null;
  propertyId?: string | null;
  blockId?: string | null;
  assigneeUserId?: string | null;
  tenantId?: string | null;
  windowKey?: string;
  category?: string;
  updatedAt?: Date | string | null;
};

export type PageAttentionQuery = {
  pageKey?: string | null;
  contextType?: string | null;
  contextId?: string | null;
  propertyId?: string | null;
  path?: string | null;
};

export type { MonitorCandidate };
