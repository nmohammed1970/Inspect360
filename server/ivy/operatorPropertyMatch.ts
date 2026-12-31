export type OperatorPropertyOption = {
  id: string;
  name: string;
  address?: string | null;
  blockId?: string | null;
  blockName?: string | null;
};

export type PropertyMatchResult =
  | { status: "matched"; property: OperatorPropertyOption }
  | { status: "ambiguous"; matches: OperatorPropertyOption[] }
  | { status: "not_found"; query: string };

export function normalizePropertyText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function propertySearchBlob(property: OperatorPropertyOption): string {
  return normalizePropertyText(
    [property.name, property.address, property.blockName].filter(Boolean).join(" "),
  );
}

function containsPhrase(haystack: string, phrase: string): boolean {
  if (!phrase) return false;
  return ` ${haystack} `.includes(` ${phrase} `);
}

function isSpecificPropertyName(name: string): boolean {
  return name.length >= 6 || name.includes(" ");
}

function reverseNameMatch(query: string, name: string): boolean {
  if (!isSpecificPropertyName(name)) return false;
  if (!containsPhrase(query, name)) return false;
  return query.length - name.length <= 24;
}

export function matchOperatorProperty(
  raw: string,
  properties: OperatorPropertyOption[],
): PropertyMatchResult {
  const text = raw.trim();
  const prefixedId = text.match(/^property:([a-zA-Z0-9_-]+)$/i);
  if (prefixedId) {
    const found = properties.find((property) => property.id === prefixedId[1]);
    return found
      ? { status: "matched", property: found }
      : { status: "not_found", query: text };
  }
  const bareId = text.match(/^[a-zA-Z0-9_-]{8,}$/);
  if (bareId) {
    const found = properties.find((property) => property.id === bareId[0]);
    if (found) return { status: "matched", property: found };
  }

  const query = normalizePropertyText(
    text.replace(/^(?:property|unit|flat)\s*[:=]?\s*/i, ""),
  );
  if (!query) return { status: "not_found", query: text };

  const exact = properties.filter((property) => {
    const name = normalizePropertyText(property.name || "");
    const address = normalizePropertyText(property.address || "");
    return name === query || (address.length > 0 && address === query);
  });
  if (exact.length === 1) return { status: "matched", property: exact[0] };
  if (exact.length > 1) return { status: "ambiguous", matches: exact };

  if (query.length < 3) return { status: "not_found", query: text };

  const partial = properties.filter((property) => {
    const blob = propertySearchBlob(property);
    const name = normalizePropertyText(property.name || "");
    return blob.includes(query) || reverseNameMatch(query, name);
  });
  if (partial.length === 1) return { status: "matched", property: partial[0] };
  if (partial.length > 1) return { status: "ambiguous", matches: partial };
  return { status: "not_found", query: text };
}

export function findUniquePropertyMention(
  message: string,
  properties: OperatorPropertyOption[],
): OperatorPropertyOption | null {
  const haystack = normalizePropertyText(message);
  if (!haystack) return null;
  const hits = properties.filter((property) => {
    const name = normalizePropertyText(property.name || "");
    return isSpecificPropertyName(name) && containsPhrase(haystack, name);
  });
  return hits.length === 1 ? hits[0] : null;
}

export function formatPropertyChoices(properties: OperatorPropertyOption[], limit = 8): string {
  return properties
    .slice(0, limit)
    .map((property) => property.name)
    .join(", ");
}
