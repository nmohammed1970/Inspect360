/**
 * IVY foundation — safety triage, policy helpers, action schema checks.
 * Run: npx tsx server/ivy/ivyFoundation.test.ts
 */
import assert from "node:assert/strict";
import dotenv from "dotenv";

dotenv.config();

const {
  detectSafetyKeywords,
  generateTriageSuggestion,
  ruleBasedTriage,
  shouldForceHumanTriage,
} = await import("../communications/ai");

const { actionRequiresApproval, effectiveAutonomy, policyDiff } = await import("./policyService");

{
  const hits = detectSafetyKeywords("There is a gas leak in the kitchen");
  assert.ok(hits.includes("gas leak"), "detects gas leak");
  const triage = ruleBasedTriage({
    subject: "Emergency",
    body: "Smell of gas — please help",
  });
  assert.equal(triage.priority, "urgent");
  assert.equal(triage.forceHumanEscalate, true);
  assert.ok(shouldForceHumanTriage(triage));
}

{
  const quiet = ruleBasedTriage({
    subject: "Boiler service",
    body: "Can you book a routine boiler service next month?",
  });
  assert.notEqual(quiet.priority, "urgent");
  assert.equal(quiet.forceHumanEscalate, false);
}

{
  assert.equal(
    effectiveAutonomy({ autonomyLevel: "autopilot", pauseAutomation: false }),
    "autopilot",
  );
  assert.equal(
    effectiveAutonomy({ autonomyLevel: "autopilot", pauseAutomation: true }),
    "assistant",
    "pause forces most-restrictive assistant",
  );
  assert.equal(
    effectiveAutonomy({ autonomyLevel: "observer", pauseAutomation: false }),
    "assistant",
    "legacy observer normalizes to assistant",
  );

  const assistant = {
    autonomyLevel: "assistant",
    pauseAutomation: false,
    maxSpendMinor: 0,
  } as any;
  assert.equal(actionRequiresApproval(assistant, "prepare_reminder_preview", 0), true);
  assert.equal(actionRequiresApproval(assistant, "spend_commit", 500), true);

  const employee = {
    autonomyLevel: "employee",
    pauseAutomation: false,
    maxSpendMinor: 0,
  } as any;
  assert.equal(actionRequiresApproval(employee, "assign_maintenance", 0), false);
  assert.equal(actionRequiresApproval(employee, "rent_change", 0), true);
  assert.equal(actionRequiresApproval(employee, "compliance_certify", 0), true);
}

{
  const diff = policyDiff(
    { autonomyLevel: "assistant", maxSpendMinor: 0, pauseAutomation: false },
    { autonomyLevel: "employee", maxSpendMinor: 1000, pauseAutomation: true },
  );
  assert.ok(diff.some((d) => d.field === "autonomyLevel" && d.changed));
  assert.ok(diff.some((d) => d.field === "maxSpendMinor" && d.changed));
  assert.ok(diff.some((d) => d.field === "pauseAutomation" && d.changed));
}

{
  const result = await generateTriageSuggestion({
    subject: "Help",
    body: "carbon monoxide alarm is going off",
  });
  assert.equal(result.model, "safety-deterministic-v1");
  assert.equal(result.forceHumanEscalate, true);
  assert.equal(result.priority, "urgent");
}

{
  const {
    formatIvySnapshotMarkdown,
    formatIvyBriefingMarkdown,
    buildCompactAskPayload,
    compactChatHistory,
    IVY_RESPONSE_FORMAT_RULES,
  } = await import("./responseFormat");
  assert.ok(IVY_RESPONSE_FORMAT_RULES.includes("## Key findings"));
  assert.ok(!IVY_RESPONSE_FORMAT_RULES.includes("## Summary"));
  assert.ok(/do not label it Summary/i.test(IVY_RESPONSE_FORMAT_RULES));
  assert.ok(IVY_RESPONSE_FORMAT_RULES.length < 400, "format rules stay short for token budget");

  const snap = formatIvySnapshotMarkdown({
    summary: {
      totalProperties: 12,
      totalBlocks: 1,
      totalInspections: 40,
      overdueInspections: 3,
      upcomingInspections: 5,
      draftInspections: 0,
      inProgressInspections: 2,
      completedInspections: 30,
      unassignedInspections: 4,
      totalComplianceDocuments: 20,
      expiredCompliance: 1,
      expiringCompliance: 4,
      totalMaintenanceRequests: 8,
      openMaintenanceRequests: 6,
      urgentMaintenance: 2,
      unassignedMaintenance: 1,
      totalWorkOrders: 10,
      openWorkOrders: 7,
      activeTenants: 9,
      vacantProperties: 3,
      occupiedProperties: 9,
      openCommunicationCases: 2,
      unassignedCommunicationCases: 1,
      openOperationalTasks: 4,
      pendingDecisions: 1,
      overdueRentPeriods: 2,
      totalBuildingDocuments: 5,
      buildingDocumentsNeedingReview: 1,
      orgUsers: 6,
      orgTeams: 2,
    },
    snapshotAt: "2026-04-10T09:00:00.000Z",
    gaps: ["Missing assignee on MR-1"],
  });
  assert.ok(!snap.includes("## Summary"));
  assert.ok(snap.includes("## Key findings"));
  assert.ok(snap.includes("- Overdue inspections: 3"));
  assert.ok(snap.includes("- Unassigned inspections: 4"));
  assert.ok(snap.includes("Active tenants: 9"));
  assert.ok(snap.includes("Overdue rent periods: 2"));
  assert.ok(snap.includes("## Gaps / unknowns"));
  assert.ok(snap.includes("- Missing assignee on MR-1"));
  assert.ok(!snap.includes("## Snapshot"));
  assert.ok(!snap.includes("properties 12, overdue"));

  const brief = formatIvyBriefingMarkdown(
    { pendingDecisions: 2, urgentExceptions: 1, ivyCompletedToday: 4, casesInProgress: 3, totalProperties: 12 },
    "Generated · 10/04/2026, 10:00:00",
  );
  assert.ok(brief.includes("## Morning briefing"));
  assert.ok(brief.includes("## Attention"));
  assert.ok(brief.includes("- Decisions: 2"));
  assert.ok(brief.includes("## Progress"));

  const payload = buildCompactAskPayload(
    {
      summary: {
        totalProperties: 12,
        totalBlocks: 1,
        totalInspections: 40,
        overdueInspections: 3,
        upcomingInspections: 5,
        draftInspections: 0,
        inProgressInspections: 2,
        completedInspections: 30,
        unassignedInspections: 4,
        totalComplianceDocuments: 20,
        expiredCompliance: 1,
        expiringCompliance: 4,
        totalMaintenanceRequests: 8,
        openMaintenanceRequests: 6,
        urgentMaintenance: 2,
        unassignedMaintenance: 1,
        totalWorkOrders: 10,
        openWorkOrders: 7,
        activeTenants: 9,
        vacantProperties: 3,
        occupiedProperties: 9,
        openCommunicationCases: 2,
        unassignedCommunicationCases: 1,
        openOperationalTasks: 4,
        pendingDecisions: 1,
        overdueRentPeriods: 2,
        totalBuildingDocuments: 5,
        buildingDocumentsNeedingReview: 1,
        orgUsers: 6,
        orgTeams: 2,
      },
      sources: [],
      snapshotAt: "2026-04-10T09:00:00.000Z",
      gaps: ["g1"],
      overdueInspectionsList: Array.from({ length: 10 }, (_, i) => ({
        id: `i${i}`,
        property: `P${i}`,
        href: `/inspections/i${i}`,
        address: "should-drop",
      })),
      unassignedInspectionsList: Array.from({ length: 4 }, (_, i) => ({
        id: `u${i}`,
        property: `U${i}`,
        href: `/inspections/u${i}`,
      })),
      expiredComplianceList: [],
      expiringComplianceList: [],
      urgentMaintenanceList: [],
      unassignedMaintenanceList: [],
      openWorkOrdersList: [],
      propertiesList: Array.from({ length: 10 }, (_, i) => ({
        id: `p${i}`,
        name: `Prop ${i}`,
        address: "123 Long Road",
        href: `/properties/p${i}`,
      })),
      blocksList: [],
      tenantsList: [],
      financeArrearsList: [],
      communicationsList: [],
      tasksList: [],
      documentsList: [],
      organisationList: [],
    },
    5,
  );
  assert.equal(payload.overdue.length, 5);
  assert.equal(payload.unassignedInspections.length, 4);
  assert.ok(!("href" in payload.overdue[0]));
  assert.ok(!("address" in payload.properties[0]));
  assert.equal(payload.properties.length, 5);

  const hist = compactChatHistory(
    [
      { role: "user", content: "a".repeat(1000) },
      { role: "assistant", content: "b".repeat(1000) },
      { role: "user", content: "c" },
      { role: "assistant", content: "d" },
      { role: "user", content: "e" },
      { role: "assistant", content: "f" },
    ],
    { maxMessages: 4, maxChars: 400 },
  );
  assert.equal(hist.length, 4);
  assert.ok(hist[0].content.length <= 400);
}

console.log("ivyFoundation.test.ts: all assertions passed");
