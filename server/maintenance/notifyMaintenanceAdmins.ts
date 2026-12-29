import type { User } from "@shared/schema";
import { sendEmail } from "../resend";
import { storage } from "../storage";

export type NotifyMaintenanceAdminsInput = {
  organizationId: string;
  requestId: string;
  title: string;
  priority?: string | null;
  description?: string | null;
  propertyId?: string | null;
  blockId?: string | null;
  reportedByUserId?: string | null;
  source?: string | null;
  /** People an emergency alert has just told about this repair. They get nothing more. */
  alertedUserIds?: string[];
  /** People who already have an app notification about it. They still get the email. */
  notifiedUserIds?: string[];
};

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function baseAppUrl(): string {
  return (process.env.BASE_URL || "https://portal.inspect360.ai").replace(/\/$/, "");
}

export async function tellInApp(user: User, type: string, title: string, message: string, maintenanceRequestId: string, more: object = {}) {
  const saved = await storage.createNotification({
    userId: user.id, organizationId: user.organizationId!, type, title, message, data: { maintenanceRequestId, ...more },
  });
  try {
    const { sendNotificationToUser } = await import("../websocket");
    sendNotificationToUser(user.id, { ...saved, createdAt: saved.createdAt || new Date() } as any);
  } catch (error) {
    // Saved already: it shows the next time their page refreshes.
    console.warn("[maintenance] live push failed", error);
  }
}

/** The company's maintenance admins, or its owners when it has none. */
export async function repairContacts(organizationId: string) {
  const active = (await storage.getUsersByOrganization(organizationId)).filter((u) => u.isActive !== false);
  const admins = active.filter((u) => u.role === "maintenance_admin");
  return admins.length ? admins : active.filter((u) => u.role === "owner");
}

/**
 * Tell the people who look after repairs about a new one, in the app and by email.
 * Best-effort — never throws to callers. Counts are emails.
 */
export async function notifyMaintenanceAdminsOfNewRequest(
  input: NotifyMaintenanceAdminsInput,
): Promise<{ sent: number; failed: number }> {
  try {
    const recipients = (await repairContacts(input.organizationId)).filter(
      (u) => u.id !== input.reportedByUserId && !input.alertedUserIds?.includes(u.id),
    );

    if (recipients.length === 0) {
      return { sent: 0, failed: 0 };
    }

    let locationLabel = "";
    try {
      if (input.propertyId) {
        const property = await storage.getProperty(input.propertyId);
        if (property?.name) locationLabel = property.name;
        if (property?.address) {
          locationLabel = locationLabel
            ? `${locationLabel} · ${property.address}`
            : property.address;
        }
      }
      if (input.blockId) {
        const block = await storage.getBlock(input.blockId);
        if (block?.name) {
          locationLabel = locationLabel
            ? `${locationLabel} · ${block.name}`
            : block.name;
        }
      }
    } catch {
      // location is optional enrichment
    }

    let reporterLabel = "";
    if (input.reportedByUserId) {
      try {
        const reporter = await storage.getUser(input.reportedByUserId);
        if (reporter) {
          reporterLabel =
            [reporter.firstName, reporter.lastName].filter(Boolean).join(" ").trim() ||
            reporter.email ||
            "";
        }
      } catch {
        // optional
      }
    }

    const link = `${baseAppUrl()}/maintenance/${input.requestId}`;
    const source = input.source?.replace(/_/g, " ");
    const priority = (input.priority || "medium").replace(/_/g, " ");
    const subject = `New maintenance request: ${input.title}`.replace(/[\r\n]+/g, " ");

    const text = [
      "A new maintenance request was logged.",
      "",
      `Title: ${input.title}`,
      `Priority: ${priority}`,
      locationLabel ? `Location: ${locationLabel}` : null,
      reporterLabel ? `Reported by: ${reporterLabel}` : null,
      source ? `Source: ${source}` : null,
      input.description ? `\n${input.description}` : null,
      "",
      `Open the repair: ${link}`,
    ]
      .filter((line) => line != null)
      .join("\n");

    const html = `
      <div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.5;color:#111">
        <p style="margin:0 0 12px">A new maintenance request was logged.</p>
        <p style="margin:0 0 8px"><strong>${escapeHtml(input.title)}</strong></p>
        <ul style="margin:0 0 16px;padding-left:18px">
          <li>Priority: ${escapeHtml(priority)}</li>
          ${locationLabel ? `<li>Location: ${escapeHtml(locationLabel)}</li>` : ""}
          ${reporterLabel ? `<li>Reported by: ${escapeHtml(reporterLabel)}</li>` : ""}
          ${source ? `<li>Source: ${escapeHtml(source)}</li>` : ""}
        </ul>
        ${
          input.description
            ? `<p style="margin:0 0 16px;white-space:pre-wrap">${escapeHtml(input.description)}</p>`
            : ""
        }
        <p style="margin:0">
          <a href="${escapeHtml(link)}" style="color:#0f766e;font-weight:600">Open the repair</a>
        </p>
      </div>
    `.trim();

    let sent = 0;
    let failed = 0;
    for (const admin of recipients) {
      if (!input.notifiedUserIds?.includes(admin.id)) {
        const message = [input.title, locationLabel].filter(Boolean).join(" · ");
        await tellInApp(admin, "maintenance_new_request", "New repair request", message, input.requestId).catch((err) =>
          console.warn("[notifyMaintenanceAdmins] App notification failed:", err?.message || err),
        );
      }
      if (!admin.email?.trim()) continue;
      try {
        await sendEmail({
          to: admin.email.trim(),
          subject,
          html,
          text,
        });
        sent += 1;
      } catch (err: any) {
        failed += 1;
        console.warn(
          `[notifyMaintenanceAdmins] Failed for ${admin.email}:`,
          err?.message || err,
        );
      }
    }

    return { sent, failed };
  } catch (err: any) {
    console.warn(
      "[notifyMaintenanceAdmins] Unexpected failure:",
      err?.message || err,
    );
    return { sent: 0, failed: 0 };
  }
}
