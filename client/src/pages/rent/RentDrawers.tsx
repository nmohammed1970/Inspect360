import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, CircleAlert, Copy, Flag, Home, Info, ListChecks, Save } from "lucide-react";
import { proposeOldestFirstAllocation } from "@shared/rentScheduleMath";
import { Drawer } from "@/components/portal/Drawer";
import { Tag, plural } from "@/components/portal/PortalPage";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { CASE_STATUS, accountLabel, day, moment, money, monthsAgo, sentence, statusLook, type Ledger, type RentAccount } from "./rentUi";

export const getJson = async (url: string) => (await apiRequest("GET", url)).json();
export const useLedger = (accountId: string | null) =>
  useQuery<Ledger>({
    queryKey: ["/api/rent/accounts", accountId, "ledger"],
    queryFn: () => getJson(`/api/rent/accounts/${accountId}/ledger`),
    enabled: !!accountId,
  });

function AccountSelect({ id, value, accounts, onChange }: { id: string; value: string; accounts: RentAccount[]; onChange: (id: string) => void }) {
  return (
    <div className="pp-select rent-field">
      <Home aria-hidden />
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose a tenancy account</option>
        {accounts.map((account) => <option key={account.id} value={account.id}>{accountLabel(account)}</option>)}
      </select>
      <ChevronDown className="pp-chevron" aria-hidden />
    </div>
  );
}

/** "£1,250.00" to 125000. Null when it isn't an amount above zero. */
function toPence(text: string) {
  const plain = text.replace(/[£,\s]/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(plain)) return null;
  return Math.round(Number(plain) * 100) || null;
}
const typed = (minor: number) => (minor / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function ReceiptDrawer({ accounts, initialAccountId, onClose, onSaved }: {
  accounts: RentAccount[];
  initialAccountId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [accountId, setAccountId] = useState(initialAccountId);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const account = accounts.find((a) => a.id === accountId);
  const { data: ledger } = useLedger(accountId || null);
  const pence = toPence(amount);
  const invalid = amount.trim() !== "" && pence === null;

  const save = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/rent/receipts", {
        accountId,
        amountMinor: pence,
        reference: reference.trim() || undefined,
        confirm: true,
        allocateOldestFirst: true,
        creditExcess: true,
      }),
    onSuccess: () => {
      toast({ title: "Receipt recorded and allocated" });
      onSaved();
      onClose();
    },
    onError: (e: Error) => toast({ variant: "destructive", title: e.message }),
  });
  const ready = !!account && pence !== null && !save.isPending;

  return (
    <Drawer
      onClose={onClose}
      kind="Payments"
      title="Record rent receipt"
      text="Pays the oldest unpaid charge first. Anything extra is kept as credit on the account, never as a deposit."
      footer={
        <>
          <button type="submit" form="rent-receipt-form" className="pp-btn is-teal" disabled={!ready}><Save aria-hidden /> {save.isPending ? "Saving…" : "Save receipt"}</button>
          <button type="button" className="pp-btn" onClick={onClose}>Cancel</button>
        </>
      }
    >
      <form
        id="rent-receipt-form"
        className="rent-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) save.mutate();
        }}
      >
        <div>
          <label htmlFor="receipt-account">Tenancy account</label>
          <AccountSelect id="receipt-account" value={accountId} accounts={accounts} onChange={setAccountId} />
          {account ? (
            <dl className="rent-mini">
              <div><dt>Arrears</dt><dd className={cn(account.arrearsMinor > 0 && "rent-late")}>{money(account.arrearsMinor)}</dd></div>
              <div><dt>Monthly rent</dt><dd>{money(account.monthlyRentMinor)}</dd></div>
              <div><dt>Oldest unpaid</dt><dd>{account.oldestDueDate ? day(account.oldestDueDate) : "None"}</dd></div>
            </dl>
          ) : null}
        </div>
        <div>
          <label htmlFor="receipt-amount">Amount</label>
          <div className={cn("rent-input", invalid && "is-bad")}>
            <span aria-hidden>£</span>
            <input id="receipt-amount" inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={invalid} aria-describedby="receipt-amount-error" />
          </div>
          <p id="receipt-amount-error" className="rent-error" role="alert">{invalid ? <><CircleAlert aria-hidden /> Enter an amount like 1,250.00</> : null}</p>
          {account ? (
            <div className="rent-chips">
              {account.monthlyRentMinor > 0 ? <button type="button" onClick={() => setAmount(typed(account.monthlyRentMinor))}>Monthly rent · {money(account.monthlyRentMinor)}</button> : null}
              {account.arrearsMinor > 0 ? <button type="button" onClick={() => setAmount(typed(account.arrearsMinor))}>Full arrears · {money(account.arrearsMinor)}</button> : null}
            </div>
          ) : null}
        </div>
        <div>
          <label htmlFor="receipt-reference">Reference <span>optional</span></label>
          <div className="rent-input">
            <input id="receipt-reference" autoComplete="off" maxLength={160} placeholder="As it appears on the bank statement" value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
          {account?.payerReference ? (
            <div className="rent-chips">
              <button type="button" onClick={() => setReference(account.payerReference!)}><Copy aria-hidden /> Use payer reference <span className="rent-mono">{account.payerReference}</span></button>
            </div>
          ) : null}
        </div>
        {account && pence ? (
          ledger ? <ReceiptPreview ledger={ledger} pence={pence} /> : <div className="pp-skeleton" style={{ height: 120 }} role="status" aria-label="Working out what this receipt will do" />
        ) : (
          <p className="rent-none"><Info aria-hidden /> Choose a tenancy account and enter an amount to save.</p>
        )}
      </form>
    </Drawer>
  );
}

/** What saving will do, worked out with the server's own rule. */
function ReceiptPreview({ ledger, pence }: { ledger: Ledger; pence: number }) {
  const open = ledger.charges
    .filter((charge) => ["scheduled", "due", "part_paid", "overdue"].includes(charge.status))
    .map((charge) => ({ ...charge, dueDate: new Date(charge.dueDate) }))
    .sort((a, b) => +a.dueDate - +b.dueDate);
  const lines = proposeOldestFirstAllocation(open, pence).map((line) => {
    const charge = open.find((c) => c.id === line.chargeId)!;
    return { charge, paid: line.amountMinor, settles: charge.allocatedMinor + line.amountMinor >= charge.amountMinor };
  });
  const full = lines.filter((line) => line.settles);
  const part = lines.find((line) => !line.settles);
  const today = new Date();
  const sum = (rows: typeof lines) => rows.reduce((total, line) => total + line.paid, 0);
  const credit = pence - sum(lines);
  const toArrears = sum(lines.filter((line) => line.charge.dueDate <= today && ["rent", "opening_balance"].includes(line.charge.type ?? "rent")));
  const arrears = Math.max(0, Number(ledger.balances.arrearsMinor || 0) - toArrears);
  return (
    <section className="rent-preview" aria-live="polite">
      <h3><ListChecks aria-hidden /> What this receipt will do</h3>
      <dl>
        {full.length ? (
          <div><dt>Pays off</dt><dd>{plural(full.length, "charge")}: {day(full[0].charge.dueDate)}{full.length > 1 ? ` to ${day(full[full.length - 1].charge.dueDate)}` : ""}</dd></div>
        ) : null}
        {part ? <div><dt>Part-pays</dt><dd>{day(part.charge.dueDate)} · {money(part.charge.allocatedMinor + part.paid)} of {money(part.charge.amountMinor)}</dd></div> : null}
        <div><dt>Arrears after</dt><dd className={arrears > 0 ? "rent-late" : "rent-good"}>{money(arrears)}</dd></div>
        {credit > 0 ? <div><dt>Kept as credit</dt><dd>{money(credit)}</dd></div> : null}
      </dl>
      {credit > 0 ? <p>The extra {money(credit)} stays on the account as unapplied credit. It is never treated as a deposit.</p> : null}
    </section>
  );
}

export function CaseDrawer({ caseId, accounts, onClose, onSaved, onOpenAccount }: {
  caseId: string;
  accounts: RentAccount[];
  onClose: () => void;
  onSaved: () => void;
  onOpenAccount: (accountId: string) => void;
}) {
  const { toast } = useToast();
  const { data, isLoading, refetch } = useQuery<{ case: any; events: any[] }>({
    queryKey: ["/api/rent/arrears", caseId],
    queryFn: () => getJson(`/api/rent/arrears/${caseId}`),
  });
  const [chosen, setChosen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const current: string = data?.case.status ?? "review_required";
  const status = chosen ?? current;
  const account = accounts.find((a) => a.id === data?.case.accountId);
  // The case's own figure is only refreshed by the background job; the account's is always current.
  const overdue = account?.arrearsMinor ?? data?.case.overdueMinor ?? 0;
  const oldest = account ? account.oldestDueDate : data?.case.oldestDueDate;
  const needsNote = status === "escalated" && !note.trim();
  const changed = status !== current || !!note.trim();

  const save = useMutation({
    mutationFn: () => apiRequest("POST", `/api/rent/arrears/${caseId}/events`, { eventType: "note", note: note.trim(), status }),
    onSuccess: async () => {
      toast({ title: "Case updated" });
      await refetch();
      setChosen(null);
      setNote("");
      onSaved();
    },
    onError: (e: Error) => toast({ variant: "destructive", title: e.message }),
  });

  const look = CASE_STATUS[current] ?? statusLook(current);
  return (
    <Drawer
      onClose={onClose}
      kind="Arrears case"
      title={account?.tenantName ?? "Arrears case"}
      text={`${account?.propertyName ? `${account.propertyName} · ` : ""}Operational case only — no automated eviction or fees`}
      footer={data ? (
        <>
          <button type="button" className="pp-btn is-teal" disabled={!changed || needsNote || save.isPending} onClick={() => save.mutate()}><Save aria-hidden /> {save.isPending ? "Saving…" : "Save case"}</button>
          <button type="button" className="pp-btn" onClick={onClose}>Cancel</button>
        </>
      ) : undefined}
    >
      {isLoading ? (
        <div role="status" aria-label="Loading case">{[120, 220].map((height) => <div key={height} className="pp-skeleton rent-gap" style={{ height }} />)}</div>
      ) : !data ? (
        <p className="rent-none">This case could not be loaded.</p>
      ) : (
        <>
          <div className={cn("rent-hero", overdue > 0 && "is-late")}>
            <p>Overdue balance</p>
            <b>{money(overdue)}</b>
            {oldest ? <p>Oldest due {day(oldest)} · {monthsAgo(oldest)}</p> : null}
            {account ? <button type="button" className="rent-link" onClick={() => onOpenAccount(account.id)}>View tenancy account<ChevronRight aria-hidden /></button> : null}
          </div>
          <section className="rent-form">
            <h3>Update the case</h3>
            <p className="rent-now">Now: <Tag look={look}>{look.label}</Tag></p>
            <div>
              <label htmlFor="case-status">Case status</label>
              <div className="pp-select rent-field">
                <Flag aria-hidden />
                <select id="case-status" value={status} onChange={(e) => setChosen(e.target.value)}>
                  {Object.entries(CASE_STATUS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <ChevronDown className="pp-chevron" aria-hidden />
              </div>
            </div>
            <div>
              <label htmlFor="case-note">Case note</label>
              <textarea id="case-note" className="rent-textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Agreed next action or reason for hold" />
              {needsNote ? <p className="rent-error"><CircleAlert aria-hidden /> Add a note to escalate this case.</p> : null}
            </div>
          </section>
          <section>
            <h3>History</h3>
            {data.events.length === 0 ? <p className="rent-none">Nothing recorded yet.</p> : (
              <ol className="rent-history">
                {data.events.map((event) => {
                  const to = event.metadataJson?.status;
                  return (
                    <li key={event.id}>
                      <p><b>{to ? `Status: ${CASE_STATUS[to]?.label ?? sentence(to)}` : sentence(event.eventType)}</b> · {moment(event.createdAt)}</p>
                      {event.note ? <p>{event.note}</p> : null}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </>
      )}
    </Drawer>
  );
}

export function MatchDrawer({ transactionId, transaction, accounts, onClose, onSaved }: {
  transactionId: string;
  transaction?: any;
  accounts: RentAccount[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [chosen, setChosen] = useState<string | null>(null);
  const accountId = chosen ?? transaction?.suggestedAccountId ?? "";
  const save = useMutation({
    mutationFn: () => apiRequest("POST", `/api/rent/reconciliation/${transactionId}/confirm`, { accountId }),
    onSuccess: () => {
      toast({ title: "Bank match confirmed" });
      onSaved();
      onClose();
    },
    onError: (e: Error) => toast({ variant: "destructive", title: e.message }),
  });
  return (
    <Drawer
      onClose={onClose}
      kind="Reconciliation"
      title="Confirm bank match"
      text="Check the tenancy before you confirm. This creates a confirmed receipt and pays the oldest charge first."
      footer={
        <>
          <button type="button" className="pp-btn is-teal" disabled={!accountId || save.isPending} onClick={() => save.mutate()}><Save aria-hidden /> {save.isPending ? "Saving…" : "Confirm match"}</button>
          <button type="button" className="pp-btn" onClick={onClose}>Cancel</button>
        </>
      }
    >
      {transaction ? (
        <dl className="rent-kvs">
          <div><dt>Amount</dt><dd>{money(transaction.amountMinor)}</dd></div>
          <div><dt>Date</dt><dd>{day(transaction.valueDate)}</dd></div>
          <div><dt>Reference</dt><dd>{transaction.reference || "None"}</dd></div>
        </dl>
      ) : null}
      <div className="rent-form">
        <div>
          <label htmlFor="match-account">Tenancy account</label>
          <AccountSelect id="match-account" value={accountId} accounts={accounts} onChange={setChosen} />
        </div>
      </div>
    </Drawer>
  );
}
