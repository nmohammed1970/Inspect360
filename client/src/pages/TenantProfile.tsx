import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { User as UserIcon, Loader2, Upload, Lock, Eye, EyeOff, IdCard, Mail } from "lucide-react";
import { updateSelfProfileSchema, type User } from "@shared/schema";
import { MIN_PASSWORD_LENGTH } from "@shared/passwordPolicy";
import { changePasswordFormSchema, type ChangePasswordFormValues } from "@shared/passwordPolicyForms";
import { z } from "zod";
import { ObjectUploader } from "@/components/ObjectUploader";
import { TenantBand, TenantLoading, TenantPageHeader } from "@/components/tenant/tenantUi";
import { PhoneInput } from "@/components/PhoneInput";
import { objectPathFromUploaderResult } from "@/lib/chatUploadUrl";
import { tenantProfilePhotoSrc } from "@/lib/tenantProfilePhoto";

type ProfileFormValues = z.infer<typeof updateSelfProfileSchema>;

export default function TenantProfile() {
  const { toast } = useToast();
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const { data: user, isLoading } = useQuery<User>({
    queryKey: ["/api/auth/profile"],
  });

  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(updateSelfProfileSchema),
    defaultValues: {
      firstName: user?.firstName || "",
      lastName: user?.lastName || "",
      phone: user?.phone || "",
      profileImageUrl: user?.profileImageUrl || "",
      skills: [],
      qualifications: [],
    },
    values: {
      firstName: user?.firstName || "",
      lastName: user?.lastName || "",
      phone: user?.phone || "",
      profileImageUrl: user?.profileImageUrl || "",
      skills: [],
      qualifications: [],
    },
  });

  const passwordForm = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordFormSchema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  const applySavedProfile = (updated: User) => {
    queryClient.setQueryData(["/api/auth/profile"], updated);
    queryClient.setQueryData(["/api/auth/user"], (current: User | undefined) =>
      current
        ? {
            ...current,
            firstName: updated.firstName,
            lastName: updated.lastName,
            phone: updated.phone,
            profileImageUrl: updated.profileImageUrl,
          }
        : current,
    );
    queryClient.invalidateQueries({ queryKey: ["/api/auth/profile"] });
    queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
  };

  const updateMutation = useMutation({
    mutationFn: async (data: ProfileFormValues) => {
      const response = await apiRequest("PATCH", "/api/auth/profile", data);
      return (await response.json()) as User;
    },
    onSuccess: (updated) => {
      applySavedProfile(updated);
      toast({
        title: "Success",
        description: "Profile updated successfully",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to update profile",
      });
    },
  });

  const photoMutation = useMutation({
    mutationFn: async (profileImageUrl: string) => {
      const response = await apiRequest("PATCH", "/api/auth/profile", { profileImageUrl });
      return (await response.json()) as User;
    },
    onSuccess: (updated) => {
      applySavedProfile(updated);
      form.setValue("profileImageUrl", updated.profileImageUrl || "", { shouldDirty: false });
      toast({
        title: "Photo updated",
        description: "Your profile photo is now shown in the top bar.",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Unable to save photo",
        description: error.message || "Failed to update profile photo",
      });
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: async (data: { currentPassword: string; newPassword: string }) => {
      return await apiRequest("PATCH", "/api/auth/change-password", data);
    },
    onSuccess: () => {
      passwordForm.reset();
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      toast({
        title: "Password updated",
        description: "Your password has been changed successfully.",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Unable to change password",
        description: error.message || "Failed to change password",
      });
    },
  });

  const onSubmit = (data: ProfileFormValues) => {
    updateMutation.mutate(data);
  };

  const onPasswordSubmit = (data: ChangePasswordFormValues) => {
    if (changePasswordMutation.isPending) return;
    changePasswordMutation.mutate({
      currentPassword: data.currentPassword,
      newPassword: data.newPassword,
    });
  };

  const getUploadParameters = async () => {
    try {
      const response = await fetch("/api/upload/generate-upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error(`Failed to get upload URL: ${response.statusText}`);
      }

      const data = await response.json();

      if (!data.uploadUrl) {
        throw new Error("Invalid upload URL response");
      }

      let uploadURL = data.uploadUrl;
      if (uploadURL.startsWith("/")) {
        uploadURL = `${window.location.origin}${uploadURL}`;
      }

      try {
        new URL(uploadURL);
      } catch {
        throw new Error("Invalid upload URL");
      }

      return {
        method: "PUT" as const,
        url: uploadURL,
      };
    } catch (error: any) {
      console.error("[TenantProfile] Upload URL error:", error);
      throw new Error(`Failed to get upload URL: ${error.message}`);
    }
  };

  const handleProfilePhotoUpload = (result: any) => {
    const fileUrl =
      objectPathFromUploaderResult(result) ||
      tenantProfilePhotoSrc(result?.successful?.[0]?.uploadURL) ||
      tenantProfilePhotoSrc(result?.successful?.[0]?.source);
    if (!fileUrl) return;
    form.setValue("profileImageUrl", fileUrl, { shouldDirty: true });
    photoMutation.mutate(fileUrl);
  };

  const getUserInitials = () => {
    const first = user?.firstName?.[0] || "";
    const last = user?.lastName?.[0] || "";
    return (first + last).toUpperCase() || user?.username?.[0]?.toUpperCase() || "U";
  };

  if (isLoading) {
    return <TenantLoading variant="form" />;
  }

  const photoUrl = tenantProfilePhotoSrc(form.watch("profileImageUrl") || user?.profileImageUrl) || "";
  const passwordValues = passwordForm.watch();
  const canChangePassword = Boolean(
    passwordValues.currentPassword && passwordValues.newPassword && passwordValues.confirmPassword,
  );

  return (
    <div className="tp-page min-w-0">
      <TenantPageHeader
        title="Profile"
        subtitle="Manage your personal information and settings"
        testId="text-page-title"
        icon={<UserIcon className="h-5 w-5" />}
      />
      <TenantBand plain>
        <div className="tp-pr">
          <div className="tp-pr-col">
            <form className="tp-card" data-testid="card-profile-form" onSubmit={form.handleSubmit(onSubmit)}>
              <Form {...form}>
                <div className="tp-card-head">
                  <div className="tp-card-icon tone-teal">
                    <IdCard className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="tp-card-title">Personal Information</p>
                    <p className="tp-subtitle">Update your profile details below</p>
                  </div>
                </div>
                <div className="tp-pr-photo">
                  <span className="tp-pr-av" aria-hidden>
                    {photoUrl ? <img src={photoUrl} alt="" /> : getUserInitials()}
                  </span>
                  <ObjectUploader
                    maxNumberOfFiles={1}
                    maxFileSize={5242880}
                    onGetUploadParameters={getUploadParameters}
                    onComplete={handleProfilePhotoUpload}
                    buttonVariant="outline"
                  >
                    <Upload className="mr-2 h-4 w-4" />
                    Upload photo
                  </ObjectUploader>
                </div>
                <div className="tp-pr-two">
                  <FormField
                    control={form.control}
                    name="firstName"
                    render={({ field }) => (
                      <FormItem className="tp-fld">
                        <FormLabel>First name</FormLabel>
                        <FormControl>
                          <Input placeholder="Enter your first name" data-testid="input-firstName" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="lastName"
                    render={({ field }) => (
                      <FormItem className="tp-fld">
                        <FormLabel>Last name</FormLabel>
                        <FormControl>
                          <Input placeholder="Enter your last name" data-testid="input-lastName" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem className="tp-fld">
                      <FormLabel>Phone number</FormLabel>
                      <FormControl>
                        <PhoneInput field={field} placeholder="Enter your phone number" data-testid="input-phone" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="tp-form-foot">
                  <button
                    type="submit"
                    className="tp-btn tp-btn-pri"
                    disabled={updateMutation.isPending || !form.formState.isDirty}
                    data-testid="button-save-profile"
                  >
                    {updateMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Save changes
                  </button>
                </div>
              </Form>
            </form>

            <div className="tp-card" data-testid="card-account-info">
              <div className="tp-card-head">
                <div className="tp-card-icon tone-navy">
                  <Mail className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="tp-card-title">Account Information</p>
                  <p className="tp-subtitle">Your email cannot be changed</p>
                </div>
              </div>
              <div className="tp-fld">
                <span className="tp-lab">Email</span>
                <div className="tp-ro">
                  <span className="min-w-0 flex-1 truncate" data-testid="text-email">
                    {user?.email}
                  </span>
                  <Lock className="h-4 w-4" style={{ color: "#62748B" }} />
                </div>
              </div>
            </div>
          </div>

          <form
            className="tp-card"
            data-testid="card-change-password"
            onSubmit={passwordForm.handleSubmit(onPasswordSubmit)}
          >
            <Form {...passwordForm}>
              <div className="tp-card-head">
                <div className="tp-card-icon tone-purple">
                  <Lock className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="tp-card-title">Change Password</p>
                  <p className="tp-subtitle">Update your password to keep your account secure</p>
                </div>
              </div>
              <FormField
                control={passwordForm.control}
                name="currentPassword"
                render={({ field }) => (
                  <FormItem className="tp-fld">
                    <FormLabel>Current password</FormLabel>
                    <div className="tp-pw">
                      <FormControl>
                        <Input
                          type={showCurrentPassword ? "text" : "password"}
                          placeholder="Enter your current password"
                          autoComplete="current-password"
                          data-testid="input-current-password"
                          {...field}
                        />
                      </FormControl>
                      <button
                        type="button"
                        className="tp-eye"
                        onClick={() => setShowCurrentPassword((v) => !v)}
                        aria-label={showCurrentPassword ? "Hide current password" : "Show current password"}
                        data-testid="button-toggle-current-password"
                      >
                        {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={passwordForm.control}
                name="newPassword"
                render={({ field }) => (
                  <FormItem className="tp-fld">
                    <FormLabel>New password</FormLabel>
                    <div className="tp-pw">
                      <FormControl>
                        <Input
                          type={showNewPassword ? "text" : "password"}
                          placeholder="Enter your new password"
                          autoComplete="new-password"
                          data-testid="input-new-password"
                          {...field}
                        />
                      </FormControl>
                      <button
                        type="button"
                        className="tp-eye"
                        onClick={() => setShowNewPassword((v) => !v)}
                        aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                        data-testid="button-toggle-new-password"
                      >
                        {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <p className="tp-help">Must be at least {MIN_PASSWORD_LENGTH} characters</p>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={passwordForm.control}
                name="confirmPassword"
                render={({ field }) => (
                  <FormItem className="tp-fld">
                    <FormLabel>Confirm new password</FormLabel>
                    <div className="tp-pw">
                      <FormControl>
                        <Input
                          type={showConfirmPassword ? "text" : "password"}
                          placeholder="Confirm your new password"
                          autoComplete="new-password"
                          data-testid="input-confirm-password"
                          {...field}
                        />
                      </FormControl>
                      <button
                        type="button"
                        className="tp-eye"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                        data-testid="button-toggle-confirm-password"
                      >
                        {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="tp-form-foot">
                <button
                  type="submit"
                  className="tp-btn tp-btn-pri"
                  disabled={changePasswordMutation.isPending || !canChangePassword}
                  data-testid="button-change-password"
                >
                  {changePasswordMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Change password
                </button>
              </div>
            </Form>
          </form>
        </div>
      </TenantBand>
    </div>
  );
}
