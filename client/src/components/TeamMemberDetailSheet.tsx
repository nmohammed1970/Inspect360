import { useQuery } from "@tanstack/react-query";
import { Briefcase, FileText, GraduationCap, Loader2, MapPin, Pencil, Trash2, UserCheck, UserX } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { getTeamRoleDisplayLabel } from "@shared/roleLabels";
import { isExpiryDateInPast, parseCertificateExpiryDate } from "@shared/workOrderCertificates";
import type { TeamMemberDetailPerson } from "@/lib/maintenanceTeamMember";
import type { UserDocument } from "@shared/schema";

function certificateFileLabel(fileUrl: string): string {
  const name = fileUrl.split("/").pop() || "Certificate";
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

function getRoleBadgeVariant(role: string) {
  switch (role) {
    case "owner":
      return "default" as const;
    case "clerk":
      return "secondary" as const;
    case "compliance":
      return "outline" as const;
    default:
      return "secondary" as const;
  }
}

function formatAddress(addr: TeamMemberDetailPerson["address"]) {
  if (!addr) return "";
  return addr.formatted || [addr.street, addr.city, addr.state, addr.postalCode, addr.country].filter(Boolean).join(", ");
}

export function TeamMemberDetailSheet({
  member,
  open,
  loading = false,
  fetchDocuments = true,
  showAccountActions = true,
  currentUserId,
  togglePending,
  deletePending,
  onOpenChange,
  onEdit,
  onToggleStatus,
  onDelete,
}: {
  member: TeamMemberDetailPerson | null;
  open: boolean;
  loading?: boolean;
  fetchDocuments?: boolean;
  showAccountActions?: boolean;
  currentUserId?: string | null;
  togglePending?: boolean;
  deletePending?: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (member: TeamMemberDetailPerson) => void;
  onToggleStatus?: (member: TeamMemberDetailPerson) => void;
  onDelete?: (member: TeamMemberDetailPerson) => void;
}) {
  const { data: documents = [], isLoading: documentsLoading } = useQuery<UserDocument[]>({
    queryKey: ["/api/users", member?.id, "documents"],
    queryFn: async () => {
      const res = await fetch(`/api/users/${member?.id}/documents`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to load certificates");
      return res.json();
    },
    enabled: Boolean(open && fetchDocuments && member?.id),
  });

  const displayName = member
    ? member.firstName && member.lastName
      ? `${member.firstName} ${member.lastName}`
      : member.username
    : "";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-[min(92vw,36rem)] sm:max-w-xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Team member</SheetTitle>
          <SheetDescription>
            {member
              ? [displayName, getTeamRoleDisplayLabel(member.role)].filter(Boolean).join(" · ")
              : "Member details"}
          </SheetDescription>
        </SheetHeader>

        {loading && !member ? (
          <div className="mt-8 flex justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : !member ? (
          <p className="mt-8 text-sm text-muted-foreground">This team member is no longer available.</p>
        ) : (
          <div className="mt-4 space-y-5">
            <div className="flex items-center gap-3">
              <Avatar
                className="h-14 w-14"
                key={`detail-avatar-${member.id}-${member.profileImageUrl || "no-image"}`}
              >
                <AvatarImage src={member.profileImageUrl || undefined} />
                <AvatarFallback className="bg-primary/10 text-primary text-lg">
                  {member.firstName?.[0]}
                  {member.lastName?.[0]}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="font-semibold truncate">{displayName}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge variant={getRoleBadgeVariant(member.role)}>
                    {getTeamRoleDisplayLabel(member.role)}
                  </Badge>
                  <Badge variant={member.isActive !== false ? "default" : "secondary"}>
                    {member.isActive !== false ? "Active" : "Inactive"}
                  </Badge>
                </div>
              </div>
            </div>

            <div className="rounded-lg border p-3 space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Username</span>
                <b className="text-right break-all">{member.username || "—"}</b>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Email</span>
                <b className="text-right break-all">{member.email || "—"}</b>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Phone</span>
                <b className="text-right">{member.phone || "—"}</b>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Role</span>
                <b className="text-right">{getTeamRoleDisplayLabel(member.role)}</b>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Status</span>
                <b className={member.isActive !== false ? "" : "text-muted-foreground"}>
                  {member.isActive !== false ? "Active" : "Inactive"}
                </b>
              </div>
            </div>

            <div>
              <h3 className="font-semibold text-sm mb-2 flex items-center gap-2">
                <MapPin className="h-4 w-4" />
                Address
              </h3>
              <p className="text-sm text-muted-foreground">
                {member.address ? formatAddress(member.address) : "No address on file."}
              </p>
            </div>

            <div>
              <h3 className="font-semibold text-sm mb-2 flex items-center gap-2">
                <Briefcase className="h-4 w-4" />
                Skills
              </h3>
              {member.skills && member.skills.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {member.skills.map((skill, idx) => (
                    <Badge key={idx} variant="outline" className="text-xs">
                      {skill}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No skills listed.</p>
              )}
            </div>

            <div>
              <h3 className="font-semibold text-sm mb-2 flex items-center gap-2">
                <GraduationCap className="h-4 w-4" />
                Education
              </h3>
              <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                {member.education?.trim() || "No education details."}
              </p>
            </div>

            <div>
              <h3 className="font-semibold text-sm mb-2 flex items-center gap-2">
                <FileText className="h-4 w-4" />
                Certificates
              </h3>
              {documentsLoading ? (
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              ) : documents.length === 0 &&
                !(member.certificateUrls && member.certificateUrls.length > 0) ? (
                <p className="text-sm text-muted-foreground">No certificates uploaded.</p>
              ) : (
                <div className="space-y-1 max-h-56 overflow-auto">
                  {documents.map((doc) => {
                    const expiry = parseCertificateExpiryDate(doc.expiryDate);
                    const expired = expiry ? isExpiryDateInPast(expiry) : false;
                    return (
                      <div
                        key={doc.id}
                        className="flex justify-between gap-3 text-xs border-b py-2"
                      >
                        <div className="min-w-0">
                          <p className="font-medium truncate">
                            {doc.documentName || certificateFileLabel(doc.fileUrl)}
                          </p>
                          <p className="text-muted-foreground truncate">
                            {certificateFileLabel(doc.fileUrl)}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className={expired ? "text-red-700 font-semibold" : ""}>
                            {expiry || "No expiry"}
                          </p>
                          {expired ? <Badge variant="destructive" className="mt-1">Expired</Badge> : null}
                        </div>
                      </div>
                    );
                  })}
                  {(member.certificateUrls || [])
                    .filter((url) => url && !documents.some((doc) => doc.fileUrl === url))
                    .map((url, idx) => (
                      <div
                        key={`legacy-${idx}-${url}`}
                        className="flex justify-between gap-3 text-xs border-b py-2"
                      >
                        <span className="truncate">{certificateFileLabel(url)}</span>
                        <span className="text-muted-foreground shrink-0">Legacy file</span>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2.5 pt-2 border-t">
              <Button
                variant="brand"
                className="w-full h-11 justify-center text-sm font-semibold shadow-sm hover:shadow-md"
                onClick={() => onEdit(member)}
                data-testid={`button-edit-detail-${member.id}`}
              >
                <Pencil className="h-4 w-4" />
                Edit Profile
              </Button>
              {showAccountActions ? (
                <>
                  <Button
                    variant={member.isActive !== false ? "outline" : "brand"}
                    className={cn(
                      "w-full h-11 justify-center text-sm font-semibold",
                      member.isActive !== false
                        ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 hover:text-rose-800 hover:border-rose-300"
                        : "shadow-sm hover:shadow-md",
                    )}
                    onClick={() => onToggleStatus?.(member)}
                    disabled={togglePending || currentUserId === member.id}
                    data-testid={`button-toggle-status-detail-${member.id}`}
                  >
                    {member.isActive !== false ? (
                      <UserX className="h-4 w-4" />
                    ) : (
                      <UserCheck className="h-4 w-4" />
                    )}
                    {member.isActive !== false ? "Disable Account" : "Enable Account"}
                  </Button>
                  {currentUserId !== member.id ? (
                    <Button
                      variant="ghost"
                      className="w-full h-10 justify-center text-sm text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                      onClick={() => onDelete?.(member)}
                      disabled={deletePending}
                      data-testid={`button-delete-detail-${member.id}`}
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete permanently
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
