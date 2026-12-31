import { useState } from "react";
import { useParams } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PreviewableImage } from "@/components/ImagePreview";
import { Input } from "@/components/ui/input";

type AcceptPayload = {
  workOrderId: string;
  status: string;
  title: string;
  description: string | null;
  priority: string;
  propertyName: string | null;
  propertyAddress: string | null;
  photoUrls: string[];
  slaDue: string | null;
  replyBy?: string | null;
  canAccept: boolean;
  alreadyAssigned: boolean;
};

const PublicWorkOrderAccept = () => {
  const params = useParams<{ token: string }>();
  const token = params.token;
  const [done, setDone] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  const { data, isLoading, error, refetch } = useQuery<AcceptPayload>({
    queryKey: ["/api/public/work-orders/accept", token],
    queryFn: async () => {
      const res = await fetch(`/api/public/work-orders/accept/${token}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || "Link invalid");
      }
      return res.json();
    },
    enabled: Boolean(token),
  });

  const reply = async (path: string, body: object) => {
    const res = await fetch(`/api/public/work-orders/accept/${token}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const problem = await res.json().catch(() => ({}));
      throw new Error(problem.message || "Your answer could not be saved. Please try again.");
    }
    return res.json();
  };

  const rejectMutation = useMutation({
    mutationFn: () => reply("/reject", { reason: rejectReason.trim() }),
    onSuccess: () => setRejected(true),
  });

  const acceptMutation = useMutation({
    mutationFn: () => reply("", {}),
    onSuccess: () => {
      setDone(true);
      void refetch();
    },
  });

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center app-canvas">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (rejected) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 app-canvas">
        <Card className="max-w-md w-full">
          <CardHeader>
            <CardTitle>Thanks for letting us know</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">You have turned this job down.</CardContent>
        </Card>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 app-canvas">
        <Card className="max-w-md w-full">
          <CardHeader>
            <CardTitle>Link unavailable</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              {(error as Error)?.message || "This link is invalid or expired."}
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (done) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 app-canvas">
        <Card className="max-w-md w-full">
          <CardHeader className="flex flex-row items-center gap-2">
            <CheckCircle2 className="h-6 w-6 text-emerald-600" />
            <CardTitle>Work order accepted</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            You are now assigned to this job. Open Inspect360 to continue.
          </CardContent>
        </Card>
      </div>
    );
  }

  if (data.alreadyAssigned || !data.canAccept) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 app-canvas">
        <Card className="max-w-md w-full">
          <CardHeader>
            <CardTitle>Already assigned</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            This work order has already been assigned to another team member.
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 app-canvas">
      <Card className="max-w-lg w-full">
        <CardHeader className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-xl">{data.title}</CardTitle>
            <Badge variant="secondary" className="uppercase">
              {data.priority}
            </Badge>
          </div>
          {(data.propertyName || data.propertyAddress) && (
            <p className="text-sm text-muted-foreground">
              {[data.propertyName, data.propertyAddress].filter(Boolean).join(" · ")}
            </p>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {data.replyBy && new Date(data.replyBy) > new Date() ? (
            <p className="text-sm font-medium" data-testid="text-reply-by">
              Please reply by{" "}
              {new Date(data.replyBy).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/London" })}.
            </p>
          ) : null}
          {data.description && (
            <p className="text-sm whitespace-pre-wrap">{data.description}</p>
          )}
          {data.photoUrls?.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              {data.photoUrls.slice(0, 6).map((url) => (
                <PreviewableImage
                  key={url}
                  src={url}
                  alt="Maintenance"
                  className="w-full h-28 object-cover rounded-md"
                />
              ))}
            </div>
          )}
          {(acceptMutation.error || rejectMutation.error) && (
            <p className="text-sm text-destructive">
              {((acceptMutation.error || rejectMutation.error) as Error).message}
            </p>
          )}
          <Button
            className="w-full"
            size="lg"
            disabled={acceptMutation.isPending || rejectMutation.isPending}
            onClick={() => acceptMutation.mutate()}
            data-testid="button-accept-work-order"
          >
            {acceptMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Accepting…
              </>
            ) : (
              "Accept Work Order"
            )}
          </Button>
          {rejecting ? (
            <div className="space-y-2">
              <Input
                value={rejectReason}
                onChange={(event) => setRejectReason(event.target.value)}
                placeholder="Reason (optional)"
                aria-label="Reason (optional)"
                maxLength={300}
              />
              <Button
                className="w-full"
                variant="outline"
                disabled={rejectMutation.isPending || acceptMutation.isPending}
                onClick={() => rejectMutation.mutate()}
                data-testid="button-confirm-reject"
              >
                Turn down this job
              </Button>
            </div>
          ) : (
            <Button className="w-full" variant="ghost" onClick={() => setRejecting(true)} data-testid="button-reject-work-order">
              I can't do this job
            </Button>
          )}
          <p className="text-xs text-muted-foreground text-center">
            Opening this page does not assign the job. Tap Accept to claim it.
          </p>
        </CardContent>
      </Card>
    </div>
  );
};

export default PublicWorkOrderAccept;
