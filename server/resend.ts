import { Resend } from 'resend';
import { LIABILITY_LABELS, NOT_DECIDED, liabilityTotals } from '@shared/comparisonLiability';
import { JOB_OFFER_LINK_MS, signObjectUrl } from './objectAccess';

let connectionSettings: any;

async function getCredentials() {
  // Check for environment variables first (for non-Replit deployments)
  if (process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL) {
    return {
      apiKey: process.env.RESEND_API_KEY,
      fromEmail: process.env.RESEND_FROM_EMAIL
    };
  }

  // Fallback to Replit connector (if available)
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = process.env.REPL_IDENTITY 
    ? 'repl ' + process.env.REPL_IDENTITY 
    : process.env.WEB_REPL_RENEWAL 
    ? 'depl ' + process.env.WEB_REPL_RENEWAL 
    : null;

  if (!xReplitToken || !hostname) {
    throw new Error('Resend credentials not configured. Set RESEND_API_KEY and RESEND_FROM_EMAIL environment variables.');
  }

  connectionSettings = await fetch(
    'https://' + hostname + '/api/v2/connection?include_secrets=true&connector_names=resend',
    {
      headers: {
        'Accept': 'application/json',
        'X_REPLIT_TOKEN': xReplitToken
      }
    }
  ).then(res => res.json()).then(data => data.items?.[0]);

  if (!connectionSettings || (!connectionSettings.settings.api_key)) {
    throw new Error('Resend not connected');
  }
  return {apiKey: connectionSettings.settings.api_key, fromEmail: connectionSettings.settings.from_email};
}

// WARNING: Never cache this client.
// Access tokens expire, so a new client must be created each time.
// Always call this function again to get a fresh client.
export async function getUncachableResendClient() {
  const credentials = await getCredentials();
  return {
    client: new Resend(credentials.apiKey),
    fromEmail: credentials.fromEmail
  };
}

export async function sendPasswordResetEmail(
  recipientEmail: string,
  recipientName: string,
  resetToken: string
) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    
    const subject = 'Password Reset Request - Inspect360';
    
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <!-- Header with Inspect360 branding -->
    <div style="text-align: center; margin-bottom: 32px;">
      <div style="width: 64px; height: 64px; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); border-radius: 50%; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center;">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
          <path d="M12 17v-6"></path>
          <path d="M12 11h.01"></path>
          <circle cx="12" cy="12" r="10"></circle>
        </svg>
      </div>
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">Password Reset Request</h1>
    </div>

    <!-- Main content -->
    <div style="margin-bottom: 24px;">
      <p style="margin: 0 0 16px 0; font-size: 16px;">Hi ${recipientName},</p>
      <p style="margin: 0 0 24px 0; font-size: 16px;">
        We received a request to reset your password for your Inspect360 account. Use the code below to reset your password.
      </p>

      <!-- Reset Code Card -->
      <div style="background-color: #f8f9fa; border: 2px dashed #00D5CC; padding: 24px; border-radius: 8px; margin-bottom: 24px; text-align: center;">
        <p style="margin: 0 0 12px 0; font-size: 14px; color: #666; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">Your Reset Code</p>
        <div style="font-size: 32px; font-weight: 700; color: #00D5CC; letter-spacing: 4px; font-family: 'Courier New', monospace;">
          ${resetToken}
        </div>
        <p style="margin: 16px 0 0 0; font-size: 13px; color: #888;">
          This code will expire in 1 hour
        </p>
      </div>

      <p style="margin: 0 0 16px 0; font-size: 15px; color: #555;">
        To reset your password:
      </p>
      <ol style="margin: 0 0 24px 0; padding-left: 24px; font-size: 15px; color: #555;">
        <li style="margin-bottom: 8px;">Return to the password reset page</li>
        <li style="margin-bottom: 8px;">Enter this 6-digit code</li>
        <li style="margin-bottom: 8px;">Create a new password</li>
      </ol>

      <div style="background-color: #fff3cd; border-left: 4px solid #ffc107; padding: 16px; border-radius: 4px; margin-top: 24px;">
        <p style="margin: 0; font-size: 14px; color: #856404;">
          <strong>Didn't request this?</strong><br>
          If you didn't request a password reset, you can safely ignore this email. Your password will remain unchanged.
        </p>
      </div>
    </div>

    <!-- Footer -->
    <div style="border-top: 1px solid #e5e5e5; padding-top: 20px; margin-top: 32px;">
      <p style="margin: 0; font-size: 13px; color: #888; text-align: center;">
        This email was sent from <strong style="color: #00D5CC;">Inspect360</strong> — Your AI-Powered Building Inspection Platform
      </p>
      <p style="margin: 8px 0 0 0; font-size: 12px; color: #aaa; text-align: center;">
        © ${new Date().getFullYear()} Inspect360. All rights reserved.
      </p>
    </div>
  </div>
</body>
</html>
    `;

    const response = await client.emails.send({
      from: fromEmail,
      to: recipientEmail,
      subject,
      html,
    });

    console.log('Password reset email sent:', response);
    return response;
  } catch (error) {
    console.error('Failed to send password reset email:', error);
    throw error;
  }
}

export async function sendInspectionCompleteEmail(
  recipientEmail: string,
  recipientName: string,
  inspectionDetails: {
    /** Inspection template display name (preferred over legacy type). */
    templateName: string;
    propertyName?: string;
    blockName?: string;
    inspectorName: string;
    completedDate: Date;
    inspectionId: string;
  }
) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    
    const subject = `Inspection Complete: ${inspectionDetails.templateName}`;
    const location = inspectionDetails.propertyName || inspectionDetails.blockName || 'Unknown Location';
    const baseUrl = (process.env.BASE_URL || 'https://portal.inspect360.ai').replace(/\/$/, '');
    const reportUrl = `${baseUrl}/inspections/${inspectionDetails.inspectionId}/report`;
    
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <!-- Header with Inspect360 branding -->
    <div style="text-align: center; margin-bottom: 32px;">
      <div style="width: 64px; height: 64px; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); border-radius: 50%; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center;">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
          <circle cx="11" cy="11" r="8"></circle>
          <path d="m21 21-4.35-4.35"></path>
          <path d="M9 11h4"></path>
          <path d="M11 9v4"></path>
        </svg>
      </div>
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">Inspection Complete</h1>
    </div>

    <!-- Main content -->
    <div style="margin-bottom: 24px;">
      <p style="margin: 0 0 16px 0; font-size: 16px;">Hi ${recipientName},</p>
      <p style="margin: 0 0 24px 0; font-size: 16px;">
        An inspection has been completed and is ready for your review.
      </p>

      <!-- Inspection details card -->
      <div style="background-color: #f8f9fa; border-left: 4px solid #00D5CC; padding: 20px; border-radius: 4px; margin-bottom: 24px;">
        <h2 style="margin: 0 0 16px 0; font-size: 18px; font-weight: 600; color: #1a1a1a;">Inspection Details</h2>
        
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Template:</span>
          <span style="color: #333; margin-left: 8px;">${inspectionDetails.templateName}</span>
        </div>
        
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Location:</span>
          <span style="color: #333; margin-left: 8px;">${location}</span>
        </div>
        
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Inspector:</span>
          <span style="color: #333; margin-left: 8px;">${inspectionDetails.inspectorName}</span>
        </div>
        
        <div>
          <span style="font-weight: 600; color: #555;">Completed:</span>
          <span style="color: #333; margin-left: 8px;">${inspectionDetails.completedDate.toLocaleString('en-US', { 
            dateStyle: 'medium', 
            timeStyle: 'short' 
          })}</span>
        </div>
      </div>

      <!-- CTA Button -->
      <div style="text-align: center; margin: 32px 0;">
        <a href="${reportUrl}" 
           style="display: inline-block; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); color: white; text-decoration: none; padding: 14px 32px; border-radius: 6px; font-weight: 600; font-size: 16px;">
          View Inspection Report
        </a>
      </div>

      <p style="margin: 24px 0 0 0; font-size: 14px; color: #666;">
        You can review the full inspection report, including photos and notes, by clicking the button above.
      </p>
    </div>

    <!-- Footer -->
    <div style="border-top: 1px solid #e5e5e5; padding-top: 20px; margin-top: 32px;">
      <p style="margin: 0; font-size: 13px; color: #888; text-align: center;">
        This email was sent from <strong style="color: #00D5CC;">Inspect360</strong> — Your AI-Powered Building Inspection Platform
      </p>
      <p style="margin: 8px 0 0 0; font-size: 12px; color: #aaa; text-align: center;">
        © ${new Date().getFullYear()} Inspect360. All rights reserved.
      </p>
    </div>
  </div>
</body>
</html>
    `;

    const response = await client.emails.send({
      from: fromEmail,
      to: recipientEmail,
      subject,
      html,
    });

    console.log('Inspection complete email sent:', response);
    return response;
  } catch (error) {
    console.error('Failed to send inspection complete email:', error);
    throw error;
  }
}

/** Notify assignee (inspector, contractor, or tenant) that an inspection was assigned to them. */
export async function sendInspectionAssignedEmail(
  recipientEmail: string,
  recipientName: string,
  details: {
    templateOrTypeLabel: string;
    propertyName?: string;
    blockName?: string;
    scheduledDate?: Date | null;
    notes?: string | null;
    inspectionId: string;
    /** Deep-link path after BASE_URL (no leading slash required). */
    portalPath: string;
    assigneeRole: "clerk" | "contractor" | "tenant" | string;
  },
) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    const subject = `Inspection assigned: ${details.templateOrTypeLabel}`;
    const location = details.propertyName || details.blockName || "Unknown location";
    const baseUrl = (process.env.BASE_URL || "https://portal.inspect360.ai").replace(/\/$/, "");
    const path = details.portalPath.replace(/^\//, "");
    const openUrl = `${baseUrl}/${path}`;
    const roleLabel =
      details.assigneeRole === "tenant"
        ? "tenant"
        : details.assigneeRole === "contractor"
          ? "contractor"
          : "inspector";

    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 32px;">
      <div style="width: 64px; height: 64px; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); border-radius: 50%; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center;">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
          <path d="M9 11l3 3L22 4"></path>
          <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"></path>
        </svg>
      </div>
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">Inspection Assigned</h1>
    </div>

    <div style="margin-bottom: 24px;">
      <p style="margin: 0 0 16px 0; font-size: 16px;">Hi ${recipientName},</p>
      <p style="margin: 0 0 24px 0; font-size: 16px;">
        An inspection has been assigned to you as ${roleLabel}. Please open it in Inspect360 to complete the inspection.
      </p>

      <div style="background-color: #f8f9fa; border-left: 4px solid #00D5CC; padding: 20px; border-radius: 4px; margin-bottom: 24px;">
        <h2 style="margin: 0 0 16px 0; font-size: 18px; font-weight: 600; color: #1a1a1a;">Inspection Details</h2>
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Type:</span>
          <span style="color: #333; margin-left: 8px;">${details.templateOrTypeLabel}</span>
        </div>
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Location:</span>
          <span style="color: #333; margin-left: 8px;">${location}</span>
        </div>
        ${
          details.scheduledDate
            ? `<div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Scheduled:</span>
          <span style="color: #333; margin-left: 8px;">${new Date(details.scheduledDate).toLocaleString("en-US", {
            dateStyle: "medium",
            timeStyle: "short",
          })}</span>
        </div>`
            : ""
        }
        ${
          details.notes
            ? `<div>
          <span style="font-weight: 600; color: #555;">Notes:</span>
          <span style="color: #333; margin-left: 8px;">${details.notes}</span>
        </div>`
            : ""
        }
      </div>

      <div style="text-align: center; margin: 32px 0;">
        <a href="${openUrl}"
           style="display: inline-block; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); color: white; text-decoration: none; padding: 14px 32px; border-radius: 6px; font-weight: 600; font-size: 16px;">
          Open Inspection
        </a>
      </div>
    </div>

    <div style="border-top: 1px solid #e5e5e5; padding-top: 20px; margin-top: 32px;">
      <p style="margin: 0; font-size: 13px; color: #888; text-align: center;">
        This email was sent from <strong style="color: #00D5CC;">Inspect360</strong> — Your AI-Powered Building Inspection Platform
      </p>
      <p style="margin: 8px 0 0 0; font-size: 12px; color: #aaa; text-align: center;">
        © ${new Date().getFullYear()} Inspect360. All rights reserved.
      </p>
    </div>
  </div>
</body>
</html>
    `;

    const response = await client.emails.send({
      from: fromEmail,
      to: recipientEmail,
      subject,
      html,
    });

    console.log("Inspection assigned email sent:", response);
    return response;
  } catch (error) {
    console.error("Failed to send inspection assigned email:", error);
    throw error;
  }
}

export async function sendTeamWorkOrderNotification(
  teamEmail: string,
  teamName: string,
  workOrderDetails: {
    id: string;
    maintenanceTitle: string;
    maintenanceDescription?: string;
    priority: string;
    propertyName?: string;
    slaDue?: Date | null;
    costEstimate?: number | null;
  }
) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    
    const subject = `New Work Order Assigned: ${workOrderDetails.maintenanceTitle}`;
    
    const priorityColors: Record<string, string> = {
      low: '#6b7280',
      medium: '#3b82f6',
      high: '#f97316',
      urgent: '#ef4444',
    };
    
    const priorityColor = priorityColors[workOrderDetails.priority] || '#3b82f6';
    
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <!-- Header with Inspect360 branding -->
    <div style="text-align: center; margin-bottom: 32px;">
      <div style="width: 64px; height: 64px; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); border-radius: 50%; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center;">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
          <path d="M9 11l3 3L22 4"></path>
          <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"></path>
        </svg>
      </div>
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">New Work Order Assigned</h1>
    </div>

    <!-- Main content -->
    <div style="margin-bottom: 24px;">
      <p style="margin: 0 0 16px 0; font-size: 16px;">Hi ${teamName} Team,</p>
      <p style="margin: 0 0 24px 0; font-size: 16px;">
        A new work order has been assigned to your team and requires attention.
      </p>

      <!-- Work Order details card -->
      <div style="background-color: #f8f9fa; border-left: 4px solid #00D5CC; padding: 20px; border-radius: 4px; margin-bottom: 24px;">
        <h2 style="margin: 0 0 16px 0; font-size: 18px; font-weight: 600; color: #1a1a1a;">Work Order Details</h2>
        
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Title:</span>
          <span style="color: #333; margin-left: 8px;">${workOrderDetails.maintenanceTitle}</span>
        </div>
        
        ${workOrderDetails.maintenanceDescription ? `
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Description:</span>
          <span style="color: #333; margin-left: 8px;">${workOrderDetails.maintenanceDescription}</span>
        </div>
        ` : ''}
        
        ${workOrderDetails.propertyName ? `
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Property:</span>
          <span style="color: #333; margin-left: 8px;">${workOrderDetails.propertyName}</span>
        </div>
        ` : ''}
        
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Priority:</span>
          <span style="display: inline-block; background-color: ${priorityColor}; color: white; padding: 4px 12px; border-radius: 4px; font-size: 12px; font-weight: 600; margin-left: 8px; text-transform: uppercase;">
            ${workOrderDetails.priority}
          </span>
        </div>
        
        ${workOrderDetails.slaDue ? `
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">SLA Due:</span>
          <span style="color: #333; margin-left: 8px;">${new Date(workOrderDetails.slaDue).toLocaleString('en-US', { 
            dateStyle: 'medium', 
            timeStyle: 'short' 
          })}</span>
        </div>
        ` : ''}
        
        ${workOrderDetails.costEstimate ? `
        <div>
          <span style="font-weight: 600; color: #555;">Estimated Cost:</span>
          <span style="color: #333; margin-left: 8px;">$${(workOrderDetails.costEstimate / 100).toFixed(2)}</span>
        </div>
        ` : ''}
      </div>

      <!-- CTA Button -->
      <div style="text-align: center; margin: 32px 0;">
        <a href="${process.env.BASE_URL ? `${process.env.BASE_URL}/maintenance?tab=work-orders` : '#'}" 
           style="display: inline-block; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); color: white; text-decoration: none; padding: 14px 32px; border-radius: 6px; font-weight: 600; font-size: 16px;">
          View Work Orders
        </a>
      </div>

      <p style="margin: 24px 0 0 0; font-size: 14px; color: #666;">
        Please review the work order details and assign team members as needed.
      </p>
    </div>

    <!-- Footer -->
    <div style="border-top: 1px solid #e5e5e5; padding-top: 20px; margin-top: 32px;">
      <p style="margin: 0; font-size: 13px; color: #888; text-align: center;">
        This email was sent from <strong style="color: #00D5CC;">Inspect360</strong> — Your AI-Powered Building Inspection Platform
      </p>
      <p style="margin: 8px 0 0 0; font-size: 12px; color: #aaa; text-align: center;">
        © ${new Date().getFullYear()} Inspect360. All rights reserved.
      </p>
    </div>
  </div>
</body>
</html>
    `;

    const response = await client.emails.send({
      from: fromEmail,
      to: teamEmail,
      subject,
      html,
    });

    console.log('Team work order notification sent:', response);
    return response;
  } catch (error) {
    console.error('Failed to send team work order notification:', error);
    throw error;
  }
}

export async function sendContractorWorkOrderNotification(
  contractorEmail: string,
  contractorName: string,
  workOrderDetails: {
    id: string;
    maintenanceTitle: string;
    maintenanceDescription?: string;
    priority: string;
    propertyName?: string;
    slaDue?: Date | null;
    costEstimate?: number | null;
  }
) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    
    const subject = `New Work Order Assigned: ${workOrderDetails.maintenanceTitle}`;
    
    const priorityColors: Record<string, string> = {
      low: '#6b7280',
      medium: '#3b82f6',
      high: '#f97316',
      urgent: '#ef4444',
    };
    
    const priorityColor = priorityColors[workOrderDetails.priority] || '#3b82f6';
    
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <!-- Header with Inspect360 branding -->
    <div style="text-align: center; margin-bottom: 32px;">
      <div style="width: 64px; height: 64px; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); border-radius: 50%; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center;">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
          <path d="M9 11l3 3L22 4"></path>
          <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"></path>
        </svg>
      </div>
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">New Work Order Assigned</h1>
    </div>

    <!-- Main content -->
    <div style="margin-bottom: 24px;">
      <p style="margin: 0 0 16px 0; font-size: 16px;">Hi ${contractorName},</p>
      <p style="margin: 0 0 24px 0; font-size: 16px;">
        A new work order has been assigned to you and requires your attention.
      </p>

      <!-- Work Order details card -->
      <div style="background-color: #f8f9fa; border-left: 4px solid #00D5CC; padding: 20px; border-radius: 4px; margin-bottom: 24px;">
        <h2 style="margin: 0 0 16px 0; font-size: 18px; font-weight: 600; color: #1a1a1a;">Work Order Details</h2>
        
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Title:</span>
          <span style="color: #333; margin-left: 8px;">${workOrderDetails.maintenanceTitle}</span>
        </div>
        
        ${workOrderDetails.maintenanceDescription ? `
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Description:</span>
          <span style="color: #333; margin-left: 8px;">${workOrderDetails.maintenanceDescription}</span>
        </div>
        ` : ''}
        
        ${workOrderDetails.propertyName ? `
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Property:</span>
          <span style="color: #333; margin-left: 8px;">${workOrderDetails.propertyName}</span>
        </div>
        ` : ''}
        
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Priority:</span>
          <span style="display: inline-block; background-color: ${priorityColor}; color: white; padding: 4px 12px; border-radius: 4px; font-size: 12px; font-weight: 600; margin-left: 8px; text-transform: uppercase;">
            ${workOrderDetails.priority}
          </span>
        </div>
        
        ${workOrderDetails.slaDue ? `
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">SLA Due:</span>
          <span style="color: #333; margin-left: 8px;">${new Date(workOrderDetails.slaDue).toLocaleString('en-US', { 
            dateStyle: 'medium', 
            timeStyle: 'short' 
          })}</span>
        </div>
        ` : ''}
        
        ${workOrderDetails.costEstimate ? `
        <div>
          <span style="font-weight: 600; color: #555;">Estimated Cost:</span>
          <span style="color: #333; margin-left: 8px;">$${(workOrderDetails.costEstimate / 100).toFixed(2)}</span>
        </div>
        ` : ''}
      </div>

      <!-- CTA Button -->
      <div style="text-align: center; margin: 32px 0;">
        <a href="${process.env.BASE_URL ? `${process.env.BASE_URL}/maintenance?tab=work-orders` : '#'}" 
           style="display: inline-block; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); color: white; text-decoration: none; padding: 14px 32px; border-radius: 6px; font-weight: 600; font-size: 16px;">
          View Work Order
        </a>
      </div>

      <p style="margin: 24px 0 0 0; font-size: 14px; color: #666;">
        Please log in to the platform to view full details and update the work order status.
      </p>
    </div>

    <!-- Footer -->
    <div style="border-top: 1px solid #e5e5e5; padding-top: 20px; margin-top: 32px;">
      <p style="margin: 0; font-size: 13px; color: #888; text-align: center;">
        This email was sent from <strong style="color: #00D5CC;">Inspect360</strong> — Your AI-Powered Building Inspection Platform
      </p>
      <p style="margin: 8px 0 0 0; font-size: 12px; color: #aaa; text-align: center;">
        © ${new Date().getFullYear()} Inspect360. All rights reserved.
      </p>
    </div>
  </div>
</body>
</html>
    `;

    const response = await client.emails.send({
      from: fromEmail,
      to: contractorEmail,
      subject,
      html,
    });

    console.log('Contractor work order notification sent:', response);
    return response;
  } catch (error) {
    console.error('Failed to send contractor work order notification:', error);
    throw error;
  }
}

/** Team auto-assign: per-member email with View & Accept CTA. */
export async function sendWorkOrderAcceptOfferEmail(input: {
  to: string;
  recipientName: string;
  acceptUrl: string;
  workOrder: {
    id: string;
    maintenanceTitle: string;
    maintenanceDescription?: string;
    priority: string;
    propertyName?: string;
    /** Street address of the property, or the block's when there is no property. */
    address?: string;
    /** The kind of repair, e.g. "Plumbing". */
    category?: string;
    /** When the repair was reported. */
    reportedAt?: Date | null;
    /** The company offering the job. */
    companyName?: string;
    photoUrls?: string[];
    slaDue?: Date | null;
    costEstimate?: number | null;
  };
  /** e.g. "29 December 2026 at 15:40" */
  replyBy: string;
  /** Asked alone, or together with the rest of the team. */
  toWholeTeam: boolean;
}) {
  const { client, fromEmail } = await getUncachableResendClient();
  const { escapeHtml } = await import("./maintenance/notifyMaintenanceAdmins");
  const job = input.workOrder;
  const ukTime = (date: Date) =>
    new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/London" }).format(date);
  const subject = `New job offer: ${job.maintenanceTitle}${job.propertyName ? ` at ${job.propertyName}` : ""}`.replace(/[\r\n]+/g, " ");
  const from = job.companyName ? ` from ${job.companyName}` : "";
  const intro = input.toWholeTeam
    ? `A new job${from} is available for your maintenance team. The first person to accept gets it.`
    : `You have been offered a new job${from}.`;
  const afterDeadline = input.toWholeTeam
    ? "After that time the offer closes."
    : "If we don't hear from you by then, the job is offered to someone else.";
  const priorityLabel = job.priority ? job.priority.charAt(0).toUpperCase() + job.priority.slice(1).replace(/_/g, " ") : "";
  const facts: [string, string][] = [];
  if (job.propertyName) facts.push(["Property", job.propertyName]);
  if (job.address) facts.push(["Address", job.address]);
  if (job.category) facts.push(["Type of repair", job.category]);
  if (job.reportedAt) facts.push(["Reported", ukTime(new Date(job.reportedAt))]);
  if (job.slaDue) facts.push(["Complete by", ukTime(new Date(job.slaDue))]);
  if (job.costEstimate) facts.push(["Estimated cost", `£${(job.costEstimate / 100).toFixed(2)}`]);
  const text = [
    `Hi ${input.recipientName},`,
    "",
    intro,
    `Please reply by ${input.replyBy}. ${afterDeadline}`,
    "",
    `Job: ${job.maintenanceTitle}`,
    priorityLabel ? `Priority: ${priorityLabel}` : null,
    ...facts.map(([label, value]) => `${label}: ${value}`),
    job.maintenanceDescription ? `\nWhat needs doing:\n${job.maintenanceDescription}` : null,
    "",
    `See the job and accept or decline: ${input.acceptUrl}`,
    "Opening the link does not assign the job. You must press Accept.",
  ]
    .filter((line) => line != null)
    .join("\n");
  const priorityColors: Record<string, string> = {
    low: "#6b7280",
    medium: "#3b82f6",
    high: "#f97316",
    urgent: "#ef4444",
  };
  const priorityColor = priorityColors[input.workOrder.priority] || "#3b82f6";
  const site = new URL(input.acceptUrl).origin;
  const photos = (input.workOrder.photoUrls || [])
    .map((u) => signObjectUrl(u.startsWith("/objects/") ? `${site}${u}` : u, JOB_OFFER_LINK_MS, site))
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 4);
  const photoHtml = photos.length
    ? `<div style="margin-top:16px;">
        <div style="font-weight:600;color:#555;margin-bottom:8px;">Photos of the problem</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          ${photos
            .map(
              (url) =>
                `<a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="Maintenance photo" style="width:120px;height:90px;object-fit:cover;border-radius:4px;border:1px solid #e5e5e5;" /></a>`,
            )
            .join("")}
        </div>
      </div>`
    : "";

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;line-height:1.6;color:#333;max-width:600px;margin:0 auto;padding:20px;background:#f5f5f5;">
  <div style="background:#fff;border-radius:8px;padding:32px;box-shadow:0 2px 4px rgba(0,0,0,0.1);">
    <h1 style="margin:0 0 16px;font-size:22px;color:#1a1a1a;">New job offer</h1>
    <p style="margin:0 0 16px;">Hi ${escapeHtml(input.recipientName)},</p>
    <p style="margin:0 0 16px;">${escapeHtml(intro)}</p>
    <p style="margin:0 0 24px;"><strong>Please reply by ${escapeHtml(input.replyBy)}.</strong> ${escapeHtml(afterDeadline)}</p>
    <div style="background:#f8f9fa;border-left:4px solid #00D5CC;padding:20px;border-radius:4px;margin-bottom:24px;">
      <div style="margin-bottom:12px;font-size:17px;font-weight:600;color:#1a1a1a;">${escapeHtml(job.maintenanceTitle)}</div>
      ${priorityLabel ? `<div style="margin-bottom:12px;"><span style="font-weight:600;color:#555;">Priority:</span>
        <span style="display:inline-block;background:${priorityColor};color:#fff;padding:4px 12px;border-radius:4px;font-size:12px;font-weight:600;margin-left:8px;">${escapeHtml(priorityLabel)}</span>
      </div>` : ""}
      ${facts.map(([label, value]) => `<div style="margin-bottom:12px;"><span style="font-weight:600;color:#555;">${escapeHtml(label)}:</span> ${escapeHtml(value)}</div>`).join("")}
      ${job.maintenanceDescription ? `<div style="margin-bottom:12px;"><div style="font-weight:600;color:#555;">What needs doing</div><div style="white-space:pre-wrap;">${escapeHtml(job.maintenanceDescription)}</div></div>` : ""}
      ${photoHtml}
    </div>
    <div style="text-align:center;margin:32px 0;">
      <a href="${input.acceptUrl}" style="display:inline-block;background:linear-gradient(135deg,#00D5CC 0%,#3B7A8C 100%);color:#fff;text-decoration:none;padding:14px 32px;border-radius:6px;font-weight:600;font-size:16px;">See the job and reply</a>
    </div>
    <p style="margin:0;font-size:13px;color:#888;text-align:center;">Opening the link does not assign the job. You must press Accept.</p>
  </div>
</body>
</html>`;

  const response = await client.emails.send({
    from: fromEmail,
    to: input.to,
    subject,
    html,
    text,
  });
  if (response.error) throw new Error(response.error.message || "The email was refused");
  return response;
}

export async function broadcastMessageToTenants(
  recipients: { email: string; firstName?: string; lastName?: string; propertyName?: string }[],
  templateData: {
    subject: string;
    body: string;
  },
  variables: {
    blockName?: string;
    blockAddress?: string;
    organizationName?: string;
    senderName?: string;
    [key: string]: any;
  }
) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    
    const results: any[] = [];
    const errors: any[] = [];

    // Send email to each recipient
    for (const recipient of recipients) {
      try {
        // Replace variables in subject and body
        const recipientName = recipient.firstName 
          ? `${recipient.firstName}${recipient.lastName ? ' ' + recipient.lastName : ''}` 
          : 'Tenant';
        
        // Create replacements object with recipient-specific and general variables
        const replacements: Record<string, string> = {
          tenant_name: recipientName,
          tenant_first_name: recipient.firstName || 'Tenant',
          tenant_last_name: recipient.lastName || '',
          tenant_email: recipient.email,
          property_name: recipient.propertyName || '',
          block_name: variables.blockName || '',
          block_address: variables.blockAddress || '',
          organization_name: variables.organizationName || '',
          sender_name: variables.senderName || '',
          ...Object.keys(variables).reduce((acc, key) => {
            if (!['blockName', 'blockAddress', 'organizationName', 'senderName'].includes(key)) {
              acc[key] = String(variables[key]);
            }
            return acc;
          }, {} as Record<string, string>),
        };

        // Replace variables in subject and body
        let personalizedSubject = templateData.subject;
        let personalizedBody = templateData.body;

        Object.keys(replacements).forEach(key => {
          const regex = new RegExp(`\\{${key}\\}`, 'g');
          personalizedSubject = personalizedSubject.replace(regex, replacements[key]);
          personalizedBody = personalizedBody.replace(regex, replacements[key]);
        });

        const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${personalizedSubject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <!-- Header with Inspect360 branding -->
    <div style="text-align: center; margin-bottom: 32px;">
      <div style="width: 64px; height: 64px; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); border-radius: 50%; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center;">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
          <circle cx="11" cy="11" r="8"></circle>
          <path d="m21 21-4.35-4.35"></path>
        </svg>
      </div>
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">${personalizedSubject}</h1>
    </div>

    <!-- Main content -->
    <div style="margin-bottom: 24px;">
      <div style="font-size: 16px; white-space: pre-wrap;">
        ${personalizedBody}
      </div>
    </div>

    <!-- Footer -->
    <div style="border-top: 1px solid #e5e5e5; padding-top: 20px; margin-top: 32px;">
      <p style="margin: 0; font-size: 13px; color: #888; text-align: center;">
        This email was sent from <strong style="color: #00D5CC;">Inspect360</strong> — Your AI-Powered Building Inspection Platform
      </p>
      <p style="margin: 8px 0 0 0; font-size: 12px; color: #aaa; text-align: center;">
        © ${new Date().getFullYear()} Inspect360. All rights reserved.
      </p>
    </div>
  </div>
</body>
</html>
        `;

        const response = await client.emails.send({
          from: fromEmail,
          to: recipient.email,
          subject: personalizedSubject,
          html,
        });

        results.push({
          email: recipient.email,
          success: true,
          messageId: response.data?.id || 'sent',
        });

        console.log(`Email sent to ${recipient.email}:`, response);
      } catch (emailError) {
        console.error(`Failed to send email to ${recipient.email}:`, emailError);
        errors.push({
          email: recipient.email,
          success: false,
          error: emailError instanceof Error ? emailError.message : 'Unknown error',
        });
      }
    }

    return {
      totalSent: results.length,
      totalFailed: errors.length,
      results,
      errors,
    };
  } catch (error) {
    console.error('Failed to broadcast messages:', error);
    throw error;
  }
}

export async function sendEmail({
  to,
  subject,
  html,
  text,
  attachments,
  replyTo,
}: {
  to: string;
  subject: string;
  html?: string;
  text?: string;
  attachments?: Array<{ filename: string; content: Buffer }>;
  replyTo?: string;
}) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    
    const emailOptions: any = {
      from: fromEmail,
      to,
      subject,
    };
    
    if (html) {
      emailOptions.html = html;
    }
    if (text) {
      emailOptions.text = text;
    }
    if (replyTo) {
      emailOptions.replyTo = replyTo;
    }
    if (attachments?.length) {
      emailOptions.attachments = attachments.map((a) => ({
        filename: a.filename,
        content: a.content.toString("base64"),
      }));
    }
    
    const response = await client.emails.send(emailOptions);

    if (response.error) {
      const message = response.error.message || "Resend rejected the email";
      console.error("Failed to send email:", response.error);
      throw new Error(message);
    }

    return { success: true, data: response.data };
  } catch (error) {
    console.error('Failed to send email:', error);
    throw error;
  }
}

export async function sendTenantCredentialsEmail(
  recipientEmail: string,
  recipientName: string,
  password: string
) {
  try {
    // Validate inputs
    if (!recipientEmail || !recipientEmail.trim()) {
      throw new Error('Recipient email is required');
    }
    if (!password || !password.trim()) {
      throw new Error('Password is required');
    }
    
    const { client, fromEmail } = await getUncachableResendClient();
    
    const subject = 'Your Tenant Portal Credentials - Inspect360';
    const baseUrl = process.env.BASE_URL || 'https://portal.inspect360.ai';
    
    // Sanitize inputs for HTML
    const safeEmail = recipientEmail.trim();
    const safeName = recipientName || safeEmail;
    const safePassword = password.trim();
    
    console.log(`[sendTenantCredentialsEmail] Preparing email for ${safeEmail} with password length: ${safePassword.length}`);
    
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <!-- Header with Inspect360 branding -->
    <div style="text-align: center; margin-bottom: 32px;">
      <div style="width: 64px; height: 64px; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); border-radius: 50%; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center;">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
          <path d="M12 17v-6"></path>
          <path d="M12 11h.01"></path>
          <circle cx="12" cy="12" r="10"></circle>
        </svg>
      </div>
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">Welcome to Your Tenant Portal</h1>
    </div>

    <!-- Main content -->
    <div style="margin-bottom: 24px;">
      <p style="margin: 0 0 16px 0; font-size: 16px;">Hi ${safeName},</p>
      <p style="margin: 0 0 24px 0; font-size: 16px;">
        Your tenant portal credentials have been set up. You can now access the portal to:
      </p>

      <ul style="margin: 0 0 24px 0; padding-left: 24px; font-size: 15px; color: #555;">
        <li style="margin-bottom: 8px;">View your property and lease details</li>
        <li style="margin-bottom: 8px;">Submit maintenance requests</li>
        <li style="margin-bottom: 8px;">Chat with our AI assistant for quick fixes</li>
      </ul>

      <!-- Credentials Card -->
      <div style="background-color: #f8f9fa; border: 2px dashed #00D5CC; padding: 24px; border-radius: 8px; margin-bottom: 24px;">
        <p style="margin: 0 0 12px 0; font-size: 14px; color: #666; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">Your Login Credentials</p>
        <div style="margin-bottom: 16px;">
          <p style="margin: 0 0 4px 0; font-size: 13px; color: #888;">Portal URL:</p>
          <p style="margin: 0; font-size: 15px; color: #333; word-break: break-all;">
            <a href="${baseUrl}" style="color: #00D5CC; text-decoration: none;">${baseUrl}</a>
          </p>
        </div>
        <div style="margin-bottom: 16px;">
          <p style="margin: 0 0 4px 0; font-size: 13px; color: #888;">Email:</p>
          <p style="margin: 0; font-size: 15px; color: #333; font-weight: 600;">${safeEmail}</p>
        </div>
        <div>
          <p style="margin: 0 0 4px 0; font-size: 13px; color: #888;">Password:</p>
          <div style="background-color: #ffffff; border: 1px solid #e0e0e0; padding: 12px; border-radius: 4px; margin-top: 4px;">
            <p style="margin: 0; font-size: 18px; font-weight: 700; color: #00D5CC; font-family: 'Courier New', monospace; letter-spacing: 2px;">
              ${safePassword}
            </p>
          </div>
        </div>
      </div>

      <div style="background-color: #fff3cd; border-left: 4px solid #ffc107; padding: 16px; border-radius: 4px; margin-top: 24px;">
        <p style="margin: 0; font-size: 14px; color: #856404;">
          <strong>Security Tip:</strong><br>
          Please change your password after your first login for security purposes.
        </p>
      </div>
    </div>

    <!-- CTA Button -->
    <div style="text-align: center; margin: 32px 0;">
      <a href="${baseUrl}" 
         style="display: inline-block; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); color: white; text-decoration: none; padding: 14px 32px; border-radius: 6px; font-weight: 600; font-size: 16px;">
        Access Tenant Portal
      </a>
    </div>

    <!-- Footer -->
    <div style="border-top: 1px solid #e5e5e5; padding-top: 20px; margin-top: 32px;">
      <p style="margin: 0; font-size: 13px; color: #888; text-align: center;">
        This email was sent from <strong style="color: #00D5CC;">Inspect360</strong> — Your AI-Powered Building Inspection Platform
      </p>
      <p style="margin: 8px 0 0 0; font-size: 12px; color: #aaa; text-align: center;">
        © ${new Date().getFullYear()} Inspect360. All rights reserved.
      </p>
    </div>
  </div>
</body>
</html>
    `;

    const response = await client.emails.send({
      from: fromEmail,
      to: recipientEmail,
      subject,
      html,
    });

    console.log('Tenant credentials email response:', response);
    
    // Check for Resend API error in response
    if (response.error) {
      console.error('Resend API error:', response.error);
      throw new Error(response.error.message || 'Failed to send email via Resend');
    }
    
    if (!response.data?.id) {
      throw new Error('Email send failed - no confirmation ID received');
    }
    
    console.log('Tenant credentials email sent successfully, ID:', response.data.id);
    return response;
  } catch (error) {
    console.error('Failed to send tenant credentials email:', error);
    throw error;
  }
}

interface ComparisonReportFinanceDetails {
  reportId: string;
  propertyName: string;
  propertyAddress: string;
  blockName: string;
  tenantName: string;
  checkInDate: string;
  checkOutDate: string;
  totalEstimatedCost: number;
  totalDepreciation: number;
  totalFinalCost: number;
  liability: ReturnType<typeof liabilityTotals>;
  itemsCount: number;
  status: string;
  signedByOperator: boolean;
  signedByTenant: boolean;
  operatorSignature?: string;
  tenantSignature?: string;
  operatorSignedAt?: string;
  tenantSignedAt?: string;
  generatedAt: string;
  senderName: string;
  companyName: string;
  pdfAttachment?: { filename: string; content: Buffer };
}

export async function sendComparisonReportToFinance(
  recipientEmail: string,
  details: ComparisonReportFinanceDetails
) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    
    const subject = `[Finance] Comparison Report - ${details.propertyName} - Tenant to pay: £${details.liability.tenant.amount.toFixed(2)}`;
    
    const cell = "padding: 12px; border-bottom: 1px solid #e5e5e5;";
    const liabilityRows = (
      [
        ["tenant", LIABILITY_LABELS.tenant, "#ef4444"],
        ["landlord", LIABILITY_LABELS.landlord, "#3b82f6"],
        ["shared", LIABILITY_LABELS.shared, "#f59e0b"],
        ["waived", LIABILITY_LABELS.waived, "#6b7280"],
        ["undecided", NOT_DECIDED, "#374151"],
      ] as const
    )
      .filter(([key]) => details.liability[key].count > 0)
      .map(
        ([key, label, colour]) => `
        <tr>
          <td style="${cell} color: ${colour}; font-weight: 600;">${label}</td>
          <td style="${cell} text-align: center;">${details.liability[key].count}</td>
          <td style="${cell} text-align: right; font-weight: 600; color: ${colour};">£${details.liability[key].amount.toFixed(2)}</td>
        </tr>`,
      );
    const undecided = details.liability.undecided.count;

    const signatureStatus = details.signedByOperator && details.signedByTenant 
      ? `<span style="color: #10b981; font-weight: 600;">Fully Signed</span>` 
      : details.signedByOperator 
        ? `<span style="color: #f59e0b;">Awaiting Tenant Signature</span>` 
        : `<span style="color: #ef4444;">Awaiting Signatures</span>`;

    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 700px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <!-- Header -->
    <div style="text-align: center; margin-bottom: 32px; padding-bottom: 24px; border-bottom: 3px solid #00D5CC;">
      <div style="width: 64px; height: 64px; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); border-radius: 50%; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center;">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M12 6v6l4 2"></path>
        </svg>
      </div>
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">Comparison Report - Finance Summary</h1>
      <p style="margin: 8px 0 0 0; font-size: 14px; color: #666;">Liability Assessment for Deposit Processing</p>
    </div>

    <!-- Summary Card -->
    <div style="background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); color: white; padding: 24px; border-radius: 8px; margin-bottom: 24px; text-align: center;">
      <p style="margin: 0 0 8px 0; font-size: 14px; opacity: 0.9; text-transform: uppercase; letter-spacing: 1px;">Tenant to pay</p>
      <p style="margin: 0; font-size: 42px; font-weight: 700;">£${details.liability.tenant.amount.toFixed(2)}</p>
      <p style="margin: 12px 0 0 0; font-size: 13px; opacity: 0.85;">${undecided ? `Not final: ${undecided} item${undecided === 1 ? " has" : "s have"} no decision yet.` : "Items marked as the tenant's, after depreciation."}</p>
    </div>

    <!-- Property Details -->
    <div style="background-color: #f9fafb; padding: 20px; border-radius: 8px; margin-bottom: 24px;">
      <h2 style="margin: 0 0 16px 0; font-size: 16px; font-weight: 700; color: #00D5CC; text-transform: uppercase; letter-spacing: 0.5px;">Property Details</h2>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px;">
        <div>
          <p style="margin: 0 0 4px 0; font-size: 12px; color: #888; text-transform: uppercase;">Property</p>
          <p style="margin: 0; font-size: 15px; font-weight: 600; color: #333;">${details.propertyName}</p>
        </div>
        <div>
          <p style="margin: 0 0 4px 0; font-size: 12px; color: #888; text-transform: uppercase;">Block</p>
          <p style="margin: 0; font-size: 15px; font-weight: 600; color: #333;">${details.blockName || 'N/A'}</p>
        </div>
        <div style="grid-column: 1 / -1;">
          <p style="margin: 0 0 4px 0; font-size: 12px; color: #888; text-transform: uppercase;">Address</p>
          <p style="margin: 0; font-size: 15px; color: #333;">${details.propertyAddress || 'N/A'}</p>
        </div>
        <div>
          <p style="margin: 0 0 4px 0; font-size: 12px; color: #888; text-transform: uppercase;">Tenant</p>
          <p style="margin: 0; font-size: 15px; font-weight: 600; color: #333;">${details.tenantName || 'N/A'}</p>
        </div>
        <div>
          <p style="margin: 0 0 4px 0; font-size: 12px; color: #888; text-transform: uppercase;">Report Status</p>
          <p style="margin: 0; font-size: 15px;">${signatureStatus}</p>
        </div>
        <div>
          <p style="margin: 0 0 4px 0; font-size: 12px; color: #888; text-transform: uppercase;">Check-In Date</p>
          <p style="margin: 0; font-size: 15px; color: #333;">${details.checkInDate}</p>
        </div>
        <div>
          <p style="margin: 0 0 4px 0; font-size: 12px; color: #888; text-transform: uppercase;">Check-Out Date</p>
          <p style="margin: 0; font-size: 15px; color: #333;">${details.checkOutDate}</p>
        </div>
      </div>
    </div>

    <!-- Liability Breakdown -->
    <div style="margin-bottom: 24px;">
      <h2 style="margin: 0 0 16px 0; font-size: 16px; font-weight: 700; color: #00D5CC; text-transform: uppercase; letter-spacing: 0.5px;">Liability Breakdown</h2>
      <table style="width: 100%; border-collapse: collapse; background-color: #fff; border-radius: 8px; overflow: hidden; border: 1px solid #e5e5e5;">
        <thead>
          <tr style="background-color: #f9fafb;">
            <th style="padding: 12px; text-align: left; font-size: 12px; text-transform: uppercase; color: #666; font-weight: 600;">Category</th>
            <th style="padding: 12px; text-align: center; font-size: 12px; text-transform: uppercase; color: #666; font-weight: 600;">Items</th>
            <th style="padding: 12px; text-align: right; font-size: 12px; text-transform: uppercase; color: #666; font-weight: 600;">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${liabilityRows.join('')}
          <tr style="background-color: #f9fafb;">
            <td style="padding: 14px; font-weight: 700; color: #1a1a1a;">TOTAL</td>
            <td style="padding: 14px; text-align: center; font-weight: 700; color: #1a1a1a;">${details.itemsCount}</td>
            <td style="padding: 14px; text-align: right; font-weight: 700; font-size: 18px; color: #00D5CC;">£${details.totalFinalCost.toFixed(2)}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Cost Summary -->
    <div style="background-color: #f0fdfa; border: 1px solid #00D5CC; padding: 20px; border-radius: 8px; margin-bottom: 24px;">
      <h2 style="margin: 0 0 16px 0; font-size: 16px; font-weight: 700; color: #00D5CC;">Cost Summary</h2>
      <div style="display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px dashed #ccc;">
        <span style="color: #666;">Estimated Cost (before depreciation)</span>
        <span style="font-weight: 600;">£${details.totalEstimatedCost.toFixed(2)}</span>
      </div>
      <div style="display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px dashed #ccc;">
        <span style="color: #666;">Total Depreciation Applied</span>
        <span style="font-weight: 600; color: #10b981;">-£${details.totalDepreciation.toFixed(2)}</span>
      </div>
      <div style="display: flex; justify-content: space-between; padding: 12px 0; margin-top: 8px;">
        <span style="font-weight: 700; font-size: 16px;">Total cost after depreciation, whoever pays</span>
        <span style="font-weight: 700; font-size: 20px; color: #00D5CC;">£${details.totalFinalCost.toFixed(2)}</span>
      </div>
    </div>

    <!-- Signature Status -->
    ${(details.signedByOperator || details.signedByTenant) ? `
    <div style="background-color: #f9fafb; padding: 20px; border-radius: 8px; margin-bottom: 24px;">
      <h2 style="margin: 0 0 16px 0; font-size: 16px; font-weight: 700; color: #00D5CC; text-transform: uppercase; letter-spacing: 0.5px;">Signatures</h2>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px;">
        <div style="padding: 16px; background: white; border-radius: 8px; border: 1px solid #e5e5e5;">
          <p style="margin: 0 0 4px 0; font-size: 12px; color: #888; text-transform: uppercase;">Operator</p>
          ${details.signedByOperator ? `
            <p style="margin: 0; font-size: 15px; font-weight: 600; color: #10b981;">${details.operatorSignature}</p>
            <p style="margin: 4px 0 0 0; font-size: 12px; color: #888;">${details.operatorSignedAt}</p>
          ` : `<p style="margin: 0; font-size: 14px; color: #f59e0b;">Pending</p>`}
        </div>
        <div style="padding: 16px; background: white; border-radius: 8px; border: 1px solid #e5e5e5;">
          <p style="margin: 0 0 4px 0; font-size: 12px; color: #888; text-transform: uppercase;">Tenant</p>
          ${details.signedByTenant ? `
            <p style="margin: 0; font-size: 15px; font-weight: 600; color: #10b981;">${details.tenantSignature}</p>
            <p style="margin: 4px 0 0 0; font-size: 12px; color: #888;">${details.tenantSignedAt}</p>
          ` : `<p style="margin: 0; font-size: 14px; color: #f59e0b;">Pending</p>`}
        </div>
      </div>
    </div>
    ` : ''}

    <!-- Action Note -->
    <div style="background-color: #fef3c7; border-left: 4px solid #f59e0b; padding: 16px; border-radius: 4px; margin-bottom: 24px;">
      <p style="margin: 0; font-size: 14px; color: #92400e;">
        <strong>Action Required:</strong><br>
        ${details.signedByOperator && details.signedByTenant 
          ? 'This report has been signed by both parties. Please process the deposit deductions accordingly.' 
          : 'This report is awaiting signatures. Final processing should occur after all parties have signed.'}
      </p>
    </div>

    <!-- Footer -->
    <div style="border-top: 1px solid #e5e5e5; padding-top: 20px; margin-top: 24px;">
      <p style="margin: 0 0 8px 0; font-size: 13px; color: #666;">
        Sent by <strong>${details.senderName}</strong> from <strong style="color: #00D5CC;">${details.companyName}</strong>
      </p>
      <p style="margin: 0 0 8px 0; font-size: 12px; color: #888;">
        Generated: ${details.generatedAt}
      </p>
      <p style="margin: 16px 0 0 0; font-size: 11px; color: #aaa; text-align: center;">
        This email was sent from Inspect360 - Your AI-Powered Building Inspection Platform
      </p>
    </div>
  </div>
</body>
</html>
    `;

    const emailOptions: any = {
      from: fromEmail,
      to: recipientEmail,
      subject,
      html,
    };

    // Attach PDF if provided
    if (details.pdfAttachment) {
      emailOptions.attachments = [{
        filename: details.pdfAttachment.filename,
        content: details.pdfAttachment.content.toString('base64'),
      }];
    }

    const response = await client.emails.send(emailOptions);

    console.log('Comparison report finance email sent:', response);
    return response;
  } catch (error) {
    console.error('Failed to send comparison report finance email:', error);
    throw error;
  }
}

// ==================== QUOTATION EMAIL TEMPLATES ====================

export async function sendQuotationRequestNotification(
  adminEmail: string,
  adminName: string,
  details: {
    requestId: string;
    organizationName: string;
    requestedInspections: number;
    currency: string;
    preferredBillingPeriod: string;
  }
) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    
    const subject = `New Quotation Request: ${details.organizationName} - ${details.requestedInspections} inspections`;
    const baseUrl = process.env.BASE_URL || 'https://portal.inspect360.ai';
    
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 32px;">
      <div style="width: 64px; height: 64px; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); border-radius: 50%; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center;">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
          <path d="M9 11l3 3L22 4"></path>
          <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"></path>
        </svg>
      </div>
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">New Quotation Request</h1>
    </div>

    <div style="margin-bottom: 24px;">
      <p style="margin: 0 0 16px 0; font-size: 16px;">Hi ${adminName},</p>
      <p style="margin: 0 0 24px 0; font-size: 16px;">
        A new quotation request has been submitted and requires your attention.
      </p>

      <div style="background-color: #f8f9fa; border-left: 4px solid #00D5CC; padding: 20px; border-radius: 4px; margin-bottom: 24px;">
        <h2 style="margin: 0 0 16px 0; font-size: 18px; font-weight: 600; color: #1a1a1a;">Request Details</h2>
        
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Organization:</span>
          <span style="color: #333; margin-left: 8px;">${details.organizationName}</span>
        </div>
        
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Requested Inspections:</span>
          <span style="color: #333; margin-left: 8px;">${details.requestedInspections} per month</span>
        </div>
        
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Preferred Billing:</span>
          <span style="color: #333; margin-left: 8px;">${details.preferredBillingPeriod}</span>
        </div>
        
        <div>
          <span style="font-weight: 600; color: #555;">Currency:</span>
          <span style="color: #333; margin-left: 8px;">${details.currency}</span>
        </div>
      </div>

      <div style="text-align: center; margin: 32px 0;">
        <a href="${baseUrl}/admin/eco-admin?tab=quotations" 
           style="display: inline-block; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); color: white; text-decoration: none; padding: 14px 32px; border-radius: 6px; font-weight: 600; font-size: 16px;">
          View in Admin Panel
        </a>
      </div>
    </div>

  </div>
</body>
</html>
    `;

    const response = await client.emails.send({
      from: fromEmail,
      to: adminEmail,
      subject,
      html,
    });

    console.log('Quotation request notification sent:', response);
    return response;
  } catch (error) {
    console.error('Failed to send quotation request notification:', error);
    throw error;
  }
}

export async function sendQuotationReadyEmail(
  recipientEmail: string,
  recipientName: string,
  details: {
    requestId: string;
    organizationName: string;
    quotedPrice: number;
    quotedInspections: number;
    billingPeriod: string;
    currency: string;
  }
) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    
    const subject = `Your Custom Quote is Ready - Inspect360`;
    const baseUrl = process.env.BASE_URL || 'https://portal.inspect360.ai';
    const priceInMajor = details.quotedPrice / 100;
    const currencySymbols: Record<string, string> = { GBP: "£", USD: "$", AED: "د.إ", EUR: "€" };
    const symbol = currencySymbols[details.currency] || details.currency;
    
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 32px;">
      <div style="width: 64px; height: 64px; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); border-radius: 50%; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center;">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
          <path d="M9 11l3 3L22 4"></path>
          <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"></path>
        </svg>
      </div>
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">Your Custom Quote is Ready!</h1>
    </div>

    <div style="margin-bottom: 24px;">
      <p style="margin: 0 0 16px 0; font-size: 16px;">Hi ${recipientName},</p>
      <p style="margin: 0 0 24px 0; font-size: 16px;">
        We've prepared a custom quotation for your Enterprise+ subscription. Your quote is now available in your billing page.
      </p>

      <div style="background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); color: white; padding: 24px; border-radius: 8px; margin-bottom: 24px; text-align: center;">
        <p style="margin: 0 0 8px 0; font-size: 14px; opacity: 0.9; text-transform: uppercase; letter-spacing: 1px;">Monthly Price</p>
        <p style="margin: 0; font-size: 42px; font-weight: 700;">${symbol}${priceInMajor.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
        <p style="margin: 12px 0 0 0; font-size: 13px; opacity: 0.85;">${details.quotedInspections} inspections per month</p>
        <p style="margin: 8px 0 0 0; font-size: 13px; opacity: 0.85;">Billing: ${details.billingPeriod}</p>
      </div>

      <div style="text-align: center; margin: 32px 0;">
        <a href="${baseUrl}/billing" 
           style="display: inline-block; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); color: white; text-decoration: none; padding: 14px 32px; border-radius: 6px; font-weight: 600; font-size: 16px;">
          View Quote & Subscribe
        </a>
      </div>

      <p style="margin: 24px 0 0 0; font-size: 14px; color: #666;">
        You can review the full details and subscribe directly from your billing page. If you have any questions, please don't hesitate to contact us.
      </p>
    </div>

    <div style="border-top: 1px solid #e5e5e5; padding-top: 20px; margin-top: 32px;">
      <p style="margin: 0; font-size: 13px; color: #888; text-align: center;">
        This email was sent from <strong style="color: #00D5CC;">Inspect360</strong> — Your AI-Powered Building Inspection Platform
      </p>
    </div>
  </div>
</body>
</html>
    `;

    const response = await client.emails.send({
      from: fromEmail,
      to: recipientEmail,
      subject,
      html,
    });

    console.log('Quotation ready email sent:', response);
    return response;
  } catch (error) {
    console.error('Failed to send quotation ready email:', error);
    throw error;
  }
}

export async function sendQuotationRejectedEmail(
  recipientEmail: string,
  recipientName: string,
  details: {
    requestId: string;
    organizationName: string;
    reason: string;
  }
) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    
    const subject = `Quotation Request Update - Inspect360`;
    const baseUrl = process.env.BASE_URL || 'https://portal.inspect360.ai';
    
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 32px;">
      <div style="width: 64px; height: 64px; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); border-radius: 50%; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center;">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M12 6v6l4 2"></path>
        </svg>
      </div>
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">Quotation Request Update</h1>
    </div>

    <div style="margin-bottom: 24px;">
      <p style="margin: 0 0 16px 0; font-size: 16px;">Hi ${recipientName},</p>
      <p style="margin: 0 0 24px 0; font-size: 16px;">
        We've reviewed your quotation request, and unfortunately we're unable to proceed at this time.
      </p>

      <div style="background-color: #fff3cd; border-left: 4px solid #ffc107; padding: 16px; border-radius: 4px; margin-bottom: 24px;">
        <p style="margin: 0; font-size: 14px; color: #856404;">
          <strong>Reason:</strong><br>
          ${details.reason}
        </p>
      </div>

      <p style="margin: 24px 0 0 0; font-size: 14px; color: #666;">
        If you have any questions or would like to discuss alternative options, please don't hesitate to contact our support team.
      </p>
    </div>

    <div style="border-top: 1px solid #e5e5e5; padding-top: 20px; margin-top: 32px;">
      <p style="margin: 0; font-size: 13px; color: #888; text-align: center;">
        This email was sent from <strong style="color: #00D5CC;">Inspect360</strong> — Your AI-Powered Building Inspection Platform
      </p>
    </div>
  </div>
</body>
</html>
    `;

    const response = await client.emails.send({
      from: fromEmail,
      to: recipientEmail,
      subject,
      html,
    });

    console.log('Quotation rejected email sent:', response);
    return response;
  } catch (error) {
    console.error('Failed to send quotation rejected email:', error);
    throw error;
  }
}

export async function sendQuotationAcceptedEmail(
  adminEmail: string,
  adminName: string,
  details: {
    requestId: string;
    organizationName: string;
    quotedPrice: number;
    currency: string;
  }
) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    
    const subject = `Quotation Accepted: ${details.organizationName}`;
    const baseUrl = process.env.BASE_URL || 'https://portal.inspect360.ai';
    const priceInMajor = details.quotedPrice / 100;
    const currencySymbols: Record<string, string> = { GBP: "£", USD: "$", AED: "د.إ", EUR: "€" };
    const symbol = currencySymbols[details.currency] || details.currency;
    
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 32px;">
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">Quotation Accepted</h1>
    </div>

    <div style="margin-bottom: 24px;">
      <p style="margin: 0 0 16px 0; font-size: 16px;">Hi ${adminName},</p>
      <p style="margin: 0 0 24px 0; font-size: 16px;">
        Great news! A customer has accepted their quotation and completed checkout.
      </p>

      <div style="background-color: #f8f9fa; border-left: 4px solid #10b981; padding: 20px; border-radius: 4px; margin-bottom: 24px;">
        <div style="margin-bottom: 12px;">
          <span style="font-weight: 600; color: #555;">Organization:</span>
          <span style="color: #333; margin-left: 8px;">${details.organizationName}</span>
        </div>
        
        <div>
          <span style="font-weight: 600; color: #555;">Accepted Price:</span>
          <span style="color: #333; margin-left: 8px;">${symbol}${priceInMajor.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
        </div>
      </div>

      <div style="text-align: center; margin: 32px 0;">
        <a href="${baseUrl}/admin/eco-admin?tab=quotations" 
           style="display: inline-block; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); color: white; text-decoration: none; padding: 14px 32px; border-radius: 6px; font-weight: 600; font-size: 16px;">
          View in Admin Panel
        </a>
      </div>
    </div>
  </div>
</body>
</html>
    `;

    const response = await client.emails.send({
      from: fromEmail,
      to: adminEmail,
      subject,
      html,
    });

    console.log('Quotation accepted email sent:', response);
    return response;
  } catch (error) {
    console.error('Failed to send quotation accepted email:', error);
    throw error;
  }
}

export async function sendQuotationCancelledEmail(
  adminEmail: string,
  adminName: string,
  details: {
    requestId: string;
    organizationName: string;
  }
) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    
    const subject = `Quotation Request Cancelled: ${details.organizationName}`;
    
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 32px;">
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">Quotation Request Cancelled</h1>
    </div>

    <div style="margin-bottom: 24px;">
      <p style="margin: 0 0 16px 0; font-size: 16px;">Hi ${adminName},</p>
      <p style="margin: 0 0 24px 0; font-size: 16px;">
        A customer has cancelled their quotation request.
      </p>

      <div style="background-color: #f8f9fa; border-left: 4px solid #6b7280; padding: 20px; border-radius: 4px; margin-bottom: 24px;">
        <div>
          <span style="font-weight: 600; color: #555;">Organization:</span>
          <span style="color: #333; margin-left: 8px;">${details.organizationName}</span>
        </div>
      </div>
    </div>
  </div>
</body>
</html>
    `;

    const response = await client.emails.send({
      from: fromEmail,
      to: adminEmail,
      subject,
      html,
    });

    console.log('Quotation cancelled email sent:', response);
    return response;
  } catch (error) {
    console.error('Failed to send quotation cancelled email:', error);
    throw error;
  }
}

export async function sendQuotationUpdatedEmail(
  recipientEmail: string,
  recipientName: string,
  details: {
    requestId: string;
    organizationName: string;
    quotedPrice: number;
    quotedInspections: number;
    billingPeriod: string;
    currency: string;
  }
) {
  try {
    const { client, fromEmail } = await getUncachableResendClient();
    
    const subject = `Your Quote Has Been Updated - Inspect360`;
    const baseUrl = process.env.BASE_URL || 'https://portal.inspect360.ai';
    const priceInMajor = details.quotedPrice / 100;
    const currencySymbols: Record<string, string> = { GBP: "£", USD: "$", AED: "د.إ", EUR: "€" };
    const symbol = currencySymbols[details.currency] || details.currency;
    
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
  <div style="background-color: #ffffff; border-radius: 8px; padding: 32px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 32px;">
      <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">Quote Updated</h1>
    </div>

    <div style="margin-bottom: 24px;">
      <p style="margin: 0 0 16px 0; font-size: 16px;">Hi ${recipientName},</p>
      <p style="margin: 0 0 24px 0; font-size: 16px;">
        Your custom quotation has been updated. Please review the new details below.
      </p>

      <div style="background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); color: white; padding: 24px; border-radius: 8px; margin-bottom: 24px; text-align: center;">
        <p style="margin: 0 0 8px 0; font-size: 14px; opacity: 0.9; text-transform: uppercase; letter-spacing: 1px;">Updated Monthly Price</p>
        <p style="margin: 0; font-size: 42px; font-weight: 700;">${symbol}${priceInMajor.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
        <p style="margin: 12px 0 0 0; font-size: 13px; opacity: 0.85;">${details.quotedInspections} inspections per month</p>
      </div>

      <div style="text-align: center; margin: 32px 0;">
        <a href="${baseUrl}/billing" 
           style="display: inline-block; background: linear-gradient(135deg, #00D5CC 0%, #3B7A8C 100%); color: white; text-decoration: none; padding: 14px 32px; border-radius: 6px; font-weight: 600; font-size: 16px;">
          View Updated Quote
        </a>
      </div>
    </div>
  </div>
</body>
</html>
    `;

    const response = await client.emails.send({
      from: fromEmail,
      to: recipientEmail,
      subject,
      html,
    });

    console.log('Quotation updated email sent:', response);
    return response;
  } catch (error) {
    console.error('Failed to send quotation updated email:', error);
    throw error;
  }
}
