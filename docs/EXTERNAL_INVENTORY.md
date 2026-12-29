# External Inventory

Stock control for block management: consumables, spare parts and tools kept in stores.
It is separate from **Internal Inventory** (`asset_inventory`), the register of furniture and installed plant.

## Turning it on and off

- **On:** Settings, Internal Modules, Block Management sub-features, External Inventory. Block Management must be on.
- **Off:** the same switch. Screens, API and background checks stop for that company. Nothing is deleted.
- **Stop background work on a server:** set `EXTERNAL_INVENTORY_WORKER=off` and restart.
- **Stop IVY drafting orders:** turn it off in External Inventory, Setup, or pause IVY.

## Database

`migrations/sql/0004_external_inventory.sql` only adds tables, columns and indexes, and is applied with the other pending SQL files.
To roll back, turn the switch off and leave the tables in place: they hold the movement history.

## How figures work

- Quantities are stored as exact decimals to three places. Every change adds a movement, and movements are never edited. Mistakes are corrected with a new movement.
- Free = usable minus reserved. Position = free, plus stock on order, minus what jobs still need.
- An order is suggested when the position reaches the reorder level, up to the target, then rounded to the minimum order and pack size.
- Cost is a moving average for each item in each store. Unknown costs stay unknown and are never counted as zero. Values are estimates for running the service, not accounting figures.
- Each write carries an operation reference, so a retry can't post twice.

## Who can do what

Defaults are in `shared/stock.ts`. An owner changes them in Setup. Tenants never have access. Contractors see only materials on their own jobs, without costs.
Only owners approve orders until a role is given a limit. People can't approve their own orders, adjustments or counts unless an owner allows it.

## Connections to the rest of the app

| Part | What happens |
| --- | --- |
| Work orders | Materials are requested, reserved, collected, used and returned on the job. A job can't be completed while materials are out, unless an owner or maintenance admin allows it. |
| Planned maintenance | Materials listed on a plan are added to each new visit. Shortages are flagged beforehand. |
| Internal Inventory | Parts used are listed on the asset they were fitted to. |
| IVY | Reports shortages and prepares draft orders. A person approves and places every order. |
| Client packs | Stock figures are included. Costs appear only for director and investor packs. |

There is no electronic ordering, accounting or courier connection. Orders are placed with the supplier by a person and recorded here.

## When something looks wrong

- **Alerts didn't arrive:** Setup, Sync and alerts lists failed messages and can retry them.
- **Offline work wasn't posted:** the same page lists it with the reason. Try again or discard it.
- **A "Ledger difference" warning:** balances and movement history disagree. Don't edit the tables. Stop changes to that item and check its movements first.
