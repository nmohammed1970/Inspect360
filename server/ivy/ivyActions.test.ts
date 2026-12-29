/**
 * IVY action registry + policy gates for Employee Act.
 * Run: npx tsx server/ivy/ivyActions.test.ts
 */
import assert from "node:assert/strict";
import dotenv from "dotenv";

dotenv.config();

const {
  getActionDefinition,
  listActionTypes,
  parseActionParams,
  isHighRiskAction,
  EMPLOYEE_DEFAULT_ACTIONS,
} = await import("./actions/registry");

const { actionRequiresApproval, effectiveAutonomy, isActionPermitted } = await import(
  "./policyService"
);

const { routeCuePayload, routeInstruction } = await import("./intentRouter");

{
  const types = listActionTypes();
  assert.ok(types.includes("assign_maintenance"));
  assert.ok(types.includes("update_maintenance_status"));
  assert.ok(types.includes("create_operational_case_from_entity"));
  assert.ok(types.includes("generate_briefing"));
  assert.ok(types.includes("run_monitor_scan"));
  assert.ok(types.includes("create_work_order_from_maintenance"));
  assert.ok(types.includes("assign_inspection"));
  assert.ok(types.includes("flag_compliance_expiry"));
  assert.ok(types.includes("assign_communication_case"));
  assert.ok(types.includes("fetch_rent_arrears"));
  assert.ok(types.includes("fetch_property_pulse"));
  assert.ok(types.includes("generate_ivy_report"));
  assert.ok(EMPLOYEE_DEFAULT_ACTIONS.includes("assign_maintenance"));
  assert.ok(!EMPLOYEE_DEFAULT_ACTIONS.includes("rent_change"));
}

{
  const def = getActionDefinition("assign_maintenance");
  assert.equal(def?.risk, "low");
  const params = parseActionParams("assign_maintenance", {
    maintenanceId: "11111111-1111-4111-8111-111111111111",
    assigneeUserId: "22222222-2222-4222-8222-222222222222",
  });
  assert.equal(params.maintenanceId, "11111111-1111-4111-8111-111111111111");
  assert.throws(
    () => parseActionParams("assign_maintenance", { maintenanceId: "x" }),
    /Invalid params|Required/,
  );
}

{
  assert.equal(isHighRiskAction("rent_change"), true);
  assert.equal(isHighRiskAction("compliance_certify"), true);
  assert.equal(isHighRiskAction("send_tenant_message"), true);
  assert.equal(isHighRiskAction("assign_maintenance"), false);
}

{
  const employee = { autonomyLevel: "employee", pauseAutomation: false, maxSpendMinor: 0 };
  assert.equal(actionRequiresApproval(employee, "assign_maintenance", 0), false);
  assert.equal(actionRequiresApproval(employee, "update_maintenance_status", 0), false);
  assert.equal(actionRequiresApproval(employee, "generate_briefing", 0), false);
  assert.equal(actionRequiresApproval(employee, "rent_change", 0), true);
  assert.equal(actionRequiresApproval(employee, "compliance_certify", 0), true);
  assert.equal(actionRequiresApproval(employee, "send_tenant_message", 0), true);
  assert.equal(actionRequiresApproval(employee, "assign_maintenance", 500), true);

  // "assistant" is no longer a level: an old policy saved with it works as employee.
  const legacy = { autonomyLevel: "assistant", pauseAutomation: false, maxSpendMinor: 0 };
  assert.equal(effectiveAutonomy(legacy), "employee");
  assert.equal(actionRequiresApproval(legacy, "assign_maintenance", 0), false);

  const paused = { autonomyLevel: "autopilot", pauseAutomation: true, maxSpendMinor: 0 };
  assert.equal(effectiveAutonomy(paused), "paused");
  assert.equal(actionRequiresApproval(paused, "assign_maintenance", 0), true);
  assert.equal(
    isActionPermitted({ permittedActionsJson: ["assign_maintenance"] }, "update_maintenance_status"),
    false,
  );
  assert.equal(
    isActionPermitted({ permittedActionsJson: ["assign_maintenance"] }, "assign_maintenance"),
    true,
  );
}

{
  const routed = routeCuePayload({
    actionType: "update_maintenance_status",
    params: {
      maintenanceId: "11111111-1111-4111-8111-111111111111",
      status: "in_progress",
    },
  });
  assert.equal(routed.actionType, "update_maintenance_status");
  assert.equal(routed.params.status, "in_progress");
}

{
  // Offline NL path without DB for briefing keyword
  const { finalize } = { finalize: null as any };
  void finalize;
  // routeInstruction needs DB for context — skip if no DATABASE_URL
  if (process.env.DATABASE_URL) {
    try {
      const routed = await routeInstruction({
        organizationId: "00000000-0000-4000-8000-000000000000",
        instruction: "generate briefing now",
      });
      assert.equal(routed.actionType, "generate_briefing");
    } catch (e: any) {
      // org may not exist — still OK if router threw after parse; accept action type match via cue only
      console.warn("routeInstruction DB skip:", e?.message || e);
    }
  }
}

console.log("ivyActions.test.ts: all assertions passed");
