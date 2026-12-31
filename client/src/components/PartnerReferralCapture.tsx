import { useEffect } from "react";
import { apiRequest } from "@/lib/queryClient";

/**
 * Captures ?ref=PARTNER_CODE from the URL and records a server-side referral click
 * (sets httpOnly cookie). Safe no-op when programme is disabled.
 */
export function PartnerReferralCapture() {
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const code = params.get("ref");
      if (!code) return;
      void apiRequest("POST", "/api/partner-programme/referral-click", { code }).catch(() => {
        /* programme may be disabled */
      });
    } catch {
      /* ignore */
    }
  }, []);
  return null;
}
