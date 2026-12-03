import { useLocation, useRoute, useSearch } from "wouter";
import { PropertyFormDialog } from "@/components/PropertyFormDialog";
import { useBackHref } from "@/navigation/useBackHref";

export default function PropertyFormPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const [isEdit, editParams] = useRoute("/properties/:id/edit");
  const propertyId = isEdit ? editParams?.id : undefined;
  const defaultBlockId = new URLSearchParams(search).get("blockId");
  const backHref = useBackHref(
    defaultBlockId ? `/properties?blockId=${defaultBlockId}` : "/properties",
  );

  return (
    <PropertyFormDialog
      presentation="page"
      open
      property={propertyId ? { id: propertyId } : null}
      defaultBlockId={defaultBlockId}
      backHref={backHref}
      onOpenChange={(open) => {
        if (!open) navigate(backHref);
      }}
      onSuccess={(id) => {
        navigate(id ? `/properties/${id}` : backHref);
      }}
    />
  );
}
