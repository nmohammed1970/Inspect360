import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2, Loader2 } from "lucide-react";
import { ENQUIRY_SECTORS } from "@shared/billingCatalogSchema";
import type { Organization } from "@shared/schema";
import { ENTERPRISE_MIN_CREDITS, ENTERPRISE_MIN_UNITS } from "@shared/managedUnitPricing";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { formatCount, postJson, readUnits } from "@/lib/billing";
import type { ApiError } from "@/lib/queryClient";
import { dialogContentBase, dialogFooterSticky, formGrid2 } from "@/lib/responsive";

export const SECTOR_LABELS: Record<(typeof ENQUIRY_SECTORS)[number], string> = {
  build_to_rent: "Build to rent",
  lettings: "Lettings",
  pbsa: "Student accommodation (PBSA)",
  housing: "Housing association or council",
  block_management: "Block management",
  hmo: "HMO",
  other: "Other",
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  quantity: number | null;
  kind?: "units" | "inspection_credits";
};

const EMPTY = { name: "", company: "", email: "", phone: "", jobTitle: "", units: "", sector: "", challenges: "", website: "" };
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

export function EnterpriseEnquiryDialog({ open, onOpenChange, quantity, kind = "units" }: Props) {
  const { user } = useAuth();
  const { data: organization } = useQuery<Organization>({
    queryKey: ["/api/organizations", user?.organizationId],
    enabled: open && Boolean(user?.organizationId),
  });
  const company = organization?.brandingName || organization?.name || "";
  const phone = organization?.brandingPhone || "";
  const [form, setForm] = useState(EMPTY);
  const [marketing, setMarketing] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** The same key is sent on every retry, so one form is one enquiry. */
  const submissionKey = useRef(newKey());
  const formRef = useRef<HTMLFormElement>(null);
  const minimum = kind === "units" ? ENTERPRISE_MIN_UNITS : ENTERPRISE_MIN_CREDITS;

  const send = useMutation<{ reference: string }, ApiError>({
    mutationFn: () =>
      postJson("/api/billing/enterprise/enquiries", {
        ...form,
        units: readUnits(form.units),
        kind,
        marketingConsent: marketing,
        submissionKey: submissionKey.current,
      }),
    onError: (error) => setErrors(error.fields ?? {}),
  });

  // Start from what is already known each time it opens.
  useEffect(() => {
    if (!open) return;
    if (send.isSuccess) {
      send.reset();
      submissionKey.current = newKey();
    }
    setErrors({});
    setForm((f) => ({
      ...f,
      name: f.name || [user?.firstName, user?.lastName].filter(Boolean).join(" "),
      email: f.email || user?.email || "",
      units: quantity ? String(quantity) : f.units,
    }));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // The company details from Settings can arrive after the form opens. Keep anything already typed.
  useEffect(() => {
    if (open) setForm((f) => ({ ...f, company: f.company || company, phone: f.phone || phone }));
  }, [open, company, phone]);

  useEffect(() => {
    if (Object.keys(errors).length) formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [errors]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!form.name.trim()) found.name = "Enter your name";
    if (!form.company.trim()) found.company = "Enter your company";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) found.email = "Enter a valid work email";
    if ((readUnits(form.units) ?? 0) < minimum) found.units = `Enter ${formatCount(minimum)} or more`;
    if (!form.sector) found.sector = "Choose a sector";
    setErrors(found);
    if (!Object.keys(found).length) send.mutate();
  }

  const field = (name: keyof typeof EMPTY) => ({
    id: `enquiry-${name}`,
    value: form[name],
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `enquiry-${name}-error` : undefined,
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [name]: e.target.value })),
  });
  const problem = (name: string) =>
    errors[name] ? <p id={`enquiry-${name}-error`} className="text-sm text-destructive">{errors[name]}</p> : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={dialogContentBase} data-testid="dialog-enquiry">
        {send.isSuccess ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden /> Enquiry received
              </DialogTitle>
              <DialogDescription>
                Your reference is <strong className="text-foreground" data-testid="enquiry-reference">{send.data.reference}</strong>. Our sales team will contact you at {form.email}. Nothing has been charged and your current plan has not changed.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button onClick={() => onOpenChange(false)}>Close</Button>
            </DialogFooter>
          </>
        ) : (
          <form ref={formRef} onSubmit={submit} noValidate className="space-y-4">
            <DialogHeader>
              <DialogTitle>{kind === "units" ? "Request an enterprise consultation" : "Request a credit quotation"}</DialogTitle>
              <DialogDescription>
                {kind === "units"
                  ? "Tell us about your portfolio. Sending this does not change your plan or charge you."
                  : `Tell us how many AI inspection credits you need. We quote for ${formatCount(minimum)} or more.`}
              </DialogDescription>
            </DialogHeader>
            <div className={formGrid2}>
              <div className="space-y-1.5">
                <Label htmlFor="enquiry-name">Name</Label>
                <Input {...field("name")} autoComplete="name" maxLength={160} />
                {problem("name")}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="enquiry-company">Company</Label>
                <Input {...field("company")} autoComplete="organization" maxLength={200} />
                {problem("company")}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="enquiry-email">Work email</Label>
                <Input {...field("email")} type="email" autoComplete="email" maxLength={254} />
                {problem("email")}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="enquiry-phone">Phone (optional)</Label>
                <Input {...field("phone")} type="tel" autoComplete="tel" maxLength={40} />
                {problem("phone")}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="enquiry-jobTitle">Job title (optional)</Label>
                <Input {...field("jobTitle")} autoComplete="organization-title" maxLength={120} />
                {problem("jobTitle")}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="enquiry-units">{kind === "units" ? "Units you manage" : "AI inspection credits"}</Label>
                <Input {...field("units")} inputMode="numeric" maxLength={7} data-testid="enquiry-units" />
                {problem("units")}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="enquiry-sector">Sector</Label>
              <Select value={form.sector} onValueChange={(sector) => setForm((f) => ({ ...f, sector }))}>
                <SelectTrigger id="enquiry-sector" aria-invalid={Boolean(errors.sector)} data-testid="enquiry-sector">
                  <SelectValue placeholder="Choose a sector" />
                </SelectTrigger>
                <SelectContent>
                  {ENQUIRY_SECTORS.map((sector) => (
                    <SelectItem key={sector} value={sector}>{SECTOR_LABELS[sector]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {problem("sector")}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="enquiry-challenges">What would you like to improve? (optional)</Label>
              <Textarea {...field("challenges")} rows={3} maxLength={4000} />
              <p className="text-xs text-muted-foreground">Please leave out personal details about tenants or properties.</p>
              {problem("challenges")}
            </div>
            <div className="hidden" aria-hidden>
              <label htmlFor="enquiry-website">Website</label>
              <input {...field("website")} tabIndex={-1} autoComplete="off" />
            </div>
            <p className="text-sm text-muted-foreground">
              We use these details to answer your enquiry and to prepare a proposal if you want one.
            </p>
            <div className="flex items-start gap-2">
              <Checkbox id="enquiry-marketing" className="mt-0.5" checked={marketing} onCheckedChange={(v) => setMarketing(v === true)} />
              <Label htmlFor="enquiry-marketing" className="font-normal leading-snug">
                Also send me Inspect360 product news. This is optional and you can unsubscribe at any time.
              </Label>
            </div>
            {send.isError && !Object.keys(errors).length ? (
              <p role="alert" className="text-sm text-destructive">{send.error.message}</p>
            ) : null}
            <DialogFooter className={dialogFooterSticky}>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="submit" disabled={send.isPending} data-testid="button-send-enquiry">
                {send.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
                Send enquiry
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
