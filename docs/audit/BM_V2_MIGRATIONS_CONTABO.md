# Block Management V2 — Contabo migration apply order

Apply as PostgreSQL user **`creativecloud`** (table owner). Do **not** use the `inspect360` app user for DDL.

## Connect

**Development** (prompt must be `inspect360_dev=#`):

```bash
docker exec -it postgres psql -U creativecloud -d inspect360_dev
```

**Production** (prompt must be `inspect360=#`):

```bash
docker exec -it postgres psql -U creativecloud -d inspect360
```

Inside `psql`, run each file with `\i` from a path that exists on the host container volume, or paste/execute the SQL contents in order.

## Single-file apply (recommended on Contabo)

All waves combined (DDL + `GRANT` to `inspect360`):

`server/migrations/addBmV2FullSpecContaboAll.sql`

```bash
docker exec -it postgres psql -U creativecloud -d inspect360_dev -f /path/to/addBmV2FullSpecContaboAll.sql
# production: -d inspect360
```

Safe to re-run (`IF NOT EXISTS`). Fixes login error `column "bm_s20_policy_json" does not exist`.

## Apply order (individual files, Waves A–D + foundation)

All files are under `server/migrations/`. Additive only (`IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` where used).

| # | File | Wave / screen |
|---|------|----------------|
| 1 | `addBlockManagementV2Phase1A.sql` | Foundation / Screen 01–02 metadata + org flag |
| 2 | `addBlockManagementV2Remaining.sql` | Stage 1B–3 core tables + BM sub-flags |
| 3 | `addBlockLocationsScreen02.sql` | Wave A / Screen 02 locations + audit |
| 4 | `addAssetPlantScreen05.sql` | Wave A / Screen 05 asset lifecycle |
| 5 | `addBmMobilisationPeopleV2.sql` | Wave B / Screens 03–04 |
| 6 | `addBmComplianceSafety.sql` | Wave B / Screen 06 |
| 7 | `addBmPpmScreen07.sql` | Wave B / Screen 07 |
| 8 | `addBmWaveCScreens081011.sql` | Wave C / Screens 08, 10, 11 |
| 9 | `addBmDocumentsPacksScreens1213.sql` | Wave C / Screens 12–13 |
| 10 | `addBmFinanceScreen09Stage3.sql` | Wave D / Screen 09 Stage 3 |

Companion `.ts` runners exist for some migrations for local tooling; on Contabo prefer the single file above or the `.sql` files via `psql`.

## GRANTs (after new tables)

The app connects as user **`inspect360`**. After creating tables as `creativecloud`:

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON <table_name> TO inspect360;
```

Repeat per new table. Several BM SQL files already include commented `GRANT` examples at the bottom — uncomment/run those after the corresponding create statements.

## Notes

- Stage **4** native finance is **not** in these migrations (see `docs/audit/ADR_BM_V2_STAGE4_NATIVE_FINANCE.md`).
- Enabling behaviour still requires company module `block_management` plus optional sub-flags (`bm_ppm`, `bm_s20`, `bm_finance_import`, `bm_portals`).
