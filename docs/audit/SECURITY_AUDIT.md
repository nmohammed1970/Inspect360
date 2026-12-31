# Inspect360 — Security Audit

**Mode:** static review only — no penetration test, no production probing.  
**Do not weaken authz while optimizing performance.**

---

## Positive controls observed

| Control | Location | Notes |
|---------|----------|-------|
| Session cookies | `server/auth.ts` ~150–166 | `httpOnly`, `secure` in production, `sameSite: 'lax'`, Postgres session store |
| Trust proxy | `server/index.ts` | Enabled in production for Caddy HTTPS |
| Webhook raw body | `server/index.ts` `isRawBodyWebhookPath` | Stripe/Reapit signature verify preserved |
| Log redaction | `server/index.ts` `SENSITIVE_LOG_KEYS` | Redacts secrets in logs |
| Object ACL helpers | `server/objectAcl.ts` + `objectStorage.ts` | Permission checks exist — must stay on all object routes |
| Messaging rate limit | `server/messaging/rateLimit.ts` | Domain-specific |
| SSRF guard module | `server/ssrfGuard.ts` | Present for outbound fetches |
| Org checks on dashboard | `/api/dashboard/stats` requires `organizationId` | Pattern exists |

---

## Findings

### SEC-001 — Global API rate limiting sparse

| | |
|--|--|
| **Severity** | **MEDIUM** (HIGH for auth/AI abuse scenarios) |
| **Problem** | Broad Express rate limiting not evident; messaging has local limits only. |
| **Why it matters** | Auth brute force, AI cost abuse, PDF DoS via authenticated users. |
| **Location** | App-wide middleware gap; contrast `server/messaging/rateLimit.ts` |
| **Fix** | Per-IP limits on login; per-org limits on AI/PDF; keep messaging limits. |

### SEC-002 — Rich text rendered via `dangerouslySetInnerHTML`

| | |
|--|--|
| **Severity** | **MEDIUM** |
| **Problem** | `client/src/components/ui/rich-text-editor.tsx` ~162 injects HTML. |
| **Why it matters** | Stored XSS if unsanitized HTML persisted from users. |
| **Fix** | Sanitize on write and/or read (DOMPurify or server-side allowlist); CSP headers. |
| **Evidence** | Measured usage; chart.tsx also uses innerHTML for CSS (lower risk). |

### SEC-003 — Large JSON body limits (35MB)

| | |
|--|--|
| **Severity** | **MEDIUM** |
| **Problem** | `express.json({ limit: "35mb" })` for audio upload/transcribe paths (`server/index.ts`). |
| **Why it matters** | Memory exhaustion DoS if unauthenticated or broadly reachable. |
| **Fix** | Confirm auth on those routes; stream uploads; stricter size + rate limits. |

### SEC-004 — Monolithic routes raise IDOR regression risk

| | |
|--|--|
| **Severity** | **HIGH** (process risk) / individual bugs unproven |
| **Problem** | ~549 handlers in one file impede consistent org/tenant isolation review. |
| **Why it matters** | Cross-organization data exposure is CRITICAL if a handler forgets `organizationId`. |
| **Evidence** | Scale of `routes.ts`; not a specific confirmed leak in this pass. |
| **Fix** | Shared `assertOrgResource` helpers; automated tests for cross-org 403; codeowners on route modules. |
| **Limitation** | Full IDOR sweep of all handlers not completed. |

### SEC-005 — Object storage ACL must remain authoritative

| | |
|--|--|
| **Severity** | **HIGH** if bypassed |
| **Problem** | Local FS store with metadata ACL; performance shortcuts (public URLs, cache) can accidentally weaken access. |
| **Location** | `objectStorage.ts`, object download routes in `routes.ts` |
| **Fix** | Any image CDN/thumb optimization must re-check ACL or use short-lived signed URLs scoped to org/user. |
| **Note** | Performance work must not serve private inspection photos anonymously. |

### SEC-006 — CORS allowlist + credentials

| | |
|--|--|
| **Severity** | **LOW–MEDIUM** |
| **Problem** | Production allowlist includes portal + env origins; development allows broad localhost/LAN. |
| **Location** | `server/index.ts` CORS middleware |
| **Fix** | Ensure production never enables the development branch; audit `CORS_ORIGINS`. |

### SEC-007 — Client cache-busting is not a security control

| | |
|--|--|
| **Severity** | **LOW** (misconception risk) |
| **Problem** | `queryClient` disables HTTP caching with timestamps. |
| **Why it matters** | Does not replace auth; only hurts performance. Sensitive data still needs authz on server. |
| **Fix** | Rely on session auth + Cache-Control on sensitive responses, not URL entropy. |

### SEC-008 — Missing automated authz tests in tree

| | |
|--|--|
| **Severity** | **HIGH** (assurance gap) |
| **Problem** | Billing authz tests referenced but files missing (`DEAD_CODE_AUDIT.md`). |
| **Fix** | Restore cross-org 403 tests before large refactors. |

---

## SQL injection

Drizzle parameterized queries dominate. Raw `pool.query` appears in migrations/admin-style paths — review any string concatenation (**Needs verification** on each raw SQL site). No confirmed injectable handler identified in the sampled paths.

---

## CSRF

Cookie session + `sameSite: 'lax'` mitigates many CSRF cases for cross-site POSTs. Same-site attackers / lax edge cases remain. Prefer SameSite strict for admin if compatible; ensure state-changing GETs are absent.

---

## Secrets

- Session secret required from env (`SESSION_SECRET!`).  
- Do not commit `.env` — verify gitignore (standard expectation).  
- This audit did not dump env files.

---

## Prioritized remediation

1. Restore/add cross-org authorization tests.  
2. Rate-limit login, AI, PDF.  
3. Sanitize rich text + consider CSP.  
4. Lock object URL strategy before thumbnail CDN.  
5. Split routes to make isolation reviewable.
