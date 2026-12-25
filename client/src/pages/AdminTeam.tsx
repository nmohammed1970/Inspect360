import { useQuery, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useLocation } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";
import { postJson } from "@/lib/billing";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Plus, Trash2, Edit, Eye, EyeOff } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { DeleteConfirmDialog } from "@/components/DeleteConfirmDialog";
import { cn } from "@/lib/utils";
import { pagePad, textBreak, formGrid2, dialogFooterSticky, dialogContentBase } from "@/lib/responsive";

export default function AdminTeam() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [createDialog, setCreateDialog] = useState(false);
  const [editDialog, setEditDialog] = useState(false);
  const [deleteDialog, setDeleteDialog] = useState(false);
  const [selectedAdmin, setSelectedAdmin] = useState<any>(null);
  const [formData, setFormData] = useState({
    email: "",
    password: "",
    firstName: "",
    lastName: "",
  });
  const [permissions, setPermissions] = useState({ canManagePricing: false, canManageSales: false });
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState(false);

  // Fetch admin team
  const { data: admins = [], isLoading } = useQuery<any[]>({
    queryKey: ["/api/admin/team"],
    retry: false,
  });

  // Fetch current admin user to identify "You" in the list
  const { data: currentAdmin } = useQuery<{ id: string; canManagePricing: boolean }>({
    queryKey: ["/api/admin/me"],
    retry: false,
    throwOnError: false,
  });

  // Create admin mutation
  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await fetch("/api/admin/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to create admin");
      }
      return response.json();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/team"] });
      setCreateDialog(false);
      setFormData({ email: "", password: "", firstName: "", lastName: "" });
      toast({
        title: "Admin Created",
        description: "New admin user has been created successfully",
      });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Creation Failed",
        description: error.message,
      });
    },
  });

  // Update admin mutation
  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const response = await fetch(`/api/admin/team/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to update admin");
      }
      const changed =
        permissions.canManagePricing !== selectedAdmin.canManagePricing ||
        permissions.canManageSales !== selectedAdmin.canManageSales;
      if (currentAdmin?.canManagePricing && changed) {
        await postJson(`/api/admin/team/${id}/permissions`, permissions, "PUT");
        await queryClient.invalidateQueries({ queryKey: ["/api/admin/me"] });
      }
      return response.json();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/team"] });
      setEditDialog(false);
      toast({
        title: "Admin Updated",
        description: "Admin user has been updated successfully",
      });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Update Failed",
        description: error.message,
      });
    },
  });

  // Delete admin mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/admin/team/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to delete admin");
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/team"] });
      setDeleteDialog(false);
      setSelectedAdmin(null);
      toast({
        title: "Admin Deleted",
        description: "Admin user has been removed successfully",
      });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Deletion Failed",
        description: error.message,
      });
    },
  });

  const handleCreateClick = () => {
    setFormData({ email: "", password: "", firstName: "", lastName: "" });
    setCreateDialog(true);
  };

  const handleEditClick = (admin: any) => {
    setSelectedAdmin(admin);
    setFormData({
      email: admin.email,
      password: "",
      firstName: admin.firstName,
      lastName: admin.lastName,
    });
    setPermissions({ canManagePricing: admin.canManagePricing, canManageSales: admin.canManageSales });
    setEditDialog(true);
  };

  const handleDeleteClick = (admin: any) => {
    setSelectedAdmin(admin);
    setDeleteDialog(true);
  };

  const handleCreateSubmit = () => {
    createMutation.mutate(formData);
  };

  const handleEditSubmit = () => {
    if (selectedAdmin) {
      const updateData: any = {
        email: formData.email,
        firstName: formData.firstName,
        lastName: formData.lastName,
      };
      if (formData.password) {
        updateData.password = formData.password;
      }
      updateMutation.mutate({ id: selectedAdmin.id, data: updateData });
    }
  };

  const handleDeleteConfirm = () => {
    if (selectedAdmin) {
      deleteMutation.mutate(selectedAdmin.id);
    }
  };

  return (
    <>
    <div className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad)}>
        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between space-y-0 pb-4">
            <div className="min-w-0">
              <CardTitle>Admin Users</CardTitle>
              <CardDescription>
                Manage admin accounts with access to this dashboard
              </CardDescription>
            </div>
            <Button onClick={handleCreateClick} data-testid="button-create-admin" className="shrink-0 w-full sm:w-auto">
              <Plus className="w-4 h-4 mr-2" />
              Add Admin
            </Button>
          </CardHeader>
          <CardContent className="p-0 min-w-0">
            <div className="overflow-x-auto min-w-0">
            <Table className="min-w-[320px] [&_th]:bg-muted/40 [&_td]:py-3">
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="hidden sm:table-cell">Email</TableHead>
                  <TableHead className="hidden md:table-cell">Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">
                      Loading admin users...
                    </TableCell>
                  </TableRow>
                ) : admins.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">
                      No admin users found
                    </TableCell>
                  </TableRow>
                ) : (
                  admins.map((admin) => (
                    <TableRow key={admin.id} data-testid={`row-admin-${admin.id}`}>
                      <TableCell className={cn("font-medium", textBreak)}>
                        {admin.firstName} {admin.lastName}
                        {currentAdmin?.id === admin.id && (
                          <span className="ml-2 text-xs text-muted-foreground">(You)</span>
                        )}
                        <div className="mt-1 flex flex-wrap gap-1">
                          {admin.canManagePricing ? <Badge variant="secondary">Pricing</Badge> : null}
                          {admin.canManageSales ? <Badge variant="secondary">Sales</Badge> : null}
                        </div>
                        <div className={cn("sm:hidden text-xs text-muted-foreground mt-0.5", textBreak)}>{admin.email}</div>
                      </TableCell>
                      <TableCell className={cn("hidden sm:table-cell", textBreak)}>{admin.email}</TableCell>
                      <TableCell className="hidden md:table-cell text-sm text-muted-foreground whitespace-nowrap">
                        {new Date(admin.createdAt).toLocaleDateString()}
                      </TableCell>
                      <TableCell className="text-right space-x-2 whitespace-nowrap">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleEditClick(admin)}
                          data-testid={`button-edit-admin-${admin.id}`}
                        >
                          <Edit className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDeleteClick(admin)}
                          disabled={currentAdmin?.id === admin.id}
                          data-testid={`button-delete-admin-${admin.id}`}
                        >
                          <Trash2 className="w-4 h-4 text-destructive" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Create Dialog */}
      <Dialog open={createDialog} onOpenChange={setCreateDialog}>
        <DialogContent className={dialogContentBase} data-testid="dialog-create-admin">
          <DialogHeader>
            <DialogTitle>Create Admin User</DialogTitle>
            <DialogDescription>
              Add a new admin user with access to this dashboard
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className={formGrid2}>
            <div className="space-y-2">
              <Label>First Name</Label>
              <Input
                value={formData.firstName}
                onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                placeholder="John"
                data-testid="input-first-name"
              />
            </div>
            <div className="space-y-2">
              <Label>Last Name</Label>
              <Input
                value={formData.lastName}
                onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                placeholder="Doe"
                data-testid="input-last-name"
              />
            </div>
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="admin@inspect360.com"
                data-testid="input-email"
              />
            </div>
            <div className="space-y-2">
              <Label>Password</Label>
              <div className="relative">
              <Input
                  type={showCreatePassword ? "text" : "password"}
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                placeholder="Enter password"
                data-testid="input-password"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowCreatePassword(!showCreatePassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  data-testid="button-toggle-password"
                >
                  {showCreatePassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
          <DialogFooter className={dialogFooterSticky}>
            <Button variant="outline" onClick={() => setCreateDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleCreateSubmit}
              disabled={createMutation.isPending}
              data-testid="button-submit-create"
            >
              {createMutation.isPending ? "Creating..." : "Create Admin"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={editDialog} onOpenChange={setEditDialog}>
        <DialogContent className={dialogContentBase} data-testid="dialog-edit-admin">
          <DialogHeader>
            <DialogTitle>Edit Admin User</DialogTitle>
            <DialogDescription>
              Update admin user information
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className={formGrid2}>
            <div className="space-y-2">
              <Label>First Name</Label>
              <Input
                value={formData.firstName}
                onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                data-testid="input-edit-first-name"
              />
            </div>
            <div className="space-y-2">
              <Label>Last Name</Label>
              <Input
                value={formData.lastName}
                onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                data-testid="input-edit-last-name"
              />
            </div>
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                data-testid="input-edit-email"
              />
            </div>
            <div className="space-y-2">
              <Label>New Password (leave blank to keep current)</Label>
              <div className="relative">
              <Input
                  type={showEditPassword ? "text" : "password"}
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                placeholder="Enter new password"
                data-testid="input-edit-password"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowEditPassword(!showEditPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  data-testid="button-toggle-edit-password"
                >
                  {showEditPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
            <fieldset className="space-y-3 border-t pt-4" disabled={!currentAdmin?.canManagePricing}>
              <legend className="sr-only">Billing access</legend>
              {([
                ["canManagePricing", "Pricing access", "Prices, contracts, credit changes and billing reports"],
                ["canManageSales", "Sales access", "Enterprise enquiries and contact details"],
              ] as const).map(([key, label, hint]) => (
                <div key={key} className="flex items-start gap-2">
                  <Checkbox
                    id={`admin-${key}`}
                    className="mt-0.5"
                    checked={permissions[key]}
                    onCheckedChange={(v) => setPermissions((p) => ({ ...p, [key]: v === true }))}
                    data-testid={`checkbox-${key}`}
                  />
                  <Label htmlFor={`admin-${key}`} className="font-normal leading-snug">
                    {label}
                    <span className="block text-xs text-muted-foreground">{hint}</span>
                  </Label>
                </div>
              ))}
              {currentAdmin?.canManagePricing ? null : (
                <p className="text-xs text-muted-foreground">Only an admin with pricing access can change these.</p>
              )}
            </fieldset>
          </div>
          <DialogFooter className={dialogFooterSticky}>
            <Button variant="outline" onClick={() => setEditDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleEditSubmit}
              disabled={updateMutation.isPending}
              data-testid="button-submit-edit"
            >
              {updateMutation.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <DeleteConfirmDialog
        open={deleteDialog}
        onOpenChange={setDeleteDialog}
        title="Delete admin user?"
        description="This cannot be undone. You are about to delete"
        itemName={
          selectedAdmin
            ? `${selectedAdmin.firstName || ""} ${selectedAdmin.lastName || ""}`.trim() || selectedAdmin.email
            : undefined
        }
        isPending={deleteMutation.isPending}
        confirmLabel="Delete Admin"
        onConfirm={handleDeleteConfirm}
      />
    </>
  );
}
