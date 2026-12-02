import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useRoute, useSearch } from "wouter";
import { Users } from "lucide-react";
import { FormPageLayout } from "@/components/FormPageLayout";
import EditTenantDialog from "@/components/EditTenantDialog";
import { useBackHref } from "@/navigation/useBackHref";
import { queryClient } from "@/lib/queryClient";

interface TenantUser {
  id: string;
  firstName?: string;
  lastName?: string;
  email: string;
  phone?: string;
}

interface TenancyHistory {
  id: string;
  propertyId: string;
  propertyName?: string;
  leaseStartDate?: string;
  leaseEndDate?: string;
  monthlyRent?: string;
  depositAmount?: string;
  isActive: boolean;
}

/**
 * Dedicated edit-tenant-assignment page. Reuses EditTenantDialog body via pageMode.
 */
export default function TenantEditFormPage() {
  const [, params] = useRoute("/tenants/:id/edit");
  const tenantId = params?.id;
  const search = useSearch();
  const searchParams = new URLSearchParams(search);
  const propertyIdFromUrl = searchParams.get("propertyId") || "";
  const assignmentIdFromUrl = searchParams.get("assignmentId") || "";
  const [, navigate] = useLocation();
  const backHref = useBackHref(tenantId ? `/tenants/${tenantId}` : "/properties");

  const { data: tenant, isLoading: tenantLoading } = useQuery<TenantUser>({
    queryKey: ["/api/users", tenantId],
    enabled: Boolean(tenantId),
  });

  const { data: history = [], isLoading: historyLoading } = useQuery<TenancyHistory[]>({
    queryKey: ["/api/tenants", tenantId, "history"],
    queryFn: async () => {
      const res = await fetch(`/api/tenants/${tenantId}/history`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load tenancy history");
      return res.json();
    },
    enabled: Boolean(tenantId),
  });

  const editableTenancy = useMemo(() => {
    if (!history.length) return null;
    if (assignmentIdFromUrl) {
      return history.find((t) => t.id === assignmentIdFromUrl) ?? null;
    }
    if (propertyIdFromUrl) {
      const forProperty = history.filter((t) => t.propertyId === propertyIdFromUrl);
      return forProperty.find((t) => t.isActive) ?? forProperty[0] ?? null;
    }
    return history.find((t) => t.isActive) ?? history[0] ?? null;
  }, [history, assignmentIdFromUrl, propertyIdFromUrl]);

  const editTenantPayload = useMemo(() => {
    if (!tenant || !editableTenancy) return null;
    return {
      id: tenant.id,
      firstName: tenant.firstName,
      lastName: tenant.lastName,
      email: tenant.email,
      phone: tenant.phone,
      assignment: {
        id: editableTenancy.id,
        leaseStartDate: editableTenancy.leaseStartDate,
        leaseEndDate: editableTenancy.leaseEndDate,
        monthlyRent: editableTenancy.monthlyRent,
        depositAmount: editableTenancy.depositAmount,
        isActive: editableTenancy.isActive,
      },
    };
  }, [tenant, editableTenancy]);

  const tenantName =
    tenant?.firstName && tenant?.lastName
      ? `${tenant.firstName} ${tenant.lastName}`
      : tenant?.email || "Tenant";

  if (!tenantId) {
    return (
      <FormPageLayout icon={Users} title="Edit Tenant Assignment" backHref="/properties">
        <p className="text-sm text-muted-foreground">Missing tenant id.</p>
      </FormPageLayout>
    );
  }

  if (tenantLoading || historyLoading) {
    return (
      <FormPageLayout icon={Users} title="Edit Tenant Assignment" backHref={backHref}>
        <p className="text-sm text-muted-foreground">Loading...</p>
      </FormPageLayout>
    );
  }

  if (!editTenantPayload || !editableTenancy) {
    return (
      <FormPageLayout icon={Users} title="Edit Tenant Assignment" backHref={backHref}>
        <p className="text-sm text-muted-foreground">
          No tenancy assignment found for this tenant.
        </p>
      </FormPageLayout>
    );
  }

  return (
    <FormPageLayout
      icon={Users}
      title="Edit Tenant Assignment"
      description={`Update lease details for ${tenantName}`}
      backHref={backHref}
    >
      <EditTenantDialog
        propertyId={editableTenancy.propertyId}
        tenant={editTenantPayload}
        pageMode
        onCancel={() => navigate(backHref)}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["/api/users", tenantId] });
          queryClient.invalidateQueries({ queryKey: ["/api/tenants", tenantId, "history"] });
          queryClient.invalidateQueries({
            queryKey: ["/api/properties", editableTenancy.propertyId, "tenants"],
          });
          navigate(backHref);
        }}
      />
    </FormPageLayout>
  );
}
