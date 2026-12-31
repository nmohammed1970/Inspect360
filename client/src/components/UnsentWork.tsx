import { useEffect, useState, useSyncExternalStore } from "react";
import { CloudOff, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { offlineQueue, useOnlineStatus, type QueuedEntry } from "@/lib/offlineQueue";
import { apiRequest, queryClient } from "@/lib/queryClient";

const RETRY_EVERY = 20_000;
const REFRESH = ["/api/inspections", "/api/maintenance", "/api/asset-inventory"];

function describe(entry: QueuedEntry): string {
  switch (entry.type) {
    case "inspection_entry": return entry.photos?.length ? `Inspection answer with ${entry.photos.length} photo${entry.photos.length === 1 ? "" : "s"}` : "Inspection answer";
    case "maintenance": return `Repair: ${entry.payload.title}`;
    case "asset": return `New asset: ${entry.payload.name}`;
    case "asset_update": return "Asset update";
    case "note_update": return "Inspection note";
    case "gallery_register": return "Photos for the inspection gallery";
    case "stock": return entry.label;
  }
}

/** Sends work kept on this device, and says so when some of it isn't getting through. */
export function UnsentWork() {
  const { user } = useAuth();
  const online = useOnlineStatus();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  useSyncExternalStore(offlineQueue.subscribe, offlineQueue.getVersion);
  const userId = user?.id;

  useEffect(() => offlineQueue.setUser(userId), [userId]);

  const send = async () => {
    const { success } = await offlineQueue.syncAll(apiRequest);
    // Not while something is still waiting: what the server has is older than what is on screen.
    if (success && !offlineQueue.getPendingCount()) {
      void queryClient.invalidateQueries({ predicate: (q) => REFRESH.some((path) => String(q.queryKey[0]).startsWith(path)) });
    }
  };

  useEffect(() => {
    if (!userId || !online) return;
    const tick = () => {
      if (offlineQueue.hasWorkToSend()) void send();
    };
    tick();
    const timer = setInterval(tick, RETRY_EVERY);
    return () => clearInterval(timer);
  }, [userId, online]);

  const pending = userId ? offlineQueue.getPending() : [];
  if (!online || !pending.some((e) => e.lastError || offlineQueue.isRefused(e))) return null;

  const again = async (prepare: () => void) => {
    setBusy(true);
    try {
      prepare();
      await send();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="status" data-testid="unsent-work" className="fixed bottom-4 left-1/2 z-40 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 rounded-xl border bg-background p-3 text-sm shadow-lg">
      <div className="flex items-center gap-3">
        <CloudOff className="h-5 w-5 shrink-0 text-destructive" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{pending.length} item{pending.length === 1 ? "" : "s"} not sent</p>
          <button type="button" className="text-muted-foreground underline underline-offset-2" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="button-unsent-details">{open ? "Hide details" : "Saved on this device. See details"}</button>
        </div>
        <Button size="sm" disabled={busy} onClick={() => void again(() => offlineQueue.retryAll())} data-testid="button-unsent-retry">
          {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="mr-1 h-4 w-4" aria-hidden />} Try again
        </Button>
      </div>
      {open ? (
        <ul className="mt-3 max-h-60 space-y-3 overflow-y-auto border-t pt-3">
          {pending.map((entry) => (
            <li key={entry.id}>
              <p className="break-words font-medium">{describe(entry)}</p>
              <p className="break-words text-muted-foreground">{entry.lastError ?? "Waiting to send"}</p>
              {entry.missingPhotos ? (
                <Button size="sm" variant="outline" className="mt-1" disabled={busy} onClick={() => void again(() => offlineQueue.sendWithoutMissing(entry.id))} data-testid="button-unsent-without-photo">
                  Send without {entry.missingPhotos === 1 ? "this photo" : "these photos"}
                </Button>
              ) : null}
              {offlineQueue.isRefused(entry) ? (
                <Button size="sm" variant="outline" className="mt-1" disabled={busy} onClick={() => { if (window.confirm(`Remove "${describe(entry)}"? It was never sent and can't be recovered.`)) offlineQueue.remove(entry.id); }} data-testid="button-unsent-remove">
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
