/**
 * IVY Act CRUD policy — what the digital employee may change in this instance.
 *
 * Allowed: portfolio ops entities (properties/units, blocks, inspections,
 * maintenance, work orders, compliance metadata, communications triage, tags…).
 * Forbidden: contacts directory + any team/staff/user identity management.
 */
export {
  detectForbiddenCrudDomain,
  formatForbiddenCrudReply,
  isActCrudIntent,
  isQuestionNotCommand,
  type ForbiddenCrudDomain,
} from "@shared/ivyCommandIntent";

export function formatActCrudHint(): string {
  return [
    "I can make changes in this organisation for you — properties/units, blocks, inspections, maintenance, work orders, compliance notes, and similar ops data.",
    "I can create, schedule, and assign inspections. I can't carry out an inspection.",
    "I can't touch contacts or team/staff accounts.",
    "I'll ask for any missing required fields, then show a confirm preview before applying.",
  ].join(" ");
}
