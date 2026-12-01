import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { format } from "date-fns";
import { GitCompare } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PropertySelect } from "@/components/SearchableSelect";
import { FormPageLayout } from "@/components/FormPageLayout";
import { FormSection } from "@/components/FormSection";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useBackHref } from "@/navigation/useBackHref";

export default function ComparisonFormPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const backHref = useBackHref("/comparisons");
  const [selectedPropertyId, setSelectedPropertyId] = useState("");
  const [selectedCheckInId, setSelectedCheckInId] = useState("");
  const [selectedCheckOutId, setSelectedCheckOutId] = useState("");

  const { data: properties = [] } = useQuery<any[]>({ queryKey: ["/api/properties"] });
  const { data: allInspections = [] } = useQuery<any[]>({ queryKey: ["/api/inspections/my"] });

  const checkInInspections = allInspections.filter(
    (i) => i.propertyId === selectedPropertyId && i.type === "check_in" && i.status === "completed",
  );
  const checkOutInspections = allInspections.filter(
    (i) => i.propertyId === selectedPropertyId && i.type === "check_out" && i.status === "completed",
  );

  const generateReportMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/comparison-reports", {
        propertyId: selectedPropertyId,
        checkInInspectionId: selectedCheckInId,
        checkOutInspectionId: selectedCheckOutId,
      });
      return response.json();
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["/api/comparison-reports"] });
      if (user?.organizationId) {
        queryClient.invalidateQueries({ queryKey: [`/api/organizations/${user.organizationId}`] });
      }
      toast({ title: "Report generated", description: "Comparison report created successfully" });
      navigate(created?.id ? `/comparisons/${created.id}` : backHref);
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to generate comparison report",
      });
    },
  });

  return (
    <FormPageLayout
      icon={GitCompare}
      title="Generate Comparison Report"
      description="Compare check-in and check-out inspections to analyze damages and estimate costs. Costs 2 credits."
      backHref={backHref}
      actions={
        <>
          <Button type="button" variant="outline" onClick={() => navigate(backHref)}>
            Cancel
          </Button>
          <Button
            onClick={() => generateReportMutation.mutate()}
            disabled={
              !selectedPropertyId ||
              !selectedCheckInId ||
              !selectedCheckOutId ||
              generateReportMutation.isPending
            }
            data-testid="button-confirm-generate"
          >
            {generateReportMutation.isPending ? "Generating..." : "Generate Report (2 credits)"}
          </Button>
        </>
      }
    >
      <FormSection title="Inspections">
        <div className="space-y-4 md:col-span-2">
          <div>
            <label className="mb-2 block text-sm font-medium">Property</label>
            <PropertySelect
              properties={properties}
              value={selectedPropertyId}
              onValueChange={(v) => {
                setSelectedPropertyId(v);
                setSelectedCheckInId("");
                setSelectedCheckOutId("");
              }}
              data-testid="select-property"
            />
          </div>

          {selectedPropertyId ? (
            <>
              <div>
                <label className="mb-2 block text-sm font-medium">Check-In Inspection</label>
                <Select value={selectedCheckInId} onValueChange={setSelectedCheckInId}>
                  <SelectTrigger data-testid="select-check-in">
                    <SelectValue placeholder="Select check-in inspection" />
                  </SelectTrigger>
                  <SelectContent>
                    {checkInInspections.length === 0 ? (
                      <div className="p-2 text-sm text-muted-foreground">
                        No completed check-in inspections
                      </div>
                    ) : (
                      checkInInspections.map((inspection) => (
                        <SelectItem key={inspection.id} value={inspection.id}>
                          {format(new Date(inspection.scheduledDate), "MMM d, yyyy")}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium">Check-Out Inspection</label>
                <Select value={selectedCheckOutId} onValueChange={setSelectedCheckOutId}>
                  <SelectTrigger data-testid="select-check-out">
                    <SelectValue placeholder="Select check-out inspection" />
                  </SelectTrigger>
                  <SelectContent>
                    {checkOutInspections.length === 0 ? (
                      <div className="p-2 text-sm text-muted-foreground">
                        No completed check-out inspections
                      </div>
                    ) : (
                      checkOutInspections.map((inspection) => (
                        <SelectItem key={inspection.id} value={inspection.id}>
                          {format(new Date(inspection.scheduledDate), "MMM d, yyyy")}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
            </>
          ) : null}
        </div>
      </FormSection>
    </FormPageLayout>
  );
}
