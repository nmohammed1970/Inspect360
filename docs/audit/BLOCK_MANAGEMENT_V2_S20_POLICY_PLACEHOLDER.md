# Section 20 applicability policy

**Status:** Configurable org rules via `organizations.bm_s20_policy_json` and `GET/PUT /api/block-management/s20-policy` (Projects UI). Still **not** certified legal advice.

England-first default guardrails (overridable per org):
- Works threshold: over £250 per leaseholder (default).
- Qualifying long-term agreements: over £100 per leaseholder per year for agreements >12 months (default).
- Routes vary by works/agreement and lease — **legal review must confirm** applicability per project.
- Exception/dispensation requires named basis when org policy `requireNamedExceptionBasis` is true.

System behaviour:
- Award is blocked without recorded legal + finance approvals.
- Expired consultation deadlines are flagged, not auto-approved.
- Operators treat consultation decisions as process controls, not certified legal outcomes.
