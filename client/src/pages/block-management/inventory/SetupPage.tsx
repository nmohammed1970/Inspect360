import { useRef, useState } from "react";
import { CircleAlert, CircleCheck, CloudOff, Download, FileUp, Loader2, RefreshCw, Save, Settings, ShieldCheck, Smartphone } from "lucide-react";
import { DEFAULT_ROLE_ACTIONS, DEFAULT_STOCK_SETTINGS, STOCK_ACTIONS, STOCK_ROLES, type StockAction, type StockRole, type StockSettings } from "@shared/stock";
import { plural } from "@/components/portal/PortalPage";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { offlineQueue, useOnlineStatus } from "@/lib/offlineQueue";
import { apiRequest } from "@/lib/queryClient";
import { Band, DataTable, Ready, StockPage, TabBar } from "./StockParts";
import { moment, num, saveFile, unit, useFilters, useStock, useStockCommand, type Stock } from "./stockUi";

type Tab = "rules" | "import" | "health";
const ROLES = (Object.keys(STOCK_ROLES) as StockRole[]).filter((r) => r !== "owner");

function Rules({ stock }: { stock: Stock }) {
  const { toast } = useToast();
  const kept = { ...DEFAULT_STOCK_SETTINGS, ...stock.ctx!.settings } as StockSettings;
  const [rights, setRights] = useState<Record<string, StockAction[]>>(() => Object.fromEntries(ROLES.map((r) => [r, kept.roleActions[r] ?? DEFAULT_ROLE_ACTIONS[r]])));
  const [limits, setLimits] = useState<Record<string, string>>(() => Object.fromEntries(ROLES.map((r) => [r, kept.approvalLimits[r] === undefined ? "" : kept.approvalLimits[r] === null ? "any" : String(kept.approvalLimits[r]! / 100)])));
  const [rest, setRest] = useState({ allowSelfApproval: kept.allowSelfApproval, countEveryDays: String(kept.countEveryDays), agedAfterDays: String(kept.agedAfterDays), ivyDrafts: kept.ivyDrafts, contractorsSeeAccess: kept.contractorsSeeAccess, escalationUserIds: kept.escalationUserIds });
  const [problem, setProblem] = useState("");
  const save = useStockCommand(() => toast({ title: "Rules saved" }));
  const tick = (role: StockRole, action: StockAction) => setRights({ ...rights, [role]: rights[role].includes(action) ? rights[role].filter((a) => a !== action) : [...rights[role], action] });
  const send = () => {
    const badLimit = ROLES.some((r) => limits[r] && limits[r] !== "any" && !/^\d{1,8}(\.\d{1,2})?$/.test(limits[r]));
    const badDays = !/^\d{1,4}$/.test(rest.countEveryDays) || !/^\d{1,3}$/.test(rest.agedAfterDays) || Number(rest.agedAfterDays) < 1;
    setProblem(badLimit ? "Approval limits must be amounts like 250 or 99.50." : badDays ? "Days must be whole numbers." : "");
    if (badLimit || badDays) return;
    save.mutate({ path: "/settings", method: "PUT", body: { ...rest, countEveryDays: Number(rest.countEveryDays), agedAfterDays: Number(rest.agedAfterDays), roleActions: rights, approvalLimits: { owner: null, ...Object.fromEntries(ROLES.filter((r) => limits[r] && r !== "contractor").map((r) => [r, limits[r] === "any" ? null : Math.round(Number(limits[r]) * 100)])) } } });
  };
  const check = (key: "allowSelfApproval" | "ivyDrafts" | "contractorsSeeAccess", label: string, hint: string) => <div className="st-full"><label className="st-check"><input type="checkbox" checked={rest[key]} onChange={(e) => setRest({ ...rest, [key]: e.target.checked })} data-testid={`setting-${key}`} /><span>{label}</span></label><p className="rent-small">{hint}</p></div>;
  const days = (key: "countEveryDays" | "agedAfterDays", label: string, hint: string) => <div><label htmlFor={key}>{label}</label><div className="rent-input"><input id={key} inputMode="numeric" value={rest[key]} onChange={(e) => setRest({ ...rest, [key]: e.target.value })} data-testid={`setting-${key}`} /></div><p className="rent-small">{hint}</p></div>;
  const team = stock.ctx!.people.filter((p) => p.role !== "contractor" && p.role !== "tenant");
  return (
    <>
      <Band icon={ShieldCheck} title="Who can do what" text="Owners can do everything. Contractors only ever see materials on their own jobs, and tenants see nothing.">
        <div className="rent-card st-scroll">
          <table className="st-rights" data-testid="table-rights">
            <thead><tr><th scope="col">Right</th>{ROLES.map((r) => <th key={r} scope="col">{STOCK_ROLES[r]}</th>)}</tr></thead>
            <tbody>
              {(Object.entries(STOCK_ACTIONS) as Array<[StockAction, string]>).map(([action, label]) => (
                <tr key={action}><td>{label}</td>{ROLES.map((r) => <td key={r}>{r === "contractor" && !DEFAULT_ROLE_ACTIONS.contractor.includes(action) ? "–" : <input type="checkbox" aria-label={`${STOCK_ROLES[r]}: ${label}`} checked={rights[r].includes(action)} onChange={() => tick(r, action)} />}</td>)}</tr>
              ))}
              <tr><td>Largest order they can approve (£)</td>{ROLES.map((r) => <td key={r}>{r === "contractor" ? "–" : <div className="rent-input" style={{ width: 100, height: 38, margin: "0 auto" }}><input aria-label={`${STOCK_ROLES[r]}: approval limit`} placeholder="None" value={limits[r]} onChange={(e) => setLimits({ ...limits, [r]: e.target.value.trim().toLowerCase() })} data-testid={`limit-${r}`} /></div>}</td>)}</tr>
            </tbody>
          </table>
        </div>
        <p className="rent-foot">Leave a limit blank to stop that role approving orders. Type “any” for no limit. Orders with an unknown price need someone with no limit.</p>
      </Band>
      <Band icon={Settings} title="Rules">
        <div className="rent-card"><div className="rent-form st-form">
          {check("allowSelfApproval", "People can approve their own orders, adjustments and counts", "Only for very small teams. It is safer to leave this off.")}
          {check("ivyDrafts", "IVY prepares draft orders when stock runs low", "Drafts always wait for a person. IVY never places an order.")}
          {check("contractorsSeeAccess", "Contractors can see how to get into a store they're collecting from", "Off means they ask you.")}
          {days("countEveryDays", "Days between stocktakes", "0 turns reminders off")}
          {days("agedAfterDays", "Days before unused stock is flagged", "Old reservations and unreturned materials")}
          <div className="st-full"><p className="st-legend" id="escalate">Tell first when an urgent job has no stock</p><div className="st-many" role="group" aria-labelledby="escalate">{team.map((p) => <label key={p.id}><input type="checkbox" checked={rest.escalationUserIds.includes(p.id)} onChange={(e) => setRest({ ...rest, escalationUserIds: e.target.checked ? [...rest.escalationUserIds, p.id] : rest.escalationUserIds.filter((id) => id !== p.id) })} />{p.name}</label>)}</div><p className="rent-small">If nobody is chosen, owners and maintenance admins are told.</p></div>
          {problem || save.error ? <p className="rent-warning is-bad st-full" role="alert"><CircleAlert aria-hidden /> {problem || save.error!.message}</p> : null}
          <div className="st-full"><button type="button" className="pp-btn is-teal" disabled={save.isPending} onClick={send} data-testid="button-save-rules"><Save aria-hidden /> Save rules</button></div>
        </div></div>
      </Band>
    </>
  );
}

function Import() {
  const { toast } = useToast();
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [result, setResult] = useState<any>(null);
  const input = useRef<HTMLInputElement>(null);
  const run = useStockCommand((r) => {
    setResult(r);
    if (r.committed) toast({ title: "Import finished" });
  });
  const choose = async (chosen?: File) => {
    if (!chosen) return;
    setResult(null);
    const csv = await chosen.text();
    setFile({ name: chosen.name, csv });
    run.mutate({ path: "/import", body: { csv, commit: false } });
  };
  return (
    <Band icon={FileUp} title="Import items and opening counts" text="Nothing is saved until you've seen the check and confirmed it.">
      <div className="st-buttons" style={{ marginTop: 0 }}>
        <button type="button" className="pp-btn" onClick={() => void saveFile("/import/template", "external-inventory-template.csv").catch((e) => toast({ variant: "destructive", title: "The download failed", description: e.message }))} data-testid="button-import-template"><Download aria-hidden /> Template</button>
        <button type="button" className="pp-btn is-teal" disabled={run.isPending} onClick={() => input.current?.click()}>{run.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <FileUp aria-hidden />} Choose a CSV file</button>
        <input ref={input} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1} aria-label="CSV file" data-testid="input-import" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {run.error ? <p className="rent-warning is-bad st-gap" role="alert"><CircleAlert aria-hidden /> {run.error.message}</p> : null}
      {result ? (
        <div className="st-gap" data-testid="import-result">
          <p className={result.badRows ? "rent-warning" : "rent-none"} role="status">{result.badRows ? <CircleAlert aria-hidden /> : <CircleCheck aria-hidden style={{ display: "inline", width: 16, height: 16, marginRight: 6 }} />}{result.committed ? `Imported from ${file?.name}` : `${file?.name}: ${plural(result.goodRows, "row")} ready${result.badRows ? `, ${result.badRows} to fix. Nothing can be imported until they are fixed.` : "."}`}</p>
          <dl className="st-figures"><div><dt>New items</dt><dd>{num(result.made.items)}</dd></div><div><dt>Reorder levels</dt><dd>{num(result.made.levels)}</dd></div><div><dt>Opening counts</dt><dd>{num(result.made.openings)}</dd></div></dl>
          {result.totals.length ? <p className="rent-foot">Totals: {result.totals.map((t: any) => `${t.sku} ${unit(t.usable, t.unit)}${t.quarantined ? ` and ${num(t.quarantined)} in quarantine` : ""}`).join(", ")}.</p> : null}
          {result.ignoredColumns.length ? <p className="rent-foot">Columns not used: {result.ignoredColumns.join(", ")}.</p> : null}
          {!result.committed && !result.badRows && result.goodRows ? <div className="st-buttons" style={{ marginBottom: 12 }}><button type="button" className="pp-btn is-teal" disabled={run.isPending} onClick={() => run.mutate({ path: "/import", body: { csv: file!.csv, commit: true } })} data-testid="button-import-commit">Import {plural(result.goodRows, "row")}</button></div> : null}
          <DataTable<any> rows={result.results.slice(0, 500)} rowKey={(r) => String(r.row)} empty={{ icon: FileUp, title: "The file has no rows", text: "" }} cols={[{ label: "Row", as: "main", cell: (r) => `${r.row}: ${r.sku || "no SKU"}` }, { label: "Result", cell: (r) => <b className={r.ok ? "rent-good" : "st-short"}>{r.ok ? "Ready" : "Fix this"}</b> }, { label: "What happens", as: "wide", cell: (r) => <>{r.actions.map((a: string) => <p key={a}>{a}</p>)}{r.messages.map((m: string) => <p key={m} className="rent-small">{m}</p>)}</> }]} />
        </div>
      ) : null}
    </Band>
  );
}

const COMMANDS: Record<string, string> = { issue: "Collect", consume: "Use", return: "Return", receive: "Receive", need: "Ask for materials", count: "Stocktake" };

/** Work kept on this device, and work the server couldn't post as it stood. */
function Offline() {
  const { user } = useAuth();
  const { toast } = useToast();
  const online = useOnlineStatus();
  const [, redraw] = useState(0);
  const [busy, setBusy] = useState(false);
  const drafts = useStock<any[]>("/drafts");
  const settle = useStockCommand((r) => toast({ title: r.status === "posted" ? "Posted" : r.status === "discarded" ? "Discarded" : "It still can't be posted" }));
  const here = offlineQueue.getQueue().flatMap((e) => (e.type === "stock" && !e.synced && e.userId === user?.id ? [e] : []));
  const sendNow = async () => {
    setBusy(true);
    offlineQueue.retryAll();
    await offlineQueue.syncAll(apiRequest);
    setBusy(false);
    void drafts.refetch();
  };
  return (
    <>
      <Band icon={Smartphone} title="On this device" text="Recorded without a connection and not posted yet." action={here.length ? <button type="button" className="pp-btn is-teal" disabled={!online || busy} onClick={() => void sendNow()}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />} Send now</button> : null}>
        <DataTable<any> rows={here} rowKey={(e) => e.id} empty={{ icon: CloudOff, title: "Nothing is waiting", text: "Work you record offline is kept here until it is sent." }} cols={[{ label: "What", as: "main", cell: (e) => e.label }, { label: "Type", cell: (e) => COMMANDS[e.command] }, { label: "Recorded", cell: (e) => moment(e.timestamp) }, { label: "Tries", num: true, cell: (e) => e.attempts }, { label: "", as: "go", cell: (e) => <div className="st-row-actions"><button type="button" className="pp-btn is-delete" onClick={() => { if (window.confirm(`Remove “${e.label}”? It was never posted and can't be recovered.`)) { offlineQueue.remove(e.id); redraw((n) => n + 1); } }}>Remove</button></div> }]} />
      </Band>
      <Band icon={CloudOff} title="Needs a decision" text="Stock had changed by the time these arrived, so they weren't posted.">
        {settle.error ? <p className="rent-warning is-bad" role="alert"><CircleAlert aria-hidden /> {settle.error.message}</p> : null}
        <Ready query={drafts}>{(rows) => <DataTable<any> testId="table-drafts" rows={rows} rowKey={(d) => d.id} empty={{ icon: CircleCheck, title: "Nothing to sort out", text: "" }} cols={[{ label: "What", as: "main", cell: (d) => <><p>{d.label ?? COMMANDS[d.command]}</p><p className="rent-small">{d.createdByName}, {moment(d.capturedAt ?? d.createdAt)}</p></> }, { label: "Problem", as: "wide", cell: (d) => d.problem }, { label: "", as: "go", cell: (d) => <div className="st-row-actions"><button type="button" className="pp-btn is-teal" disabled={settle.isPending} onClick={() => settle.mutate({ path: `/drafts/${d.id}/retry` })}>Try again</button><button type="button" className="pp-btn is-delete" disabled={settle.isPending} onClick={() => settle.mutate({ path: `/drafts/${d.id}/discard` })}>Discard</button></div> }]} />}</Ready>
      </Band>
    </>
  );
}

function Health({ stock }: { stock: Stock }) {
  const query = useStock<any>("/health");
  const retry = useStockCommand(() => undefined);
  const mayRetry = ["owner", "maintenance_admin"].includes(stock.ctx!.role);
  return (
    <Band icon={RefreshCw} title="Background checks" text="Alerts, reminders and IVY hear about stock changes from here.">
      <Ready query={query}>{(data) => (
        <>
          <p className="rent-foot">{data.lastSweep ? `Stock was last checked on ${moment(data.lastSweep)}.` : "Stock hasn't been checked yet. It runs every few minutes while the server is on."}</p>
          {retry.error ? <p className="rent-warning is-bad" role="alert"><CircleAlert aria-hidden /> {retry.error.message}</p> : null}
          <DataTable<any> testId="table-health" rows={data.failed} rowKey={(f) => f.id} empty={{ icon: CircleCheck, title: "Every alert has gone out", text: "" }} cols={[{ label: "Message", as: "main", cell: (f) => <><p>{f.eventType.replace(/[._]/g, " ")}</p><p className="rent-small">{moment(f.at)}</p></> }, { label: "Status", cell: (f) => (f.status === "dead_letter" ? "Stopped trying" : "Trying again") }, { label: "Tries", num: true, cell: (f) => num(f.attempts) }, { label: "Reason", as: "wide", cell: (f) => f.error }, { label: "", as: "go", cell: (f) => (mayRetry ? <div className="st-row-actions"><button type="button" className="pp-btn is-soft" disabled={retry.isPending} onClick={() => retry.mutate({ path: `/health/${f.id}/retry` })}>Try again</button></div> : null) }]} />
        </>
      )}</Ready>
    </Band>
  );
}

export default function SetupPage() {
  const filters = useFilters();
  return (
    <StockPage title="Setup" sub="Rights, rules, imports and anything that needs sorting out.">
      {(stock) => {
        const owner = stock.ctx!.role === "owner";
        const imports = stock.can("inventory.manage_catalogue") && stock.can("inventory.manage_locations") && stock.can("inventory.policy.manage");
        const tabs = ([["rules", "Rights and rules", owner], ["import", "Import", imports], ["health", "Sync and alerts", true]] as const).filter((t) => t[2]).map(([value, label]) => ({ value, label }));
        const tab: Tab = tabs.find((t) => t.value === filters.get("tab"))?.value ?? tabs[0].value;
        return (
          <div className="st-gap">
            <TabBar<Tab> label="Setup" value={tab} onChange={(value) => filters.set({ tab: value })} tabs={tabs} />
            {tab === "rules" ? <Rules stock={stock} /> : tab === "import" ? <Import /> : <><Offline />{stock.can("inventory.audit.view") ? <Health stock={stock} /> : null}</>}
          </div>
        );
      }}
    </StockPage>
  );
}
