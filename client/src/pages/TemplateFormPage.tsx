import { useQuery } from "@tanstack/react-query";
import { useLocation, useRoute } from "wouter";
import { Layers } from "lucide-react";
import { TemplateBuilder } from "@/components/TemplateBuilder";
import { FormPageLayout } from "@/components/FormPageLayout";
import type { InspectionTemplate, TemplateCategory } from "@shared/schema";

const TEMPLATES_LIST_HREF = "/settings?tab=templates";

export default function TemplateFormPage() {
  const [, navigate] = useLocation();
  const [isNew] = useRoute("/inspection-templates/new");
  const [isEdit, editParams] = useRoute("/inspection-templates/:id/edit");
  const templateId = isEdit ? editParams?.id : undefined;
  const backHref = TEMPLATES_LIST_HREF;

  const { data: categories = [] } = useQuery<TemplateCategory[]>({
    queryKey: ["/api/template-categories"],
  });

  const { data: template, isLoading } = useQuery<InspectionTemplate>({
    queryKey: ["/api/inspection-templates", templateId],
    queryFn: async () => {
      const res = await fetch(`/api/inspection-templates/${templateId}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to load template");
      return res.json();
    },
    enabled: Boolean(templateId),
  });

  if (isEdit && isLoading) {
    return (
      <FormPageLayout
        icon={Layers}
        title="Edit Template"
        description="Loading…"
        backHref={backHref}
      >
        <p className="text-sm text-muted-foreground">Loading template…</p>
      </FormPageLayout>
    );
  }

  if (isEdit && !template) {
    return (
      <FormPageLayout
        icon={Layers}
        title="Edit Template"
        description="Template not found"
        backHref={backHref}
      >
        <p className="text-sm text-muted-foreground">This template could not be found.</p>
      </FormPageLayout>
    );
  }

  return (
    <div className="container mx-auto min-w-0 px-4 py-4 md:px-6 md:py-6">
      <TemplateBuilder
        variant="page"
        backHref={backHref}
        template={isNew ? null : template || null}
        categories={categories}
        onClose={() => navigate(backHref)}
        onSave={(saved) => {
          if (isNew && saved?.id) {
            navigate(`/inspection-templates/${saved.id}/edit`, { replace: true });
          }
        }}
      />
    </div>
  );
}
