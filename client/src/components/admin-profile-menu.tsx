import { useLocation } from "wouter";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { LogOut } from "lucide-react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";

export function AdminProfileMenu() {
  const [, navigate] = useLocation();

  // Fetch admin user
  const { data: adminUser } = useQuery({
    queryKey: ["/api/admin/me"],
    retry: false,
  });

  // Logout mutation
  const logoutMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/admin/logout", {});
    },
    onSuccess: () => {
      // Clear all query cache
      queryClient.clear();
      // Invalidate auth queries
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/me"] });
      // Use hard redirect to ensure clean state
      window.location.href = "/admin/login";
    },
  });

  if (!adminUser) return null;

  const getInitials = () => {
    if (adminUser.firstName && adminUser.lastName) {
      return `${adminUser.firstName[0]}${adminUser.lastName[0]}`.toUpperCase();
    }
    if (adminUser.firstName) {
      return adminUser.firstName.substring(0, 2).toUpperCase();
    }
    if (adminUser.email) {
      return adminUser.email.substring(0, 2).toUpperCase();
    }
    return "A";
  };

  const getDisplayName = () => {
    if (adminUser.firstName && adminUser.lastName) {
      return `${adminUser.firstName} ${adminUser.lastName}`;
    }
    if (adminUser.firstName) {
      return adminUser.firstName;
    }
    return adminUser.email;
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-9 gap-2 rounded-full px-1 sm:pr-3"
          aria-label="Your account"
          data-testid="button-admin-profile-menu"
        >
          <Avatar className="h-7 w-7">
            <AvatarFallback className="text-xs">{getInitials()}</AvatarFallback>
          </Avatar>
          <span className="max-w-[10rem] truncate text-sm font-medium max-sm:hidden">{getDisplayName()}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col space-y-1">
            <p className="text-sm font-medium leading-none" data-testid="text-admin-name">
              {getDisplayName()}
            </p>
            <p className="text-xs leading-none text-muted-foreground" data-testid="text-admin-email">
              {adminUser.email}
            </p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => logoutMutation.mutate()}
          disabled={logoutMutation.isPending}
          className="cursor-pointer"
          data-testid="button-admin-logout"
        >
          <LogOut className="mr-2 h-4 w-4" />
          <span>Sign out</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

