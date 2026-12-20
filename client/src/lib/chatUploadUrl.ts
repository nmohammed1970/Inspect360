type UploaderFile = {
  uploadURL?: string | null;
  source?: string | null;
};

type UploaderResult = {
  successful?: UploaderFile[] | null;
};

function normalizeObjectPath(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;

  if (value.startsWith("/objects/")) {
    const path = value.split("?")[0];
    return path.length > "/objects/".length ? path : null;
  }

  try {
    const parsed = new URL(value, "http://localhost");
    if (!parsed.pathname.startsWith("/objects/")) return null;
    return parsed.pathname.length > "/objects/".length ? parsed.pathname : null;
  } catch {
    return null;
  }
}

/** Read the stored `/objects/...` path from an ObjectUploader completion result. */
export function objectPathFromUploaderResult(result: UploaderResult | null | undefined): string | null {
  const file = result?.successful?.[0];
  const raw = file?.uploadURL || file?.source || "";
  return normalizeObjectPath(String(raw));
}
