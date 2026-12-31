import { useEffect, useMemo, useState } from "react";
import { ChevronRight, FileText, Plus, Receipt } from "lucide-react";
import { Drawer } from "@/components/portal/Drawer";
import { Tag, plural } from "@/components/portal/PortalPage";
import { cn } from "@/lib/utils";
import { day, money, monthsAgo, sentence, statusLook, type Ledger, type LedgerCharge } from "./rentUi";

type ChargeFilter = "overdue" | "paid" | "all";

const outstanding = (charge: LedgerCharge) =>
  charge.status === "reversed" ? 0 : Math.max(0, Number(charge.amountMinor || 0) - Number(charge.allocatedMinor || 0));
const isPaid = (charge: LedgerCharge) => charge.status === "paid" || (charge.status !== "reversed" && outstanding(charge) <= 0);
const isOverdue = (charge: LedgerCharge) =>
  charge.status !== "paid" && outstanding(charge) > 0 && (charge.status === "overdue" || new Date(charge.dueDate) < new Date());

export function TenancyAccountSheet({ onClose, ledger, loading, highlightChargeId, onRecordReceipt, onOpenStatement, onOpenCase }: {
  onClose: () => void;
  ledger: Ledger | null | undefined;
  loading: boolean;
  highlightChargeId?: string | null;
  onRecordReceipt: () => void;
  onOpenStatement: () => void;
  /** Only when this account has an open arrears case. */
  onOpenCase?: () => void;
}) {
  const charges = useMemo(() => ledger?.charges ?? [], [ledger]);
  const groups = useMemo(
    () => ({ overdue: charges.filter(isOverdue), paid: charges.filter(isPaid), all: charges }),
    [charges],
  );
  const [chosen, setChosen] = useState<ChargeFilter | null>(null);
  const highlighted = charges.find((charge) => charge.id === highlightChargeId);
  const filter = chosen ?? (groups.overdue.length && (!highlighted || isOverdue(highlighted)) ? "overdue" : "all");

  const years = useMemo(() => {
    const map = new Map<number, LedgerCharge[]>();
    for (const charge of [...groups[filter]].sort((a, b) => +new Date(b.dueDate) - +new Date(a.dueDate))) {
      const year = new Date(charge.dueDate).getUTCFullYear();
      map.set(year, [...(map.get(year) ?? []), charge]);
    }
    return [...map];
  }, [groups, filter]);

  useEffect(() => {
    if (highlightChargeId) document.getElementById(`rent-charge-${highlightChargeId}`)?.scrollIntoView({ block: "center" });
  }, [highlightChargeId, ledger]);

  const arrears = Number(ledger?.balances?.arrearsMinor || 0);
  return (
    <Drawer
      onClose={onClose}
      kind="Tenancy account"
      title={ledger?.tenant?.name || "Tenancy account"}
      text={[...new Set([ledger?.property?.name, ledger?.property?.address])].filter(Boolean).join(" · ") || "Charges and receipts"}
      footer={ledger ? (
        <>
          <button type="button" className="pp-btn is-teal" onClick={onRecordReceipt}><Plus aria-hidden /> Record receipt</button>
          <button type="button" className="pp-btn" onClick={onOpenStatement}><FileText aria-hidden /> Statement</button>
        </>
      ) : undefined}
    >
      {loading ? (
        <div role="status" aria-label="Loading account">{[120, 130, 220].map((height) => <div key={height} className="pp-skeleton rent-gap" style={{ height }} />)}</div>
      ) : !ledger ? (
        <p className="rent-none">This tenancy account could not be loaded.</p>
      ) : (
        <>
          <div className={cn("rent-hero", arrears > 0 && "is-late")}>
            <p>Arrears</p>
            <b>{money(arrears)}</b>
            {arrears > 0 && ledger.balances.oldestDueDate ? <p>Oldest unpaid charge {day(ledger.balances.oldestDueDate)} · {monthsAgo(ledger.balances.oldestDueDate)}</p> : null}
            {onOpenCase ? <button type="button" className="rent-link" onClick={onOpenCase}>Manage arrears case<ChevronRight aria-hidden /></button> : null}
          </div>
          <dl className="rent-kvs">
            <div><dt>Upcoming</dt><dd>{money(ledger.balances.upcomingMinor)}</dd></div>
            <div><dt>Unapplied credit</dt><dd>{money(ledger.account.unappliedCreditMinor)}</dd></div>
            <div><dt>Payer reference</dt><dd className="rent-mono">{ledger.account.payerReference || "Not set"}</dd></div>
          </dl>
          <section>
            <div className="rent-section-head">
              <h3>Charges</h3>
              <div className="rent-segments" role="group" aria-label="Show charges">
                {(["overdue", "paid", "all"] as const).map((key) => (
                  <button key={key} type="button" aria-pressed={filter === key} onClick={() => setChosen(key)}>{sentence(key)} {groups[key].length}</button>
                ))}
              </div>
            </div>
            {years.length === 0 ? <p className="rent-none">{filter === "overdue" ? "No overdue charges on this account." : "No charges in this view."}</p> : null}
            {years.map(([year, rows], index) => {
              const owed = rows.reduce((sum, charge) => sum + (isOverdue(charge) ? outstanding(charge) : 0), 0);
              return (
                <details key={`${filter}-${year}`} className="rent-year" open={index === 0 || rows.some((charge) => charge.id === highlightChargeId)}>
                  <summary>
                    <ChevronRight aria-hidden /><b>{year}</b><span>{plural(rows.length, "charge")}</span>
                    {owed > 0 ? <b className="rent-late">{money(owed)}</b> : null}
                  </summary>
                  <ul>
                    {rows.map((charge) => {
                      const look = statusLook(isOverdue(charge) && charge.status !== "part_paid" ? "overdue" : charge.status);
                      return (
                        <li key={charge.id} id={`rent-charge-${charge.id}`} className={cn(highlightChargeId === charge.id && "is-highlighted")}>
                          <div>
                            <p>{day(charge.dueDate)}{charge.type && charge.type !== "rent" ? ` · ${sentence(charge.type)}` : ""}</p>
                            <p><b>{money(charge.allocatedMinor)}</b> paid of {money(charge.amountMinor)}</p>
                          </div>
                          <Tag look={look}>{look.label}</Tag>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              );
            })}
          </section>
          <section>
            <h3>Receipts</h3>
            {ledger.receipts.length === 0 ? (
              <p className="rent-none"><Receipt aria-hidden /> No recorded receipts.</p>
            ) : (
              <ul className="rent-receipts">
                {ledger.receipts.map((receipt) => (
                  <li key={receipt.id}>
                    <div>
                      <p>{day(receipt.receivedAt)}</p>
                      <p>{[receipt.reference || receipt.id.slice(0, 8), receipt.status !== "confirmed" && receipt.status ? sentence(receipt.status) : ""].filter(Boolean).join(" · ")}</p>
                    </div>
                    <b>{money(receipt.amountMinor)}</b>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </Drawer>
  );
}
