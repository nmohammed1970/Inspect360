import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useRoute } from "wouter";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormPageLayout } from "@/components/FormPageLayout";
import { FormSection } from "@/components/FormSection";
import { PhoneInput } from "@/components/PhoneInput";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useBackHref } from "@/navigation/useBackHref";
import { formGrid2 } from "@/lib/responsive";
import type { Contact } from "@shared/schema";

export default function ContactFormPage() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [isEdit, editParams] = useRoute("/contacts/:id/edit");
  const contactId = isEdit ? editParams?.id : undefined;
  const backHref = useBackHref("/contacts");

  const [type, setType] = useState("other");
  const [companyName, setCompanyName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [phoneValue, setPhoneValue] = useState("");
  const [notes, setNotes] = useState("");

  const { data: existing, isLoading } = useQuery<Contact>({
    queryKey: ["/api/contacts", contactId],
    enabled: Boolean(contactId),
  });

  useEffect(() => {
    if (!existing) return;
    setType(existing.type || "other");
    setCompanyName(existing.companyName || "");
    setFirstName(existing.firstName || "");
    setLastName(existing.lastName || "");
    setEmail(existing.email || "");
    setJobTitle(existing.jobTitle || "");
    setPhoneValue(existing.phone || "");
    setNotes(existing.notes || "");
  }, [existing]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        type,
        companyName: companyName || null,
        firstName,
        lastName,
        email: email || null,
        jobTitle: jobTitle || null,
        phone: phoneValue || null,
        notes: notes || null,
      };
      if (contactId) {
        const res = await apiRequest("PATCH", `/api/contacts/${contactId}`, payload);
        return res.json();
      }
      const res = await apiRequest("POST", "/api/contacts", payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/contacts"] });
      toast({
        title: "Success",
        description: contactId ? "Contact updated successfully" : "Contact created successfully",
      });
      navigate(backHref);
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to save contact",
      });
    },
  });

  if (contactId && isLoading) {
    return <div className="container mx-auto p-6">Loading...</div>;
  }

  return (
    <FormPageLayout
      icon={Users}
      title={contactId ? "Edit Contact" : "Add New Contact"}
      description={contactId ? "Update contact information" : "Create a new contact entry"}
      backHref={backHref}
      actions={
        <>
          <Button type="button" variant="outline" onClick={() => navigate(backHref)}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="contact-form"
            disabled={saveMutation.isPending}
            data-testid="button-submit-contact"
          >
            {saveMutation.isPending ? "Saving..." : contactId ? "Update Contact" : "Create Contact"}
          </Button>
        </>
      }
    >
      <form
        id="contact-form"
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (!firstName || !lastName) {
            toast({
              variant: "destructive",
              title: "Validation Error",
              description: "First and last name are required",
            });
            return;
          }
          saveMutation.mutate();
        }}
      >
        <FormSection title="Basics">
          <div className={formGrid2}>
            <div>
              <Label required>Contact Type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger data-testid="select-contact-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="internal">Internal</SelectItem>
                  <SelectItem value="contractor">Maintenance Contractor</SelectItem>
                  <SelectItem value="lead">Lead</SelectItem>
                  <SelectItem value="company">Company</SelectItem>
                  <SelectItem value="partner">Partner</SelectItem>
                  <SelectItem value="vendor">Vendor</SelectItem>
                  <SelectItem value="tenant">Tenant</SelectItem>
                  <SelectItem value="landlord">Landlord</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Company Name</Label>
              <Input
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                data-testid="input-company-name"
              />
            </div>
            <div>
              <Label required>First Name</Label>
              <Input
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                required
                data-testid="input-first-name"
              />
            </div>
            <div>
              <Label required>Last Name</Label>
              <Input
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                required
                data-testid="input-last-name"
              />
            </div>
            <div>
              <Label>Email</Label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                data-testid="input-email"
              />
            </div>
            <div>
              <Label>Job Title</Label>
              <Input
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                data-testid="input-job-title"
              />
            </div>
            <div className="md:col-span-2">
              <Label>Phone</Label>
              <PhoneInput value={phoneValue} onChange={setPhoneValue} />
            </div>
            <div className="md:col-span-2">
              <Label>Notes</Label>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                data-testid="input-notes"
              />
            </div>
          </div>
        </FormSection>
      </form>
    </FormPageLayout>
  );
}
