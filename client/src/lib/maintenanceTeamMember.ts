export type MaintenanceMemberPerson = {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
};

export type MaintenanceMemberRef = {
  userId?: string | null;
  contactId?: string | null;
  user?: MaintenanceMemberPerson | null;
  contact?: (MaintenanceMemberPerson & { linkedUserId?: string | null }) | null;
};

export type MaintenanceMemberUserMatch = {
  id: string;
  email?: string | null;
};

export type TeamMemberDetailPerson = {
  id: string;
  username?: string | null;
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  profileImageUrl?: string | null;
  phone?: string | null;
  role: string;
  isActive?: boolean | null;
  address?: {
    street?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    country?: string;
    formatted?: string;
  } | null;
  skills?: string[] | null;
  education?: string | null;
  certificateUrls?: string[] | null;
};

export type MaintenanceContactDetailSource = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string | null;
  competencies?: string[] | null;
  skills?: string[] | null;
  profileImageUrl?: string | null;
};

function cleanId(value: string | null | undefined): string | null {
  const id = String(value || "").trim();
  return id || null;
}

function cleanEmail(value: string | null | undefined): string | null {
  const email = String(value || "").trim().toLowerCase();
  return email || null;
}

export function resolveMaintenanceMemberUserId(
  member: MaintenanceMemberRef | null | undefined,
  users: MaintenanceMemberUserMatch[] = [],
): string | null {
  if (!member) return null;
  const directId = cleanId(member.userId) || cleanId(member.contact?.linkedUserId);
  if (directId) return directId;

  const email = cleanEmail(member.user?.email) || cleanEmail(member.contact?.email);
  if (!email) return null;
  return users.find((user) => cleanEmail(user.email) === email)?.id ?? null;
}

export function maintenanceMemberDisplayName(
  member: MaintenanceMemberRef | null | undefined,
): string {
  const person = member?.user || member?.contact;
  if (!person) return "Team member";
  const name = `${person.firstName || ""} ${person.lastName || ""}`.trim();
  return name || person.email || "Team member";
}

export function contactToTeamMemberDetail(
  contact: MaintenanceContactDetailSource | null | undefined,
): TeamMemberDetailPerson | null {
  if (!contact) return null;
  const formatted = [
    contact.address,
    contact.city,
    contact.state,
    contact.postalCode,
    contact.country,
  ]
    .filter(Boolean)
    .join(", ");

  return {
    id: contact.id,
    username: null,
    email: contact.email ?? null,
    firstName: contact.firstName ?? null,
    lastName: contact.lastName ?? null,
    profileImageUrl: contact.profileImageUrl ?? null,
    phone: contact.phone ?? null,
    role: "contractor",
    isActive: true,
    address: formatted ? { formatted } : null,
    skills: Array.isArray(contact.skills) ? contact.skills : (contact.competencies ?? []),
    education: null,
    certificateUrls: [],
  };
}
