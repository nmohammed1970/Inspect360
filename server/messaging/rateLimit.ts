import { takeLimit } from "../rateLimits";

/** Fixed-window limiter, counted in the database. */
export const takeRateLimit = takeLimit;

export const MESSAGING_SEND_LIMIT = 30;
export const MESSAGING_SEND_WINDOW_MS = 60_000;
export const MESSAGING_UPLOAD_LIMIT = 40;
export const MESSAGING_UPLOAD_WINDOW_MS = 60_000;
