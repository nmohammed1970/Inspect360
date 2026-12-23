import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useRoute } from "wouter";
import { Eye, EyeOff, FileText, Upload, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormPageLayout } from "@/components/FormPageLayout";
import { FormSection } from "@/components/FormSection";
import { COMPLIANCE_DOCUMENT_ACCEPT, ObjectUploader } from "@/components/ObjectUploader";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useBackHref } from "@/navigation/useBackHref";
import { formGrid2 } from "@/lib/responsive";
import { getTeamRoleDisplayLabel } from "@shared/roleLabels";
import { isExpiryDateInPast, parseCertificateExpiryDate } from "@shared/workOrderCertificates";
import type { User, UserDocument } from "@shared/schema";

type CertificateDraft = {
  key: string;
  id?: string;
  fileUrl: string;
  description: string;
  expiryDate: string;
  originalDescription?: string;
  originalExpiryDate?: string;
};

function expiryInputValue(value: string | Date | null | undefined): string {
  return parseCertificateExpiryDate(value) || "";
}

function certificateFileLabel(fileUrl: string): string {
  const name = fileUrl.split("/").pop() || "Certificate";
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

function validateCertificates(certs: CertificateDraft[]): string | null {
  for (const cert of certs) {
    if (!cert.description.trim()) return "Each certificate needs a description.";
    if (!cert.expiryDate) return "Each certificate needs an expiry date.";
    const changedExpiry = !cert.id || cert.expiryDate !== cert.originalExpiryDate;
    if (changedExpiry && isExpiryDateInPast(cert.expiryDate)) {
      return "Expiry date cannot be in the past.";
    }
  }
  return null;
}

class CertificateSaveError extends Error {
  drafts: CertificateDraft[];
  removedIds: string[];
  constructor(message: string, drafts: CertificateDraft[], removedIds: string[]) {
    super(message);
    this.drafts = drafts;
    this.removedIds = removedIds;
  }
}

async function persistCertificates(
  memberId: string,
  drafts: CertificateDraft[],
  removedIds: string[],
): Promise<CertificateDraft[]> {
  const remainingRemoved = [...removedIds];
  const next = drafts.map((draft) => ({ ...draft }));
  try {
    while (remainingRemoved.length > 0) {
      const id = remainingRemoved[0];
      await apiRequest("DELETE", `/api/user-documents/${id}`);
      remainingRemoved.shift();
    }
    for (const draft of next) {
      const description = draft.description.trim();
      if (!draft.id) {
        const res = await apiRequest("POST", `/api/users/${memberId}/documents`, {
          documentName: description,
          documentType: "certification",
          fileUrl: draft.fileUrl,
          expiryDate: draft.expiryDate,
        });
        const saved = (await res.json()) as UserDocument;
        draft.id = saved.id;
        draft.key = saved.id;
        draft.description = description;
        draft.originalDescription = description;
        draft.originalExpiryDate = draft.expiryDate;
        continue;
      }
      const changed =
        description !== (draft.originalDescription || "") ||
        draft.expiryDate !== (draft.originalExpiryDate || "");
      if (!changed) continue;
      await apiRequest("PATCH", `/api/user-documents/${draft.id}`, {
        documentName: description,
        expiryDate: draft.expiryDate,
      });
      draft.description = description;
      draft.originalDescription = description;
      draft.originalExpiryDate = draft.expiryDate;
    }
    return next;
  } catch (error: any) {
    throw new CertificateSaveError(
      error?.message || "Failed to save certificates",
      next,
      remainingRemoved,
    );
  }
}

export default function TeamMemberFormPage() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [isEdit, editParams] = useRoute("/team/:id/edit");
  const userId = isEdit ? editParams?.id : undefined;
  const backHref = useBackHref("/team");

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState("clerk");
  const [skillsText, setSkillsText] = useState("");
  const [education, setEducation] = useState("");
  const [certificates, setCertificates] = useState<CertificateDraft[]>([]);
  const [removedDocumentIds, setRemovedDocumentIds] = useState<string[]>([]);
  const [certDescription, setCertDescription] = useState("");
  const [certExpiry, setCertExpiry] = useState("");

  const { data: existing, isLoading } = useQuery<User>({
    queryKey: ["/api/team", userId],
    queryFn: async () => {
      const res = await fetch(`/api/users/${userId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load team member");
      return res.json();
    },
    enabled: Boolean(userId),
  });

  useEffect(() => {
    if (!existing || !userId) {
      if (!userId) {
        setCertificates([]);
        setRemovedDocumentIds([]);
        setCertDescription("");
        setCertExpiry("");
      }
      return;
    }
    setFirstName(existing.firstName || "");
    setLastName(existing.lastName || "");
    setEmail(existing.email || "");
    setUsername(existing.username || "");
    setPhone(existing.phone || "");
    setRole(existing.role || "clerk");
    setSkillsText((existing.skills || []).join(", "));
    setEducation(existing.education || "");
    setRemovedDocumentIds([]);
    setCertDescription("");
    setCertExpiry("");

    void (async () => {
      const legacy = (existing.certificateUrls || [])
        .filter((url) => url && url.trim())
        .map((fileUrl, index) => ({
          key: `legacy-${index}-${fileUrl}`,
          fileUrl,
          description: "",
          expiryDate: "",
        }));
      try {
        const res = await fetch(`/api/users/${userId}/documents`, { credentials: "include" });
        if (!res.ok) {
          setCertificates(legacy);
          return;
        }
        const docs = (await res.json()) as UserDocument[];
        const mapped: CertificateDraft[] = docs.map((doc) => {
          const expiryDate = expiryInputValue(doc.expiryDate);
          return {
            key: doc.id,
            id: doc.id,
            fileUrl: doc.fileUrl,
            description: doc.documentName || "",
            expiryDate,
            originalDescription: doc.documentName || "",
            originalExpiryDate: expiryDate,
          };
        });
        const known = new Set(mapped.map((doc) => doc.fileUrl));
        setCertificates([...mapped, ...legacy.filter((item) => !known.has(item.fileUrl))]);
      } catch {
        setCertificates(legacy);
      }
    })();
  }, [existing, userId]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const skills = skillsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const certificateUrls = certificates
        .map((cert) => cert.fileUrl.trim())
        .filter(
          (url) =>
            url.startsWith("/objects/") ||
            url.startsWith("http://") ||
            url.startsWith("https://"),
        );

      let memberId = userId;
      if (userId) {
        const payload: Record<string, unknown> = {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim(),
          username: username.trim(),
          phone: phone.trim(),
          role,
          skills,
          education: education.trim(),
          certificateUrls,
        };
        if (password) payload.password = password;
        await apiRequest("PATCH", `/api/team/${userId}`, payload);
      } else {
        const res = await apiRequest("POST", "/api/team", {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim(),
          username: username.trim(),
          password,
          phone: phone.trim() || undefined,
          role,
          skills,
          education: education.trim() || undefined,
          certificateUrls,
        });
        const created = await res.json();
        memberId = created.id;
      }

      if (!memberId) throw new Error("Missing team member id");
      try {
        const saved = await persistCertificates(memberId, certificates, removedDocumentIds);
        setCertificates(saved);
        setRemovedDocumentIds([]);
      } catch (error) {
        if (error instanceof CertificateSaveError) {
          setCertificates(error.drafts);
          setRemovedDocumentIds(error.removedIds);
        }
        throw error;
      }
      return memberId;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/team"] });
      toast({
        title: "Success",
        description: userId ? "Team member updated" : "Team member created",
      });
      navigate(backHref);
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to save team member",
      });
    },
  });

  if (userId && isLoading) {
    return <div className="container mx-auto p-6">Loading...</div>;
  }

  return (
    <FormPageLayout
      icon={Users}
      title={userId ? "Edit Team Member" : "Add Team Member"}
      description={
        userId
          ? "Update team member profile information"
          : "Create a new team member with complete profile"
      }
      backHref={backHref}
      actions={
        <>
          <Button type="button" variant="outline" onClick={() => navigate(backHref)}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="team-member-form"
            disabled={saveMutation.isPending}
            data-testid="button-submit-team-member"
          >
            {saveMutation.isPending ? "Saving..." : userId ? "Update Member" : "Create Member"}
          </Button>
        </>
      }
    >
      <form
        id="team-member-form"
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (!firstName || !lastName || !email || !username || (!userId && !password)) {
            toast({
              variant: "destructive",
              title: "Validation Error",
              description: "Please fill in all required fields",
            });
            return;
          }
          const pendingDescription = certDescription.trim();
          const pendingExpiry = certExpiry.trim();
          if (pendingDescription || pendingExpiry) {
            toast({
              variant: "destructive",
              title: "Certificate not uploaded",
              description: "Upload the certificate file, or clear the description and expiry date.",
            });
            return;
          }
          const certificateError = validateCertificates(certificates);
          if (certificateError) {
            toast({
              variant: "destructive",
              title: "Certificate details required",
              description: certificateError,
            });
            return;
          }
          saveMutation.mutate();
        }}
      >
        <FormSection title="Basic info">
          <div className={formGrid2}>
            <div>
              <Label required>First Name</Label>
              <Input
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                data-testid="input-first-name"
              />
            </div>
            <div>
              <Label required>Last Name</Label>
              <Input
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                data-testid="input-last-name"
              />
            </div>
            <div>
              <Label required>Email</Label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                data-testid="input-email"
              />
            </div>
            <div>
              <Label required>Username</Label>
              <Input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                data-testid="input-username"
              />
            </div>
            <div>
              <Label required={!userId}>{userId ? "New Password (optional)" : "Password"}</Label>
              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  data-testid="input-password"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  data-testid="button-toggle-password"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div>
              <Label>Phone</Label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                data-testid="input-phone"
              />
            </div>
            <div>
              <Label required>Role</Label>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger data-testid="select-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="owner">{getTeamRoleDisplayLabel("owner")}</SelectItem>
                  <SelectItem value="clerk">{getTeamRoleDisplayLabel("clerk")}</SelectItem>
                  <SelectItem value="compliance">{getTeamRoleDisplayLabel("compliance")}</SelectItem>
                  <SelectItem value="contractor">{getTeamRoleDisplayLabel("contractor")}</SelectItem>
                  <SelectItem value="maintenance_admin">
                    {getTeamRoleDisplayLabel("maintenance_admin")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </FormSection>

        <FormSection title="Professional">
          <div className={formGrid2}>
            <div className="md:col-span-2">
              <Label>Skills (comma-separated)</Label>
              <Input
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                placeholder="Plumbing, Electrical"
                data-testid="input-skills"
              />
            </div>
            <div className="md:col-span-2">
              <Label>Education</Label>
              <Textarea
                value={education}
                onChange={(e) => setEducation(e.target.value)}
                rows={3}
                data-testid="input-education"
              />
            </div>
          </div>
        </FormSection>

        <FormSection title="Certificates & documents">
          <div className="md:col-span-2 space-y-4">
            <p className="text-sm text-muted-foreground">
              Each certificate needs a description and an expiry date. When it expires, the member
              is emailed and an alert appears in New Requests.
            </p>

            <div className="space-y-3 rounded-lg border border-border/80 p-3">
              <div className="space-y-2">
                <Label htmlFor="certificate-description">
                  Description <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="certificate-description"
                  value={certDescription}
                  onChange={(event) => setCertDescription(event.target.value)}
                  placeholder="Gas Safe certificate"
                  data-testid="input-certificate-description"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="certificate-expiry">
                  Expiry date <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="certificate-expiry"
                  type="date"
                  value={certExpiry}
                  onChange={(event) => setCertExpiry(event.target.value)}
                  data-testid="input-certificate-expiry"
                />
              </div>
              {certDescription.trim() && certExpiry && !isExpiryDateInPast(certExpiry) ? (
                <ObjectUploader
                  maxNumberOfFiles={1}
                  accept={COMPLIANCE_DOCUMENT_ACCEPT}
                  onGetUploadParameters={async () => {
                    const response = await fetch("/api/objects/upload", {
                      method: "POST",
                      credentials: "include",
                    });
                    const { uploadURL } = await response.json();
                    return { method: "PUT", url: uploadURL };
                  }}
                  onComplete={async (result) => {
                    try {
                      const file = result.successful?.[0];
                      if (!file?.uploadURL) {
                        throw new Error("No certificate was uploaded");
                      }
                      let fileUrl = file.uploadURL;
                      if (fileUrl.startsWith("http://") || fileUrl.startsWith("https://")) {
                        fileUrl = new URL(fileUrl).pathname;
                      }
                      if (!fileUrl.startsWith("/objects/")) {
                        throw new Error("Invalid certificate file");
                      }
                      const absoluteUrl = `${window.location.origin}${fileUrl}`;
                      const response = await fetch("/api/objects/set-acl", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        credentials: "include",
                        body: JSON.stringify({ photoUrl: absoluteUrl }),
                      });
                      if (!response.ok) {
                        const errorData = await response
                          .json()
                          .catch(() => ({ error: "Unknown error" }));
                        throw new Error(errorData.error || "Failed to save the certificate file");
                      }
                      const { objectPath } = await response.json();
                      const description = certDescription.trim();
                      const expiryDate = certExpiry;
                      setCertificates((current) => [
                        ...current,
                        {
                          key: `new-${Date.now()}`,
                          fileUrl: objectPath || fileUrl,
                          description,
                          expiryDate,
                        },
                      ]);
                      setCertDescription("");
                      setCertExpiry("");
                      toast({
                        title: "Certificate added",
                        description: "Save the profile to keep this certificate.",
                      });
                    } catch (error: any) {
                      toast({
                        title: "Upload error",
                        description: error.message || "Failed to upload the certificate.",
                        variant: "destructive",
                      });
                    }
                  }}
                  buttonClassName="w-full"
                >
                  <Upload className="w-4 h-4 mr-2" />
                  Upload certificate
                </ObjectUploader>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    if (!certDescription.trim() || !certExpiry) {
                      toast({
                        variant: "destructive",
                        title: "Certificate details required",
                        description: "Enter a description and expiry date before uploading.",
                      });
                      return;
                    }
                    toast({
                      variant: "destructive",
                      title: "Expiry date invalid",
                      description: "Expiry date cannot be in the past.",
                    });
                  }}
                >
                  <Upload className="w-4 h-4 mr-2" />
                  Upload certificate
                </Button>
              )}
            </div>

            {certificates.length > 0 ? (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  {certificates.length} certificate(s)
                </p>
                {certificates.map((cert, idx) => {
                  const expired = !!cert.expiryDate && isExpiryDateInPast(cert.expiryDate);
                  return (
                    <div key={cert.key} className="space-y-2 rounded-lg border p-3">
                      <div className="flex items-start gap-2">
                        <FileText className="mt-2 h-4 w-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 flex-1 space-y-2">
                          <Input
                            value={cert.description}
                            onChange={(event) => {
                              const description = event.target.value;
                              setCertificates((current) =>
                                current.map((item) =>
                                  item.key === cert.key ? { ...item, description } : item,
                                ),
                              );
                            }}
                            placeholder="Description"
                            aria-label="Certificate description"
                            data-testid={`input-certificate-description-${idx}`}
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <Input
                              type="date"
                              value={cert.expiryDate}
                              onChange={(event) => {
                                const expiryDate = event.target.value;
                                setCertificates((current) =>
                                  current.map((item) =>
                                    item.key === cert.key ? { ...item, expiryDate } : item,
                                  ),
                                );
                              }}
                              aria-label="Certificate expiry date"
                              className="w-auto"
                              data-testid={`input-certificate-expiry-${idx}`}
                            />
                            {expired ? <Badge variant="destructive">Expired</Badge> : null}
                            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                              {certificateFileLabel(cert.fileUrl)}
                            </span>
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => {
                            setCertificates((current) =>
                              current.filter((item) => item.key !== cert.key),
                            );
                            if (cert.id) {
                              setRemovedDocumentIds((current) =>
                                current.includes(cert.id!) ? current : [...current, cert.id!],
                              );
                            }
                          }}
                          data-testid={`button-remove-certificate-${idx}`}
                          aria-label="Remove certificate"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        </FormSection>
      </form>
    </FormPageLayout>
  );
}
