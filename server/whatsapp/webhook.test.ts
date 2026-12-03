/**
 * WhatsApp Cloud API webhook unit tests (no Meta/DB).
 * Run: npx tsx server/whatsapp/webhook.test.ts
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  verifyMetaSignature256,
  verifySubscribeChallenge,
} from "./webhookSignature";
import { parseWhatsAppWebhookPayload } from "./webhookParse";

const SECRET = "test_app_secret";

function sign(body: string, secret = SECRET): string {
  const hex = createHmac("sha256", secret).update(body).digest("hex");
  return `sha256=${hex}`;
}

// --- GET verify challenge ---
{
  const ok = verifySubscribeChallenge({
    mode: "subscribe",
    verifyToken: "my-token",
    challenge: "12345",
    expectedToken: "my-token",
  });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.challenge, "12345");
}

{
  const bad = verifySubscribeChallenge({
    mode: "subscribe",
    verifyToken: "wrong",
    challenge: "12345",
    expectedToken: "my-token",
  });
  assert.equal(bad.ok, false);
}

{
  const badMode = verifySubscribeChallenge({
    mode: "unsubscribe",
    verifyToken: "my-token",
    challenge: "12345",
    expectedToken: "my-token",
  });
  assert.equal(badMode.ok, false);
}

// --- Signature ---
{
  const body = '{"object":"whatsapp_business_account"}';
  assert.equal(verifyMetaSignature256(body, sign(body), SECRET), true);
  assert.equal(
    verifyMetaSignature256(Buffer.from(body), sign(body), SECRET),
    true,
  );
  assert.equal(
    verifyMetaSignature256(body, sign(body, "other"), SECRET),
    false,
  );
  assert.equal(verifyMetaSignature256(body, "sha256=deadbeef", SECRET), false);
  assert.equal(verifyMetaSignature256(body, undefined, SECRET), false);
  assert.equal(verifyMetaSignature256(body, sign(body), ""), false);
}

// --- Parse inbound text ---
{
  const payload = {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA",
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: "PN1" },
              messages: [
                {
                  id: "wamid.TEXT1",
                  from: "447700900123",
                  timestamp: "1700000000",
                  type: "text",
                  text: { body: "Hello inspectors" },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const events = parseWhatsAppWebhookPayload(payload);
  assert.equal(events.length, 1);
  const ev = events[0];
  assert.equal(ev.kind, "message");
  if (ev.kind === "message") {
    assert.equal(ev.wamid, "wamid.TEXT1");
    assert.equal(ev.phoneNumberId, "PN1");
    assert.equal(ev.fromWaId, "447700900123");
    assert.equal(ev.messageType, "text");
    assert.equal(ev.body, "Hello inspectors");
  }
}

// --- Parse statuses ---
{
  const payload = {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: "PN2" },
              statuses: [
                {
                  id: "wamid.OUT1",
                  status: "delivered",
                  timestamp: "1700000100",
                  recipient_id: "447700900999",
                },
                {
                  id: "wamid.OUT1",
                  status: "read",
                  timestamp: "1700000200",
                  recipient_id: "447700900999",
                },
                {
                  id: "wamid.OUT2",
                  status: "failed",
                  timestamp: "1700000300",
                  recipient_id: "447700900998",
                  errors: [{ code: 131026, title: "Message undeliverable" }],
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const events = parseWhatsAppWebhookPayload(payload);
  assert.equal(events.length, 3);
  assert.equal(events[0].kind, "status");
  if (events[0].kind === "status") {
    assert.equal(events[0].status, "delivered");
    assert.ok(events[0].statusAt instanceof Date);
  }
  if (events[1].kind === "status") assert.equal(events[1].status, "read");
  if (events[2].kind === "status") {
    assert.equal(events[2].status, "failed");
    assert.equal(events[2].errorCode, "131026");
    assert.equal(events[2].errorTitle, "Message undeliverable");
  }
}

// --- Non-text message: body null, type preserved ---
{
  const events = parseWhatsAppWebhookPayload({
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: "PN3" },
              messages: [
                {
                  id: "wamid.IMG1",
                  from: "4477",
                  type: "image",
                  image: { id: "media1" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  assert.equal(events.length, 1);
  if (events[0].kind === "message") {
    assert.equal(events[0].messageType, "image");
    assert.equal(events[0].body, null);
  }
}

// --- Duplicate wamid idempotency (in-memory store) ---
{
  class FakeMessageStore {
    private byWamid = new Set<string>();
    insert(wamid: string): "inserted" | "duplicate" {
      if (this.byWamid.has(wamid)) return "duplicate";
      this.byWamid.add(wamid);
      return "inserted";
    }
  }
  const store = new FakeMessageStore();
  assert.equal(store.insert("wamid.DUP"), "inserted");
  assert.equal(store.insert("wamid.DUP"), "duplicate");
  assert.equal(store.insert("wamid.OTHER"), "inserted");
}

{
  class FakeStatusStore {
    private keys = new Map<string, string>();
    upsert(wamid: string, status: string): "inserted" | "updated" {
      const key = `${wamid}|${status}`;
      if (this.keys.has(key)) {
        this.keys.set(key, status);
        return "updated";
      }
      this.keys.set(key, status);
      return "inserted";
    }
    size() {
      return this.keys.size;
    }
  }
  const store = new FakeStatusStore();
  assert.equal(store.upsert("wamid.S", "sent"), "inserted");
  assert.equal(store.upsert("wamid.S", "delivered"), "inserted");
  assert.equal(store.upsert("wamid.S", "delivered"), "updated");
  assert.equal(store.size(), 2);
}

// --- Malformed payload does not throw ---
{
  assert.deepEqual(parseWhatsAppWebhookPayload(null), []);
  assert.deepEqual(parseWhatsAppWebhookPayload(undefined), []);
  assert.deepEqual(parseWhatsAppWebhookPayload("not-json"), []);
  assert.deepEqual(parseWhatsAppWebhookPayload({ entry: "bad" }), []);
  assert.deepEqual(
    parseWhatsAppWebhookPayload({
      entry: [{ changes: [{ field: "messages", value: null }] }],
    }),
    [],
  );
  assert.deepEqual(
    parseWhatsAppWebhookPayload({
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: {},
                messages: [{ id: null, type: "text" }],
                statuses: [{ id: "x", status: "not-a-status" }],
              },
            },
          ],
        },
      ],
    }),
    [],
  );
}

console.log("whatsapp webhook tests: ok");
