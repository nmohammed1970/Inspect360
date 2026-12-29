import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Label } from "@/components/ui/label";
import {
  BlockSelect,
  ContactSelect,
  UserSelect,
  formatBlockOptionLabel,
  formatContactOptionLabel,
} from "@/components/SearchableSelect";
import { useAuth } from "@/hooks/useAuth";

export type BmBlockOption = {
  imageUrl?: string | null;
  id: string;
  name: string;
  address?: string | null;
  reference?: string | null;
};

export type BmContactOption = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  companyName?: string | null;
  type?: string | null;
};

export type BmUserOption = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  role?: string | null;
};

export function useBmBlocks() {
  const { user } = useAuth();
  return useQuery<BmBlockOption[]>({
    queryKey: ["/api/blocks", "summary", "bm"],
    queryFn: async () => {
      const res = await fetch("/api/blocks?summary=1", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load blocks");
      return res.json();
    },
    enabled: !!user?.organizationId,
  });
}

export function useBmContacts() {
  const { user } = useAuth();
  return useQuery<BmContactOption[]>({
    queryKey: ["/api/contacts", "bm-picker"],
    queryFn: async () => {
      const res = await fetch("/api/contacts", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load contacts");
      return res.json();
    },
    enabled: !!user?.organizationId,
  });
}

/** Org staff suitable as PPM / job owners (excludes tenants). */
export function useBmStaffUsers() {
  const { user } = useAuth();
  return useQuery<BmUserOption[]>({
    queryKey: ["/api/users", "bm-staff"],
    queryFn: async () => {
      const res = await fetch("/api/users", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load team");
      const users = (await res.json()) as BmUserOption[];
      return users.filter((u) => u.role !== "tenant");
    },
    enabled: !!user?.organizationId,
  });
}

export function useBmBlockLabelMap(blocks: BmBlockOption[] | undefined) {
  return useMemo(() => {
    const map = new Map<string, string>();
    for (const b of blocks || []) {
      map.set(b.id, formatBlockOptionLabel(b));
    }
    return map;
  }, [blocks]);
}

export function useBmContactLabelMap(contacts: BmContactOption[] | undefined) {
  return useMemo(() => {
    const map = new Map<string, string>();
    for (const c of contacts || []) {
      map.set(c.id, formatContactOptionLabel(c));
    }
    return map;
  }, [contacts]);
}

export function useBmUserLabelMap(users: BmUserOption[] | undefined) {
  return useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users || []) {
      const name = [u.firstName, u.lastName].filter(Boolean).join(" ").trim();
      map.set(u.id, name || u.email || "Team member");
    }
    return map;
  }, [users]);
}

type BmBlockSelectProps = {
  value: string;
  onValueChange: (blockId: string) => void;
  label?: string;
  optional?: boolean;
  disabled?: boolean;
  className?: string;
  "data-testid"?: string;
};

/** Searchable block picker for BM screens. */
export function BmBlockSelect({
  value,
  onValueChange,
  label = "Block",
  optional = false,
  disabled,
  className,
  "data-testid": testId = "bm-select-block",
}: BmBlockSelectProps) {
  const { data: blocks = [], isLoading } = useBmBlocks();

  return (
    <div className={className ? `space-y-2 ${className}` : "space-y-2"}>
      <Label>{label}</Label>
      <BlockSelect
        blocks={blocks}
        value={value}
        onValueChange={onValueChange}
        allowNone={optional}
        noneLabel={optional ? "All blocks" : "None"}
        noneValue=""
        disabled={disabled || isLoading}
        placeholder={isLoading ? "Loading blocks…" : "Search or select block"}
        data-testid={testId}
      />
    </div>
  );
}

type BmContactSelectProps = {
  value: string;
  onValueChange: (contactId: string) => void;
  label?: string;
  optional?: boolean;
  disabled?: boolean;
  className?: string;
  "data-testid"?: string;
};

export function BmContactSelect({
  value,
  onValueChange,
  label = "Contact",
  optional = false,
  disabled,
  className,
  "data-testid": testId = "bm-select-contact",
}: BmContactSelectProps) {
  const { data: contacts = [], isLoading } = useBmContacts();

  return (
    <div className={className ? `space-y-2 ${className}` : "space-y-2"}>
      <Label>{label}</Label>
      <ContactSelect
        contacts={contacts}
        value={value}
        onValueChange={onValueChange}
        allowNone={optional}
        noneLabel="None"
        noneValue=""
        disabled={disabled || isLoading}
        placeholder={isLoading ? "Loading contacts…" : "Search or select contact"}
        data-testid={testId}
      />
    </div>
  );
}

type BmUserSelectProps = {
  value: string;
  onValueChange: (userId: string) => void;
  label?: string;
  optional?: boolean;
  disabled?: boolean;
  className?: string;
  "data-testid"?: string;
};

export function BmUserSelect({
  value,
  onValueChange,
  label = "Owner",
  optional = false,
  disabled,
  className,
  "data-testid": testId = "bm-select-user",
}: BmUserSelectProps) {
  const { data: users = [], isLoading } = useBmStaffUsers();

  return (
    <div className={className ? `space-y-2 ${className}` : "space-y-2"}>
      <Label>{label}</Label>
      <UserSelect
        users={users}
        value={value}
        onValueChange={onValueChange}
        allowNone={optional}
        noneLabel="None"
        noneValue=""
        disabled={disabled || isLoading}
        placeholder={isLoading ? "Loading team…" : "Search or select owner"}
        data-testid={testId}
      />
    </div>
  );
}
