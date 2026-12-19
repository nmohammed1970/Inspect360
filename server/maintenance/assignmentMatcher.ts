import { skillMatchesCategory } from "./availabilityLogic";

export type AssignmentCandidate = {
  teamMemberId: string;
  assignedToId: string;
  skills: string[];
  available: boolean;
  availabilityReason: string;
  openWorkOrderCount: number;
  lastAssignedAt: Date | null;
  excluded: boolean;
};

export function pickAssignmentCandidate(input: {
  category: string | null | undefined;
  candidates: AssignmentCandidate[];
}): AssignmentCandidate | null {
  const eligible = input.candidates.filter((c) => {
    if (c.excluded) return false;
    if (!c.available) return false;
    return skillMatchesCategory(c.skills, input.category);
  });
  if (!eligible.length) return null;

  const sorted = [...eligible].sort((a, b) => {
    if (a.openWorkOrderCount !== b.openWorkOrderCount) {
      return a.openWorkOrderCount - b.openWorkOrderCount;
    }
    const aTime = a.lastAssignedAt ? a.lastAssignedAt.getTime() : 0;
    const bTime = b.lastAssignedAt ? b.lastAssignedAt.getTime() : 0;
    if (aTime !== bTime) return aTime - bTime;
    return a.teamMemberId.localeCompare(b.teamMemberId);
  });
  return sorted[0];
}
