import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { FileText } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { BmEmptyState, BmPanel, BmSection } from "./BmSection";
import { BmBlockSelect } from "./BmBlockSelect";

export default function DocumentsPage() {
  const { toast } = useToast();
  const [blockId, setBlockId] = useState("");
  const [title, setTitle] = useState("");
  const [fileUrl, setFileUrl] = useState("");

  const { data: docs = [], refetch } = useQuery<any[]>({
    queryKey: ["/api/block-management/documents", blockId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/blocks/${blockId}/documents`)).json(),
    enabled: !!blockId,
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/documents", {
        blockId,
        title,
        fileUrl,
        classification: "internal",
      }),
    onSuccess: () => {
      refetch();
      toast({ title: "Document registered" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const approveMutation = useMutation({
    mutationFn: async (id: string) => apiRequest("POST", `/api/block-management/documents/${id}/approve`, {}),
    onSuccess: () => {
      refetch();
      toast({ title: "Approved" });
    },
  });

  return (
    <BmSection
      icon={FileText}
      title="Documents / golden thread"
      description="Versioned metadata over object storage. Compliance certificates stay in Compliance."
      testId="page-bm-documents"
    >
      <BmPanel title="Register document">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
          <BmBlockSelect value={blockId} onValueChange={setBlockId} />
          <div className="space-y-2">
            <Label>Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>File URL</Label>
            <Input
              value={fileUrl}
              onChange={(e) => setFileUrl(e.target.value)}
              placeholder="/objects/..."
            />
          </div>
          <Button
            className="w-full"
            disabled={!blockId || !title || !fileUrl}
            onClick={() => createMutation.mutate()}
          >
            Upload register
          </Button>
        </div>
      </BmPanel>

      {!blockId ? (
        <BmEmptyState
          icon={FileText}
          title="Select a block"
          description="Choose a block to register and approve golden-thread documents."
        />
      ) : docs.length === 0 ? (
        <BmEmptyState
          icon={FileText}
          title="No documents yet"
          description="Register a file URL against this block to start the golden thread."
        />
      ) : (
        <div className="space-y-2">
          {docs.map((d) => (
            <Card key={d.id} className="rounded-lg border-border/80 shadow-sm">
              <CardContent className="py-3.5 px-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-sm">
                <div className="min-w-0">
                  <div className="font-medium">{d.title}</div>
                  <div className="text-muted-foreground text-xs mt-0.5">
                    {d.category} · {d.classification}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant="outline" className="capitalize">
                    {d.status}
                  </Badge>
                  {d.status !== "approved" && (
                    <Button size="sm" variant="outline" onClick={() => approveMutation.mutate(d.id)}>
                      Approve
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </BmSection>
  );
}
