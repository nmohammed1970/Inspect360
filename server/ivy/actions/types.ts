import { z } from "zod";

export type ActionRisk = "low" | "financial" | "legal" | "safety";

export type ActionContext = {
  organizationId: string;
  userId: string;
  userRole?: string | null;
  proposalId?: string;
  params: Record<string, unknown>;
};

export type ActionResult = {
  ok: boolean;
  message: string;
  domainRefs?: Array<{ type: string; id: string; href?: string }>;
  data?: Record<string, unknown>;
};

export type ActionDefinition = {
  type: string;
  label: string;
  description: string;
  risk: ActionRisk;
  /** Roles allowed to invoke (empty = ivy staff roles). */
  roles?: string[];
  paramsSchema: z.ZodTypeAny;
  execute: (ctx: ActionContext) => Promise<ActionResult>;
  /** Optional preview helper for cues / NL. */
  buildPreview?: (params: Record<string, unknown>) => {
    title: string;
    affected: Array<{ type: string; id: string; label: string; href?: string }>;
    rationale: string;
  };
};
