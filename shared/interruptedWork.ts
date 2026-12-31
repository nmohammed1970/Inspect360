export const COMPARISON_IN_PROGRESS = "Processing...";

export const INTERRUPTED_ANALYSIS =
  "This was interrupted before it finished. Press Try again to carry on from where it stopped.";
export const INTERRUPTED_COMPARISON =
  "This was interrupted before it finished, so no credits were used. Press Try again to carry on from where it stopped.";
export const INTERRUPTED_IVY_ACTION =
  "This was interrupted while it was running, so it may already have gone through. Check before you try again.";

export const wasInterrupted = (message?: string | null) => Boolean(message?.startsWith("This was interrupted"));
