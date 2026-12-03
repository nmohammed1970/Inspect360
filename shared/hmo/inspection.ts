/**
 * An inspection counts as HMO when its type is `hmo`,
 * or when it was created from a template flagged as an HMO template.
 */
export function isHmoInspection(input: {
  type?: string | null;
  isHmoTemplate?: boolean | null;
}): boolean {
  return input.type === "hmo" || input.isHmoTemplate === true;
}
