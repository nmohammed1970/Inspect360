import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { isLockedAppPath, TENANT_LOCK_MESSAGE, type LockCode } from "@shared/entitlements";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useEntitlement } from "@/hooks/useEntitlement";
import { useAuth } from "@/hooks/useAuth";
import { subscribeEntitlementLock } from "@/lib/queryClient";

const COPY: Record<LockCode, { title: string; body: string }> = {
  TRIAL_EXPIRED: {
    title: "Your trial has ended",
    body: "Your trial period has expired. Access to Properties, Blocks, Inspections, Comparisons, Maintenance, Work Orders, Disputes, and other modules is locked. Subscribe by managed units to continue.",
  },
  CREDITS_EXPIRED: {
    title: "Your credits have expired",
    body: "Your credits have expired. Access to Properties, Blocks, Inspections, Comparisons, Maintenance, Work Orders, Disputes, and other modules is locked. Buy extra inspections or update billing to continue.",
  },
};

const fromEmergencyLink = () => new URLSearchParams(window.location.search).get("emergency") === "1";

export function EntitlementLockHost() {
  /** Arriving from an emergency alert: no payment message on top of it while the page settles. */
  const quietUntil = useRef(0);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState<LockCode>("TRIAL_EXPIRED");
  const [location, navigate] = useLocation();
  const { user } = useAuth();
  const { data } = useEntitlement();

  useEffect(() => {
    return subscribeEntitlementLock((next) => {
      if (fromEmergencyLink() || Date.now() < quietUntil.current) return;
      setCode(next);
      setOpen(true);
    });
  }, []);

  useEffect(() => {
    if (!data?.locked || !isLockedAppPath(location)) return;
    const next: LockCode = data.code === "CREDITS_EXPIRED" ? "CREDITS_EXPIRED" : "TRIAL_EXPIRED";
    setCode(next);
    if (fromEmergencyLink()) quietUntil.current = Date.now() + 8000;
    else if (Date.now() >= quietUntil.current) setOpen(true);
    const fallback = user?.role === "clerk" ? "/profile" : "/dashboard";
    if (location !== fallback) {
      navigate(fallback);
    }
  }, [data?.locked, data?.code, location, navigate, user?.role]);

  const isTenant = user?.role === "tenant";
  const copy = isTenant ? { title: "Not available right now", body: TENANT_LOCK_MESSAGE } : COPY[code];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.body}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            onClick={() => {
              setOpen(false);
              navigate(isTenant ? "/tenant/requests" : "/pricing");
            }}
            data-testid={isTenant ? "button-report-repair" : "button-view-pricing"}
          >
            {isTenant ? "Report a repair" : "View pricing"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
