import {
  getWhatsAppGraphApiVersion,
  getWhatsAppPlatformConfig,
} from "./config";

export class WhatsAppGraphError extends Error {
  status: number;
  details: unknown;

  constructor(message: string, status = 500, details?: unknown) {
    super(message);
    this.name = "WhatsAppGraphError";
    this.status = status;
    this.details = details;
  }
}

function graphBase(): string {
  return `https://graph.facebook.com/${getWhatsAppGraphApiVersion()}`;
}

async function parseGraphJson(res: Response): Promise<any> {
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const msg =
      json?.error?.message ||
      json?.message ||
      `Meta Graph API error (${res.status})`;
    throw new WhatsAppGraphError(msg, res.status, json);
  }
  return json;
}

/** Exchange Embedded Signup authorization code for a business access token. */
export async function exchangeEmbeddedSignupCode(code: string): Promise<{
  accessToken: string;
}> {
  const { appId, appSecret } = getWhatsAppPlatformConfig();
  if (!appId || !appSecret) {
    throw new WhatsAppGraphError("WhatsApp platform is not configured", 503);
  }

  const url = new URL(`${graphBase()}/oauth/access_token`);
  url.searchParams.set("client_id", appId);
  url.searchParams.set("client_secret", appSecret);
  url.searchParams.set("code", code);

  const res = await fetch(url.toString(), { method: "GET" });
  const json = await parseGraphJson(res);
  const accessToken = json.access_token as string | undefined;
  if (!accessToken) {
    throw new WhatsAppGraphError(
      "Meta did not return an access token",
      502,
      json,
    );
  }
  return { accessToken };
}

export async function fetchPhoneNumberDetails(input: {
  phoneNumberId: string;
  accessToken: string;
}): Promise<{ displayPhoneNumber: string | null; verifiedName: string | null }> {
  const url = new URL(`${graphBase()}/${input.phoneNumberId}`);
  url.searchParams.set("fields", "display_phone_number,verified_name");

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: { Authorization: `Bearer ${input.accessToken}` },
  });
  const json = await parseGraphJson(res);
  return {
    displayPhoneNumber:
      typeof json.display_phone_number === "string"
        ? json.display_phone_number
        : null,
    verifiedName:
      typeof json.verified_name === "string" ? json.verified_name : null,
  };
}

/** Complete Meta connect handshake — subscribe Inspect360 app to the customer WABA. */
export async function subscribeAppToWaba(input: {
  wabaId: string;
  accessToken: string;
}): Promise<void> {
  const res = await fetch(`${graphBase()}/${input.wabaId}/subscribed_apps`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      "Content-Type": "application/json",
    },
  });
  await parseGraphJson(res);
}
