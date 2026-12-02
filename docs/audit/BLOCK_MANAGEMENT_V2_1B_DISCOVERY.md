# Block Management V2 — Stage 1B Discovery Notes

**Date:** 2026-03-02  
**Status:** Code defaults locked from Inspect360 SoT; client artefacts still requested for pilot.

## Sample block / handover

- Use any org block with `properties.blockId` set as the pilot unit set.
- Default mobilisation template workstreams (seeded in code): O&M / as-built, Fire strategy & FRA, Asset register & QR, Insurance & contracts, Keys / access / emergency contacts, Compliance baseline, PPM setup, Portal invitations.
- Client should still supply a real anonymised handover checklist to refine template items before wider enablement.

## Dutyholders / emergency escalation

- Block metadata already has `dutyholderNotes` + `emergencyContacts` (Phase 1A).
- Escalation for urgent Hub cases continues to use Communications Hub escalate + org `communicationsEmergencyGuidance`.
- Building notices: existing `POST /api/blocks/:blockId/broadcast` (email to block tenants) + Hub case create with `blockId`. Prefer Hub for tracked notices; broadcast remains fallback.

## Contractor vetting (Contacts)

- Contacts support contractor type; insurance expiry / competencies for PPM assignment will read from contact fields when present and soft-block unqualified assignment with override reason (Stage 2 PPM).
- Gaps to confirm with client: mandatory competence codes per asset category.

## Hub notice patterns

- Create case: `POST /api/communications/cases` accepts `blockId`.
- List filter: `GET /api/communications/cases?blockId=` (added in 1B).
- Building notice = Hub case + optional block broadcast; delivery evidence stays on Hub messages/audit.

## Open client artefacts (block Stage 2/3 claims)

| Artefact | Needed before |
|----------|----------------|
| Written S20 applicability policy | Major works award gates |
| Approval limits matrix | Project award / pack publish |
| Anonymised board pack | Client pack sections |
| Accounting platform + import format | Stage 3 SC import |
| Golden-thread applicability per HRB | Stage 2 document classification |
