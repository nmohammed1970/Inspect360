import type { Response } from "express";

/** An error whose message is safe to show to the caller. */
export class BillingError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export function sendBillingError(res: Response, error: any, fallback: string) {
  if (Number.isInteger(error?.status) && error.status >= 400 && error.status < 500) {
    return res
      .status(error.status)
      .json({ message: error.message, code: error.code, ...(error.details || {}) });
  }
  // Card declines carry a customer-safe message; every other provider error stays in the log.
  if (error?.type === "StripeCardError") {
    return res.status(402).json({ message: error.message, code: "PAYMENT_FAILED" });
  }
  console.error(`[billing] ${fallback}:`, error);
  return res.status(500).json({ message: fallback });
}
