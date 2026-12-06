import { useMutation, useQuery } from "@tanstack/react-query";
import { FormPageLayout } from "@/components/FormPageLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useState } from "react";

export default function PartnerProgrammePortal() {
  const { toast } = useToast();
  const [accountName, setAccountName] = useState("");
  const [sortCode, setSortCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [stepUpCode, setStepUpCode] = useState("");

  const { data, isLoading, error } = useQuery<any>({
    queryKey: ["/api/partner-programme/me"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/partner-programme/me");
      if (!res.ok) throw new Error((await res.json()).message || "Not available");
      return res.json();
    },
    retry: false,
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

  if (error || !data?.partner) {
    return (
      <FormPageLayout title="Partner Programme" backHref="/settings">
        <Card>
          <CardHeader>
            <CardTitle>Not enrolled</CardTitle>
            <CardDescription>
              Your organisation is not a partner yet. An Inspect360 admin must add you to the
              Partner Programme.
            </CardDescription>
          </CardHeader>
        </Card>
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
              <CardTitle>{partner.legalName}</CardTitle>
              <CardDescription>
                Status: {partner.status} · Code: {partner.publicCode}
              </CardDescription>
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
              <div className="grid gap-3 sm:grid-cols-3 text-sm">
                <div>
                  <p className="text-muted-foreground">Registrations</p>
                  <p className="text-lg font-semibold">{stats.registrations ?? 0}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Lifetime earned (minor)</p>
                  <p className="text-lg font-semibold">{stats.lifetimeEarnedMinor ?? 0}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Accrued unpaid (minor)</p>
                  <p className="text-lg font-semibold">{stats.accruedUnpaidMinor ?? 0}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Referrals</CardTitle>
              <CardDescription>Customers who signed up with your referral link or code</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {(data.referrals || []).map((r: any) => (
                <div key={r.customerOrganizationId} className="border-b py-2 text-sm">
                  Org {r.customerOrganizationId.slice(0, 8)}… · {r.eligibilityStatus} ·{" "}
                  {r.registeredAt ? new Date(r.registeredAt).toLocaleDateString() : ""}
                </div>
              ))}
              {!(data.referrals || []).length ? (
                <p className="text-sm text-muted-foreground">No referrals yet.</p>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payments" className="space-y-4">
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
                      <td className="p-2">{row.commissionMinor}</td>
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
                                Paid {new Date(row.paidAt).toLocaleDateString()}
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
