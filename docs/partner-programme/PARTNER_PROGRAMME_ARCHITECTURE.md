# Partner Programme — Architecture

## Placement

- Eco Admin: `/admin/partner-programme/*`
- Partner portal: Settings → Partner Programme (`/settings/partner-programme`)
- Module: `server/partnerProgramme/` + `shared/partnerProgrammeSchema.ts`

## ER (logical)

```mermaid
erDiagram
  organizations ||--o| partners : may_be
  partners ||--o{ partner_users : has
  partners ||--o{ referral_attributions : influencer
  organizations ||--o| referral_attributions : customer_unique
  organizations ||--o| channel_deals : approved_deal
  channel_deals }o--|| partners : channel_partner
  partners ||--o{ commission_ledger : earns
  commission_ledger }o--|| organizations : customer_org
  commission_ledger }o--o| payout_allocations : allocated
  payout_items ||--o{ payout_allocations : contains
  payout_batches ||--o{ payout_items : contains
  partner_policy_versions ||--o{ commission_ledger : version_used
```

## Core invariants

- At most one commission payee per customer organisation (channel deal wins).
- Append-only `commission_ledger`; unique `source_economic_event_key`.
- No commission on unpaid / £0 / own partner licence / recruitment.
- Export ≠ paid; maker ≠ checker for payout batches.

## Services

| Service | Role |
|---------|------|
| `attributionService` | Clicks, lock at register |
| `channelDealService` | Approved deals |
| `payeeResolver` | Channel else influencer else none |
| `partnerDiscountService` | Private Stripe coupon 20% |
| `commissionEngine` | Accrual / reversal from Stripe cash |
| `annualAllocationService` | Monthly over term |
| `payoutBatchService` | DRAFT → PAID |
| `partnerStatementService` | PDF/CSV |
| `partnerAuditService` | Audit events |

## Webhook integration

Extend `processBillingV2WebhookEvent`:

- `invoice.paid` → commission accrual (incremental)
- `charge.refunded` / `credit_note.created` → single economic reversal (no double count)
- `charge.dispute.created/closed` → hold / reverse / restore
