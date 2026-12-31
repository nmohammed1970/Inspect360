/** Standard browser protections, sent with every answer whatever web server sits in front. */
import type { RequestHandler } from "express";

export const securityHeaders: RequestHandler = (_req, res, next) => {
  // Only our own pages may show the app inside a frame (stops clickjacking). Two forms: old and new browsers.
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Content-Security-Policy", "frame-ancestors 'self'");
  // A file is what the server says it is, never what the browser guesses.
  res.setHeader("X-Content-Type-Options", "nosniff");
  // Other sites learn our address, not the page (which can carry record ids).
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  // Camera, microphone and location are for our own pages only, never for embedded content.
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), geolocation=(self)");
  // Development runs on plain http://localhost, which this would break.
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
};
