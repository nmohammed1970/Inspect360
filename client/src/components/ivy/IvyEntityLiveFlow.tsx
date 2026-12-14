import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { IvyLinkedLiveFlow } from "./IvyLinkedLiveFlow";

type Props = {
  maintenanceId?: string;
  inspectionId?: string;
  complianceId?: string;
  workOrderId?: string;
  communicationCaseId?: string;
  className?: string;
};

export function IvyEntityLiveFlow(props: Props) {
  const qs = new URLSearchParams();
  if (props.maintenanceId) qs.set("maintenanceId", props.maintenanceId);
  if (props.inspectionId) qs.set("inspectionId", props.inspectionId);
  if (props.complianceId) qs.set("complianceId", props.complianceId);
  if (props.workOrderId) qs.set("workOrderId", props.workOrderId);
  if (props.communicationCaseId) qs.set("communicationCaseId", props.communicationCaseId);

  const { data } = useQuery<{ case: { id: string } | null }>({
    queryKey: ["/api/ivy/cases/by-entity", qs.toString()],
    queryFn: async () =>
      (await apiRequest("GET", `/api/ivy/cases/by-entity?${qs}`)).json(),
    enabled: qs.toString().length > 0,
    retry: false,
  });

  if (!data?.case?.id) return null;
  return <IvyLinkedLiveFlow caseId={data.case.id} className={props.className} />;
}
