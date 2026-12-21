export const IVY_FOCUS_CLASS =
  "ring-2 ring-amber-400 border-amber-300 bg-amber-50/80 dark:bg-amber-950/30";

export function scrollToIvyRecord(elementId: string) {
  const node = document.getElementById(elementId);
  node?.scrollIntoView({ behavior: "smooth", block: "center" });
}
