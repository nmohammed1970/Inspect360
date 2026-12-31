import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { TeamMemberDetailSheet } from "@/components/TeamMemberDetailSheet";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import {
  contactToTeamMemberDetail,
  resolveMaintenanceMemberUserId,
  type TeamMemberDetailPerson,
} from "@/lib/maintenanceTeamMember";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Contact, User } from "@shared/schema";

export type SelectedMaintenanceMember = {
  userId: string | null;
  contactId: string | null;
  email?: string | null;
} | null;

export function MaintenanceTeamMemberSheets({
  selectedMember,
  onSelectedMemberChange,
}: {
  selectedMember: SelectedMaintenanceMember;
  onSelectedMemberChange: (member: SelectedMaintenanceMember) => void;
}) {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const { user: currentUser } = useAuth();
  const [memberPendingDelete, setMemberPendingDelete] = useState<User | null>(null);

  const { data: teamMembers = [], isLoading: teamLoading } = useQuery<User[]>({
    queryKey: ["/api/team"],
  });

  const resolvedUserId =
    selectedMember?.userId ||
    resolveMaintenanceMemberUserId(
      {
        userId: selectedMember?.userId,
        contactId: selectedMember?.contactId,
        contact: selectedMember?.email ? { email: selectedMember.email } : null,
      },
      teamMembers,
    );

  const selectedUserFromTeam =
    teamMembers.find((member) => member.id === resolvedUserId) ??
    teamMembers.find(
      (member) =>
        Boolean(selectedMember?.email) &&
        member.email?.toLowerCase() === selectedMember?.email?.toLowerCase(),
    ) ??
    null;

  const { data: selectedUserFallback = null, isLoading: fallbackLoading } = useQuery<User | null>({
    queryKey: ["/api/users", resolvedUserId],
    queryFn: async () => {
      const res = await fetch(`/api/users/${resolvedUserId}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to load team member");
      return res.json();
    },
    enabled: Boolean(resolvedUserId && !selectedUserFromTeam),
  });

  const selectedUser = selectedUserFromTeam ?? selectedUserFallback;

  const { data: selectedContact = null, isLoading: contactLoading } = useQuery<Contact | null>({
    queryKey: ["/api/contacts", selectedMember?.contactId],
    queryFn: async () => {
      const res = await fetch(`/api/contacts/${selectedMember?.contactId}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to load contact");
      return res.json();
    },
    enabled: Boolean(selectedMember?.contactId && !selectedUser),
  });

  const waitingForUserMatch = Boolean(
    selectedMember &&
      (selectedMember.userId || selectedMember.email) &&
      (teamLoading || (resolvedUserId && fallbackLoading)),
  );
  const contactDetail =
    !selectedUser && !waitingForUserMatch ? contactToTeamMemberDetail(selectedContact) : null;
  const detailMember: TeamMemberDetailPerson | null = selectedUser ?? contactDetail;
  const detailLoading = Boolean(
    selectedMember && !detailMember && (waitingForUserMatch || contactLoading),
  );

  const toggleStatusMutation = useMutation({
    mutationFn: async ({ userId, isActive }: { userId: string; isActive: boolean }) => {
      return await apiRequest("PATCH", `/api/team/${userId}/status`, { isActive });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/team"] });
      toast({
        title: "Status updated successfully",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to update status",
      });
    },
  });

  const deleteMemberMutation = useMutation({
    mutationFn: async (userId: string) => {
      const res = await apiRequest("DELETE", `/api/team/${userId}`);
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({ message: "Unknown error" }));
        throw new Error(errorData.message || `Server error: ${res.status}`);
      }
      return await res.json();
    },
    onSuccess: async (_data, userId) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/team"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/team-availability"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/teams"] });
      setMemberPendingDelete(null);
      if (selectedMember?.userId === userId || selectedUser?.id === userId) {
        onSelectedMemberChange(null);
      }
      toast({
        title: "Team member deleted",
        description: "Their account was removed. Assignments were cleared and the email can be used again.",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Could not delete team member",
        description: error.message || "Failed to delete team member",
      });
    },
  });

  return (
    <>
      <TeamMemberDetailSheet
        member={detailMember}
        open={Boolean(selectedMember)}
        loading={detailLoading}
        fetchDocuments={Boolean(selectedUser)}
        showAccountActions={Boolean(selectedUser)}
        currentUserId={currentUser?.id}
        togglePending={toggleStatusMutation.isPending}
        deletePending={deleteMemberMutation.isPending}
        onOpenChange={(open) => {
          if (!open) onSelectedMemberChange(null);
        }}
        onEdit={(member) => {
          onSelectedMemberChange(null);
          if (selectedUser) {
            navigate(`/team/${member.id}/edit`);
            return;
          }
          if (selectedMember?.contactId) {
            navigate(`/contacts/${selectedMember.contactId}/edit`);
          }
        }}
        onToggleStatus={(member) => {
          if (!selectedUser) return;
          toggleStatusMutation.mutate({
            userId: member.id,
            isActive: member.isActive === false,
          });
        }}
        onDelete={(member) => {
          if (!selectedUser) return;
          setMemberPendingDelete(selectedUser.id === member.id ? selectedUser : null);
        }}
      />

      <AlertDialog
        open={!!memberPendingDelete}
        onOpenChange={(open) => {
          if (!open && !deleteMemberMutation.isPending) setMemberPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete team member permanently?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  This will permanently remove{" "}
                  <span className="font-medium text-foreground">
                    {memberPendingDelete?.firstName && memberPendingDelete?.lastName
                      ? `${memberPendingDelete.firstName} ${memberPendingDelete.lastName}`
                      : memberPendingDelete?.email}
                  </span>{" "}
                  ({memberPendingDelete?.email}) from your organisation.
                </p>
                <p>
                  Their inspections, maintenance jobs, and work orders will be unassigned. Historical
                  records stay, but this account is wiped so the same email can be added again later
                  (including under another organisation).
                </p>
                <p className="font-medium text-destructive">This cannot be undone.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMemberMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteMemberMutation.isPending || !memberPendingDelete}
              onClick={(e) => {
                e.preventDefault();
                if (memberPendingDelete) {
                  deleteMemberMutation.mutate(memberPendingDelete.id);
                }
              }}
            >
              {deleteMemberMutation.isPending ? "Deleting..." : "Delete permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
