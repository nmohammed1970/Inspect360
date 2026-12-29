import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/StatusBadge";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";

export type ReviewedCertificate = {
  id: string;
  uploadedBy?: string | null;
  evidenceReviewStatus?: string | null;
  reviewedBy?: string | null;
  reviewNotes?: string | null;
  responsibleUserId?: string | null;
};

/** The owners and compliance users who can approve certificates or look after them. */
export function useCompliancePeople() {
  const { user } = useAuth();
  const mayReview = user?.role === "owner" || user?.role === "compliance";
  const { data } = useQuery<Array<{ id: string; name: string }>>({ queryKey: ["/api/compliance/people"], enabled: mayReview });
  return { userId: user?.id, mayReview, people: Array.isArray(data) ? data : [] };
}

/** Whether someone has checked the certificate, who looks after it, and the buttons to approve or reject it. */
export function CertificateReview({ doc }: { doc: ReviewedCertificate }) {
  const { toast } = useToast();
  const { userId, mayReview, people } = useCompliancePeople();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const review = useMutation({
    mutationFn: (body: { decision: "approve" | "reject"; notes?: string }) =>
      apiRequest("POST", `/api/compliance/${doc.id}/evidence-review`, body),
    onSuccess: (_result, { decision }) => {
      queryClient.invalidateQueries({
        predicate: ({ queryKey }) => String(queryKey[0]).startsWith("/api/compliance") || queryKey.includes("compliance"),
      });
      setRejecting(false);
      setReason("");
      toast({ title: decision === "approve" ? "Certificate approved" : "Certificate rejected" });
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not save", description: error.message }),
  });

  const status = doc.evidenceReviewStatus;
  if (!status) return null; // the server has not been updated yet
  const nameOf = (id?: string | null) => people.find((person) => person.id === id)?.name;
  const reviewer = nameOf(doc.reviewedBy);
  const ownUpload = Boolean(doc.reviewedBy) && doc.reviewedBy === doc.uploadedBy;
  const [tone, label] =
    status === "approved"
      ? (["success", "Approved"] as const)
      : status === "rejected"
        ? (["critical", "Rejected"] as const)
        : status === "pending"
          ? (["warning", "Waiting for review"] as const)
          : (["muted", "Not reviewed"] as const);
  const open = status === "pending" || status === "none";
  const needsSomeoneElse = doc.uploadedBy === userId && people.length > 1;

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground md:text-sm">
      <StatusBadge tone={tone} testId={`badge-review-${doc.id}`}>{label}</StatusBadge>
      {reviewer ? (
        <span data-testid={`text-reviewer-${doc.id}`}>
          by {reviewer}
          {ownUpload && status === "approved" ? ", who also uploaded it" : ""}
        </span>
      ) : null}
      {status === "rejected" && doc.reviewNotes ? <span>Reason: {doc.reviewNotes}</span> : null}
      {nameOf(doc.responsibleUserId) ? <span>Responsible: {nameOf(doc.responsibleUserId)}</span> : null}
      {open && mayReview ? (
        <>
          {needsSomeoneElse ? (
            <span>You uploaded this, so someone else needs to approve it.</span>
          ) : (
            <Button size="sm" variant="outline" disabled={review.isPending || !people.length} onClick={() => review.mutate({ decision: "approve" })} data-testid={`button-approve-${doc.id}`}>
              Approve
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={review.isPending} onClick={() => setRejecting(true)} data-testid={`button-reject-${doc.id}`}>
            Reject
          </Button>
        </>
      ) : null}
      <Dialog open={rejecting} onOpenChange={setRejecting}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject this certificate?</DialogTitle>
            <DialogDescription>The certificate stays on file and is marked as rejected.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor={`reject-reason-${doc.id}`}>Reason</Label>
            <Textarea id={`reject-reason-${doc.id}`} value={reason} onChange={(event) => setReason(event.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(false)}>Cancel</Button>
            <Button variant="destructive" disabled={!reason.trim() || review.isPending} onClick={() => review.mutate({ decision: "reject", notes: reason.trim() })}>
              Reject certificate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
