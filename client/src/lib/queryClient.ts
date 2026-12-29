import { QueryClient, QueryFunction } from "@tanstack/react-query";

export class ApiError extends Error {
  status: number;
  code?: string;
  /** Per-field messages from form validation. */
  fields?: Record<string, string>;

  constructor(message: string, status: number, code?: string, fields?: Record<string, string>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/** The server's "too many requests, try again in X minutes" message, or null for any other fault. */
export function tooManyRequests(error: unknown): string | null {
  return error instanceof ApiError && error.status === 429 ? error.message : null;
}

type LockCode = "TRIAL_EXPIRED" | "CREDITS_EXPIRED";
type LockListener = (code: LockCode) => void;
const lockListeners = new Set<LockListener>();

export function subscribeEntitlementLock(listener: LockListener): () => void {
  lockListeners.add(listener);
  return () => {
    lockListeners.delete(listener);
  };
}

export function notifyEntitlementLock(code: LockCode) {
  lockListeners.forEach((listener) => listener(code));
}

export async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    let errorMessage = res.statusText;
    let code: string | undefined;
    let fields: Record<string, string> | undefined;

    try {
      const contentType = res.headers.get("content-type");
      if (contentType && contentType.includes("application/json")) {
        const errorData = await res.json();
        errorMessage = errorData.message || errorData.error || JSON.stringify(errorData);
        code = typeof errorData.code === "string" ? errorData.code : undefined;
        fields = errorData.fields;
      } else {
        errorMessage = await res.text() || res.statusText;
      }
    } catch (e) {
      errorMessage = res.statusText;
    }

    if (code === "TRIAL_EXPIRED" || code === "CREDITS_EXPIRED") {
      notifyEntitlementLock(code);
    }

    throw new ApiError(errorMessage, res.status, code, fields);
  }
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  const res = await fetch(url, {
    method,
    headers: data 
      ? { 
          "Content-Type": "application/json",
          "Cache-Control": "no-cache, no-store, must-revalidate",
          "Pragma": "no-cache",
        } 
      : {
          "Cache-Control": "no-cache, no-store, must-revalidate",
          "Pragma": "no-cache",
        },
    body: data ? JSON.stringify(data) : undefined,
    credentials: "include",
    cache: "no-store", // Never cache
  });

  await throwIfResNotOk(res);
  return res;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    // queryKey.join("/") preserves path segments and any embedded query strings
    // (e.g. ["/api/maintenance?inspectionId=…"]). Do not append cache-busting
    // timestamps — React Query already keys cache by queryKey; freshness is
    // controlled via staleTime + invalidateQueries after mutations.
    const url = queryKey.join("/") as string;

    const res = await fetch(url, {
      credentials: "include",
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
      },
    });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      refetchOnMount: true,
      staleTime: 30 * 1000,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
