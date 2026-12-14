import { getActionDefinition } from "./actions/registry";
import { getCurrentPolicy } from "./policyService";
import { storage } from "../storage";

export type IvyCue = {
  id: string;
  label: string;
  description?: string;
  actionType: string;
  params: Record<string, unknown>;
  risk: string;
  write: boolean;
};

const READ_ONLY = new Set([
  "summarise_open_maintenance",
  "summarise_overdue_inspections",
  "list_expiring_compliance",
  "prepare_reminder_preview",
  "fetch_property_pulse",
  "export_property_handover",
  "generate_ivy_report",
  "fetch_rent_arrears",
  "chase_overdue_quotations",
]);

function cue(
  id: string,
  label: string,
  actionType: string,
  params: Record<string, unknown>,
  description?: string,
): IvyCue | null {
  const def = getActionDefinition(actionType);
  if (!def) return null;
  return {
    id,
    label,
    description: description || def.description,
    actionType,
    params,
    risk: def.risk,
    write: !READ_ONLY.has(actionType),
  };
}

/** Role-safe cue chips for a page context. */
export async function listCuesForContext(input: {
  organizationId: string;
  userId: string;
  contextType: string;
  contextId?: string | null;
}): Promise<IvyCue[]> {
  const policy = await getCurrentPolicy(input.organizationId);
  const permitted = new Set(
    (policy.permittedActionsJson as string[] | null) || [],
  );
  const allow = (c: IvyCue | null): c is IvyCue =>
    !!c && (permitted.size === 0 || permitted.has(c.actionType));

  const cues: Array<IvyCue | null> = [];
  const { contextType, contextId } = input;

  if (contextType === "maintenance" && contextId) {
    const mr = await storage.getMaintenanceRequest(contextId);
    if (!mr || mr.organizationId !== input.organizationId) return [];
    cues.push(
      cue(
        "maint-progress",
        "Mark in progress",
        "update_maintenance_status",
        { maintenanceId: contextId, status: "in_progress" },
      ),
      cue(
        "maint-resolve",
        "Mark completed",
        "update_maintenance_status",
        { maintenanceId: contextId, status: "completed" },
      ),
      cue(
        "maint-wo",
        "Create work order",
        "create_work_order_from_maintenance",
        { maintenanceId: contextId },
      ),
      cue(
        "maint-pilot",
        "Run maintenance pilot",
        "run_maintenance_pilot",
        { maintenanceId: contextId },
      ),
      cue(
        "maint-case",
        "Open LiveFlow case",
        "create_operational_case_from_entity",
        {
          caseType: "maintenance",
          title: mr.title || `Maintenance ${contextId}`,
          linkedMaintenanceId: contextId,
          propertyId: mr.propertyId || undefined,
        },
      ),
      cue("maint-escalate", "Escalate to decision", "create_operational_case_from_entity", {
        caseType: "maintenance",
        title: `Escalate: ${mr.title || contextId}`,
        severity: "high",
        linkedMaintenanceId: contextId,
        propertyId: mr.propertyId || undefined,
      }),
    );
    if (input.userId) {
      cues.push(
        cue(
          "maint-assign-me",
          "Assign to me",
          "assign_maintenance",
          { maintenanceId: contextId, assigneeUserId: input.userId, status: "in_progress" },
        ),
      );
    }
  }

  if (contextType === "inspection" && contextId) {
    cues.push(
      cue("insp-start", "Start inspection", "update_inspection_status", {
        inspectionId: contextId,
        status: "in_progress",
      }),
      cue("insp-complete", "Mark complete", "update_inspection_status", {
        inspectionId: contextId,
        status: "completed",
      }),
      cue("insp-case", "Open LiveFlow case", "create_operational_case_from_entity", {
        caseType: "inspection",
        title: `Inspection ${contextId}`,
        linkedInspectionId: contextId,
      }),
    );
    if (input.userId) {
      cues.push(
        cue("insp-assign-me", "Assign to me", "assign_inspection", {
          inspectionId: contextId,
          assigneeUserId: input.userId,
        }),
      );
    }
  }

  if (contextType === "work_order" && contextId) {
    cues.push(
      cue("wo-arrive", "Mark arrived", "update_work_order_schedule", {
        workOrderId: contextId,
        arrivedAt: new Date().toISOString(),
      }),
      cue("wo-complete", "Mark complete", "update_work_order_status", {
        workOrderId: contextId,
        status: "completed",
      }),
    );
  }

  if (contextType === "communications" && contextId) {
    // version must be supplied by client in params overlay; cue lists base action
    cues.push(
      cue("comm-case", "Open LiveFlow case", "create_case_from_comm", {
        caseId: contextId,
      }),
    );
  }

  if (contextType === "property" && contextId) {
    cues.push(
      cue("prop-pulse", "Refresh pulse", "fetch_property_pulse", { propertyId: contextId }),
      cue("prop-handover", "Build handover", "export_property_handover", {
        propertyId: contextId,
      }),
    );
  }

  if (contextType === "dashboard" || contextType === "workspace" || contextType === "watch") {
    cues.push(
      cue("dash-briefing", "Refresh briefing", "generate_briefing", {}),
      cue("dash-monitor", "Run monitor scan", "run_monitor_scan", {}),
      cue("dash-maint", "Open overdue maintenance", "summarise_open_maintenance", {}),
      cue("dash-insp", "Open overdue inspections", "summarise_overdue_inspections", {}),
      cue("dash-comp", "List compliance renewals", "list_expiring_compliance", {}),
    );
  }

  if (contextType === "compliance" && contextId) {
    cues.push(
      cue("comp-flag", "Flag for renewal", "flag_compliance_expiry", {
        documentId: contextId,
        status: "expiring_soon",
      }),
    );
  }

  return cues.filter(allow);
}
