/** Pick the list page that contains a deep-linked record. */
export async function resolveFocusedPage(
  focusId: string | undefined,
  page: number,
  pageSize: number,
  loadOrderedIds: () => Promise<Array<string | null | undefined>>,
): Promise<number> {
  if (!focusId) return page;
  const ids = (await loadOrderedIds()).map((id) => String(id || "")).filter(Boolean);
  const index = ids.indexOf(focusId);
  if (index < 0) return page;
  return Math.floor(index / pageSize) + 1;
}
