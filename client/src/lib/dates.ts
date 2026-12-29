/** One date style across the app: "27 Dec 2026" and "27 Dec 2026, 14:05". Use with the "en-GB" locale. */
export const SHORT_DATE: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
export const DATE_TIME: Intl.DateTimeFormatOptions = { ...SHORT_DATE, hour: "2-digit", minute: "2-digit" };
