import { ApiError } from "./queryClient";
import { useState, useEffect } from "react";
import { nanoid } from "nanoid";
import type { QuickAddAsset, QuickAddMaintenance, QuickUpdateAsset } from "@shared/schema";
import { fileUploadSync } from "./fileUploadSync";

type SendState = {
  /** Who recorded it. Only their own sign-in sends it. Missing on work kept by older versions. */
  userId?: string;
  /** Why the last try didn't go through. */
  lastError?: string;
  /** Photos that are no longer on this device. It waits until the person decides. */
  missingPhotos?: number;
  /** The person chose to send it without the photos that are gone. */
  leaveOutMissing?: boolean;
};

// Discriminated union for different queue entry types
export type QueuedEntry = SendState & (
  | {
      type: "inspection_entry";
      id: string; // Local queue ID
      offlineId: string; // For server-side dedup
      inspectionId: string;
      sectionRef: string;
      fieldKey: string;
      fieldType: string;
      valueJson: any;
      note?: string;
      photos?: string[];
      markedForReview?: boolean;
      timestamp: number;
      synced: boolean;
      attempts: number;
    }
  | {
      type: "asset";
      id: string; // Local queue ID
      offlineId: string; // For server-side dedup
      payload: QuickAddAsset;
      timestamp: number;
      synced: boolean;
      attempts: number;
    }
  | {
      type: "asset_update";
      id: string; // Local queue ID
      assetId: string; // ID of asset being updated
      payload: QuickUpdateAsset;
      timestamp: number;
      synced: boolean;
      attempts: number;
    }
  | {
      type: "maintenance";
      id: string; // Local queue ID
      offlineId: string; // For server-side dedup
      payload: QuickAddMaintenance;
      timestamp: number;
      synced: boolean;
      attempts: number;
    }
  | {
      type: "note_update";
      id: string; // Local queue ID
      entryId: string; // ID of entry to update
      note: string;
      timestamp: number;
      synced: boolean;
      attempts: number;
    }
  | {
      type: "gallery_register";
      id: string;
      inspectionId: string;
      images: Array<{ objectUrl: string }>;
      assign?: { sectionRef: string; fieldKey: string } | null;
      timestamp: number;
      synced: boolean;
      attempts: number;
    }
  | (StockCapture & {
      type: "stock";
      id: string;
      offlineId: string; // Sent as the operation reference, so it can only post once
      timestamp: number;
      synced: boolean;
      attempts: number;
    }));

/** Stock work captured without a connection. The server checks it again before posting it. */
export type StockCapture = { userId: string; command: "issue" | "consume" | "return" | "receive" | "need" | "count"; payload: Record<string, any>; label: string };

const QUEUE_KEY = "inspect360_offline_queue";
const MAX_RETRY_ATTEMPTS = 3;

/** A photo that so far exists only on this device. */
export const isKeptPhoto = (url: unknown) => typeof url === "string" && (url.startsWith("offline://") || url.startsWith("blob:"));

class PhotosMissingError extends Error {
  constructor(readonly count: number) {
    super(count === 1 ? "A photo is no longer on this device" : `${count} photos are no longer on this device`);
  }
}

/** Swaps photos kept on this device for uploaded ones. Throws unless every one is sent, so a record never goes without its evidence. */
async function sendKeptPhotos(urls: string[], leaveOutMissing = false): Promise<string[]> {
  const sent: string[] = [];
  let missing = 0;
  for (const url of urls) {
    const result = isKeptPhoto(url) ? await fileUploadSync.sendKept(url) : url;
    if (!result) missing++;
    else if (!sent.includes(result)) sent.push(result);
  }
  if (missing && !leaveOutMissing) throw new PhotosMissingError(missing);
  return sent;
}

/** The server turned the record down, so sending it again as it stands won't help. Anything else is worth another try. */
const isRefusal = (error: unknown) => error instanceof ApiError && error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status);
const isLocked = (error: unknown) => error instanceof ApiError && (error.code === "TRIAL_EXPIRED" || error.code === "CREDITS_EXPIRED");

/** Changes to the same record have to arrive in the order they were made. */
function recordKey(entry: QueuedEntry): string | null {
  if (entry.type === "inspection_entry") return `${entry.inspectionId}|${entry.sectionRef}|${entry.fieldKey}`;
  if (entry.type === "asset_update") return entry.assetId;
  if (entry.type === "note_update") return entry.entryId;
  return null;
}

const nothingSent = () => ({
  success: 0,
  failed: 0,
  details: { inspectionEntries: 0, assets: 0, assetUpdates: 0, maintenance: 0, noteUpdates: 0, galleryRegisters: 0 },
});
type SyncResult = ReturnType<typeof nothingSent>;
type Send = (method: string, url: string, body?: any) => Promise<any>;

export class OfflineQueue {
  private queue: QueuedEntry[] = [];
  private running: Promise<SyncResult> | null = null;
  private userId?: string;
  /** The last save didn't fit, so what is in memory is the only copy. */
  private onlyInMemory = false;
  private version = 0;
  private listeners = new Set<() => void>();

  constructor() {
    this.loadQueue();
    // Another tab changed the list.
    window.addEventListener("storage", (e) => {
      if (e.key === QUEUE_KEY) {
        this.loadQueue();
        this.changed();
      }
    });
  }

  /** The signed-in person. New work is kept in their name, and only theirs is counted and sent. */
  setUser(id?: string) {
    if (id === this.userId) return;
    this.userId = id;
    this.changed();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getVersion = () => this.version;

  private changed() {
    this.version++;
    this.listeners.forEach((listener) => listener());
  }

  private mine(): QueuedEntry[] {
    return this.queue.filter((e) => !e.synced && (!e.userId || e.userId === this.userId));
  }

  private add<T extends QueuedEntry>(entry: T): T {
    this.loadQueue();
    this.queue.push({ ...entry, userId: entry.userId ?? this.userId } as QueuedEntry);
    this.saveQueue();
    return entry;
  }

  private update(id: string, change: Partial<SendState> & { attempts?: number }) {
    this.loadQueue();
    this.queue = this.queue.map((e) => (e.id === id ? { ...e, ...change } : e));
    this.saveQueue();
  }

  /** Read again before every change, so two open tabs don't wipe each other's work. */
  private loadQueue() {
    if (this.onlyInMemory) return;
    try {
      const stored = localStorage.getItem(QUEUE_KEY);
      this.queue = stored ? JSON.parse(stored).filter((e: QueuedEntry) => !e.synced) : [];
    } catch (error) {
      console.error("Failed to load offline queue:", error);
      this.queue = [];
    }
  }

  private saveQueue() {
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(this.queue));
      this.onlyInMemory = false;
    } catch (error) {
      this.onlyInMemory = true;
      console.error("Failed to save offline queue:", error);
    }
    this.changed();
  }

  // Enqueue inspection entry
  enqueueInspectionEntry(
    entry: Omit<Extract<QueuedEntry, { type: "inspection_entry" }>, "id" | "offlineId" | "timestamp" | "synced" | "attempts" | "type">
  ) {
    const queuedEntry: QueuedEntry = {
      type: "inspection_entry",
      id: nanoid(),
      offlineId: nanoid(16),
      ...entry,
      timestamp: Date.now(),
      synced: false,
      attempts: 0,
    };

    return this.add(queuedEntry);
  }

  // Enqueue asset
  enqueueAsset(payload: QuickAddAsset) {
    const queuedEntry: QueuedEntry = {
      type: "asset",
      id: nanoid(),
      offlineId: nanoid(16),
      payload,
      timestamp: Date.now(),
      synced: false,
      attempts: 0,
    };

    return this.add(queuedEntry);
  }

  // Enqueue asset update
  enqueueAssetUpdate(assetId: string, payload: QuickUpdateAsset) {
    const queuedEntry: QueuedEntry = {
      type: "asset_update",
      id: nanoid(),
      assetId,
      payload: {
        ...payload,
        offlineId: nanoid(16), // Add offlineId for deduplication
      },
      timestamp: Date.now(),
      synced: false,
      attempts: 0,
    };

    return this.add(queuedEntry);
  }

  // Enqueue maintenance request
  enqueueMaintenance(payload: QuickAddMaintenance) {
    const queuedEntry: QueuedEntry = {
      type: "maintenance",
      id: nanoid(),
      offlineId: nanoid(16),
      payload,
      timestamp: Date.now(),
      synced: false,
      attempts: 0,
    };

    return this.add(queuedEntry);
  }

  // Enqueue note update
  enqueueNoteUpdate(entryId: string, note: string) {
    const queuedEntry: QueuedEntry = {
      type: "note_update",
      id: nanoid(),
      entryId,
      note,
      timestamp: Date.now(),
      synced: false,
      attempts: 0,
    };

    return this.add(queuedEntry);
  }

  enqueueStock(capture: StockCapture) {
    const queuedEntry: QueuedEntry = { type: "stock", id: nanoid(), offlineId: `offline-${nanoid(21)}`, ...capture, timestamp: Date.now(), synced: false, attempts: 0 };
    return this.add(queuedEntry);
  }

  /** Gives everything that stopped another chance. */
  retryAll() {
    this.loadQueue();
    this.queue = this.queue.map((e) => ({ ...e, attempts: 0, missingPhotos: undefined }));
    this.saveQueue();
  }

  sendWithoutMissing(id: string) {
    this.update(id, { leaveOutMissing: true, missingPhotos: undefined, attempts: 0 });
  }

  remove(id: string) {
    this.loadQueue();
    this.queue = this.queue.filter((e) => e.id !== id);
    this.saveQueue();
  }

  /** Whether an answer has to wait its turn here: it has a photo still to upload, or an earlier change to it hasn't gone yet. */
  mustQueue(entry: { inspectionId: string; sectionRef: string; fieldKey: string; photos?: string[] | null }): boolean {
    if (entry.photos?.some(isKeptPhoto)) return true;
    return this.mine().some((e) =>
      e.type === "inspection_entry" && e.attempts < MAX_RETRY_ATTEMPTS &&
      e.inspectionId === entry.inspectionId && e.sectionRef === entry.sectionRef && e.fieldKey === entry.fieldKey);
  }

  /** Queue gallery register+assign for retry (online failure or after offline upload). */
  enqueueGalleryRegister(entry: {
    inspectionId: string;
    images: Array<{ objectUrl: string }>;
    assign?: { sectionRef: string; fieldKey: string } | null;
  }) {
    const objectUrls = entry.images
      .map((i) => String(i.objectUrl || "").trim())
      .filter(Boolean)
      .sort()
      .join(",");
    const assignKey = entry.assign
      ? `${entry.assign.sectionRef}::${entry.assign.fieldKey}`
      : "";
    // Dedupe pending identical register jobs
    const existing = this.queue.find(
      (q) =>
        q.type === "gallery_register" &&
        !q.synced &&
        q.inspectionId === entry.inspectionId &&
        q.images
          .map((i) => i.objectUrl)
          .sort()
          .join(",") === objectUrls &&
        (q.assign
          ? `${q.assign.sectionRef}::${q.assign.fieldKey}`
          : "") === assignKey,
    );
    if (existing) return existing;

    const queuedEntry: QueuedEntry = {
      type: "gallery_register",
      id: nanoid(),
      inspectionId: entry.inspectionId,
      images: entry.images,
      assign: entry.assign || null,
      timestamp: Date.now(),
      synced: false,
      attempts: 0,
    };
    return this.add(queuedEntry);
  }

  // Legacy method for backward compatibility
  enqueue(entry: Omit<Extract<QueuedEntry, { type: "inspection_entry" }>, "id" | "offlineId" | "timestamp" | "synced" | "attempts" | "type">) {
    return this.enqueueInspectionEntry(entry);
  }

  getQueue(): QueuedEntry[] {
    return [...this.queue];
  }

  /** The signed-in person's work that hasn't been sent. */
  getPending(): QueuedEntry[] {
    return this.mine();
  }

  /** Whether another try could send something without the person doing anything. */
  hasWorkToSend(): boolean {
    return this.mine().some((e) => e.attempts < MAX_RETRY_ATTEMPTS && !e.missingPhotos);
  }

  isRefused(entry: QueuedEntry): boolean {
    return entry.attempts >= MAX_RETRY_ATTEMPTS;
  }

  getPendingCount(): number {
    return this.mine().length;
  }

  getPendingCountByType(
    type: "inspection_entry" | "asset" | "asset_update" | "maintenance" | "note_update" | "gallery_register" | "stock",
  ): number {
    return this.mine().filter((e) => e.type === type).length;
  }

  /** Sends what is waiting. Tabs take turns, and a second call while one is running shares its result. */
  syncAll(apiRequest: Send): Promise<SyncResult> {
    this.running ??= (async () => {
      try {
        if (!navigator.locks) return await this.send(apiRequest);
        return await navigator.locks.request("inspect360-offline-queue", { ifAvailable: true }, (lock) => (lock ? this.send(apiRequest) : nothingSent()));
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async send(apiRequest: Send): Promise<SyncResult> {
    this.loadQueue();
    const result = nothingSent();
    const { details } = result;
    const waiting = new Set<string>();

    for (const entry of this.mine()) {
      if (this.isRefused(entry)) continue;
      const key = recordKey(entry);
      if (entry.missingPhotos || (key && waiting.has(key))) {
        if (key) waiting.add(key);
        continue;
      }
      try {
        if (entry.type === "inspection_entry") {
          const photos = entry.photos && (await sendKeptPhotos(entry.photos, entry.leaveOutMissing));

          await apiRequest("POST", "/api/inspection-entries", {
            inspectionId: entry.inspectionId,
            sectionRef: entry.sectionRef,
            fieldKey: entry.fieldKey,
            fieldType: entry.fieldType,
            valueJson: entry.valueJson,
            note: entry.note,
            photos,
            ...(entry.markedForReview === undefined ? {} : { markedForReview: entry.markedForReview }),
            offlineId: entry.offlineId,
          });

          // Mirror mobile: after offline photos land on /objects/…, register+assign
          // into the gallery so recovery does not depend solely on listGallery backfill.
          const galleryUrls = (photos ?? [])
            .map((u) => {
              if (!u || typeof u !== "string") return null;
              if (u.startsWith("/objects/")) return u.split("?")[0];
              if (u.includes("/objects/")) {
                try {
                  if (u.startsWith("http://") || u.startsWith("https://")) {
                    return new URL(u).pathname.split("?")[0];
                  }
                } catch {
                  /* fall through */
                }
                return `/objects/${u.split("/objects/")[1]?.split("?")[0] || ""}`;
              }
              return null;
            })
            .filter((u): u is string => !!u && u.startsWith("/objects/"));
          if (galleryUrls.length && entry.sectionRef && entry.fieldKey) {
            try {
              await apiRequest(
                "POST",
                `/api/inspections/${entry.inspectionId}/gallery/register`,
                {
                  images: galleryUrls.map((objectUrl) => ({ objectUrl })),
                  assign: {
                    sectionRef: entry.sectionRef,
                    fieldKey: entry.fieldKey,
                  },
                },
              );
            } catch (galleryErr) {
              console.warn(
                "[OfflineQueue] Gallery register/assign after entry sync failed, queueing:",
                galleryErr,
              );
              this.enqueueGalleryRegister({
                inspectionId: entry.inspectionId,
                images: galleryUrls.map((objectUrl) => ({ objectUrl })),
                assign: {
                  sectionRef: entry.sectionRef,
                  fieldKey: entry.fieldKey,
                },
              });
            }
          }

          details.inspectionEntries++;
        } else if (entry.type === "gallery_register") {
          await apiRequest(
            "POST",
            `/api/inspections/${entry.inspectionId}/gallery/register`,
            {
              images: entry.images,
              assign: entry.assign || null,
            },
          );
          details.galleryRegisters++;
        } else if (entry.type === "asset") {
          await apiRequest("POST", "/api/asset-inventory/quick", {
            ...entry.payload,
            ...(entry.payload.photos ? { photos: await sendKeptPhotos(entry.payload.photos, entry.leaveOutMissing) } : {}),
            offlineId: entry.offlineId,
          });
          details.assets++;
        } else if (entry.type === "asset_update") {
          await apiRequest("PATCH", `/api/asset-inventory/${entry.assetId}/quick`, {
            ...entry.payload,
            ...(entry.payload.photos ? { photos: await sendKeptPhotos(entry.payload.photos, entry.leaveOutMissing) } : {}),
          });
          details.assetUpdates++;
        } else if (entry.type === "maintenance") {
          await apiRequest("POST", "/api/maintenance/quick", {
            ...entry.payload,
            ...(entry.payload.photoUrls ? { photoUrls: await sendKeptPhotos(entry.payload.photoUrls, entry.leaveOutMissing) } : {}),
            offlineId: entry.offlineId,
          });
          details.maintenance++;
        } else if (entry.type === "note_update") {
          await apiRequest("PATCH", `/api/inspection-entries/${entry.entryId}`, {
            note: entry.note,
          });
          details.noteUpdates++;
        } else if (entry.type === "stock") {
          const evidenceUrls = entry.payload.evidenceUrls ? await sendKeptPhotos(entry.payload.evidenceUrls, entry.leaveOutMissing) : undefined;
          await apiRequest("POST", "/api/block-management/inventory/sync", {
            operationId: entry.offlineId, command: entry.command, label: entry.label, capturedBy: entry.userId, capturedAt: new Date(entry.timestamp).toISOString(),
            payload: { ...entry.payload, ...(evidenceUrls ? { evidenceUrls } : {}) },
          });
        }

        this.remove(entry.id);
        result.success++;
      } catch (error) {
        console.error(`Failed to sync ${entry.type} entry ${entry.id}:`, error);
        const lastError = error instanceof ApiError || error instanceof PhotosMissingError ? error.message : "The connection dropped";
        // Only a refusal uses up a try. A dropped connection never does.
        const attempts = isLocked(error) ? MAX_RETRY_ATTEMPTS : entry.attempts + (isRefusal(error) ? 1 : 0);
        this.update(entry.id, { attempts, lastError, missingPhotos: error instanceof PhotosMissingError ? error.count : undefined });
        if (key && attempts < MAX_RETRY_ATTEMPTS) waiting.add(key);
        result.failed++;
      }
    }

    return result;
  }
}

// Singleton instance
export const offlineQueue = new OfflineQueue();

// Online/offline detection
export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return isOnline;
}
