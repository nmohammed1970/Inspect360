# WhatsApp Embedded Signup + Cloud API webhooks

Inspect360 lets each organization connect **one or more** WhatsApp Business numbers via Meta Embedded Signup, and receive inbound messages / delivery statuses via Meta webhooks.

## Environment

| Variable | Required | Notes |
|----------|----------|--------|
| `META_APP_ID` | Yes (to enable Connect) | Meta Developer App ID |
| `META_APP_SECRET` | Yes | Server-only; Embedded Signup `code` exchange **and** webhook `X-Hub-Signature-256` HMAC |
| `META_WHATSAPP_CONFIG_ID` | Yes | Embedded Signup configuration ID from Meta |
| `META_GRAPH_API_VERSION` | No | Default `v21.0` |
| `META_WEBHOOK_VERIFY_TOKEN` | Yes (for webhooks) | Arbitrary shared secret you set in Meta webhook config and in env |
| `INTEGRATION_ENCRYPTION_KEY` or `SESSION_SECRET` | Yes | AES-256-GCM for stored access tokens |

## Webhook URL

Configure in Meta App → WhatsApp → Configuration → Webhook:

- **Callback URL:** `https://<your-host>/api/webhooks/whatsapp`
- **Verify token:** same value as `META_WEBHOOK_VERIFY_TOKEN`
- Subscribe to the **messages** field on the WABA

`GET` returns the hub challenge as `text/plain` when the verify token matches. `POST` requires a valid `X-Hub-Signature-256` using `META_APP_SECRET` and raw JSON body.

Inbound text (and other message types) and statuses are stored in `whatsapp_messages` / `whatsapp_message_statuses` keyed by Meta `wamid` (idempotent). Unknown `phone_number_id` values are logged and still answered `200`.

## Database

Run as Contabo `creativecloud`, then grant app user:

```bash
# connection table: server/migrations/addWhatsAppIntegration.sql
# webhook tables:   server/migrations/addWhatsAppWebhooks.sql
docker exec -it postgres psql -U creativecloud -d inspect360_dev
# or production: -d inspect360
```

## Meta setup checklist

1. Meta Business App with **WhatsApp** and **Facebook Login for Business**.
2. Create an **Embedded Signup** configuration; copy its config id into `META_WHATSAPP_CONFIG_ID`.
3. Allow your Inspect360 web origin in the Meta app domain / login settings.
4. Set webhook callback URL + verify token (`META_WEBHOOK_VERIFY_TOKEN`); ensure `META_APP_SECRET` matches the app.
5. Owners use **Settings → Integrations → Connect with WhatsApp**.

## API

- `GET /api/whatsapp/connections` — list of numbers for the org + public SDK fields (`appId`, `configId`); never returns access tokens
- `POST /api/whatsapp/connect` — `{ code, wabaId, phoneNumberId }` (owner); upserts by phone number id within the org
- `POST /api/whatsapp/connections/:id/disconnect` — (owner)
- `POST /api/whatsapp/connections/:id/refresh-status` — re-fetch display phone / verified name
- `GET|POST /api/webhooks/whatsapp` — Meta verify + signed inbound events (no auth cookie)
