import { DATE_TIME, SHORT_DATE } from "@/lib/dates";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FormPageLayout } from "@/components/FormPageLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
  BadgePercent,
  CheckCircle2,
  Clock3,
  Link2,
  PoundSterling,
  Sparkles,
  XCircle,
} from "lucide-react";
import { useState } from "react";

function formatMinorAmount(minor: number, currency = "GBP") {
  const amount = Number(minor || 0) / 100;
  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: currency || "GBP",
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency || "GBP"}`;
  }
}

function CommissionPaymentRows({ rows }: { rows: any[] }) {
  if (!rows.length) {
    return (
      <p className="text-sm text-muted-foreground">No commission payments in this list yet.</p>
    );
  }

  return (
    <div className="space-y-3">
      {rows.map((row) => (
        <div
          key={row.id}
          className="rounded-lg border bg-muted/20 p-3 space-y-2"
          data-testid={`commission-payment-${row.id}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-medium text-foreground truncate">
                {row.whoSignedUp || row.instanceName || "Referral"}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {row.personName ? `Contact: ${row.personName}` : "Contact: —"}
                {" · "}
                Signed up{" "}
                {row.signedUpAt ? new Date(row.signedUpAt).toLocaleDateString("en-GB", SHORT_DATE) : "—"}
              </p>
            </div>
            <Badge
              variant="outline"
              className={
                row.isUpcoming
                  ? "border-amber-600/30 bg-amber-600/10 text-amber-900"
                  : "border-emerald-600/30 bg-emerald-600/10 text-emerald-800"
              }
            >
              {row.paymentLabel || (row.isUpcoming ? "Upcoming" : "Paid")}
            </Badge>
          </div>
          <div className="grid gap-2 sm:grid-cols-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Instance</p>
              <p className="font-medium">{row.instanceName || "—"}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Commission</p>
              <p className="font-medium">
                {formatMinorAmount(row.commissionMinor, row.currency)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Earning period</p>
              <p className="font-medium">{row.earningPeriodYm || "—"}</p>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

const BENEFITS = [
  {
    icon: BadgePercent,
    title: "20% off your own Inspect360 licence",
    body: "Active partners get a permanent 20% discount on their organisation’s Inspect360 subscription — applied automatically on renewals and upgrades.",
  },
  {
    icon: PoundSterling,
    title: "Earn commission on referrals",
    body: "Share your unique referral link. When a referred customer pays for an eligible Inspect360 plan, you earn commission on collected revenue (subject to programme rules).",
  },
  {
    icon: Link2,
    title: "Simple tracking & payouts",
    body: "See registrations, earnings, and payout history in one place. Add verified bank details when you’re ready to receive payouts.",
  },
  {
    icon: Sparkles,
    title: "Grow with Inspect360",
    body: "Promote a product you already use. Perfect for agencies, influencers, and networks who recommend property inspection software to their audience.",
  },
];

export default function PartnerProgrammePortal() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [accountName, setAccountName] = useState("");
  const [sortCode, setSortCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [stepUpCode, setStepUpCode] = useState("");
  const [applyMessage, setApplyMessage] = useState("");
  const [contactEmail, setContactEmail] = useState("");

  const { data, isLoading } = useQuery<any>({
    queryKey: ["/api/partner-programme/me"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/partner-programme/me");
      if (!res.ok) throw new Error((await res.json()).message || "Not available");
      return res.json();
    },
    retry: false,
  });

  const apply = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/partner-programme/me/apply", {
        contactEmail: contactEmail.trim() || user?.email || undefined,
        message: applyMessage.trim() || undefined,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/partner-programme/me"] });
      toast({
        title: "Application submitted",
        description: "We’ll email you when an Inspect360 admin reviews your request.",
      });
    },
    onError: (e: Error) =>
      toast({ title: "Could not apply", description: e.message, variant: "destructive" }),
  });

  const requestOtp = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/partner-programme/me/bank-details/request-otp"),
    onSuccess: () =>
      toast({
        title: "Code sent",
        description: "Check your email for the 6-digit verification code.",
      }),
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const saveBank = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/partner-programme/me/bank-details", {
        accountName,
        sortCode,
        accountNumber,
        stepUpCode,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/partner-programme/me"] });
      toast({
        title: "Bank details updated",
        description: "Payouts held until finance re-verifies.",
      });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <FormPageLayout title="Partner Programme" backHref="/settings">
        <p className="text-muted-foreground">Loading…</p>
      </FormPageLayout>
    );
  }

  const application = data?.application;
  const isPartner = !!data?.partner;

  if (!isPartner) {
    const status = (application?.status || "").toLowerCase();
    const pending = status === "pending";
    const rejected = status === "rejected";

    return (
      <FormPageLayout title="Partner Programme" backHref="/settings">
        <div className="space-y-6 max-w-3xl" data-testid="partner-programme-apply">
          <div className="space-y-2">
            <h2 className="text-2xl font-semibold tracking-tight">Join the Partner Programme</h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              Turn your Inspect360 recommendation into real value. Partners save on their own licence
              and earn when people they refer become paying customers.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {BENEFITS.map((b) => {
              const Icon = b.icon;
              return (
                <Card key={b.title} className="surface-glass-panel surface-glass-hover shadow-card">
                  <CardHeader className="pb-2">
                    <div className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-teal-600/10 text-teal-800">
                      <Icon className="h-4 w-4" />
                    </div>
                    <CardTitle className="text-base leading-snug">{b.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm text-muted-foreground leading-relaxed">{b.body}</p>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <Card className="border-teal-600/20 shadow-sm">
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-lg">
                  {pending ? "Application under review" : rejected ? "Application not approved" : "Apply to join"}
                </CardTitle>
                {pending ? (
                  <Badge className="bg-amber-500/15 text-amber-900 border-amber-500/25 hover:bg-amber-500/15">
                    <Clock3 className="mr-1 h-3.5 w-3.5" />
                    Pending
                  </Badge>
                ) : null}
                {rejected ? (
                  <Badge className="bg-rose-600/15 text-rose-800 border-rose-600/20 hover:bg-rose-600/15">
                    <XCircle className="mr-1 h-3.5 w-3.5" />
                    Rejected
                  </Badge>
                ) : null}
              </div>
              <CardDescription>
                {pending
                  ? "Inspect360 admins have been notified. You’ll get an email when they accept or reject your request."
                  : rejected
                    ? "You can submit a new application below if you’d like us to review again."
                    : "Submit a short application. All Inspect360 admins are notified by email, and you’ll hear back by email once reviewed."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {pending ? (
                <div className="rounded-lg border bg-muted/40 px-4 py-3 text-sm space-y-1">
                  <p>
                    <span className="text-muted-foreground">Submitted:</span>{" "}
                    {application?.createdAt
                      ? new Date(application.createdAt).toLocaleString("en-GB", DATE_TIME)
                      : "—"}
                  </p>
                  <p>
                    <span className="text-muted-foreground">Contact:</span> {application?.contactEmail}
                  </p>
                  {application?.message ? (
                    <p>
                      <span className="text-muted-foreground">Your note:</span> {application.message}
                    </p>
                  ) : null}
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="partner-apply-email">Contact email</Label>
                    <Input
                      id="partner-apply-email"
                      type="email"
                      placeholder={user?.email || "you@company.com"}
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">
                      Defaults to your account email if left blank.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="partner-apply-message">Why do you want to join? (optional)</Label>
                    <Textarea
                      id="partner-apply-message"
                      rows={3}
                      placeholder="Tell us about your audience, agency, or how you plan to refer customers…"
                      value={applyMessage}
                      onChange={(e) => setApplyMessage(e.target.value)}
                    />
                  </div>
                  {rejected && application?.reviewNote ? (
                    <p className="text-sm text-muted-foreground">
                      <span className="font-medium text-foreground">Previous note from Inspect360:</span>{" "}
                      {application.reviewNote}
                    </p>
                  ) : null}
                  <Button
                    size="lg"
                    className="w-full sm:w-auto"
                    onClick={() => apply.mutate()}
                    disabled={apply.isPending}
                    data-testid="button-apply-partner-programme"
                  >
                    {apply.isPending ? "Submitting…" : rejected ? "Apply again" : "Apply to Partner Programme"}
                  </Button>
                </>
              )}
            </CardContent>
          </Card>

          <p className="text-xs text-muted-foreground leading-relaxed">
            Commission rates, eligible plans, and payout thresholds follow the current Partner Programme
            policy. Approval is at Inspect360’s discretion. Your own 20% licence discount starts once
            your organisation is accepted as an active partner.
          </p>
        </div>
      </FormPageLayout>
    );
  }

  const partner = data.partner;
  const stats = data.stats || {};
  const refUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/register?ref=${partner.publicCode}`
      : `/register?ref=${partner.publicCode}`;

  return (
    <FormPageLayout title="Partner Programme" backHref="/settings">
      <Tabs defaultValue="overview" data-testid="partner-programme-portal">
        <TabsList className="flex h-auto flex-wrap mb-4">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>{partner.legalName}</CardTitle>
                <Badge className="bg-emerald-600/15 text-emerald-800 border-emerald-600/20 hover:bg-emerald-600/15">
                  <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                  {partner.status}
                </Badge>
              </div>
              <CardDescription>Referral code: {partner.publicCode}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2 items-center">
                <Input readOnly value={refUrl} className="max-w-xl" />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(refUrl);
                    toast({ title: "Link copied" });
                  }}
                >
                  Copy link
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Use a clear Ad disclosure on social posts. This public link does not grant the
                partner discount to customers.
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
                <div>
                  <p className="text-muted-foreground">Registrations</p>
                  <p className="text-lg font-semibold">{stats.registrations ?? 0}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Bought a plan</p>
                  <p className="text-lg font-semibold">{stats.referralsWithPlan ?? 0}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Lifetime earned</p>
                  <p className="text-lg font-semibold">
                    {formatMinorAmount(stats.lifetimeEarnedMinor ?? 0)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Accrued unpaid</p>
                  <p className="text-lg font-semibold">
                    {formatMinorAmount(stats.accruedUnpaidMinor ?? 0)}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Referrals</CardTitle>
              <CardDescription>
                Customers who signed up with your referral link or code — including whether they
                purchased a plan
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {(data.referrals || []).map((r: any) => {
                const displayName =
                  r.organizationName ||
                  `Organisation ${String(r.customerOrganizationId || "").slice(0, 8)}…`;
                const signedUp = r.registeredAt
                  ? new Date(r.registeredAt).toLocaleDateString("en-GB", SHORT_DATE)
                  : "—";
                const eligibility = String(r.eligibilityStatus || "unknown");
                const purchased = !!r.hasPurchasedPlan;
                return (
                  <div
                    key={r.customerOrganizationId}
                    className="rounded-lg border bg-muted/20 p-3 space-y-2"
                    data-testid={`referral-row-${r.customerOrganizationId}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-foreground truncate">{displayName}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Signed up {signedUp}
                          {r.sourceCode ? ` · Code ${r.sourceCode}` : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge
                          variant="outline"
                          className={
                            purchased
                              ? "border-emerald-600/30 bg-emerald-600/10 text-emerald-800"
                              : "border-amber-600/30 bg-amber-600/10 text-amber-900"
                          }
                        >
                          {purchased ? "Plan purchased" : "No plan yet"}
                        </Badge>
                        <Badge variant="secondary" className="capitalize">
                          {eligibility}
                        </Badge>
                      </div>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3 text-sm">
                      <div>
                        <p className="text-xs text-muted-foreground">Plan</p>
                        <p className="font-medium">
                          {r.planCode || (purchased ? "Paid plan" : "—")}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Subscription</p>
                        <p className="font-medium capitalize">
                          {r.subscriptionStatus
                            ? String(r.subscriptionStatus).replace(/_/g, " ")
                            : "None"}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Your commission</p>
                        <p className="font-medium">
                          {Number(r.commissionEarnedMinor || 0) > 0
                            ? formatMinorAmount(r.commissionEarnedMinor)
                            : purchased
                              ? "Pending / none yet"
                              : "—"}
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">{r.planPurchaseLabel}</p>
                  </div>
                );
              })}
              {!(data.referrals || []).length ? (
                <p className="text-sm text-muted-foreground">No referrals yet.</p>
              ) : null}
            </CardContent>
          </Card>

          <Card data-testid="upcoming-commission-payments">
            <CardHeader>
              <CardTitle>Upcoming commission payments</CardTitle>
              <CardDescription>
                Referral commissions still waiting to be paid — who signed up, their instance,
                contact name, and signup date
              </CardDescription>
            </CardHeader>
            <CardContent>
              <CommissionPaymentRows rows={data.upcomingCommissionPayments || []} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payments" className="space-y-4">
          <Card data-testid="commission-payments">
            <CardHeader>
              <CardTitle>Commission payments</CardTitle>
              <CardDescription>
                Upcoming and recent referral commissions with signup details for each referred
                organisation
              </CardDescription>
            </CardHeader>
            <CardContent>
              <CommissionPaymentRows rows={data.commissionPayments || []} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Bank details</CardTitle>
              <CardDescription>
                Re-authentication required. Changes hold payouts until verified.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>
                  Account name <span className="text-destructive">*</span>
                </Label>
                <Input
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label>
                  Sort code <span className="text-destructive">*</span>
                </Label>
                <Input value={sortCode} onChange={(e) => setSortCode(e.target.value)} required />
              </div>
              <div>
                <Label>
                  Account number <span className="text-destructive">*</span>
                </Label>
                <Input
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label>
                  Email OTP <span className="text-destructive">*</span>
                </Label>
                <Input
                  value={stepUpCode}
                  onChange={(e) => setStepUpCode(e.target.value)}
                  placeholder="6-digit code"
                  required
                />
              </div>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => requestOtp.mutate()}
                  disabled={requestOtp.isPending}
                >
                  Send verification code
                </Button>
                <Button onClick={() => saveBank.mutate()} disabled={saveBank.isPending}>
                  Save bank details
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Ledger</CardTitle>
              <CardDescription>Actual earnings only — forecasts are not guarantees</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto space-y-3">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="p-2">Period</th>
                    <th className="p-2">Type</th>
                    <th className="p-2">Commission</th>
                    <th className="p-2">Status</th>
                    <th className="p-2">Payment note</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.ledger || []).map((row: any) => (
                    <tr key={row.id} className="border-t align-top">
                      <td className="p-2">{row.earningPeriodYm}</td>
                      <td className="p-2">{row.entryType}</td>
                      <td className="p-2">
                        {formatMinorAmount(row.commissionMinor, row.currency)}
                      </td>
                      <td className="p-2 capitalize">{row.allocationStatus}</td>
                      <td className="p-2">
                        {row.allocationStatus === "paid" ? (
                          <div className="space-y-1 text-xs">
                            {row.payoutComment ? <p>{row.payoutComment}</p> : null}
                            {row.payoutProofUrl ? (
                              <a
                                className="text-primary underline"
                                href={row.payoutProofUrl}
                                target="_blank"
                                rel="noreferrer"
                              >
                                View proof
                              </a>
                            ) : null}
                            {row.paidAt ? (
                              <p className="text-muted-foreground">
                                Paid {new Date(row.paidAt).toLocaleDateString("en-GB", SHORT_DATE)}
                              </p>
                            ) : null}
                            {!row.payoutComment && !row.payoutProofUrl ? (
                              <span className="text-muted-foreground">Paid</span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <a
                className="text-sm text-primary underline"
                href={`/api/partner-programme/me/statements/${new Date().toISOString().slice(0, 7)}.csv`}
              >
                Download this month’s CSV statement
              </a>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </FormPageLayout>
  );
}
