# WhatsApp Embedded Signup (connection only)

Inspect360 lets each organization connect its own WhatsApp Business number via Meta Embedded Signup. This phase stores credentials only — no messaging, templates, or inbound webhooks yet.

## Environment

| Variable | Required | Notes |
|----------|----------|--------|
| `META_APP_ID` | Yes (to enable Connect) | Meta Developer App ID |
| `META_APP_SECRET` | Yes | Server-only; used to exchange Embedded Signup `code` |
| `META_WHATSAPP_CONFIG_ID` | Yes | Embedded Signup configuration ID from Meta |
| `META_GRAPH_API_VERSION` | No | Default `v21.0` |
| `INTEGRATION_ENCRYPTION_KEY` or `SESSION_SECRET` | Yes | AES-256-GCM for stored access tokens |

## Database

Run as Contabo `creativecloud`, then grant app user:

```bash
# see server/migrations/addWhatsAppIntegration.sql
docker exec -it postgres psql -U creativecloud -d inspect360_dev
# or production: -d inspect360
```

## Meta setup checklist

1. Meta Business App with **WhatsApp** and **Facebook Login for Business**.
2. Create an **Embedded Signup** configuration; copy its config id into `META_WHATSAPP_CONFIG_ID`.
3. Allow your Inspect360 web origin in the Meta app domain / login settings.
4. Owners use **Settings → Integrations → Connect with WhatsApp**.

## API

- `GET /api/whatsapp/connection` — status + public SDK fields (`appId`, `configId`); never returns the access token
- `POST /api/whatsapp/connect` — `{ code, wabaId, phoneNumberId }` (owner)
- `POST /api/whatsapp/disconnect` — (owner)
- `POST /api/whatsapp/refresh-status` — re-fetch display phone / verified name
