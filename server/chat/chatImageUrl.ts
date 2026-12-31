/** Accept only stored object paths so chat image tags cannot point at arbitrary URLs. */
export function isSafeChatImageUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const value = url.trim();
  if (!value.startsWith("/objects/")) return false;
  if (value.includes("%") || value.includes("..") || value.includes("\\") || value.includes("://")) return false;
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return false;
  }
  if (decoded.includes("..") || decoded.includes("\\") || decoded.includes("://")) return false;
  return value.length > "/objects/".length && value.length <= 500;
}
