// Photo uploads, including photos kept on this device until there is a connection

import { offlineStorage } from './offlineStorage';
import { prepareImageForUpload } from './compressImage';
import { ApiError } from './queryClient';

const UPLOAD_PATH = '/api/objects/upload-file';

export interface FileUploadResult {
  success: boolean;
  /** Starts with offline:// when the photo is kept on this device for now. */
  url?: string;
  error?: string;
}

export class FileUploadSync {
  private async send(file: File, endpoint: string): Promise<string> {
    const formData = new FormData();
    formData.append('file', file);
    const response = await fetch(endpoint, { method: 'POST', credentials: 'include', body: formData });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new ApiError(data.message || data.error || `A photo didn't upload (${response.status})`, response.status, data.code);
    }
    const url = data.url || data.path;
    if (!url) throw new Error('Upload response missing URL');
    return url;
  }

  /**
   * Uploads a file now, or keeps it on this device when there is no connection.
   * A kept file goes out with the record it belongs to (see offlineQueue).
   */
  async uploadFile(
    file: File,
    endpoint: string = UPLOAD_PATH,
    isOnline: boolean = navigator.onLine
  ): Promise<FileUploadResult> {
    // Compress images before store/upload so large phone photos never hit size walls
    const prepared = await prepareImageForUpload(file);

    if (isOnline) {
      try {
        return { success: true, url: await this.send(prepared, endpoint) };
      } catch (error: any) {
        console.error('[FileUploadSync] Upload error:', error);
        if (error instanceof ApiError) return { success: false, error: error.message };
        // The connection dropped: keep it, as if it had been taken offline.
      }
    }
    try {
      const fileId = await offlineStorage.storeFile(prepared, { endpoint, originalName: prepared.name });
      return { success: true, url: `offline://${fileId}` };
    } catch (error: any) {
      console.error('[FileUploadSync] Failed to keep file:', error);
      return { success: false, error: error?.message || "The photo couldn't be saved on this device" };
    }
  }

  /** Uploads a photo kept on this device, once. Returns null when it is no longer here. */
  async sendKept(url: string): Promise<string | null> {
    if (!url.startsWith('offline://')) return null;
    const fileId = url.slice('offline://'.length);
    const kept = await offlineStorage.getFile(fileId);
    if (!kept) return null;
    if (kept.uploadedUrl) return kept.uploadedUrl;
    const sent = await this.send(new File([kept.file], kept.fileName, { type: kept.mimeType }), UPLOAD_PATH);
    // Other changes to the same record can point at this photo too.
    await offlineStorage.setUploadedUrl(fileId, sent).catch(() => undefined);
    return sent;
  }

  /**
   * Get a file URL - handles both online URLs and offline file IDs
   */
  async getFileUrl(urlOrFileId: string): Promise<string | null> {
    // If it's an offline file ID
    if (urlOrFileId.startsWith('offline://')) {
      const fileId = urlOrFileId.replace('offline://', '');
      const fileRecord = await offlineStorage.getFile(fileId);

      if (!fileRecord) {
        return null;
      }

      // Create a blob URL for display
      return URL.createObjectURL(fileRecord.file);
    }

    // Regular URL
    return urlOrFileId;
  }

  /**
   * Revoke a blob URL (cleanup)
   */
  revokeFileUrl(url: string): void {
    if (url.startsWith('blob:')) {
      URL.revokeObjectURL(url);
    }
  }
}

// Singleton instance
export const fileUploadSync = new FileUploadSync();

