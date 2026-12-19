import { storage } from "../storage";
import { sendEmail } from "../resend";
import { getCurrentPolicy } from "../ivy/policyService";
import { resolveMonitorRules } from "../ivy/policyRules";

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
    const hour = new Date().getHours();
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
  const subject = `Inspect360: ${input.event.replace(/_/g, " ")} — ${input.title}`;
  const body = [
    input.detail || input.event,
    input.workOrderId ? `Work order: ${input.workOrderId}` : null,
    input.maintenanceRequestId ? `Request: ${input.maintenanceRequestId}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  for (const user of recipients) {
    try {
      await sendEmail({
        to: user.email!,
        subject,
        text: body,
        html: `<p>${body.replace(/\n/g, "<br/>")}</p>`,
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
