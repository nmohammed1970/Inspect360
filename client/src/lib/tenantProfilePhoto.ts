/** Return a usable profile photo URL, or undefined when the tenant has none. */
export function tenantProfilePhotoSrc(url?: string | null): string | undefined {
  const value = (url || "").trim();
  return value ? value : undefined;
}
