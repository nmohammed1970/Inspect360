export function nextContractorOffer(input: {
  eligibleContractorIds: string[];
  attemptedContractorIds: string[];
}) {
  const attempted = new Set(input.attemptedContractorIds);
  const contractorId =
    input.eligibleContractorIds.find((candidate) => !attempted.has(candidate)) || null;
  return { contractorId, exhausted: contractorId === null };
}

export function evaluateCompletionEvidence(input: {
  workMarkedComplete: boolean;
  photoCount: number;
  checklistRequired: boolean;
  checklistComplete: boolean;
  authorisedVerifierId: string | null;
}) {
  const missing: string[] = [];
  if (!input.workMarkedComplete) missing.push("work_marked_complete");
  if (input.photoCount < 1) missing.push("completion_photo");
  if (input.checklistRequired && !input.checklistComplete) {
    missing.push("completion_checklist");
  }
  if (!input.authorisedVerifierId) missing.push("authorised_verifier");
  return { canClose: missing.length === 0, missing };
}
