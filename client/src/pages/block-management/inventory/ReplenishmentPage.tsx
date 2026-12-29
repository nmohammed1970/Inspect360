import { useState } from "react";
import { AlertTriangle, Plus, ShoppingCart } from "lucide-react";
import { EXCEPTION_KINDS, type ExceptionKind } from "@shared/stock";
import { ContextualLink } from "@/navigation";
import { TransferForm, type Balance } from "./StockActions";
import { OrderDrawer, OrderEditor } from "./OrderDrawers";
import { DataTable, Ready, StatusTag, StockPage, TabBar, Two } from "./StockParts";
import { HOME, SEVERITY_LOOK, age, cash, day, num, orderLook, useFilters, useStock, type Stock, type StockRow, type StockWarning } from "./stockUi";

const TABS = ["exceptions", "draft", "approval", "ordered", "closed"] as const;
type Tab = (typeof TABS)[number];
const STATUSES: Record<Exclude<Tab, "exceptions">, string[]> = { draft: ["draft", "rejected"], approval: ["submitted"], ordered: ["approved", "ordered", "part_received", "received"], closed: ["closed", "cancelled"] };
const KINDS = ["out_of_stock", "low_stock", "job_shortage", "ppm_shortage", "inbound_overdue"];

function TransferInstead({ stock, itemId, locationId, qty, onClose }: { stock: Stock; itemId: string; locationId: string; qty: number; onClose: () => void }) {
  const query = useStock<any>(`/items/${itemId}`);
  const owner = stock.store(locationId)?.poolId;
  if (!query.data) return null;
  const balances: Balance[] = query.data.stock.filter((r: any) => r.poolId === owner && r.locationId !== locationId).flatMap((r: any) => r.balances.filter((b: any) => b.free > 0).map((b: any) => ({ ...b, itemId, path: r.path, lotCode: b.lot?.code })));
  return <TransferForm stock={stock} balances={balances} to={locationId} qty={qty} onClose={onClose} />;
}

function Exceptions({ stock, onRaise, onOpen }: { stock: Stock; onRaise: (row: StockWarning, position?: StockRow) => void; onOpen: (id: string) => void }) {
  const overview = useStock<{ exceptions: StockWarning[] }>("/overview");
  const positions = useStock<{ rows: StockRow[] }>("/stock?pageSize=200&level=attention");
  const [moving, setMoving] = useState<{ itemId: string; locationId: string; qty: number } | null>(null);
  const at = (w: StockWarning) => positions.data?.rows.find((r) => r.itemId === w.itemId && r.locationId === w.locationId);
  return (
    <>
      <Ready query={overview}>{(data) => {
        const rows = data.exceptions.filter((w) => KINDS.includes(w.kind));
        return (
          <DataTable<StockWarning> testId="table-exceptions" rows={rows} rowKey={(w) => w.id} empty={{ icon: AlertTriangle, title: "Nothing needs ordering", text: "Items that run low, and jobs short of stock, appear here." }} cols={[
            { label: "Item", as: "main", cell: (w) => <Two top={w.itemName ?? w.title} href={w.itemId ? `${HOME}/items/${w.itemId}` : undefined} under={[w.path ?? w.blockName, EXCEPTION_KINDS[w.kind as ExceptionKind]].filter(Boolean).join(" · ")} /> },
            { label: "Priority", as: "status", cell: (w) => <StatusTag look={SEVERITY_LOOK[w.severity] ?? SEVERITY_LOOK.medium} /> },
            { label: "Free", num: true, cell: (w) => num(at(w)?.free) }, { label: "Reorder at", num: true, cell: (w) => num(at(w)?.reorderLevel) }, { label: "On the way", num: true, cell: (w) => num(at(w)?.inbound) }, { label: "Jobs need", num: true, cell: (w) => num(at(w)?.unmet) }, { label: "Position", num: true, cell: (w) => num(at(w)?.position) }, { label: "Suggested", num: true, cell: (w) => num(at(w)?.suggested) },
            { label: "Supplier", cell: (w) => <><p>{at(w)?.supplierName ?? w.supplierName ?? "Not chosen"}</p>{at(w)?.leadTimeDays ? <p className="rent-small">{at(w)!.leadTimeDays} days</p> : null}</> },
            { label: "Job", as: "wide", cell: (w) => (w.workOrderId ? <ContextualLink href={`/maintenance/work-orders/${w.workOrderId}`} fromLabel="Replenishment" className="rent-link">{w.title}</ContextualLink> : null) },
            { label: "Open for", cell: (w) => <><p>{age(w.openedAt)}</p>{w.assigneeName ? <p className="rent-small">{w.assigneeName}</p> : null}</> },
            { label: "", as: "go", cell: (w) => {
              const p = at(w);
              const orderId = w.kind === "inbound_overdue" ? w.recordId : w.openOrder?.id;
              const other = p && overview.data ? stock.ctx!.locations.some((l) => l.poolId === p.poolId && l.id !== p.locationId && l.stockable) : false;
              return (
                <div className="st-row-actions">
                  {orderId ? <button type="button" className="pp-btn is-soft" onClick={() => onOpen(orderId)}>{w.openOrder ? `Order ${w.openOrder.number}` : "Open order"}</button> : w.itemId && w.locationId && stock.can("inventory.replenish.request") ? <button type="button" className="pp-btn is-teal" onClick={() => onRaise(w, p)} data-testid="button-raise-draft">Raise draft</button> : null}
                  {p && other && (stock.can("inventory.transfer.dispatch") || stock.can("inventory.replenish.request")) ? <button type="button" className="pp-btn" onClick={() => setMoving({ itemId: p.itemId, locationId: p.locationId, qty: p.suggested || p.unmet })}>Transfer</button> : null}
                </div>
              );
            } },
          ]} />
        );
      }}</Ready>
      {moving ? <TransferInstead stock={stock} {...moving} onClose={() => setMoving(null)} /> : null}
    </>
  );
}

export default function ReplenishmentPage() {
  const filters = useFilters();
  const orders = useStock<any[]>("/orders");
  const [raising, setRaising] = useState<{ row?: StockWarning; position?: StockRow } | null>(null);
  const linked = filters.get("order");
  const tab = (TABS.includes(filters.get("tab") as Tab) ? filters.get("tab") : "exceptions") as Tab;
  const of = (t: Exclude<Tab, "exceptions">) => (orders.data ?? []).filter((o) => STATUSES[t].includes(o.status));
  const showOrder = (id: string | null) => filters.set({ order: id });
  return (
    <StockPage title="Replenishment" sub="What to order, who approves it and what is on its way. Orders are placed with the supplier by you." actions={(stock) => (stock.can("inventory.replenish.request") ? <button type="button" className="pp-btn is-teal" onClick={() => setRaising({})} data-testid="button-new-order"><Plus aria-hidden /> Raise an order</button> : null)}>
      {(stock) => (
        <div className="st-gap">
          <TabBar<Tab> label="Replenishment" value={tab} onChange={(value) => filters.set({ tab: value === "exceptions" ? null : value })} tabs={[{ value: "exceptions", label: "Exceptions" }, { value: "draft", label: "Draft requests", count: of("draft").length }, { value: "approval", label: "Awaiting approval", count: of("approval").length }, { value: "ordered", label: "Ordered", count: of("ordered").length }, { value: "closed", label: "Closed" }]} />
          {tab === "exceptions" ? <Exceptions stock={stock} onOpen={showOrder} onRaise={(row, position) => setRaising({ row, position })} /> : (
            <Ready query={orders}>{() => (
              <DataTable<any> testId="table-orders" rows={of(tab)} rowKey={(o) => o.id} highlight={(o) => o.late} empty={{ icon: ShoppingCart, title: "No orders here", text: tab === "draft" ? "IVY drafts orders when stock runs low, and you can raise one yourself." : "Orders move here as they progress." }} cols={[
                { label: "Order", as: "main", cell: (o) => <><p className="rent-strong"><button type="button" className="st-name" onClick={() => showOrder(o.id)} data-testid={`order-${o.number}`}>Order {o.number}</button></p><p className="rent-small">{o.createdByName}, {day(o.createdAt)}</p></> },
                { label: "Status", as: "status", cell: (o) => <><StatusTag look={orderLook(o.status)} />{o.late ? <p className="rent-late">Late</p> : null}</> }, { label: "Items", as: "wide", cell: (o) => <><p>{o.lines.map((l: any) => `${num(l.ordered ?? l.requested)} × ${l.itemName}`).join(", ")}</p><p className="rent-small">{o.poolName}</p></> },
                { label: "Supplier", cell: (o) => o.supplierName ?? "Not chosen" }, { label: "Expected cost", num: true, hide: !stock.can("inventory.cost.view"), cell: (o) => (o.unpricedLines === o.lines.length ? "Unknown" : `${cash(o.estimateMinor, o.currency)}${o.unpricedLines ? " +" : ""}`) }, { label: "Reference", cell: (o) => o.externalRef ?? "–" }, { label: "Expected", cell: (o) => day(o.expectedAt) }, { label: "Still to come", num: true, cell: (o) => num(o.lines.reduce((n: number, l: any) => n + l.outstanding, 0)) },
              ]} />
            )}</Ready>
          )}
          {linked ? <OrderDrawer key={linked} stock={stock} id={linked} onClose={() => showOrder(null)} /> : null}
          {raising ? <OrderEditor stock={stock} exceptionId={raising.row?.id} supplierId={raising.position?.supplierId} lines={raising.row ? [{ itemId: raising.row.itemId!, locationId: raising.row.locationId!, qty: raising.position?.suggested || raising.position?.unmet || "", estimatedUnitCost: stock.item(raising.row.itemId)?.estimatedUnitCost }] : undefined} onClose={() => setRaising(null)} onSaved={showOrder} /> : null}
        </div>
      )}
    </StockPage>
  );
}
