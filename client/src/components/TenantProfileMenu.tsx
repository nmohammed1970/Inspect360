import { Link } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { User, LogOut, ChevronDown } from "lucide-react";
import { tenantProfilePhotoSrc } from "@/lib/tenantProfilePhoto";

export function TenantProfileMenu() {
  const { user, logoutMutation } = useAuth();

  if (!user) return null;

  const getInitials = () => {
    if (user.firstName && user.lastName) {
      return `${user.firstName[0]}${user.lastName[0]}`.toUpperCase();
    }
    if (user.firstName) {
      return user.firstName.substring(0, 2).toUpperCase();
    }
    if (user.email) {
      return user.email.substring(0, 2).toUpperCase();
    }
    return "U";
  };

  const getDisplayName = () => {
    if (user.firstName && user.lastName) {
      return `${user.firstName} ${user.lastName}`;
    }
    if (user.firstName) {
      return user.firstName;
    }
    const local = (user.email || "").split("@")[0] || "";
    return local || "Account";
  };

  const photoSrc = tenantProfilePhotoSrc(user.profileImageUrl);

  return (
    <div className="flex items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="tenant-profile-btn h-auto"
            data-testid="button-tenant-profile-menu"
          >
            <Avatar className="h-[34px] w-[34px]">
              {photoSrc ? (
                <AvatarImage
                  key={photoSrc}
                  src={photoSrc}
                  alt={getDisplayName()}
                  className="object-cover"
                />
              ) : null}
              <AvatarFallback className="bg-[#013765] text-xs font-semibold text-white">
                {getInitials()}
              </AvatarFallback>
            </Avatar>
            <span className="tenant-profile-name">{getDisplayName()}</span>
            <ChevronDown className="tenant-profile-chevron" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="font-normal">
            <div className="flex flex-col space-y-1">
              <p className="text-sm font-medium leading-none" data-testid="text-tenant-user-name">
                {getDisplayName()}
              </p>
              <p className="text-xs leading-none text-muted-foreground" data-testid="text-tenant-user-email">
                {user.email}
              </p>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/tenant/profile" className="cursor-pointer" data-testid="link-tenant-profile">
              <User className="mr-2 h-4 w-4" />
              <span>Profile</span>
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => logoutMutation.mutate()}
            disabled={logoutMutation.isPending}
            className="cursor-pointer"
            data-testid="button-tenant-logout-menu"
          >
            <LogOut className="mr-2 h-4 w-4" />
            <span>Logout</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

