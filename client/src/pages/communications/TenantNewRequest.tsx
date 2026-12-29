import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  AlertTriangle,
  FileText,
  Home,
  Info,
  Lock,
  MessageCircle,
  Pencil,
  Plus,
  PoundSterling,
  Send,
  SquarePlus,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Organization } from "@shared/schema";
import {
  TenantBand,
  TenantEmpty,
  TenantPage,
  TenantPageHeader,
} from "@/components/tenant/tenantUi";

const SHORTCUTS = [
  {
    key: "maintenance",
    label: "Repair / maintenance",
    detail: "Something broken or not working",
    icon: Wrench,
    bg: "#DCE5F0",
    fg: "#013765",
  },
  {
    key: "rent_payments",
    label: "Rent & payments",
    detail: "Charges, payments, arrears",
    icon: PoundSterling,
    bg: "#FCDDDF",
    fg: "#B91C22",
  },
  {
    key: "tenancy",
    label: "Tenancy",
    detail: "Lease, deposit, moving out",
    icon: FileText,
    bg: "#E5E2FC",
    fg: "#433AA8",
  },
  {
    key: "general",
    label: "General",
    detail: "Anything else",
    icon: MessageCircle,
    bg: "#E3E8EF",
    fg: "#3E5372",
  },
];

type TenancyPayload = {
  tenancy?: { id: string; propertyId: string } | null;
  property?: { id: string; name?: string; address?: string } | null;
  block?: { id: string; name?: string } | null;
} | null;

export default function TenantNewRequest() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { user } = useAuth();
  const [shortcut, setShortcut] = useState("general");
  const [repairType, setRepairType] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [tenancyId, setTenancyId] = useState("");
  const [discardOpen, setDiscardOpen] = useState(false);
  const [sent, setSent] = useState(false);

  const { data: organization } = useQuery<Organization>({
    queryKey: ["/api/organizations", user?.organizationId],
    enabled: !!user?.organizationId,
  });

  const tenancyQuery = useQuery<TenancyPayload>({
    queryKey: ["/api/tenant/tenancy"],
  });

  const { data: repairTypes } = useQuery<Array<{ name: string }>>({
    queryKey: ["/api/tenant/maintenance-categories"],
    enabled: shortcut === "maintenance",
    retry: false,
  });

  useEffect(() => {
    const t = tenancyQuery.data;
    if (!t?.tenancy) return;
    setTenancyId(t.tenancy.id);
    setPropertyId(t.property?.id || t.tenancy.propertyId || "");
  }, [tenancyQuery.data]);

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/communications/tenant/cases", {
        subject,
        body,
        shortcut,
        categoryKey: shortcut,
        repairType: shortcut === "maintenance" ? repairType || undefined : undefined,
        propertyId: propertyId || undefined,
        tenancyId: tenancyId || undefined,
        blockId: tenancyQuery.data?.block?.id || undefined,
      });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/communications/tenant/cases"] });
      queryClient.invalidateQueries({ queryKey: ["/api/tenant/maintenance-requests"] });
      toast({ title: "Request submitted" });
      setSent(true);
      const caseId = data?.case?.id;
      window.setTimeout(() => {
        if (caseId) setLocation(`/tenant/requests/${caseId}`);
        else setLocation("/tenant/requests");
      }, 900);
    },
    onError: (e: Error) =>
      toast({ variant: "destructive", title: "Error", description: e.message }),
  });

  const dirty = Boolean(subject.trim() || body.trim());
  const canSubmit = Boolean(subject.trim() && body.trim());
  const propertyLabel =
    tenancyQuery.data?.property?.name ||
    tenancyQuery.data?.property?.address ||
    "Your property";

  const leave = () => setLocation("/tenant/requests");

  const onCancel = () => {
    if (!dirty) {
      leave();
      return;
    }
    setDiscardOpen(true);
  };

  if (sent) {
    return (
      <TenantPage>
        <TenantEmpty
          title="Request sent"
          description="Your property manager will reply soon. You can track it in My Requests."
        />
      </TenantPage>
    );
  }

  return (
    <TenantPage>
      <TenantPageHeader
        title="New Request"
        subtitle="Tell us what you need help with"
        icon={<SquarePlus className="h-5 w-5" />}
      />

      <div className="tp-warn" role="note">
        <div className="tp-warn-icon">
          <AlertTriangle className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold" style={{ color: "#5C3600" }}>
            In an emergency, don't wait for a reply
          </p>
          <p className="mt-1 text-sm">
            {organization?.communicationsEmergencyGuidance ||
              "If there is an immediate danger (gas leak, fire, flood), leave the property if needed and contact emergency services before waiting for a reply."}
          </p>
        </div>
      </div>

      <TenantBand
        icon={<Plus className="h-5 w-5" />}
        title="Your request"
        subtitle="Goes straight to your property manager"
        tone="navy"
      >
        <form
          className="tp-card"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSubmit) createMutation.mutate();
          }}
        >
          <div className="tp-card-head">
            <div className="tp-card-icon tone-teal">
              <Pencil className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="tp-card-title">Request details</p>
              <p className="tp-subtitle">
                Fields marked <span className="tp-req">*</span> are required
              </p>
            </div>
          </div>

          <div className="tp-fld">
            <span className="tp-lab">Property / tenancy</span>
            <div className="tp-ro">
              <Home className="h-4 w-4" style={{ color: "#027A74" }} />
              <span className="min-w-0 flex-1">
                {tenancyQuery.isLoading
                  ? "Loading…"
                  : tenancyQuery.data?.tenancy
                    ? propertyLabel
                    : "No active tenancy on file — you can still submit a general request."}
              </span>
              <Lock className="h-4 w-4" style={{ color: "#62748B" }} />
            </div>
            <p className="tp-help">Linked to your tenancy</p>
          </div>

          <div className="tp-fld">
            <span className="tp-lab">
              What is this about? <span className="tp-req">*</span>
            </span>
            <div className="tp-cats" role="radiogroup" aria-label="What is this about?">
              {SHORTCUTS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="radio"
                  aria-checked={shortcut === item.key}
                  className={`tp-cat ${shortcut === item.key ? "is-on" : ""}`}
                  onClick={() => setShortcut(item.key)}
                >
                  <span className="tp-tile-icon" style={{ background: item.bg, color: item.fg }}>
                    <item.icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block tp-tile-label">{item.label}</span>
                    <span className="block tp-tile-sub">{item.detail}</span>
                  </span>
                  <span className="tp-rad" />
                </button>
              ))}
            </div>
          </div>

          {shortcut === "maintenance" && Array.isArray(repairTypes) && repairTypes.length > 0 ? (
            <div className="tp-fld">
              <label htmlFor="nr-repair-type">What kind of repair is it?</label>
              <Select value={repairType} onValueChange={setRepairType}>
                <SelectTrigger id="nr-repair-type" data-testid="select-repair-type">
                  <SelectValue placeholder="Choose the closest match" />
                </SelectTrigger>
                <SelectContent>
                  {repairTypes.map((type) => (
                    <SelectItem key={type.name} value={type.name}>
                      {type.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="tp-help">
                <span>This helps us send it to the right team. Leave it empty if you are not sure.</span>
              </p>
            </div>
          ) : null}

          <div className="tp-fld">
            <label htmlFor="nr-subject">
              Subject <span className="tp-req">*</span>
            </label>
            <Input
              id="nr-subject"
              value={subject}
              maxLength={80}
              placeholder="A short summary"
              onChange={(e) => setSubject(e.target.value)}
            />
            <p className="tp-help">
              <span>A short summary of your request</span>
              <span>
                {subject.length} / 80
              </span>
            </p>
          </div>

          <div className="tp-fld">
            <label htmlFor="nr-details">
              Details <span className="tp-req">*</span>
            </label>
            <Textarea
              id="nr-details"
              value={body}
              rows={5}
              placeholder="Tell us more"
              onChange={(e) => setBody(e.target.value)}
            />
            <p className="tp-help">
              <span>Include anything that will help us reply quickly</span>
            </p>
          </div>

          <div className="tp-form-foot">
            <p className="tp-fnote">
              <Info className="h-4 w-4 shrink-0" />
              Your property manager gets this straight away. You'll be notified when they reply.
            </p>
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit || createMutation.isPending}>
              <Send className="h-4 w-4" />
              Submit request
            </Button>
          </div>
        </form>
      </TenantBand>

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this request?</AlertDialogTitle>
            <AlertDialogDescription>
              What you've written will be cleared. Nothing has been sent to your property manager.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setSubject("");
                setBody("");
                leave();
              }}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TenantPage>
  );
}
