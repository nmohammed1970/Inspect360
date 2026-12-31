import { useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, CircleAlert, CircleCheck, CloudOff, ImagePlus, Loader2, X } from "lucide-react";
import { toMilli } from "@shared/stock";
import { Drawer } from "@/components/portal/Drawer";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { fileUploadSync } from "@/lib/fileUploadSync";
import { isKeptPhoto, offlineQueue, useOnlineStatus } from "@/lib/offlineQueue";
import { cn } from "@/lib/utils";
import { num, useStockCommand } from "./stockUi";

export type Option = { value: string; label: string; hint?: string };
export type Values = Record<string, any>;
export type Field = {
  name: string;
  label: string;
  kind?: "text" | "qty" | "money" | "whole" | "date" | "area" | "select" | "pick" | "check" | "files" | "many" | "words";
  options?: Option[];
  optional?: boolean;
  /** Half the width, next to the one after it. */
  half?: boolean;
  hint?: ReactNode;
  prefix?: string;
  max?: number;
  /** Allows zero in a quantity. */
  zero?: boolean;
  /** Called with the new value, to fill in other fields. */
  then?: (value: any) => Values;
};

/** A list that is searched by typing. */
export function Picker({ id, value, options, onChange, placeholder = "Type to search", invalid, testId }: { id: string; value: string; options: Option[]; onChange: (value: string) => void; placeholder?: string; invalid?: boolean; testId?: string }) {
  const [text, setText] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const listId = useId();
  const chosen = options.find((o) => o.value === value);
  const words = (text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const found = options.filter((o) => words.every((w) => `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(w)));
  const shown = found.slice(0, 40);
  const choose = (option?: Option) => {
    if (option) onChange(option.value);
    setText(null);
  };
  return (
    <div className="st-picker">
      <div className={cn("rent-input", invalid && "is-bad")}>
        <input
          id={id} role="combobox" aria-expanded={text !== null} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={text !== null && shown[active] ? `${listId}-${active}` : undefined} aria-invalid={invalid}
          autoComplete="off" placeholder={placeholder} data-testid={testId}
          value={text ?? (chosen ? `${chosen.label}${chosen.hint ? ` (${chosen.hint})` : ""}` : "")}
          onFocus={(e) => { setText(""); setActive(0); e.target.select(); }}
          onBlur={() => setText(null)}
          onChange={(e) => { setText(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (text === null) setText("");
              setActive((i) => Math.max(0, Math.min(shown.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
            } else if (e.key === "Enter" && text !== null) {
              e.preventDefault();
              choose(shown[active]);
            } else if (e.key === "Escape" && text !== null) {
              e.stopPropagation();
              setText(null);
            }
          }}
        />
        {value ? <button type="button" className="st-clear" aria-label="Clear" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(""); setText(null); }}><X aria-hidden /></button> : <ChevronDown className="st-chevron" aria-hidden />}
      </div>
      {text !== null ? (
        <ul id={listId} role="listbox" className="st-options">
          {shown.map((option, i) => (
            <li key={option.value} id={`${listId}-${i}`} role="option" aria-selected={option.value === value} className={cn(i === active && "is-active")} onMouseDown={(e) => { e.preventDefault(); choose(option); }} onMouseEnter={() => setActive(i)}>
              <span>{option.label}</span>{option.hint ? <small>{option.hint}</small> : null}
            </li>
          ))}
          {!shown.length ? <li className="is-none">{options.length ? "Nothing matches" : "Nothing to choose from yet"}</li> : null}
          {found.length > shown.length ? <li className="is-none">{found.length - shown.length} more. Keep typing to narrow it down.</li> : null}
        </ul>
      ) : null}
    </div>
  );
}

function Files({ id, value, onChange, max = 6 }: { id: string; value: string[]; onChange: (urls: string[]) => void; max?: number }) {
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const urls = [...value];
    for (const file of Array.from(files).slice(0, max - value.length)) {
      const result = await fileUploadSync.uploadFile(file);
      if (result.success && result.url) urls.push(result.url);
      else toast({ variant: "destructive", title: `${file.name} didn't upload`, description: result.error });
    }
    onChange(urls);
    setBusy(false);
  };
  return (
    <div className="st-files">
      {value.map((url, i) => (
        <span key={url}>{url.startsWith("offline://") ? "Saved here" : <img src={url} alt={`Evidence ${i + 1}`} />}<button type="button" aria-label={`Remove evidence ${i + 1}`} onClick={() => onChange(value.filter((u) => u !== url))}><X aria-hidden /></button></span>
      ))}
      {value.length < max ? (
        <label htmlFor={id}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : <ImagePlus aria-hidden />}<span>{busy ? "Uploading" : "Add photo"}</span>
          <input id={id} type="file" accept="image/*" multiple={max > 1} disabled={busy} onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
        </label>
      ) : null}
    </div>
  );
}

function Input({ field, id, value, invalid, onChange }: { field: Field; id: string; value: any; invalid: boolean; onChange: (value: any) => void }) {
  const kind = field.kind ?? "text";
  const testId = `field-${field.name}`;
  if (kind === "select") {
    return (
      <div className={cn("pp-select rent-field", invalid && "is-bad")}>
        <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} data-testid={testId}>
          {field.optional || !value ? <option value="">{field.optional ? "None" : "Choose"}</option> : null}
          {field.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <ChevronDown className="pp-chevron" aria-hidden />
      </div>
    );
  }
  if (kind === "pick") return <Picker id={id} value={value ?? ""} options={field.options ?? []} onChange={onChange} invalid={invalid} testId={testId} />;
  if (kind === "files") return <Files id={id} value={value ?? []} onChange={onChange} max={field.max} />;
  if (kind === "many") {
    const chosen: string[] = value ?? [];
    return (
      <div className="st-many" role="group" aria-labelledby={`${id}-label`}>
        {field.options?.map((o) => (
          <label key={o.value}><input type="checkbox" checked={chosen.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...chosen, o.value] : chosen.filter((v) => v !== o.value))} />{o.label}</label>
        ))}
        {!field.options?.length ? <p className="rent-small">Nothing to choose from yet</p> : null}
      </div>
    );
  }
  if (kind === "area") return <textarea id={id} className="rent-textarea" rows={3} maxLength={field.max ?? 1000} value={value ?? ""} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} data-testid={testId} />;
  const number = kind === "qty" || kind === "money" || kind === "whole";
  return (
    <div className={cn("rent-input", invalid && "is-bad")}>
      {field.prefix ? <span aria-hidden>{field.prefix}</span> : null}
      <input id={id} type={kind === "date" ? "date" : "text"} inputMode={kind === "whole" ? "numeric" : number ? "decimal" : undefined} maxLength={number ? 16 : field.max ?? 200} autoComplete="off" value={value ?? ""} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} aria-describedby={`${id}-help`} data-testid={testId} />
    </div>
  );
}

function problemWith(field: Field, value: any): string | null {
  const text = typeof value === "string" ? value.trim() : value;
  const empty = text === "" || text === null || text === undefined || (Array.isArray(text) && !text.length);
  if (field.kind === "check") return null;
  if (empty) return field.optional ? null : field.kind === "select" || field.kind === "pick" || field.kind === "many" ? "Choose one" : "Fill this in";
  if (field.kind === "qty") {
    const milli = toMilli(text);
    if (milli === null || milli < 0 || (!field.zero && milli === 0)) return field.zero ? "Enter zero or more" : "Enter a number above zero";
  }
  if (field.kind === "money" && !/^\d{1,9}(\.\d{1,4})?$/.test(String(text))) return "Enter an amount like 12.50";
  if (field.kind === "whole" && !/^\d{1,5}$/.test(String(text))) return "Enter a whole number";
  return null;
}

/** Empty text becomes null and everything else is sent as typed: the server keeps the exact decimals. */
export function clean(values: Values, fields: Field[]) {
  const out: Values = {};
  for (const field of fields) {
    const value = values[field.name];
    if (field.kind === "check") out[field.name] = !!value;
    else if (field.kind === "many" || field.kind === "files") out[field.name] = value ?? [];
    else if (field.kind === "words") out[field.name] = String(value ?? "").split(",").map((w) => w.trim()).filter(Boolean);
    else if (value === undefined || value === null || value === "") out[field.name] = null;
    else out[field.name] = field.kind === "whole" ? Number(value) : typeof value === "string" ? value.trim() : value;
  }
  return out;
}

export type StockFormProps = {
  onClose: () => void;
  kind: string;
  title: string;
  text: ReactNode;
  initial?: Values;
  fields: (values: Values) => Field[];
  path: string | ((values: Values) => string);
  method?: "POST" | "PUT";
  /** Changes what is sent. By default, the visible fields. */
  body?: (cleaned: Values, values: Values) => Values;
  submit: string;
  danger?: boolean;
  /** What the person checks before it is posted. Leave out for harmless changes. */
  confirm?: (values: Values) => Array<[string, ReactNode]>;
  /** Shown under the fields while they are filled in. */
  preview?: (values: Values) => ReactNode;
  done?: string;
  onDone?: (result: any) => void;
  /** Lets it be captured without a connection, to be checked and posted later. */
  offline?: { command: "issue" | "consume" | "return" | "receive" | "need"; extra?: Values; label: (values: Values) => string };
};

/** One form in a drawer: fill in, check, post, then see the new figures. */
export function StockForm({ onClose, kind, title, text, initial = {}, fields, path, method, body, submit, danger, confirm, preview, done, onDone, offline }: StockFormProps) {
  const formId = useId();
  const { toast } = useToast();
  const { user } = useAuth();
  const online = useOnlineStatus();
  const [values, setValues] = useState<Values>(initial);
  const [tried, setTried] = useState(false);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<any>(null);
  const bodyRef = useRef<HTMLFormElement>(null);
  const shown = fields(values);
  const problems = Object.fromEntries(shown.map((f) => [f.name, problemWith(f, values[f.name])]));
  const command = useStockCommand((r) => {
    onDone?.(r);
    if (r?.balance || confirm) setResult(r);
    else {
      toast({ title: done ?? "Saved" });
      onClose();
    }
  });
  const send = () => {
    const payload = body ? body(clean(values, shown), values) : clean(values, shown);
    const kept = Object.values(payload).flat().some(isKeptPhoto);
    if ((!online || kept) && offline && user) {
      offlineQueue.enqueueStock({ userId: user.id, command: offline.command, payload: { ...offline.extra, ...payload }, label: offline.label(values) });
      toast({ title: "Saved on this device, not posted yet", description: "It will be checked and posted when you're back online." });
      onClose();
      return;
    }
    if (kept) return void toast({ variant: "destructive", title: "A photo hasn't uploaded", description: "Remove it and add it again now you're connected." });
    command.mutate({ path: typeof path === "function" ? path(values) : path, body: payload, method });
  };
  const next = () => {
    setTried(true);
    const first = shown.find((f) => problems[f.name]);
    if (first) return bodyRef.current?.querySelector<HTMLElement>(`[id="${formId}-${first.name}"]`)?.focus();
    if (confirm && !checking) return setChecking(true);
    send();
  };
  const blocked = !online && !offline;

  if (result) {
    const b = result.balance;
    return (
      <Drawer onClose={onClose} kind={kind} title={done ?? "Done"} text="It has been recorded in the movement history." footer={<button type="button" className="pp-btn is-teal st-wide" onClick={onClose} data-testid="button-stock-close">Close</button>}>
        <section className="rent-preview" role="status" data-testid="stock-result">
          <h3><CircleCheck aria-hidden /> {b ? "Stock here now" : "Recorded"}</h3>
          <dl>
            {b ? <><div><dt>On hand</dt><dd>{num(b.usable + b.quarantined)}</dd></div>{b.quarantined ? <div><dt>In quarantine</dt><dd>{num(b.quarantined)}</dd></div> : null}<div><dt>Reserved</dt><dd>{num(b.reserved)}</dd></div><div><dt>Free</dt><dd>{num(Math.round((b.usable - b.reserved) * 1000) / 1000)}</dd></div></> : null}
            {result.number ? <div><dt>Order</dt><dd>{result.number}</dd></div> : null}
            {result.operationId ? <div><dt>Reference</dt><dd className="rent-mono">{(result.movementId ?? result.id ?? result.operationId).slice(0, 8)}</dd></div> : null}
          </dl>
        </section>
      </Drawer>
    );
  }
  return (
    <Drawer
      onClose={onClose} kind={kind} title={checking ? "Check before you confirm" : title} text={checking ? title : text}
      footer={
        <>
          <button type="submit" form={formId} className={cn("pp-btn", danger ? "is-delete" : "is-teal")} disabled={command.isPending || blocked} data-testid="button-stock-submit">
            {command.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} {command.isPending ? "Saving…" : confirm && !checking ? "Continue" : !online && offline ? "Save on this device" : submit}
          </button>
          <button type="button" className="pp-btn" onClick={() => (checking ? setChecking(false) : onClose())}>{checking ? "Go back" : "Cancel"}</button>
        </>
      }
    >
      <form id={formId} ref={bodyRef} className="rent-form st-form" noValidate onSubmit={(e) => { e.preventDefault(); if (!command.isPending && !blocked) next(); }}>
        {blocked ? <p className="rent-warning st-full"><CloudOff aria-hidden /> You're offline. This needs a connection.</p> : null}
        {!online && offline ? <p className="rent-warning st-full"><CloudOff aria-hidden /> You're offline. This will be kept on this device and isn't posted until you reconnect. Stock could have changed by then.</p> : null}
        {checking ? (
          <dl className="rent-kvs st-full">{confirm!(values).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        ) : shown.map((field) => {
          const id = `${formId}-${field.name}`;
          const problem = tried ? problems[field.name] : null;
          const change = (value: any) => setValues((now) => ({ ...now, [field.name]: value, ...field.then?.(value) }));
          if (field.kind === "check") {
            return (
              <div key={field.name} className="st-full">
                <label className="st-check" htmlFor={id}><input id={id} type="checkbox" checked={!!values[field.name]} onChange={(e) => change(e.target.checked)} data-testid={`field-${field.name}`} /><span>{field.label}</span></label>
                {field.hint ? <p className="rent-small">{field.hint}</p> : null}
              </div>
            );
          }
          return (
            <div key={field.name} className={field.half ? undefined : "st-full"}>
              <label htmlFor={id} id={`${id}-label`}>{field.label}{field.optional ? <span>optional</span> : null}</label>
              <Input field={field} id={id} value={values[field.name]} invalid={!!problem} onChange={change} />
              <div id={`${id}-help`}>
                {problem ? <p className="rent-error" role="alert"><CircleAlert aria-hidden /> {problem}</p> : null}
                {field.hint ? <p className="rent-small">{field.hint}</p> : null}
              </div>
            </div>
          );
        })}
        {!checking && preview ? <div className="st-full">{preview(values)}</div> : null}
        {command.error ? <p className="rent-warning is-bad st-full" role="alert" data-testid="stock-error"><CircleAlert aria-hidden /> {command.error.message}</p> : null}
      </form>
    </Drawer>
  );
}
