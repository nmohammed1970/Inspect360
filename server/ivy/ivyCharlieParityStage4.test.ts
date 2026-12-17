/**
 * IVY Charlie Parity Stage 4 — email digest rules + off-token.
 * Run: npx tsx server/ivy/ivyCharlieParityStage4.test.ts
 */
import assert from "node:assert/strict";
import {
  isMorningDue,
  isUrgentDue,
  morningItems,
  urgentItems,
  buildDigestHtml,
  localParts,
} from "./emailDigestRules";
import { signIvyEmailOffToken, verifyIvyEmailOffToken } from "./emailOffToken";
import { resolveMonitorRules, DEFAULT_MONITOR_RULES } from "./policyRules";
import type { AttentionItem } from "./attentionRules";

{
  assert.equal(DEFAULT_MONITOR_RULES.emailDigestsEnabled, false);
  assert.equal(resolveMonitorRules({}).emailDigestsEnabled, false);
  assert.equal(resolveMonitorRules({ emailDigestsEnabled: true }).emailDigestsEnabled, true);
}

{
  const items: AttentionItem[] = [
    {
      id: "1",
      title: "Safety",
      severity: "safety",
      href: "/m",
      scope: "maintenance",
      source: "alert",
      entityKey: "1",
    },
    {
      id: "2",
      title: "Info",
      severity: "info",
      href: "/i",
      scope: "workspace",
      source: "briefing",
      entityKey: "2",
    },
    {
      id: "3",
      title: "Medium",
      severity: "medium",
      href: "/c",
      scope: "compliance",
      source: "briefing",
      entityKey: "3",
    },
  ];
  assert.equal(urgentItems(items).length, 1);
  assert.equal(morningItems(items).length, 2);
  const { subject, html } = buildDigestHtml({
    kind: "morning",
    recipientName: "Sam",
    items: morningItems(items),
  });
  assert.ok(subject.includes("morning"));
  assert.ok(html.includes("Safety"));
  assert.equal(html.includes("<script"), false);
}

{
  // Token round-trip (requires a signing secret in env for this process)
  const prevSession = process.env.SESSION_SECRET;
  const prevMobile = process.env.MOBILE_JWT_SECRET;
  process.env.SESSION_SECRET = "test-ivy-email-secret";
  delete process.env.MOBILE_JWT_SECRET;
  try {
    const token = signIvyEmailOffToken({
      organizationId: "org1",
      userId: "user1",
    });
    const payload = verifyIvyEmailOffToken(token);
    assert.ok(payload);
    assert.equal(payload!.organizationId, "org1");
    assert.equal(payload!.userId, "user1");
    assert.equal(verifyIvyEmailOffToken("bad.token"), null);
    assert.equal(verifyIvyEmailOffToken(token + "x"), null);
  } finally {
    if (prevSession === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSession;
    if (prevMobile === undefined) delete process.env.MOBILE_JWT_SECRET;
    else process.env.MOBILE_JWT_SECRET = prevMobile;
  }
}

{
  // Morning due: Mon 08:05 London-ish — use UTC with Europe/London summer
  // Fixed: construct settings and a "now" that localParts can parse
  const now = new Date("2026-06-15T07:05:00Z"); // 08:05 BST
  const parts = localParts(now, "Europe/London");
  assert.equal(parts.hour, 8);
  assert.equal(parts.weekday, 1); // Monday

  const due = isMorningDue(
    {
      morningEnabled: true,
      morningHour: 8,
      morningMinute: 0,
      daysMask: 62, // Mon–Fri
      urgentEnabled: false,
      lastMorningSentOn: null,
      timezone: "Europe/London",
    },
    now,
  );
  assert.equal(due, true);

  const already = isMorningDue(
    {
      morningEnabled: true,
      morningHour: 8,
      morningMinute: 0,
      daysMask: 62,
      urgentEnabled: false,
      lastMorningSentOn: parts.dateKey,
      timezone: "Europe/London",
    },
    now,
  );
  assert.equal(already, false);

  const flagOff = isMorningDue(
    {
      morningEnabled: false,
      morningHour: 8,
      morningMinute: 0,
      daysMask: 62,
      urgentEnabled: false,
      timezone: "Europe/London",
    },
    now,
  );
  assert.equal(flagOff, false);
}

{
  const high: AttentionItem[] = [
    {
      id: "h",
      title: "High",
      severity: "high",
      href: "/x",
      scope: "dashboard",
      source: "alert",
      entityKey: "h",
    },
  ];
  assert.equal(
    isUrgentDue(
      {
        morningEnabled: false,
        morningHour: 8,
        morningMinute: 0,
        daysMask: 127,
        urgentEnabled: true,
        lastUrgentSentAt: null,
      },
      new Date(),
      high,
      false,
    ),
    true,
  );
  assert.equal(
    isUrgentDue(
      {
        morningEnabled: false,
        morningHour: 8,
        morningMinute: 0,
        daysMask: 127,
        urgentEnabled: true,
        lastUrgentSentAt: new Date(),
      },
      new Date(),
      high,
      false,
    ),
    false,
  );
  assert.equal(
    isUrgentDue(
      {
        morningEnabled: false,
        morningHour: 8,
        morningMinute: 0,
        daysMask: 127,
        urgentEnabled: true,
      },
      new Date(),
      high,
      true,
    ),
    false,
  );
}

console.log("ivyCharlieParityStage4.test.ts: all assertions passed");
