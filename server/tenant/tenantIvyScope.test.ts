/**
 * Tenant IVY property scope, knowledge-base omission, and staff IVY denial.
 * Run: npx tsx server/tenant/tenantIvyScope.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  TENANT_IVY_REFUSAL,
  buildTenantIvyContextText,
  buildTenantIvySystemPrompt,
  detectTenantIvyOutOfScope,
  filterComparisonReportsForTenantProperty,
  filterMaintenanceForTenantProperty,
  pickPreferredTenancy,
  tenantIvyShouldSearchKnowledgeBase,
} from "./tenantIvyScope";

const here = dirname(fileURLToPath(import.meta.url));

{
  const assignments = [
    {
      id: "old-active",
      propertyId: "prop-oak",
      isActive: true,
      createdAt: "2025-01-01T00:00:00.000Z",
    },
    {
      id: "newer-inactive",
      propertyId: "prop-other",
      isActive: false,
      createdAt: "2026-06-01T00:00:00.000Z",
    },
  ];
  const picked = pickPreferredTenancy(assignments);
  assert.equal(picked?.id, "old-active");
  assert.equal(picked?.propertyId, "prop-oak");
}

{
  const assignments = [
    { id: "older", propertyId: "prop-a", isActive: false, createdAt: "2024-01-01T00:00:00.000Z" },
    { id: "latest", propertyId: "prop-b", isActive: false, createdAt: "2026-01-01T00:00:00.000Z" },
  ];
  const picked = pickPreferredTenancy(assignments);
  assert.equal(picked?.id, "latest");
}

{
  const requests = [
    { id: "mine", reportedBy: "tenant-1", propertyId: "prop-oak", blockId: "block-1", title: "Leak" },
    { id: "other-prop", reportedBy: "tenant-1", propertyId: "prop-maple", blockId: "block-2", title: "Boiler" },
    { id: "other-tenant", reportedBy: "tenant-2", propertyId: "prop-oak", blockId: "block-1", title: "Door" },
    { id: "block", reportedBy: "tenant-1", propertyId: null, blockId: "block-1", title: "Communal light" },
  ];
  const scoped = filterMaintenanceForTenantProperty(requests, {
    tenantId: "tenant-1",
    propertyId: "prop-oak",
    blockId: "block-1",
  });
  assert.deepEqual(
    scoped.map((r) => r.id),
    ["mine", "block"],
  );
}

{
  const reports = [
    { id: "mine", tenantId: "tenant-1", propertyId: "prop-oak" },
    { id: "other-prop", tenantId: "tenant-1", propertyId: "prop-maple" },
    { id: "other-tenant", tenantId: "tenant-2", propertyId: "prop-oak" },
    { id: "untagged", tenantId: null, propertyId: "prop-oak" },
  ];
  const scoped = filterComparisonReportsForTenantProperty(reports, {
    tenantId: "tenant-1",
    propertyId: "prop-oak",
  });
  assert.deepEqual(
    scoped.map((r) => r.id),
    ["mine"],
  );
}

{
  const context = buildTenantIvyContextText({
    propertyName: "Oak House Flat 2",
    propertyAddress: "12 Oak Street",
    blockName: "Oak House",
    blockAddress: "12 Oak Street",
    isActive: true,
    leaseStartDate: "2026-01-01",
    leaseEndDate: "2026-12-31",
    monthlyRent: "950.00",
    maintenanceRequests: [{ title: "Kitchen tap leak", status: "open", priority: "high" }],
    comparisonReports: [
      { propertyName: "Oak House Flat 2", status: "under_review", totalEstimatedCost: "120.00" },
    ],
  });
  assert.match(context, /Oak House Flat 2/);
  assert.match(context, /Kitchen tap leak/);
  assert.doesNotMatch(context, /Maple Court/);
  assert.doesNotMatch(context, /portfolio/i);
}

{
  assert.equal(tenantIvyShouldSearchKnowledgeBase("tenant"), false);
  assert.equal(tenantIvyShouldSearchKnowledgeBase("owner"), true);
  assert.equal(tenantIvyShouldSearchKnowledgeBase("clerk"), true);
}

{
  const prompt = buildTenantIvySystemPrompt("TENANT CONTEXT:\n- Property: Oak House Flat 2");
  assert.match(prompt, /IVY/);
  assert.match(prompt, /only.*assigned property/i);
  assert.match(prompt, /Oak House Flat 2/);
  assert.match(prompt, /refuse/i);
  assert.doesNotMatch(prompt, /knowledge base information/i);
}

{
  const allowed = ["Oak House Flat 2", "12 Oak Street", "Oak House"];
  const other = ["Maple Court", "Harbour View"];
  assert.equal(
    detectTenantIvyOutOfScope("What is the rent for my property?", allowed, other),
    null,
  );
  assert.equal(
    detectTenantIvyOutOfScope("Tell me about Maple Court", allowed, other),
    TENANT_IVY_REFUSAL,
  );
  assert.equal(
    detectTenantIvyOutOfScope("How many properties are in the portfolio?", allowed, other),
    TENANT_IVY_REFUSAL,
  );
  assert.equal(
    detectTenantIvyOutOfScope("Show me other tenants in this organisation", allowed, other),
    TENANT_IVY_REFUSAL,
  );
  assert.equal(
    detectTenantIvyOutOfScope("Enable IVY Autopilot for the organisation", allowed, other),
    TENANT_IVY_REFUSAL,
  );
  assert.match(TENANT_IVY_REFUSAL, /only discuss your assigned property/i);
}

{
  const ivyRoutes = readFileSync(join(here, "../ivy/routes.ts"), "utf8");
  assert.match(
    ivyRoutes,
    /const ivyRoles = \["owner", "clerk", "compliance", "maintenance_admin"\]/,
  );
  assert.doesNotMatch(ivyRoutes, /ivyRoles = \[[^\]]*tenant/);
  assert.match(ivyRoutes, /"\/api\/ivy\/status"[\s\S]{0,80}requireRole\(\.\.\.ivyRoles\)/);
  assert.match(ivyRoutes, /"\/api\/ivy\/chat"[\s\S]{0,80}requireRole\(\.\.\.ivyRoles\)/);

  const ivyFab = readFileSync(join(here, "../../client/src/components/IvyChatbot.tsx"), "utf8");
  assert.match(ivyFab, /IVY_FAB_ROLES = new Set\(\["owner", "clerk", "compliance", "maintenance_admin"\]\)/);
  assert.doesNotMatch(ivyFab, /IVY_FAB_ROLES[\s\S]{0,80}tenant/);

  const chatRoutes = readFileSync(join(here, "../routes.ts"), "utf8");
  assert.match(chatRoutes, /tenantIvyShouldSearchKnowledgeBase\(user\?\.role\)/);
  assert.match(chatRoutes, /pickPreferredTenancy\(assignments\)/);
  assert.match(chatRoutes, /filterMaintenanceForTenantProperty/);
  assert.match(chatRoutes, /filterComparisonReportsForTenantProperty/);
  assert.match(chatRoutes, /buildTenantIvySystemPrompt/);
  assert.match(chatRoutes, /detectTenantIvyOutOfScope/);
}

console.log("tenantIvyScope.test.ts: all assertions passed");
