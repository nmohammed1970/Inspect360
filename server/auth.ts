// Custom username/password authentication using passport-local
import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import { Express } from "express";
import session from "express-session";
import { scrypt, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";
import connectPg from "connect-pg-simple";
import * as cookieSignature from "cookie-signature";
import { storage } from "./storage";
import { User as DbUser, registerUserSchema, loginUserSchema } from "@shared/schema";
import { buildOwnerUsername, withUsernameCollisionSuffix } from "@shared/username";
import { billingNowUtc } from "@shared/billingClock";
import {
  addDaysUtc,
  isCaptureAllowedWhenCreditsExpired,
  isLockedApiPath,
  isSafetyOpenPath,
  lockPayload,
  TENANT_LOCK_MESSAGE,
} from "@shared/entitlements";
import {
  COMPANY_MODULE_META,
  PROPERTY_BUNDLE_UPGRADE_MESSAGE,
  isCompanyModuleEnabled,
  type CompanyModuleKey,
} from "@shared/companyModules";
import { getOrganizationAccessStatus, recordEntitlementEvent } from "./entitlementService";
import { validateNewPassword } from "@shared/passwordPolicy";
import { contractorGate } from "./contractorAccess";
import { tenantGate } from "./tenantAccess";
import { requestLimits, takeLimit } from "./rateLimits";
import { beginLogin, clearLoginAttempts, TOO_MANY_LOGINS, unknownPasswordHash } from "./loginProtection";
import {
  FORGOT_PASSWORD_GENERIC_SUCCESS,
  generateResetCode,
  hashResetToken,
  isResetTokenExpired,
  normalizeResetCode,
  normalizeResetEmail,
  resetTokenExpiryDate,
  resetTokenMatches,
} from "./passwordResetService";

declare global {
  namespace Express {
    interface User extends DbUser { }
  }
}

const scryptAsync = promisify(scrypt);

/** Returns false when the key is over the limit. */
export async function consumeAuthRateLimit(key: string, max: number, windowMs: number): Promise<boolean> {
  return (await takeLimit(key, max, windowMs)).allowed;
}

// Password hashing utilities
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const buf = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${buf.toString("hex")}.${salt}`;
}

export async function comparePasswords(
  supplied: string,
  stored: string
): Promise<boolean> {
  // Validate inputs
  if (!supplied || !stored) {
    return false;
  }

  // Check if password is in bcrypt format FIRST (starts with $2a$, $2b$, or $2y$)
  // This must be checked before scrypt because bcrypt hashes can also contain "."
  if (stored.startsWith("$2a$") || stored.startsWith("$2b$") || stored.startsWith("$2y$")) {
    try {
      const bcrypt = await import("bcryptjs");
      return await bcrypt.compare(supplied, stored);
    } catch (error) {
      console.error("Error comparing bcrypt passwords:", error);
      return false;
    }
  }

  // Check if password is in scrypt format (hash.salt)
  // Scrypt format: hex_hash.salt (e.g., "abc123...def.salt123")
  if (stored.includes(".")) {
    const parts = stored.split(".");
    // Scrypt format should have exactly 2 parts: hash and salt
    // And the hash should be valid hex (even length, no $ prefix)
    if (parts.length === 2 && !stored.startsWith("$")) {
      const [hashed, salt] = parts;
      if (hashed && salt && hashed.length > 0 && salt.length > 0) {
        try {
          const hashedBuf = Buffer.from(hashed, "hex");
          const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
          // Ensure buffers have the same length before comparing
          if (hashedBuf.length === suppliedBuf.length) {
            return timingSafeEqual(hashedBuf, suppliedBuf);
          } else {
            console.error("Error comparing scrypt passwords: Buffer length mismatch", {
              hashedLength: hashedBuf.length,
              suppliedLength: suppliedBuf.length
            });
            return false;
          }
        } catch (error) {
          console.error("Error comparing scrypt passwords:", error);
          return false;
        }
      }
    }
  }

  // Unknown format - return false for security
  console.warn("Unknown password hash format");
  return false;
}

let sessionStoreInstance: session.Store | null = null;

export function getSessionStore(): session.Store {
  if (!sessionStoreInstance) {
    const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 1 week
    const pgStore = connectPg(session);
    sessionStoreInstance = new pgStore({
      conString: process.env.DATABASE_URL,
      createTableIfMissing: true, // Enable auto-creation in development
      ttl: sessionTtl,
      tableName: "sessions",
      // Add error handling for session store operations
      errorLog: (err: Error) => {
        console.error('[SESSION STORE ERROR]', err);
      },
    });
  }
  return sessionStoreInstance;
}

export function getSession() {
  const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 1 week
  const sessionStore = getSessionStore();
  const isProduction = process.env.NODE_ENV === "production";
  return session({
    secret: process.env.SESSION_SECRET!,
    store: sessionStore,
    resave: false, // Changed to false to prevent unnecessary session updates
    saveUninitialized: false,
    rolling: true, // Reset expiration on activity
    proxy: isProduction, // Trust X-Forwarded-* from Caddy
    cookie: {
      httpOnly: true,
      // Secure cookies required behind Caddy HTTPS in production
      secure: isProduction,
      sameSite: 'lax',
      maxAge: sessionTtl,
    },
    // Add error handling for session store
    name: 'inspect360.sid', // Custom session name to avoid conflicts
  });
}

// Helper function to extract user ID from a request-like object (for WebSocket)
export async function getUserIdFromRequest(req: { headers: { cookie?: string } }): Promise<string | null> {
  try {
    const cookieHeader = req.headers.cookie;
    if (!cookieHeader) {
      return null;
    }

    // Parse cookies
    const cookies: Record<string, string> = {};
    cookieHeader.split(';').forEach(cookie => {
      const [name, ...rest] = cookie.trim().split('=');
      if (name) {
        cookies[name] = decodeURIComponent(rest.join('='));
      }
    });

    // Get session ID from cookie
    let sessionId = cookies['inspect360.sid'];
    if (!sessionId) {
      return null;
    }

    // Unsign the session ID (express-session signs session IDs in cookies)
    // Format is typically "s:unsignedSessionId.signature"
    const secret = process.env.SESSION_SECRET;
    if (!secret) {
      console.error('[getUserIdFromRequest] SESSION_SECRET not set');
      return null;
    }

    // Try to unsign the session ID
    let unsignedSessionId: string | false;
    if (sessionId.startsWith('s:')) {
      unsignedSessionId = cookieSignature.unsign(sessionId.slice(2), secret);
    } else {
      unsignedSessionId = cookieSignature.unsign(sessionId, secret);
    }
    if (!unsignedSessionId || typeof unsignedSessionId !== 'string') {
      // Invalid signature
      return null;
    }

    // Get session from store using the unsigned session ID
    const store = getSessionStore();
    const sessionData = await new Promise<any>((resolve, reject) => {
      store.get(unsignedSessionId as string, (err, session) => {
        if (err) {
          reject(err);
        } else {
          resolve(session);
        }
      });
    });

    if (!sessionData || !sessionData.passport || !sessionData.passport.user) {
      return null;
    }

    // passport.serializeUser stores just the user ID
    return sessionData.passport.user;
  } catch (error) {
    console.error('[getUserIdFromRequest] Error extracting user ID:', error);
    return null;
  }
}

/** scrypt hash and salt, as written by hashPassword. */
const PASSWORD_HASH = /^[0-9a-f]{128}\.[0-9a-f]+$/;

export async function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  // Last line of defence: a user row sent whole must never carry its password hash or reset code.
  app.set("json replacer", (key: string, value: unknown) =>
    key === "resetToken" ||
    key === "resetTokenExpiry" ||
    (key === "password" && typeof value === "string" && PASSWORD_HASH.test(value))
      ? undefined
      : value,
  );
  app.use(getSession());
  app.use(passport.initialize());
  app.use(passport.session());
  app.use("/api", tenantGate, contractorGate, requestLimits);

  // Configure passport-local strategy to use email instead of username
  passport.use(
    new LocalStrategy(
      { usernameField: 'email' },
      async (email, password, done) => {
        try {
          // Normalize email to lowercase for case-insensitive matching
          const normalizedEmail = email.toLowerCase().trim();
          const user = await storage.getUserByEmail(normalizedEmail);
          if (!user) {
            return done(null, false, {
              message: "Invalid username. Please try again or register.",
            });
          }

          // Check if user has a password set
          if (!user.password) {
            console.warn(`User ${user.id} (${user.email}) has no password set`);
            return done(null, false, { message: "Invalid password." });
          }

          const isValid = await comparePasswords(password, user.password);
          if (!isValid) {
            return done(null, false, { message: "Invalid password." });
          }

          // Check if user account is active
          if (!user.isActive) {
            return done(null, false, { message: "Account has been disabled. Please contact your administrator." });
          }

          // Check if user's organization is active
          if (user.organizationId) {
            const organization = await storage.getOrganization(user.organizationId);
            if (organization && organization.isActive === false) {
              return done(null, false, { message: "Your account has been blocked. Please contact admin." });
            }
          }

          return done(null, user);
        } catch (error) {
          console.error("Authentication error:", error);
          return done(error);
        }
      }
    )
  );

  passport.serializeUser((user, done) => {
    done(null, user.id);
  });

  passport.deserializeUser(async (id: string, done) => {
    try {
      if (!id) {
        console.warn('[Deserialize] No user ID provided in session');
        return done(null, false);
      }

      const user = await storage.getUser(id);

      if (!user) {
        console.warn(`[Deserialize] User not found for ID: ${id}`);
        // Clear the invalid session by returning false
        return done(null, false);
      }

      // Check if user is still active
      if (!user.isActive) {
        console.warn(`[Deserialize] User ${id} is inactive`);
        return done(null, false);
      }

      // Check if user's organization is active
      if (user.organizationId) {
        const organization = await storage.getOrganization(user.organizationId);
        if (organization && organization.isActive === false) {
          console.warn(`[Deserialize] Organization ${user.organizationId} is disabled for user ${id}`);
          return done(null, false);
        }
      }

      done(null, user);
    } catch (error) {
      console.error('[Deserialize] Error deserializing user:', error);
      // Return false instead of error to clear invalid session
      done(null, false);
    }
  });

  // Registration endpoint
  app.post("/api/register", async (req, res, next) => {
    try {
      // Validate input
      const validatedData = registerUserSchema.parse(req.body);

      // Normalize email to lowercase for case-insensitive storage
      const normalizedEmail = validatedData.email.toLowerCase().trim();
      const companyName = validatedData.companyName.trim();

      // Check if email already exists (company names may duplicate across orgs)
      const existingEmail = await storage.getUserByEmail(normalizedEmail);
      if (existingEmail) {
        return res.status(400).json({ message: "Email already exists" });
      }

      // Username is an internal unique slug: email|companyName (not typed by the user)
      const usernameBase = buildOwnerUsername(normalizedEmail, companyName);
      let username = usernameBase;
      for (let attempt = 1; attempt <= 20; attempt++) {
        username = withUsernameCollisionSuffix(usernameBase, attempt);
        const taken = await storage.getUserByUsername(username);
        if (!taken) break;
        if (attempt === 20) {
          return res.status(400).json({ message: "Unable to allocate a unique username" });
        }
      }

      // Hash password and create user
      const hashedPassword = await hashPassword(validatedData.password);
      const { companyName: _companyName, username: _ignoredUsername, ...userFields } = validatedData;
      const user = await storage.createUser({
        ...userFields,
        username,
        email: normalizedEmail,
        password: hashedPassword,
      });

      // Automatically create organization using companyName
      // Create organization for owner role, or if user doesn't have an organization yet
      if (user.role === "owner" || !user.organizationId) {
        try {
          // Get and validate country code from registration or default to GB
          const { COMMON_COUNTRIES, getCurrencyForCountry, COUNTRY_TO_CURRENCY } = await import('../shared/countryUtils');
          let countryCode = validatedData.countryCode || "GB";

          // Validate country code against supported countries
          const isValidCountry = COMMON_COUNTRIES.some(c => c.code === countryCode);
          if (!isValidCountry) {
            console.warn(`Invalid country code ${countryCode} provided, defaulting to GB`);
            countryCode = "GB";
          }

          // Determine currency based on country
          // getCurrencyForCountry will always return GBP, USD, or AED (valid enum values)
          // Countries not in the mapping default to GBP, which is safe for the database
          const preferredCurrency = getCurrencyForCountry(countryCode);
          const trialStartAt = billingNowUtc();
          const { getDefaultTrialDays } = await import("./entitlementService");
          const trialDays = await getDefaultTrialDays();
          const trialEndAt = addDaysUtc(trialStartAt, trialDays);

          // Create organization using company name from registration form
          const organization = await storage.createOrganization({
            name: companyName,
            ownerId: user.id,
            countryCode: countryCode,
            preferredCurrency: preferredCurrency, // Set currency based on country
            trialEnforced: true,
            trialStartAt,
            trialEndAt,
          });

          // Update user with organization ID
          const updatedUser = await storage.upsertUser({
            ...user,
            organizationId: organization.id,
            role: user.role === "owner" ? "owner" : user.role, // Keep original role
          });

          try {
            await recordEntitlementEvent({
              organizationId: organization.id,
              eventType: "trial_created",
              actorUserId: user.id,
              previousTrialEnd: null,
              newTrialEnd: trialEndAt,
              additionalDays: trialDays,
              notes: "Trial started on registration",
            });
          } catch (auditError) {
            console.error("Warning: Failed to record trial creation:", auditError);
          }

          // Partner Programme: lock referral attribution at organisation registration.
          try {
            const { lockAttributionAtRegistration } = await import(
              "./partnerProgramme/attributionService"
            );
            const referralToken =
              (typeof req.body?.referralToken === "string" && req.body.referralToken) ||
              (typeof req.cookies?.i360_ref === "string" && req.cookies.i360_ref) ||
              null;
            const referralCode =
              (typeof req.body?.referralCode === "string" && req.body.referralCode) ||
              (typeof req.query?.ref === "string" && req.query.ref) ||
              null;
            await lockAttributionAtRegistration({
              customerOrganizationId: organization.id,
              referralToken,
              referralCode,
            });
          } catch (refErr) {
            console.warn("[partner] attribution lock skipped:", refErr);
          }

          // Grant welcome credits that expire with the trial. They are not paid entitlement.
          try {
            const batches = await storage.getCreditBatchesByOrganization(organization.id);
            const hasSignupCredits = batches.some(batch =>
              batch.grantSource === 'admin_grant' &&
              batch.metadataJson &&
              typeof batch.metadataJson === 'object' &&
              ((batch.metadataJson as any)?.kind === 'signup_bonus' ||
                (batch.metadataJson as any)?.adminNotes?.toLowerCase().includes('signup reward'))
            );

            if (!hasSignupCredits) {
              const { subscriptionService } = await import("./subscriptionService");
              await subscriptionService.grantCredits(
                organization.id,
                5,
                "admin_grant",
                trialEndAt,
                {
                  adminNotes: "Signup reward - Welcome bonus for new user registration",
                  createdBy: user.id,
                  kind: "signup_bonus",
                }
              );
              console.log(`✓ Granted 5 signup reward credits to new organization ${organization.id}`);
            } else {
              console.log(`✓ Organization ${organization.id} already has signup credits, skipping`);
            }
          } catch (creditError: any) {
            console.error("Warning: Failed to grant signup credits:", creditError);
          }

          // Enable all marketplace modules for the trial so the org can use the full product.
          // When trial/credits expire, entitlement locking blocks access (modules stay enabled in DB).
          try {
            const { ensureTrialModulesEnabled } = await import("./entitlementService");
            await ensureTrialModulesEnabled(organization.id);
          } catch (moduleError) {
            console.error("Warning: Failed to enable trial modules:", moduleError);
          }

          try {
            const { provisionNewOperatorCapacity } = await import("./billing/managedUnitService");
            await provisionNewOperatorCapacity(organization.id);
          } catch (capacityError) {
            console.error("Warning: Failed to set default managed-unit capacity:", capacityError);
          }

          // Create default inspection templates from platform catalog
          try {
            const { seedOrganizationFromCatalog } = await import("./platformTemplatesService");
            const created = await seedOrganizationFromCatalog(organization.id, user.id);
            console.log(`✓ Created ${created} catalog templates for new organization ${organization.id}`);
          } catch (templateError) {
            console.error("Warning: Failed to create default templates:", templateError);
          }

          // Create sample data (Block A, Property A, Joe Bloggs tenant)
          try {
            const uniqueSuffix = Date.now().toString(36);

            // Create Block A
            const blockA = await storage.createBlock({
              organizationId: organization.id,
              name: "Block A",
              address: "123 Sample Street, Sample City, SC 12345",
            });

            // Create Property A linked to Block A
            const propertyA = await storage.createProperty({
              organizationId: organization.id,
              blockId: blockA.id,
              name: "Property A",
              address: "Unit 101, Block A, 123 Sample Street, Sample City, SC 12345",
              sqft: 850,
            });

            // Create sample tenant user "Joe Bloggs"
            const tenantPassword = await unknownPasswordHash();
            const joeBloggs = await storage.createUser({
              email: `joe.bloggs+${uniqueSuffix}@inspect360.demo`,
              username: `joe_bloggs_${uniqueSuffix}`,
              password: tenantPassword,
              firstName: "Joe",
              lastName: "Bloggs",
              role: "tenant",
              organizationId: organization.id,
              isActive: true,
            });

            // Create tenant assignment
            await storage.createTenantAssignment({
              organizationId: organization.id,
              propertyId: propertyA.id,
              tenantId: joeBloggs.id,
              leaseStartDate: new Date(),
              leaseEndDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
              monthlyRent: "1200.00",
              depositAmount: "1200.00",
              isActive: true,
              notes: "Sample tenant assignment created for demonstration purposes",
            });

            console.log(`✓ Sample data created for organization ${organization.id}`);
          } catch (sampleDataError) {
            console.error("Warning: Failed to create sample data:", sampleDataError);
          }

          // Notify platform admins (non-blocking; signup success does not depend on email)
          try {
            const { notifyAdminsOfOrganizationSignup } = await import("./organizationSignupNotification");
            void notifyAdminsOfOrganizationSignup({
              organization,
              user: updatedUser,
              source: "register",
            }).catch((err: any) => {
              console.error("[OrgSignupNotify]", err?.message || err);
            });
          } catch (notifyImportError: any) {
            console.error("[OrgSignupNotify] Failed to start notification:", notifyImportError?.message || notifyImportError);
          }

          // Log user in after registration with updated user data
          req.login(updatedUser, (err) => {
            if (err) return next(err);

            // Don't send password to client
            const { password, resetToken, resetTokenExpiry, ...userWithoutPassword } = updatedUser;
            res.status(201).json(userWithoutPassword);
          });
        } catch (orgError) {
          console.error("Error creating organization during registration:", orgError);
          // If org creation fails, still log the user in but without org
          req.login(user, (err) => {
            if (err) return next(err);
            const { password, resetToken, resetTokenExpiry, ...userWithoutPassword } = user;
            res.status(201).json(userWithoutPassword);
          });
        }
      } else {
        // For non-owner roles, just log them in normally
        req.login(user, (err) => {
          if (err) return next(err);

          // Don't send password to client
          const { password, resetToken, resetTokenExpiry, ...userWithoutPassword } = user;
          res.status(201).json(userWithoutPassword);
        });
      }
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({
          message: "Validation error",
          errors: error.errors
        });
      }
      console.error("Registration error:", error);
      res.status(500).json({ message: "Registration failed" });
    }
  });

  // Login endpoint
  app.post("/api/login", async (req, res, next) => {
    try {
      // Validate input
      loginUserSchema.parse(req.body);

      const attempt = await beginLogin(req, "user", req.body.email);
      if (!attempt) return res.status(429).json({ message: TOO_MANY_LOGINS });

      passport.authenticate("local", (err: any, user: DbUser | false, info: any) => {
        if (err) {
          attempt.failedToCheck();
          console.error('[LOGIN ERROR] Authentication error:', err);
          return next(err);
        }
        if (!user) {
          return res.status(401).json({
            message: info?.message || "Invalid username. Please try again or register.",
          });
        }
        attempt.passed();

        // Regenerate session to avoid conflicts with existing sessions
        // This allows the same user to be logged in from multiple devices/locations
        // Wrap in try-catch to handle any synchronous errors
        try {
          req.session.regenerate((regenErr) => {
            if (regenErr) {
              console.error('[LOGIN ERROR] Session regeneration failed:', regenErr);
              // If regeneration fails, try to continue with existing session
              // This handles cases where regeneration isn't critical
            }

            req.login(user, (loginErr) => {
              if (loginErr) {
                console.error('[LOGIN ERROR] Login failed:', loginErr);
                // If login fails due to session issues, try to respond anyway
                // The authentication was successful, so we can still return user data
                const { password, resetToken, resetTokenExpiry, ...userWithoutPassword } = user;
                console.warn('[LOGIN WARNING] Login callback failed but continuing:', loginErr.message);
                return res.status(200).json(userWithoutPassword);
              }

              // Explicitly save the session before responding
              req.session.save((saveErr) => {
                if (saveErr) {
                  console.error('[LOGIN ERROR] Session save failed:', saveErr);
                  // If session save fails, still try to respond with user data
                  // The session might still work, just not persisted yet
                  const { password, resetToken, resetTokenExpiry, ...userWithoutPassword } = user;
                  console.warn('[LOGIN WARNING] Session save failed but continuing:', saveErr.message);
                  return res.status(200).json(userWithoutPassword);
                }

                // Don't send password to client
                const { password, resetToken, resetTokenExpiry, ...userWithoutPassword } = user;
                console.log('[LOGIN SUCCESS] User logged in:', {
                  id: userWithoutPassword.id,
                  email: userWithoutPassword.email,
                  role: userWithoutPassword.role,
                  organizationId: userWithoutPassword.organizationId,
                });
                res.json(userWithoutPassword);
              });
            });
          });
        } catch (sessionError: any) {
          // If session regeneration throws synchronously, log and continue
          console.error('[LOGIN ERROR] Session regeneration threw error:', sessionError);
          // Try to login anyway - the session might still work
          req.login(user, (loginErr) => {
            if (loginErr) {
              console.error('[LOGIN ERROR] Login failed after session error:', loginErr);
              const { password, resetToken, resetTokenExpiry, ...userWithoutPassword } = user;
              return res.status(200).json(userWithoutPassword);
            }
            const { password, resetToken, resetTokenExpiry, ...userWithoutPassword } = user;
            res.json(userWithoutPassword);
          });
        }
      })(req, res, next);
    } catch (error: any) {
      console.error('[LOGIN ERROR] Validation or other error:', error);
      if (error.name === "ZodError") {
        return res.status(400).json({
          message: "Validation error",
          errors: error.errors
        });
      }
      res.status(401).json({ message: "Invalid username or password" });
    }
  });

  // Logout endpoint
  app.post("/api/logout", (req, res, next) => {
    req.logout((err) => {
      if (err) return next(err);
      res.json({ message: "Logged out successfully" });
    });
  });

  // Get current user endpoint
  app.get("/api/user", async (req, res) => {
    if (!req.isAuthenticated() || !req.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    // Fetch organization to get country code
    let organizationCountryCode = "GB"; // Default
    if (req.user.organizationId) {
      const org = await storage.getOrganization(req.user.organizationId);
      if (org) {
        organizationCountryCode = org.countryCode || "GB";
      }
    }

    // Don't send password to client, add organizationCountryCode
    const { password, resetToken, resetTokenExpiry, ...userWithoutPassword } = req.user;
    res.json({ ...userWithoutPassword, organizationCountryCode });
  });

  // Forgot password - request reset token
  app.post("/api/forgot-password", async (req, res) => {
    try {
      const normalizedEmail = normalizeResetEmail(req.body?.email);
      if (!normalizedEmail) {
        return res.status(400).json({ message: "Email is required" });
      }

      const clientKey = `forgot:${String(req.ip || "unknown")}:${normalizedEmail}`;
      if (!(await consumeAuthRateLimit(clientKey, 5, 15 * 60 * 1000))) {
        return res.status(429).json({
          message: "Too many password reset requests. Please try again later.",
        });
      }

      const user = await storage.getUserByEmail(normalizedEmail);

      // Always return the same success response whether or not the email exists
      // (prevents account enumeration). Only send a code when the user is found.
      if (!user || user.isActive === false) {
        return res.json(FORGOT_PASSWORD_GENERIC_SUCCESS);
      }

      // Cryptographically secure 6-digit code; store only the hash
      const resetToken = generateResetCode();
      const expiry = resetTokenExpiryDate();
      await storage.setResetToken(user.id, hashResetToken(resetToken), expiry);

      // Send password reset email
      try {
        const { sendPasswordResetEmail } = await import('./resend');
        const displayName = user.firstName
          ? `${user.firstName}${user.lastName ? ' ' + user.lastName : ''}`
          : (user.email?.split("@")[0] || "there");
        await sendPasswordResetEmail(
          user.email,
          displayName,
          resetToken
        );
      } catch (emailError) {
        console.error('Failed to send password reset email:', emailError);
        // Clear token so a failed send does not leave a usable code in the DB
        try {
          await storage.clearResetToken(user.id);
        } catch (clearError) {
          console.error('Failed to clear reset token after email error:', clearError);
        }
        return res.status(500).json({
          message: "Failed to send reset email. Please try again later.",
          emailSent: false
        });
      }

      res.json(FORGOT_PASSWORD_GENERIC_SUCCESS);
    } catch (error) {
      console.error("Forgot password error:", error);
      res.status(500).json({ message: "Failed to process request" });
    }
  });

  // Reset password with token
  app.post("/api/reset-password", async (req, res) => {
    try {
      const { email, token, newPassword } = req.body;

      const normalizedEmail = normalizeResetEmail(email);
      if (!normalizedEmail || token === undefined || token === null || newPassword === undefined) {
        return res.status(400).json({ message: "Email, token, and new password are required" });
      }

      const passwordCheck = validateNewPassword(newPassword);
      if (!passwordCheck.ok) {
        return res.status(400).json({ message: passwordCheck.message });
      }

      const clientKey = `reset:${String(req.ip || "unknown")}:${normalizedEmail}`;
      if (!(await consumeAuthRateLimit(clientKey, 10, 15 * 60 * 1000))) {
        return res.status(429).json({
          message: "Too many reset attempts. Please try again later.",
        });
      }

      const normalizedToken = normalizeResetCode(token);
      if (!normalizedToken) {
        return res.status(400).json({ message: "Invalid or expired reset token" });
      }

      const user = await storage.getUserByEmail(normalizedEmail);
      if (!user || !user.resetToken || !user.resetTokenExpiry || user.isActive === false) {
        return res.status(400).json({ message: "Invalid or expired reset token" });
      }

      if (!resetTokenMatches(user.resetToken, normalizedToken) || isResetTokenExpired(user.resetTokenExpiry)) {
        return res.status(400).json({ message: "Invalid or expired reset token" });
      }

      // Update password and clear reset token (single-use)
      const hashedPassword = await hashPassword(passwordCheck.password);
      await storage.updatePassword(user.id, hashedPassword);
      await storage.clearResetToken(user.id);
      clearLoginAttempts("user", user.email);

      res.json({ message: "Password reset successfully" });
    } catch (error) {
      console.error("Reset password error:", error);
      res.status(500).json({ message: "Failed to reset password" });
    }
  });
}

/** Platform admin session middleware (req.session.adminUser). */
export function isAdminAuthenticated(req: any, res: any, next: any) {
  if (req.session && (req.session as any).adminUser) {
    return next();
  }
  return res.status(401).json({ message: "Unauthorized - Admin access required" });
}

// Middleware to check if user is authenticated
export async function isAuthenticated(req: any, res: any, next: any) {
  // If deserialization failed, req.user will be false or undefined
  // Clear the invalid session and return unauthorized
  if (req.user === false) {
    req.logout((err: any) => {
      if (err) console.error('[isAuthenticated] Error clearing invalid session:', err);
    });
    return res.status(401).json({ message: "Unauthorized" });
  }

  if (req.isAuthenticated() && req.user) {
    // Check if user's organization is active
    if (req.user.organizationId) {
      try {
        const organization = await storage.getOrganization(req.user.organizationId);
        if (organization && organization.isActive === false) {
          // Log out the user since their organization is disabled
          req.logout((err: any) => {
            if (err) console.error('[isAuthenticated] Error logging out user from disabled org:', err);
          });
          return res.status(403).json({ message: "Your account has been blocked. Please contact admin." });
        }

        const requestPath = String(req.originalUrl || req.path || "").split("?")[0];
        const method = String(req.method || "GET").toUpperCase();
        const isSafeMethod = ["GET", "HEAD", "OPTIONS"].includes(method);

        const safetyOpen = isSafetyOpenPath(req.user.role, method, requestPath);

        if (organization && !safetyOpen && isLockedApiPath(requestPath)) {
          try {
            const access = await getOrganizationAccessStatus(organization.id);
            if (access?.locked && (access.code === "TRIAL_EXPIRED" || access.code === "CREDITS_EXPIRED")) {
              // Zero-credit capture: allow uploads / inspection field updates; still block AI
              if (
                access.code === "CREDITS_EXPIRED" &&
                isCaptureAllowedWhenCreditsExpired(req.method || "GET", requestPath)
              ) {
                // continue
              } else {
                return res.status(403).json(lockPayload(access.code, req.user.role));
              }
            }
          } catch (error) {
            console.error("[isAuthenticated] Entitlement check failed:", error);
            return res.status(503).json({
              code: "ENTITLEMENT_UNAVAILABLE",
              message: "Unable to verify access. Please try again.",
            });
          }
        }

        // Billing subscription gate: canceled / unpaid / read_only cannot use paid APIs.
        // past_due keeps access during the payment-failure grace window.
        if (organization) {
          try {
            const { isSelfServeEnabled } = await import("./billing/catalogService");
            const {
              getOrgBillingStatus,
              isBillingPaidAccessBlocked,
              stripPlanCompanyModules,
            } = await import("./billing/planLimits");
            if (await isSelfServeEnabled()) {
              const billingStatus = await getOrgBillingStatus(organization.id);
              if (isBillingPaidAccessBlocked(billingStatus)) {
                // Keep modules off so requireCompanyModule / UI stay consistent.
                try {
                  await stripPlanCompanyModules(organization.id);
                } catch {
                  /* best-effort */
                }
                const blockAllMutations = billingStatus === "read_only";
                if (
                  !isSafeMethod &&
                  !safetyOpen &&
                  !requestPath.startsWith("/api/billing") &&
                  (blockAllMutations || isLockedApiPath(requestPath))
                ) {
                  return res.status(403).json({
                    code: blockAllMutations ? "BILLING_READ_ONLY" : "BILLING_INACTIVE",
                    message: req.user.role === "tenant"
                      ? TENANT_LOCK_MESSAGE
                      : blockAllMutations
                      ? "Account is read-only due to payment failure. Update billing to continue."
                      : "Your subscription is inactive. Update billing to continue.",
                  });
                }
              }
            }
          } catch {
            /* billing tables may be absent in older envs */
          }
        }
      } catch (error) {
        console.error('[isAuthenticated] Error checking organization status:', error);
        // Allow request to continue if we can't check org status (graceful degradation)
      }
    }
    return next();
  }
  res.status(401).json({ message: "Unauthorized" });
}

// Role-based middleware
export function requireRole(...allowedRoles: string[]) {
  return async (req: any, res: any, next: any) => {
    if (!req.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: "Forbidden: Insufficient permissions"
      });
    }

    next();
  };
}

/** Block API access when the org has disabled a company module (Settings → Internal Modules). */
export function requireCompanyModule(moduleKey: CompanyModuleKey) {
  return async (req: any, res: any, next: any) => {
    if (!req.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const organizationId = req.user.organizationId;
    if (!organizationId) {
      return res.status(403).json({ message: "No organization" });
    }

    try {
      const {
        enforceAiPlanCompanyModuleLocks,
        getCompanyModulePlanContext,
      } = await import("./billing/companyModulePlanLocks");
      await enforceAiPlanCompanyModuleLocks(organizationId);
      const plan = await getCompanyModulePlanContext(organizationId);
      const org = await storage.getOrganization(organizationId);
      if (
        !isCompanyModuleEnabled(org, moduleKey, {
          planCode: plan.planCode,
          planStatus: plan.planStatus,
        })
      ) {
        const { unpaidAccountKeepsRepairs } = await import("./billing/companyModulePlanLocks");
        if (
          moduleKey === "maintenance" &&
          unpaidAccountKeepsRepairs(plan) &&
          (req.user.role !== "tenant" || org?.tenantPortalMaintenanceEnabled !== false) &&
          isSafetyOpenPath(req.user.role, req.method, String(req.originalUrl || req.path))
        ) {
          return next();
        }
        const label = COMPANY_MODULE_META[moduleKey].label;
        return res.status(403).json({
          message: req.user.role === "tenant"
            ? TENANT_LOCK_MESSAGE
            : plan.locked
            ? PROPERTY_BUNDLE_UPGRADE_MESSAGE
            : `${label} is disabled for your organization`,
          code: plan.locked ? "PROPERTY_PLAN_REQUIRED" : "COMPANY_MODULE_DISABLED",
          module: moduleKey,
        });
      }
      return next();
    } catch (error) {
      console.error(`[requireCompanyModule:${moduleKey}]`, error);
      return res.status(500).json({ message: "Failed to verify module access" });
    }
  };
}
