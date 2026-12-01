import { useRoute } from "wouter";
import { Users } from "lucide-react";
import { FormPageLayout } from "@/components/FormPageLayout";
import AddTenantDialog from "@/components/AddTenantDialog";
import { useBackHref } from "@/navigation/useBackHref";
import { useLocation } from "wouter";

/**
 * Dedicated create-tenant page. Reuses AddTenantDialog body by keeping the dialog
 * always open and navigating away on cancel/success.
 */
export default function TenantFormPage() {
  const [, params] = useRoute("/properties/:propertyId/tenants/new");
  const propertyId = params?.propertyId;
  const [, navigate] = useLocation();
  const backHref = useBackHref(propertyId ? `/properties/${propertyId}` : "/properties");

  if (!propertyId) {
    return (
      <FormPageLayout icon={Users} title="Add Tenant" backHref="/properties">
        <p className="text-sm text-muted-foreground">Missing property id.</p>
      </FormPageLayout>
    );
  }

  return (
    <FormPageLayout
      icon={Users}
      title="Add Tenant"
      description="Create or assign a tenant to this property"
      backHref={backHref}
    >
      <AddTenantDialog
        propertyId={propertyId}
        onSuccess={() => navigate(backHref)}
        pageMode
      />
    </FormPageLayout>
  );
}
