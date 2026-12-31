import { useState } from "react";
import { Link } from "wouter";
import { CircleAlert, Plus, Save, Send, Sparkles, Trash2 } from "lucide-react";
import { toMilli } from "@shared/stock";
import { Drawer } from "@/components/portal/Drawer";
import { useToast } from "@/hooks/use-toast";
import { ApiError } from "@/lib/queryClient";
import { ReceiveForm, type ReceiveFrom } from "./StockActions";
import { Picker, StockForm } from "./StockForm";
import { Loading, StatusTag } from "./StockParts";
import { HOME, cash, day, isoDay, moment, num, orderLook, price, useStock, useStockCommand, type Stock } from "./stockUi";

type Line = { itemId: string; locationId: string; qty: string | number; estimatedUnitCost?: string | number | null; note?: string | null };
const COST = /^\d{1,9}(\.\d{1,4})?$/;

/** Raise an order, or change one that hasn't been placed. */
export function OrderEditor({ stock, order, lines: start, supplierId, exceptionId, onClose, onSaved }: { stock: Stock; order?: any; lines?: Line[]; supplierId?: string | null; exceptionId?: string; onClose: () => void; onSaved?: (id: string) => void }) {
  const { toast } = useToast();
  const [lines, setLines] = useState<Line[]>(order ? order.lines.map((l: any) => ({ itemId: l.itemId, locationId: l.locationId, qty: l.requested, estimatedUnitCost: l.estimatedUnitCost, note: l.note })) : start?.length ? start : [{ itemId: "", locationId: "", qty: "" }]);
  const [head, setHead] = useState({ supplierId: order?.supplierId ?? supplierId ?? "", costCentre: order?.costCentre ?? "", notes: order?.notes ?? "", reason: "" });
  const [tried, setTried] = useState(false);
  const save = useStockCommand((r) => {
    toast({ title: order ? `Order ${r.number} changed` : `Draft order ${r.number} saved` });
    onSaved?.(r.id);
    onClose();
  });
  const change = (i: number, set: Partial<Line>) => setLines(lines.map((l, n) => (n === i ? { ...l, ...set } : l)));
  const bad = (l: Line) => !l.itemId || !l.locationId || !((toMilli(l.qty) ?? 0) > 0) || (l.estimatedUnitCost !== "" && l.estimatedUnitCost !== null && l.estimatedUnitCost !== undefined && !COST.test(String(l.estimatedUnitCost)));
  const costs = stock.can("inventory.cost.view");
  const submit = (allowSecond = false) => {
    setTried(true);
    if (lines.some(bad)) return;
    save.mutate({
      path: order ? `/orders/${order.id}` : "/orders", method: order ? "PUT" : "POST",
      body: { version: order?.version, supplierId: head.supplierId || null, costCentre: head.costCentre, notes: head.notes, reason: head.reason, exceptionId, allowSecond, lines: lines.map((l) => ({ ...l, estimatedUnitCost: l.estimatedUnitCost === "" ? null : l.estimatedUnitCost ?? null })) },
    });
  };
  const second = save.error instanceof ApiError && save.error.code === "ALREADY_OPEN";
  return (
    <Drawer onClose={onClose} kind="Replenishment" title={order ? `Change order ${order.number}` : "Raise an order"} text={order && order.status !== "draft" ? "Saving puts it back to draft, so it needs approving again." : "A draft for approval. Nothing is sent to the supplier."}
      footer={<><button type="button" className="pp-btn is-teal" disabled={save.isPending} onClick={() => submit()} data-testid="button-save-order"><Save aria-hidden /> {save.isPending ? "Saving…" : "Save draft"}</button><button type="button" className="pp-btn" onClick={onClose}>Cancel</button></>}>
      <div className="rent-form">
        <div><label htmlFor="order-supplier">Supplier <span>optional</span></label><div className="pp-select rent-field"><select id="order-supplier" value={head.supplierId} onChange={(e) => setHead({ ...head, supplierId: e.target.value })}><option value="">Not chosen</option>{stock.ctx?.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div></div>
        {lines.map((line, i) => {
          const item = stock.item(line.itemId);
          return (
            <div key={i} className="st-line">
              <div className="st-line-head"><p className="rent-strong">Line {i + 1}</p>{lines.length > 1 ? <button type="button" className="pp-btn is-icon is-delete" aria-label={`Remove line ${i + 1}`} onClick={() => setLines(lines.filter((_, n) => n !== i))}><Trash2 aria-hidden /></button> : null}</div>
              <div className="st-full"><label htmlFor={`line-item-${i}`}>Item</label><Picker id={`line-item-${i}`} testId={`line-item-${i}`} value={line.itemId} options={stock.itemOptions} invalid={tried && !line.itemId} onChange={(itemId) => change(i, { itemId, estimatedUnitCost: stock.item(itemId)?.estimatedUnitCost ?? "" })} /></div>
              <div className="st-full"><label htmlFor={`line-store-${i}`}>Deliver to</label><Picker id={`line-store-${i}`} testId={`line-store-${i}`} value={line.locationId} options={stock.storeOptions} invalid={tried && !line.locationId} onChange={(locationId) => change(i, { locationId })} /></div>
              <div><label htmlFor={`line-qty-${i}`}>Quantity{item && item.baseUnit !== "each" ? ` (${item.baseUnit})` : ""}</label><div className={`rent-input${tried && !((toMilli(line.qty) ?? 0) > 0) ? " is-bad" : ""}`}><input id={`line-qty-${i}`} data-testid={`line-qty-${i}`} inputMode="decimal" value={line.qty} onChange={(e) => change(i, { qty: e.target.value })} /></div></div>
              {costs ? <div><label htmlFor={`line-cost-${i}`}>Expected unit cost</label><div className="rent-input"><input id={`line-cost-${i}`} data-testid={`line-cost-${i}`} inputMode="decimal" placeholder="Unknown" value={line.estimatedUnitCost ?? ""} onChange={(e) => change(i, { estimatedUnitCost: e.target.value })} /></div></div> : null}
              {item?.purchaseQty ? <p className="rent-small st-full">Sold by the {item.purchaseUnit ?? "pack"} of {num(item.purchaseQty)}.</p> : null}
            </div>
          );
        })}
        <button type="button" className="pp-btn" onClick={() => setLines([...lines, { itemId: "", locationId: lines[lines.length - 1]?.locationId ?? "", qty: "" }])}><Plus aria-hidden /> Add a line</button>
        <div><label htmlFor="order-cost-centre">Cost centre <span>optional</span></label><div className="rent-input"><input id="order-cost-centre" maxLength={80} value={head.costCentre} onChange={(e) => setHead({ ...head, costCentre: e.target.value })} /></div></div>
        <div><label htmlFor="order-notes">Notes <span>optional</span></label><textarea id="order-notes" className="rent-textarea" rows={2} maxLength={2000} value={head.notes} onChange={(e) => setHead({ ...head, notes: e.target.value })} /></div>
        {order ? <div><label htmlFor="order-reason">Why it changed <span>optional</span></label><div className="rent-input"><input id="order-reason" maxLength={1000} value={head.reason} onChange={(e) => setHead({ ...head, reason: e.target.value })} /></div></div> : null}
        {tried && lines.some(bad) ? <p className="rent-error" role="alert"><CircleAlert aria-hidden /> Each line needs an item, a store and a quantity.</p> : null}
        {save.error ? <div className="rent-warning is-bad" role="alert"><CircleAlert aria-hidden /><div>{save.error.message}{second ? <p><button type="button" className="rent-link" onClick={() => submit(true)}>Order more anyway</button></p> : null}</div></div> : null}
      </div>
    </Drawer>
  );
}

type Step = "submit" | "approve" | "reject" | "place" | "eta" | "cancel" | "refuse" | "replacement" | "close" | "edit" | "receive";

export function OrderDrawer({ stock, id, onClose }: { stock: Stock; id: string; onClose: () => void }) {
  const query = useStock<any>(`/orders/${id}`);
  const [step, setStep] = useState<{ step: Step; line?: any } | null>(null);
  const o = query.data;
  const { can } = stock;
  const back = () => setStep(null);
  if (!o) return <Drawer onClose={onClose} kind="Replenishment" title="Order" text="">{query.error ? <p className="rent-warning is-bad" role="alert"><CircleAlert aria-hidden /> {query.error.message}</p> : <Loading />}</Drawer>;
  const form = (props: Partial<Parameters<typeof StockForm>[0]> & Pick<Parameters<typeof StockForm>[0], "title" | "submit" | "fields">, body: Record<string, unknown>) => (
    <StockForm kind={`Order ${o.number}`} text="" path={`/orders/${id}/action`} done="Order updated" onClose={back} body={(sent) => ({ ...sent, version: o.version, action: step!.step, ...body })} {...props} />
  );
  const why = (label: string, optional = false) => ({ name: "note", label, kind: "area" as const, optional });
  if (step) {
    const line = step.line;
    if (step.step === "edit") return <OrderEditor stock={stock} order={o} onClose={back} />;
    if (step.step === "receive") return <ReceiveForm stock={stock} from={{ itemId: line.itemId, locationId: line.locationId, orderLineId: line.id, outstanding: line.outstanding, supplierId: o.supplierId, unitCost: line.estimatedUnitCost, orderNumber: o.number } as ReceiveFrom} onClose={back} />;
    if (step.step === "submit") return form({ title: "Send for approval", text: `${o.lines.length === 1 ? "1 line" : `${o.lines.length} lines`}, ${o.unpricedLines ? "price not fully known" : cash(o.estimateMinor, o.currency)}.`, submit: "Send for approval", fields: () => [] }, {});
    if (step.step === "approve") return form({ title: "Approve this order", text: `Approves these quantities and ${o.unpricedLines ? "a price that isn't fully known" : cash(o.estimateMinor, o.currency)}. Any later change needs approving again.`, submit: "Approve", fields: () => [why("Note", true)] }, {});
    if (step.step === "reject") return form({ title: "Reject this order", submit: "Reject", danger: true, fields: () => [why("Reason")] }, {});
    if (step.step === "place") return form({ title: "Record the placed order", text: "Record this after ordering from the supplier yourself. Nothing is sent from here.", submit: "Record order", initial: Object.fromEntries(o.lines.map((l: any) => [`qty-${l.id}`, l.approved])), fields: () => [{ name: "externalRef", label: "Order reference", max: 160 }, { name: "expectedAt", label: "Expected delivery", kind: "date", optional: true }, ...o.lines.map((l: any) => ({ name: `qty-${l.id}`, label: `${l.itemName} ordered`, kind: "qty" as const, optional: o.lines.length > 1, hint: `${num(l.approved)} approved` }))],
      body: (sent) => ({ version: o.version, action: "place", externalRef: sent.externalRef, expectedAt: sent.expectedAt, lines: o.lines.filter((l: any) => sent[`qty-${l.id}`]).map((l: any) => ({ id: l.id, qty: sent[`qty-${l.id}`] })) }) }, {});
    if (step.step === "eta") return form({ title: "Change the expected date", submit: "Save date", initial: { expectedAt: isoDay(o.expectedAt) }, fields: () => [{ name: "expectedAt", label: "Expected delivery", kind: "date" }, why("Note", true)] }, {});
    if (step.step === "cancel") return form({ title: line ? `Cancel what's left of ${line.itemName}` : "Cancel this order", text: "Tell the supplier as well. Nothing is sent from here.", submit: "Cancel it", danger: true, initial: { qty: line?.outstanding }, fields: () => [...(line ? [{ name: "qty", label: "Quantity to cancel", kind: "qty" as const, hint: `${num(line.outstanding)} outstanding` }] : []), why("Reason")] }, { lineId: line?.id });
    if (step.step === "refuse") return form({ title: `Refused delivery: ${line.itemName}`, text: "For goods sent back at the door. They stay outstanding on the order.", submit: "Record refusal", fields: () => [{ name: "qty", label: "Quantity refused", kind: "qty" }, why("Reason")] }, { lineId: line.id });
    if (step.step === "replacement") return form({ title: `Replacement for ${line.itemName}`, text: "For stock from this order that went into quarantine and the supplier is replacing.", submit: "Expect replacement", fields: () => [{ name: "qty", label: "Quantity being replaced", kind: "qty" }, why("Note", true)] }, { lineId: line.id });
    return form({ title: "Close this order", submit: "Close order", fields: () => [{ name: "invoiceRef", label: "Supplier's invoice reference", optional: true, max: 160, hint: "For your records. Nothing is posted to accounts." }, why("Note", true)] }, {});
  }
  const go = (s: Step, line?: any) => () => setStep({ step: s, line });
  const ivyDraft = o.status === "draft" && o.source === "ivy" && !o.createdBy;
  const deciding = o.status === "submitted" || ivyDraft;
  const placed = o.status === "ordered" || o.status === "part_received";
  const primary = o.status === "draft" && can("inventory.replenish.request") ? <button key="s" type="button" className="pp-btn is-teal" onClick={go("submit")} data-testid="button-order-submit"><Send aria-hidden /> Send for approval</button>
    : o.status === "submitted" && can("inventory.replenish.approve") ? <button key="a" type="button" className="pp-btn is-teal" disabled={!o.approval.allowed} onClick={go("approve")} data-testid="button-order-approve">Approve</button>
    : o.status === "approved" && can("inventory.replenish.record_order") ? <button key="p" type="button" className="pp-btn is-teal" onClick={go("place")} data-testid="button-order-place">Record placed order</button>
    : (o.status === "received" || o.status === "cancelled") && can("inventory.replenish.record_order") ? <button key="c" type="button" className="pp-btn is-teal" onClick={go("close")}>Close order</button> : null;
  return (
    <Drawer onClose={onClose} kind="Replenishment" title={`Order ${o.number}`} text={`${o.poolName} · ${o.supplierName ?? "No supplier chosen"} · raised by ${o.createdByName}, ${day(o.createdAt)}`}
      footer={<>{primary}<button type="button" className={primary ? "pp-btn" : "pp-btn st-wide"} onClick={onClose}>Close</button></>}>
      <div className="st-buttons" style={{ marginTop: 0, alignItems: "center" }} data-testid="order-status">
        <StatusTag look={orderLook(o.status)} />
        {o.late ? <span className="rent-late">Late: expected {day(o.expectedAt)}</span> : null}
        {deciding && ivyDraft && can("inventory.replenish.approve") && o.approval.allowed ? <button type="button" className="pp-btn is-soft" onClick={go("approve")}>Approve as it is</button> : null}
        {deciding && can("inventory.replenish.approve") ? <button type="button" className="pp-btn is-delete" onClick={go("reject")}>Reject</button> : null}
        {["draft", "submitted", "approved", "rejected"].includes(o.status) && can("inventory.replenish.request") ? <button type="button" className="pp-btn" onClick={go("edit")} data-testid="button-order-edit">Change</button> : null}
        {placed && can("inventory.replenish.record_order") ? <button type="button" className="pp-btn" onClick={go("eta")}>Change date</button> : null}
        {!["received", "closed", "cancelled"].includes(o.status) && can("inventory.replenish.request") ? <button type="button" className="pp-btn is-delete" onClick={go("cancel")}>Cancel order</button> : null}
      </div>
      {o.status === "submitted" && can("inventory.replenish.approve") && o.approval.reason ? <p className="rent-warning"><CircleAlert aria-hidden /> {o.approval.reason}</p> : null}
      {o.explanation ? <section className="rent-preview"><h3><Sparkles aria-hidden /> Why IVY suggests this</h3><p>{o.explanation}</p></section> : null}
      {o.lines.map((l: any) => (
        <section key={l.id} className="st-need">
          <div className="st-need-head"><div><Link href={`${HOME}/items/${l.itemId}`} className="st-name rent-strong">{l.itemName}</Link><p className="rent-small">{l.sku} · {l.path}</p></div>{l.estimatedUnitCost !== undefined ? <p className="rent-small">{l.estimatedUnitCost === null ? "Price unknown" : `${price(l.estimatedUnitCost, o.currency)} each`}</p> : null}</div>
          <dl className="st-figures">{([["Requested", l.requested], ["Approved", l.approved], ["Ordered", l.ordered], ["Received", l.ordered === null ? null : l.receivedUsable], ["Into quarantine", l.receivedQuarantined || null], ["Refused", l.refused || null], ["Cancelled", l.cancelled || null], ["Still to come", l.ordered === null ? null : l.outstanding]] as Array<[string, number | null]>).filter(([, v]) => v !== null).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{num(v)}</dd></div>)}</dl>
          {l.calculation && !placed ? <p className="rent-small">When drafted: {num(l.calculation.free)} free, {num(l.calculation.inbound)} on the way, jobs need {num(l.calculation.unmet)}, reorder at {num(l.calculation.reorderLevel)}, target {num(l.calculation.targetLevel)}.{l.now ? ` Now: ${num(l.now.free)} free, ${num(l.now.inbound)} on the way.` : ""}</p> : null}
          {placed || o.status === "received" ? (
            <div className="st-buttons">
              {placed && l.outstanding > 0 && can("inventory.receive") ? <button type="button" className="pp-btn is-teal" onClick={go("receive", l)} data-testid="button-order-receive">Receive</button> : null}
              {placed && l.outstanding > 0 && can("inventory.replenish.record_order") ? <button type="button" className="pp-btn" onClick={go("refuse", l)}>Refused at door</button> : null}
              {l.receivedQuarantined > 0 && can("inventory.replenish.record_order") ? <button type="button" className="pp-btn" onClick={go("replacement", l)}>Being replaced</button> : null}
              {placed && l.outstanding > 0 && can("inventory.replenish.request") ? <button type="button" className="pp-btn is-delete" onClick={go("cancel", l)}>Cancel the rest</button> : null}
            </div>
          ) : null}
        </section>
      ))}
      <dl className="rent-kvs">
        {o.estimateMinor !== undefined ? <div><dt>Expected cost</dt><dd>{cash(o.estimateMinor, o.currency)}{o.unpricedLines ? " plus unpriced lines" : ""}</dd></div> : null}
        {o.receivedMinor !== undefined && o.receipts.length ? <div><dt>Received so far</dt><dd>{cash(o.receivedMinor, o.currency)}</dd></div> : null}
        {o.externalRef ? <div><dt>Order reference</dt><dd>{o.externalRef}</dd></div> : null}
        {placed ? <div><dt>Expected</dt><dd>{day(o.expectedAt)}</dd></div> : null}
        {o.invoiceRef ? <div><dt>Invoice reference</dt><dd>{o.invoiceRef}</dd></div> : null}
        {o.costCentre ? <div><dt>Cost centre</dt><dd>{o.costCentre}</dd></div> : null}
        {o.decidedByName ? <div><dt>Decided by</dt><dd>{o.decidedByName}, {day(o.decidedAt)}</dd></div> : null}
        {o.decisionReason ? <div><dt>Reason</dt><dd>{o.decisionReason}</dd></div> : null}
        {o.notes ? <div><dt>Notes</dt><dd>{o.notes}</dd></div> : null}
        <div><dt>Version</dt><dd>{o.version}{o.approvedVersion ? `, approved at ${o.approvedVersion}` : ""}</dd></div>
      </dl>
      {o.receipts.length ? <section><h3>Deliveries</h3><ul className="rent-receipts">{o.receipts.map((r: any) => <li key={r.id}><div><p>{num(r.usable + r.quarantined)} × {r.sku}{r.quarantined ? ", into quarantine" : ""}</p><p>{[moment(r.at), r.actorName, r.reference, r.note].filter(Boolean).join(" · ")}</p></div>{r.unitCost !== undefined && r.unitCost !== null ? <span>{price(r.unitCost, o.currency)}</span> : null}</li>)}</ul></section> : null}
      <section><h3>History</h3><ol className="rent-history">{o.history.map((h: any) => <li key={h.id}><b>{h.summary}</b><br />{h.actorName}, {moment(h.at)}</li>)}</ol></section>
    </Drawer>
  );
}
