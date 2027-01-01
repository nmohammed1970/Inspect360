import { storage } from "../storage";
import { sendEmail } from "../resend";
import { getCurrentPolicy } from "../ivy/policyService";
import { resolveMonitorRules } from "../ivy/policyRules";
import { baseAppUrl, escapeHtml } from "./notifyMaintenanceAdmins";
import { ukClock } from "./availabilityLogic";

export type AssignmentNotifyEvent =
  | "assignment_offer"
  | "assignment_accepted"
  | "assignment_rejected"
  | "assignment_reassigned"
  | "no_available_member"
  | "manual_assignment_required";

function isQuietHours(hour: number, start: number, end: number): boolean {
  if (start === end) return false;
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
}

async function managerRecipients(organizationId: string) {
  const users = await storage.getUsersByOrganization(organizationId);
  return users.filter(
    (user) =>
      user.isActive !== false &&
      user.email &&
      ["owner", "maintenance_admin", "clerk"].includes(String(user.role || "")),
  );
}

/** What happened, in words a manager would use. */
const HEADLINE: Record<AssignmentNotifyEvent, string> = {
  assignment_offer: "A job was offered to a team member",
  assignment_accepted: "A job was accepted",
  assignment_rejected: "A job offer was declined",
  assignment_reassigned: "A job was offered to the next team member",
  no_available_member: "Nobody is available for a job",
  manual_assignment_required: "A job needs you to assign it",
};

const londonTime = (date: Date) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" }).format(date);

/** The email names the repair, where it is and when it was reported. It never shows record IDs. */
async function assignmentEmail(input: {
  event: AssignmentNotifyEvent;
  workOrderId?: string | null;
  maintenanceRequestId?: string | null;
  title: string;
  priority?: string | null;
  detail?: string | null;
}) {
  const request = input.maintenanceRequestId
    ? await storage.getMaintenanceRequest(input.maintenanceRequestId).catch(() => undefined)
    : undefined;
  const title = (request?.title || input.title || "Repair").replace(/[\r\n]+/g, " ").trim();
  const description = String(request?.description || "").trim();
  const priority = String(request?.priority || input.priority || "").replace(/_/g, " ");

  const where: string[] = [];
  try {
    if (request?.propertyId) {
      const property = await storage.getProperty(request.propertyId);
      if (property?.name) where.push(property.name);
      if (property?.address) where.push(property.address);
    }
    if (request?.blockId) {
      const block = await storage.getBlock(request.blockId);
      if (block?.name) where.push(block.name);
    }
  } catch {
    // The location is helpful, not essential.
  }
  const location = where.join(", ");
  const reported = request?.createdAt ? londonTime(new Date(request.createdAt)) : "";

  const headline = HEADLINE[input.event];
  const facts = [
    location ? ["Location", location] : null,
    priority ? ["Priority", priority.charAt(0).toUpperCase() + priority.slice(1)] : null,
    request?.category ? ["Type of repair", request.category] : null,
    reported ? ["Reported", reported] : null,
  ].filter((fact): fact is string[] => fact !== null);
  const link = input.workOrderId
    ? `${baseAppUrl()}/maintenance/work-orders/${input.workOrderId}`
    : input.maintenanceRequestId
      ? `${baseAppUrl()}/maintenance/${input.maintenanceRequestId}`
      : "";

  const subject = `${headline}: ${title}`;
  const text = [
    `${headline}.`,
    input.detail || null,
    "",
    `Title: ${title}`,
    ...facts.map(([label, value]) => `${label}: ${value}`),
    description ? `\n${description}` : null,
    link ? `\nOpen the job: ${link}` : null,
  ]
    .filter((line) => line != null)
    .join("\n");
  const html = `
    <div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.5;color:#111">
      <p style="margin:0 0 6px"><strong>${escapeHtml(headline)}</strong></p>
      ${input.detail ? `<p style="margin:0 0 16px">${escapeHtml(input.detail)}</p>` : ""}
      <p style="margin:0 0 8px;font-size:16px"><strong>${escapeHtml(title)}</strong></p>
      ${
        facts.length
          ? `<ul style="margin:0 0 16px;padding-left:18px">${facts
              .map(([label, value]) => `<li>${escapeHtml(label)}: ${escapeHtml(value)}</li>`)
              .join("")}</ul>`
          : ""
      }
      ${description ? `<p style="margin:0 0 16px;white-space:pre-wrap">${escapeHtml(description)}</p>` : ""}
      ${link ? `<p style="margin:0"><a href="${escapeHtml(link)}" style="color:#0f766e;font-weight:600">Open the job</a></p>` : ""}
    </div>
  `.trim();
  return { subject, text, html };
}

export async function notifyAssignmentEvent(input: {
  organizationId: string;
  event: AssignmentNotifyEvent;
  workOrderId?: string | null;
  maintenanceRequestId?: string | null;
  title: string;
  priority?: string | null;
  detail?: string | null;
}): Promise<{ sent: number; failed: number; skippedQuietHours: boolean }> {
  const urgent = String(input.priority || "").toLowerCase() === "urgent";
  let skippedQuietHours = false;
  try {
    const policy = await getCurrentPolicy(input.organizationId);
    const rules = resolveMonitorRules(policy.rulesJson as Record<string, unknown>);
    const { hour } = ukClock(new Date());
    if (!urgent && isQuietHours(hour, rules.quietHoursStart, rules.quietHoursEnd)) {
      if (input.event === "no_available_member" || input.event === "manual_assignment_required") {
        skippedQuietHours = true;
        console.log(
          `[assignment-notify] quiet hours skipped event=${input.event} wo=${input.workOrderId || "n/a"}`,
        );
        return { sent: 0, failed: 0, skippedQuietHours: true };
      }
    }
  } catch (error) {
    console.error("[assignment-notify] policy lookup failed", error);
  }

  const recipients = await managerRecipients(input.organizationId);
  let sent = 0;
  let failed = 0;
  const { subject, text, html } = await assignmentEmail(input);

  for (const user of recipients) {
    try {
      await sendEmail({
        to: user.email!,
        subject,
        text,
        html,
      });
      sent += 1;
    } catch (error: any) {
      failed += 1;
      console.error(
        `[assignment-notify] email failed event=${input.event} to=${user.email}:`,
        error?.message || error,
      );
    }
  }
  return { sent, failed, skippedQuietHours };
}
