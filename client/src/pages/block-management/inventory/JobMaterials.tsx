import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, CloudOff, KeyRound, Package, Plus, ShieldAlert, ShoppingCart, Wrench } from "lucide-react";
import { ApiError } from "@/lib/queryClient";
import { useOnlineStatus } from "@/lib/offlineQueue";
import { ContextualLink } from "@/navigation";
import { cn } from "@/lib/utils";
import { ReturnForm, WriteOffForm } from "./MovementsPage";
import { OrderEditor } from "./OrderDrawers";
import { StockForm, type Field } from "./StockForm";
import { HOME, cash, day, isoDay, moment, num, unit, useStock, useStockContext, type Stock } from "./stockUi";

type Reservation = { id: string; balanceId: string; remaining: number; locationId: string; storeName: string; storeCode: string; accessNotes: string | null; lotCode: string | null; keeperName: string | null };
type Issue = { id: string; issuedAt: string; dueBackAt: string | null; assetId: string | null; exceptionNote: string | null; issuedToName: string; qty: number; consumed: number; returned: number; writtenOff: number; outstanding: number; storeName: string; lotCode: string | null; uses: Array<{ id: string; usedAt: string; used: number; note: string | null; evidenceUrls: string[] | null }> };
type Choice = { balanceId: string; locationId: string; storeName: string; storeCode: string; central: boolean; lotCode: string | null; expiresAt: string | null; free: number };
type Need = {
  id: string; itemId: string; locationId: string | null; assetId: string | null; needBy: string | null; note: string | null; version: number; status: string; qty: number; reserved: number; unmet: number;
  sku: string; name: string; baseUnit: string; stockType: string; safetyCheck: boolean; handlingNotes: string | null; reservations: Reservation[]; issues: Issue[]; options: Choice[]; eta: string | null;
};
type Materials = {
  job: { id: string; title: string; open: boolean; blockId: string | null; blockName: string | null; assetId: string | null; assetName: string | null };
  needs: Need[]; suggestions: Array<{ id: string; sku: string; name: string; safetyCheck: boolean }>; stores: Array<{ id: string; name: string; code: string }>;
  cost: Array<{ currency: string; costMinor: number; unknownLines: number }> | null; canAllowCompletion: boolean;
};
type Open =
  | { form: "need"; itemId?: string } | { form: "excuse" } | { form: "change"; need: Need } | { form: "cancel"; need: Need } | { form: "reserve"; need: Need } | { form: "order"; need: Need } | { form: "issue"; need: Need; from?: Reservation } | { form: "release"; need: Need; from: Reservation }
  | { form: "use" | "return" | "lost"; need: Need; issue: Issue } | { form: "undo"; need: Need; use: Issue["uses"][number] };

const batch = (code: string | null) => (code ? `, batch ${code}` : "");

/** What a job needs from the stores, what it holds and what happened to it. Shows nothing when the module is off. */
export function JobMaterials({ workOrderId }: { workOrderId: string }) {
  const stock = useStockContext();
  const query = useStock<Materials>(`/jobs/${workOrderId}`, { keep: true });
  const online = useOnlineStatus();
  const [open, setOpen] = useState<Open | null>(null);
  const data = query.data;
  const assets = useQuery<Array<{ id: string; name: string }>>({ queryKey: ["/api/asset-inventory/block", data?.job.blockId], enabled: (open?.form === "use" || open?.form === "need") && !!data?.job.blockId && stock.can("inventory.view"), retry: false });
  const error = query.error ?? stock.query.error;
  if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
  if (query.isLoading || stock.query.isLoading) return null;
  if (error || !data) return <section className="surface-glass rounded-card p-4 pp-embed"><p className="rent-warning is-bad" role="alert"><CircleAlert aria-hidden /> Materials didn't load. {error?.message}</p><button type="button" className="pp-btn st-gap" onClick={() => void query.refetch()}>Try again</button></section>;

  const { can } = stock;
  const { job, needs } = data;
  const close = () => setOpen(null);
  const held = needs.some((n) => n.issues.some((i) => i.outstanding > 0 && !i.exceptionNote));
  const act = (value: Open, label: string, tone = "") => <button type="button" className={cn("pp-btn", tone)} onClick={() => setOpen(value)} data-testid={`button-material-${value.form}`}>{label}</button>;
  return (
    <section className="surface-glass rounded-card p-4 pp-embed" data-testid="section-job-materials">
      <div className="st-embed-head">
        <h2 className="text-sm font-semibold">Materials from our stores</h2>
        {job.open && job.blockId && can("inventory.request_material") ? <button type="button" className="pp-btn is-soft" onClick={() => setOpen({ form: "need" })} data-testid="button-add-material"><Plus aria-hidden /> Add material</button> : null}
      </div>
      {!online || query.savedAt ? <p className="rent-warning"><CloudOff aria-hidden /> You're offline. {query.savedAt ? `Last synced ${moment(query.savedAt)}. ` : ""}What you record is kept here until you reconnect.</p> : null}
      {!job.blockId ? <p className="rent-none">Block stores can be used once this job is linked to a block.</p> : !needs.length ? <p className="rent-none">Nothing from our stores is on this job yet.</p> : null}
      {job.open && data.suggestions.some((s) => !needs.some((n) => n.itemId === s.id)) ? (
        <div className="st-buttons" style={{ margin: "0 0 12px", alignItems: "center" }}><span className="rent-small">Fits {job.assetName}:</span>{data.suggestions.filter((s) => !needs.some((n) => n.itemId === s.id)).map((s) => <button key={s.id} type="button" className="pp-btn is-soft" onClick={() => setOpen({ form: "need", itemId: s.id })}><Wrench aria-hidden /> {s.name}</button>)}</div>
      ) : null}
      {needs.map((n) => {
        const taken = n.issues.reduce((sum, i) => sum + i.outstanding, 0);
        const used = n.issues.reduce((sum, i) => sum + i.consumed, 0);
        const live = job.open && n.status === "open";
        return (
          <article key={n.id} className="st-need" data-testid={`need-${n.sku}`}>
            <div className="st-need-head">
              <div><p className="rent-strong">{can("inventory.view") ? <ContextualLink href={`${HOME}/items/${n.itemId}`} fromLabel={job.title} className="st-name">{n.name}</ContextualLink> : n.name}</p><p className="rent-small">{n.sku}{n.needBy ? ` · needed by ${day(n.needBy)}` : ""}{n.note ? ` · ${n.note}` : ""}</p></div>
              {n.unmet > 0 && live ? <span className="rent-strong st-short">{unit(n.unmet, n.baseUnit)} still to find</span> : null}
            </div>
            <dl className="st-figures">{([["Needed", n.qty], ["Reserved", n.reserved], ["With you", taken], ["Used", used]] as const).map(([label, value]) => <div key={label}><dt>{label === "With you" && can("inventory.view") ? "Out" : label}</dt><dd>{num(value)}</dd></div>)}</dl>
            {n.safetyCheck ? <p className="rent-small st-gap"><ShieldAlert aria-hidden style={{ display: "inline", width: 14, height: 14 }} /> Safety-critical. Check it is the right part before you take it.</p> : null}
            {n.handlingNotes ? <p className="rent-small">{n.handlingNotes}</p> : null}
            {n.reservations.map((r) => (
              <div key={r.id} className="st-bring">
                <p><b>Bring {unit(r.remaining, n.baseUnit)}</b> from {can("inventory.view") ? <ContextualLink href={`${HOME}/locations/${r.locationId}`} fromLabel={job.title} className="st-name">{r.storeName}</ContextualLink> : r.storeName} ({r.storeCode}{batch(r.lotCode)})</p>
                {r.accessNotes ? <p><KeyRound aria-hidden style={{ display: "inline", width: 14, height: 14 }} /> {r.accessNotes}</p> : r.keeperName ? <p>Ask {r.keeperName} for access.</p> : null}
                {live ? <div className="st-buttons">{can("inventory.issue") ? act({ form: "issue", need: n, from: r }, "Collect", "is-teal") : null}{can("inventory.reserve") ? act({ form: "release", need: n, from: r }, "Release") : null}</div> : null}
              </div>
            ))}
            {n.issues.map((i) => (
              <div key={i.id} className="st-bring">
                <p><b>{unit(i.qty, n.baseUnit)} taken</b> by {i.issuedToName || "someone"} on {day(i.issuedAt)} from {i.storeName}{batch(i.lotCode)}</p>
                <p className="rent-small">{[i.consumed && `${num(i.consumed)} used`, i.returned && `${num(i.returned)} returned`, i.writtenOff && `${num(i.writtenOff)} lost`, i.outstanding && `${num(i.outstanding)} still out`, i.dueBackAt && i.outstanding && `due back ${day(i.dueBackAt)}`].filter(Boolean).join(", ")}</p>
                {i.exceptionNote ? <p className="rent-small">Allowed to stay out: {i.exceptionNote}</p> : null}
                {i.uses.map((u) => <p key={u.id} className="rent-small">Used {num(u.used)} on {day(u.usedAt)}{u.note ? `: ${u.note}` : ""} {job.open && can("inventory.consume") && can("inventory.adjust.request") ? <button type="button" className="st-name" onClick={() => setOpen({ form: "undo", need: n, use: u })}>Correct this</button> : null}</p>)}
                {i.outstanding > 0 ? <div className="st-buttons">{n.stockType !== "tool" && can("inventory.consume") ? act({ form: "use", need: n, issue: i }, "Record use", "is-teal") : null}{can("inventory.return") ? act({ form: "return", need: n, issue: i }, "Return") : null}{can("inventory.adjust.approve") ? act({ form: "lost", need: n, issue: i }, "Lost", "is-delete") : null}</div> : null}
              </div>
            ))}
            {live && n.unmet > 0 ? (
              <>
                {n.options.length ? null : <p className="rent-small st-gap">{can("inventory.view") ? `None is free in the stores this block can use.${n.eta ? ` More is due ${day(n.eta)}.` : ""}` : n.eta ? `More is due ${day(n.eta)}.` : "The office will tell you when it's ready to collect."}</p>}
                <div className="st-buttons">
                  {n.options.length && can("inventory.reserve") ? <>{act({ form: "reserve", need: n }, "Reserve", "is-teal")}{can("inventory.issue") ? act({ form: "issue", need: n }, "Take now") : null}</> : null}
                  {can("inventory.replenish.request") && data.stores.length ? <button type="button" className="pp-btn" onClick={() => setOpen({ form: "order", need: n })} data-testid="button-material-order"><ShoppingCart aria-hidden /> Order more</button> : null}
                </div>
              </>
            ) : null}
            {live && can("inventory.reserve") ? <div className="st-buttons">{act({ form: "change", need: n }, "Change")}{act({ form: "cancel", need: n }, "Not needed")}</div> : null}
          </article>
        );
      })}
      {data.cost?.length ? <p className="rent-foot">Materials used: {data.cost.map((c) => `${cash(c.costMinor, c.currency)}${c.unknownLines ? " plus some with no known cost" : ""}`).join(" + ")}</p> : null}
      {job.open && held ? <p className="rent-foot">Everything taken must be used or returned before the job is completed.{data.canAllowCompletion ? <> <button type="button" className="st-name" onClick={() => setOpen({ form: "excuse" })} data-testid="button-allow-completion">Allow it to close anyway</button></> : null}</p> : null}
      {can("inventory.view") && job.blockId && needs.some((n) => n.issues.some((i) => i.consumed > 0)) ? <p className="rent-foot"><Package aria-hidden style={{ display: "inline", width: 14, height: 14 }} /> Fitted something that should be tracked? <ContextualLink href={`/asset-inventory/new?blockId=${encodeURIComponent(job.blockId)}`} fromLabel={job.title} className="st-name">Add it to Internal Inventory</ContextualLink></p> : null}
      {open ? <Forms stock={stock} data={data} open={open} assets={assets.data ?? []} onClose={close} /> : null}
    </section>
  );
}

function Forms({ stock, data, open, assets, onClose }: { stock: Stock; data: Materials; open: Open; assets: Array<{ id: string; name: string }>; onClose: () => void }) {
  const { job } = data;
  const at = `/jobs/${job.id}`;
  const base = { kind: "Materials", onClose };
  const where = data.stores.map((s) => ({ value: s.id, label: s.name, hint: s.code }));
  const known = assets.some((a) => a.id === job.assetId) || !job.assetId ? assets : [{ id: job.assetId, name: job.assetName ?? "This job's asset" }, ...assets];
  const asset: Field[] = known.length ? [{ name: "assetId", label: "Fitted to", kind: "pick", optional: true, options: known.map((a) => ({ value: a.id, label: a.name })) }] : [];
  const NOTE: Field = { name: "note", label: "Notes", kind: "area", optional: true };
  const PHOTOS: Field = { name: "evidenceUrls", label: "Photos", kind: "files", optional: true };

  if (open.form === "need") {
    return <StockForm {...base} title="Add material" text={`For ${job.title}`} path={`${at}/needs`} submit="Add to job" done="Added to the job" initial={{ itemId: open.itemId ?? "", qty: "1", assetId: job.assetId ?? "" }}
      fields={() => [{ name: "itemId", label: "Item", kind: "pick", options: stock.itemOptions }, { name: "qty", label: "Quantity", kind: "qty", half: true }, { name: "needBy", label: "Needed by", kind: "date", half: true, optional: true }, ...(where.length ? [{ name: "locationId", label: "From", kind: "select" as const, optional: true, options: where, hint: "None picks the store with most free" }] : []), ...asset, NOTE]}
      offline={{ command: "need", extra: { workOrderId: job.id }, label: (v) => `Need ${v.qty} ${stock.item(v.itemId)?.name ?? "item"}` }} />;
  }
  if (open.form === "excuse") return <StockForm {...base} title="Let the job close with materials out" text="They stay listed as out until they are used, returned or written off." path={`${at}/allow-completion`} submit="Allow" danger done="The job can now be completed" fields={() => [{ name: "note", label: "Reason", kind: "area" }]} />;

  const n = open.need;
  const words = { ...base, text: `${n.name} for ${job.title}` };
  const describe = (o: Choice) => `${o.storeName}${batch(o.lotCode)}${o.expiresAt ? `, expires ${day(o.expiresAt)}` : ""} (${num(o.free)} free${o.central ? ", central" : ""})`;
  const from: Field = { name: "balanceId", label: "From", kind: "select", options: n.options.map((o) => ({ value: o.balanceId, label: describe(o) })) };
  const sensible = Math.min(n.unmet, n.options[0]?.free ?? n.unmet);
  if (open.form === "change") return <StockForm {...words} title="Change what is needed" path={`${at}/needs/${n.id}`} method="PUT" submit="Save" initial={{ qty: n.qty, needBy: isoDay(n.needBy), locationId: n.locationId ?? "", note: n.note ?? "" }} fields={() => [{ name: "qty", label: "Quantity", kind: "qty", half: true }, { name: "needBy", label: "Needed by", kind: "date", half: true, optional: true }, { name: "locationId", label: "From", kind: "select", optional: true, options: where }, NOTE]} body={(v) => ({ ...v, version: n.version })} />;
  if (open.form === "cancel") return <StockForm {...words} title="This isn't needed" path={`${at}/needs/${n.id}`} method="PUT" submit="Remove from job" danger done="Removed. Anything reserved was released." fields={() => [{ ...NOTE, label: "Reason" }]} body={(v) => ({ ...v, version: n.version, cancel: true })} />;
  if (open.form === "reserve") return <StockForm {...words} title="Reserve stock" path={`${at}/reserve`} submit="Reserve" done="Reserved" initial={{ balanceId: n.options[0]?.balanceId ?? "", qty: sensible }} fields={() => [from, { name: "qty", label: "Quantity", kind: "qty", half: true, hint: `${num(n.unmet)} still needed` }, { name: "reviewAt", label: "Check again on", kind: "date", half: true, optional: true }]} body={(v) => ({ ...v, requirementId: n.id })} confirm={(v) => [["Item", n.name], ["Quantity", v.qty], ["From", from.options!.find((o) => o.value === v.balanceId)?.label]]} />;
  if (open.form === "release") return <StockForm {...words} title="Release reservation" path={`${at}/release`} submit="Release" danger done="Released" initial={{ qty: open.from.remaining, reason: "manual" }} fields={() => [{ name: "qty", label: "Quantity", kind: "qty", half: true, hint: `${num(open.from.remaining)} reserved` }, { name: "reason", label: "Reason", kind: "select", half: true, options: [{ value: "manual", label: "Free it for others" }, { value: "need_changed", label: "Need has changed" }, { value: "job_cancelled", label: "Job cancelled" }] }, NOTE]} body={(v) => ({ ...v, reservationId: open.from.id })} />;
  if (open.form === "issue") {
    const reservation = open.from;
    const place = (v: Record<string, any>) => (reservation ? `${reservation.storeName}${batch(reservation.lotCode)}` : from.options!.find((o) => o.value === v.balanceId)?.label);
    return <StockForm {...words} title="Collect stock" path={`${at}/issue`} submit="Confirm" done="Collected" initial={{ balanceId: n.options[0]?.balanceId ?? "", qty: reservation?.remaining ?? sensible, issuedTo: stock.ctx!.userId, dueBackAt: n.stockType === "tool" ? isoDay(new Date(Date.now() + 7 * 86_400_000)) : "" }}
      fields={() => [
        ...(reservation ? [] : [from]), { name: "qty", label: "Quantity", kind: "qty", half: n.stockType === "tool", hint: reservation ? `${num(reservation.remaining)} reserved at ${reservation.storeName}` : `${num(n.unmet)} still needed` },
        ...(n.stockType === "tool" ? [{ name: "dueBackAt", label: "Due back", kind: "date", half: true } as Field] : []), ...(stock.ctx!.people.length ? [{ name: "issuedTo", label: "Taken by", kind: "pick", options: stock.ctx!.people.map((p) => ({ value: p.id, label: p.name })) } as Field] : []),
        ...(n.safetyCheck ? [{ name: "compatibilityConfirmed", label: "I've checked it is the right part for this job", kind: "check" } as Field] : []), NOTE, PHOTOS,
      ]}
      body={(v) => ({ ...v, requirementId: n.id, reservationId: reservation?.id ?? null })} confirm={(v) => [["Item", n.name], ["Quantity", v.qty], ["From", place(v)]]} offline={{ command: "issue", extra: { workOrderId: job.id }, label: (v) => `Collect ${v.qty} ${n.name}` }} />;
  }
  if (open.form === "undo") return <StockForm {...words} title="Correct recorded use" text="The material goes back to being out with the person who took it. Return it separately if it's back in the store." path="/consume/reverse" submit="Correct" done="Corrected" initial={{ qty: open.use.used }} fields={() => [{ name: "qty", label: "Quantity not used after all", kind: "qty", hint: `${num(open.use.used)} recorded` }, { name: "note", label: "Reason", kind: "area" }]} body={(v) => ({ ...v, movementId: open.use.id })} />;
  if (open.form === "order") return <OrderEditor stock={stock} supplierId={stock.item(n.itemId)?.supplierId} lines={[{ itemId: n.itemId, locationId: n.locationId ?? data.stores[0].id, qty: n.unmet, estimatedUnitCost: stock.item(n.itemId)?.estimatedUnitCost, note: `For ${job.title}`.slice(0, 200) }]} onClose={onClose} />;
  const issue = { id: open.issue.id, outstanding: open.issue.outstanding, itemName: n.name };
  if (open.form === "return") return <ReturnForm issue={issue} stores={data.stores} onClose={onClose} />;
  if (open.form === "lost") return <WriteOffForm issue={issue} onClose={onClose} />;
  return <StockForm {...words} title="Record use" path="/consume" submit="Record use" done="Use recorded" initial={{ qty: open.issue.outstanding, usedAt: isoDay(new Date()), assetId: open.issue.assetId ?? n.assetId ?? job.assetId ?? "" }}
    fields={() => [{ name: "qty", label: "Quantity used", kind: "qty", half: true, hint: `${num(open.issue.outstanding)} taken and not used` }, { name: "usedAt", label: "Date", kind: "date", half: true }, ...asset, NOTE, PHOTOS]}
    body={(v) => ({ ...v, issueId: open.issue.id })} confirm={(v) => [["Item", n.name], ["Used", v.qty], ["Fitted to", known.find((a) => a.id === v.assetId)?.name ?? "Not linked to an asset"]]} offline={{ command: "consume", label: (v) => `Use ${v.qty} ${n.name}` }} />;
}
