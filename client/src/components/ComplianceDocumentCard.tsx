import { useState } from "react";
import { format as formatDate, differenceInDays, isPast } from "date-fns";
import {
  FileText,
  ExternalLink,
  Calendar,
  Tag as TagIcon,
  X,
  Plus,
  Building2,
  Home,
  Pencil,
  Wrench,
} from "lucide-react";
import { CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SurfaceCard } from "@/components/surface";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { StatusBadge } from "@/components/StatusBadge";
import { CertificateReview, type ReviewedCertificate } from "@/components/CertificateReview";
import type { Tag } from "@shared/schema";
import { IVY_FOCUS_CLASS } from "@/lib/ivyRecordFocus";
import { cn } from "@/lib/utils";

export type ComplianceDocumentCardDoc = {
  id: string;
  documentType: string;
  validFrom?: string | Date | null;
  expiryDate?: string | Date | null;
  propertyId?: string | null;
  blockId?: string | null;
  sourceWorkOrderId?: string | null;
  createdAt?: string | Date | null;
} & ReviewedCertificate;

export function complianceDocumentStatusBadge(doc: ComplianceDocumentCardDoc) {
  const now = new Date();
  if (doc.validFrom) {
    const from = new Date(doc.validFrom.toString());
    const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (start > today) {
      return (
        <StatusBadge tone="muted" appearance="solid" testId={`badge-status-${doc.id}`}>
          Starts {formatDate(from, "d MMM yyyy")}
        </StatusBadge>
      );
    }
  }

  if (!doc.expiryDate) {
    return (
      <StatusBadge tone="warning" appearance="solid" testId={`badge-status-${doc.id}`}>
        No expiry date
      </StatusBadge>
    );
  }

  const expiryDate = new Date(doc.expiryDate.toString());
  const daysUntilExpiry = differenceInDays(expiryDate, now);

  if (isPast(expiryDate)) {
    return (
      <StatusBadge tone="critical" appearance="solid" testId={`badge-status-${doc.id}`}>
        Expired
      </StatusBadge>
    );
  }
  if (daysUntilExpiry <= 30) {
    return (
      <StatusBadge tone="warning" appearance="solid" testId={`badge-status-${doc.id}`}>
        Expiring Soon
      </StatusBadge>
    );
  }
  if (daysUntilExpiry <= 90) {
    return (
      <StatusBadge tone="info" appearance="solid" testId={`badge-status-${doc.id}`}>
        {daysUntilExpiry}d left
      </StatusBadge>
    );
  }

  return (
    <StatusBadge tone="success" appearance="solid" testId={`badge-status-${doc.id}`}>
      Current
    </StatusBadge>
  );
}

type ComplianceDocumentCardProps = {
  doc: ComplianceDocumentCardDoc;
  propertyName?: string | null;
  blockName?: string | null;
  allTags?: Tag[];
  docTags?: Tag[];
  tagsExpanded?: boolean;
  onExpandTags?: (docId: string) => void;
  onAddTag?: (docId: string, tagId: string) => void;
  onRemoveTag?: (docId: string, tagId: string) => void;
  onEdit: (doc: ComplianceDocumentCardDoc) => void;
  /** Hide property/block chips when the page already provides that context */
  hideEntityChips?: boolean;
  highlighted?: boolean;
};

export function ComplianceDocumentCard({
  doc,
  propertyName,
  blockName,
  allTags = [],
  docTags = [],
  tagsExpanded = false,
  onExpandTags,
  onAddTag,
  onRemoveTag,
  onEdit,
  hideEntityChips = false,
  highlighted = false,
}: ComplianceDocumentCardProps) {
  const [tagPopoverOpen, setTagPopoverOpen] = useState(false);
  const tagsEnabled = Boolean(onExpandTags && onAddTag && onRemoveTag);
  const availableTags = allTags.filter((tag) => !docTags.some((dt) => dt.id === tag.id));

  return (
    <SurfaceCard
      intensity="panel"
      lift
      id={`compliance-doc-${doc.id}`}
      className={cn(highlighted && IVY_FOCUS_CLASS)}
      data-testid={`card-document-${doc.id}`}
    >
      <CardHeader className="p-4 md:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 flex-1 space-y-2">
            <CardTitle className="text-base md:text-lg flex items-center gap-2 flex-wrap">
              <FileText className="w-4 h-4 md:w-5 md:h-5 text-primary flex-shrink-0" />
              <span data-testid={`text-document-type-${doc.id}`} className="break-words">
                {doc.documentType}
              </span>
            </CardTitle>

            <div className="space-y-1.5 text-xs md:text-sm text-muted-foreground">
              {!hideEntityChips && propertyName ? (
                <div className="flex items-center gap-1.5 min-w-0">
                  <Home className="w-3 h-3 md:w-4 md:h-4 shrink-0" />
                  <span className="truncate">{propertyName}</span>
                </div>
              ) : null}

              {!hideEntityChips && blockName ? (
                <div className="flex items-center gap-1.5 min-w-0">
                  <Building2 className="w-3 h-3 md:w-4 md:h-4 shrink-0" />
                  <span className="truncate">{blockName}</span>
                </div>
              ) : null}

              {doc.validFrom ? (
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3 h-3 md:w-4 md:h-4 shrink-0" />
                  <span data-testid={`text-valid-from-${doc.id}`}>
                    From {formatDate(new Date(doc.validFrom.toString()), "d MMM yyyy")}
                  </span>
                </div>
              ) : null}

              {doc.expiryDate ? (
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3 h-3 md:w-4 md:h-4 shrink-0" />
                  <span data-testid={`text-expiry-date-${doc.id}`}>
                    Expires {formatDate(new Date(doc.expiryDate.toString()), "d MMM yyyy")}
                  </span>
                </div>
              ) : null}

              {doc.sourceWorkOrderId ? (
                <div
                  className="flex items-center gap-1.5"
                  data-testid={`text-source-work-order-${doc.id}`}
                >
                  <Wrench className="w-3 h-3 md:w-4 md:h-4 shrink-0" />
                  <span>Source: Work Order</span>
                </div>
              ) : null}
            </div>

            <CertificateReview doc={doc} />

            {tagsEnabled ? (
              <div className="flex flex-wrap items-center gap-2">
                {tagsExpanded &&
                  docTags.map((tag) => (
                    <Badge
                      key={tag.id}
                      variant="outline"
                      style={
                        {
                          borderColor: tag.color || undefined,
                          backgroundColor: tag.color ? `${tag.color}15` : undefined,
                          color: tag.color || undefined,
                        } as React.CSSProperties
                      }
                      className="gap-1 text-xs"
                      data-testid={`badge-tag-${tag.id}`}
                    >
                      {tag.name}
                      <button
                        type="button"
                        onClick={() => onRemoveTag?.(doc.id, tag.id)}
                        className="hover:bg-background/20 rounded-full p-0.5"
                        data-testid={`button-remove-tag-${tag.id}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </Badge>
                  ))}

                {tagsExpanded ? (
                  <Popover open={tagPopoverOpen} onOpenChange={setTagPopoverOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-6 px-2 text-xs"
                        data-testid={`button-add-tag-${doc.id}`}
                      >
                        <Plus className="w-3 h-3 mr-1" />
                        Tag
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-64 p-0" align="start">
                      <Command>
                        <CommandInput placeholder="Search tags..." />
                        <CommandList>
                          <CommandEmpty>No tags found.</CommandEmpty>
                          <CommandGroup>
                            {availableTags.map((tag) => (
                              <CommandItem
                                key={tag.id}
                                onSelect={() => {
                                  onAddTag?.(doc.id, tag.id);
                                  setTagPopoverOpen(false);
                                }}
                                data-testid={`option-tag-${tag.id}`}
                              >
                                <div className="flex items-center gap-2">
                                  <div
                                    className="w-3 h-3 rounded-full flex-shrink-0"
                                    style={
                                      {
                                        backgroundColor: tag.color || undefined,
                                      } as React.CSSProperties
                                    }
                                  />
                                  <span>{tag.name}</span>
                                </div>
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                ) : null}

                {!tagsExpanded ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    onClick={() => onExpandTags?.(doc.id)}
                    data-testid={`button-manage-tags-${doc.id}`}
                  >
                    <TagIcon className="w-3 h-3 mr-1" />
                    Manage Tags
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
            {complianceDocumentStatusBadge(doc)}
            <Button
              variant="outline"
              size="sm"
              onClick={() => onEdit(doc)}
              data-testid={`button-edit-document-${doc.id}`}
              className="text-xs md:text-sm"
            >
              <Pencil className="w-3 h-3 md:w-4 md:h-4 mr-1" />
              <span className="hidden sm:inline">Edit</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              asChild
              data-testid={`button-view-document-${doc.id}`}
              className="text-xs md:text-sm"
            >
              <a href={`/api/compliance/${doc.id}/view`} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="w-3 h-3 md:w-4 md:h-4 mr-1" />
                <span className="hidden sm:inline">View</span>
              </a>
            </Button>
          </div>
        </div>
      </CardHeader>
      {doc.createdAt ? (
        <CardContent className="pt-0 px-4 md:px-6 pb-4 md:pb-6">
          <p className="text-xs md:text-sm text-muted-foreground">
            Uploaded {formatDate(new Date(doc.createdAt.toString()), "d MMM yyyy")}
          </p>
        </CardContent>
      ) : null}
    </SurfaceCard>
  );
}
