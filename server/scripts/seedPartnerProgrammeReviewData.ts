/**
 * Seed Partner Programme review data for washi51214 (partner portal + admin).
 * Run: npx tsx server/scripts/seedPartnerProgrammeReviewData.ts
 *
 * Temporary review seed — safe to re-run (idempotent on known seed keys).
 */
import "dotenv/config";
import { randomBytes, scrypt } from "crypto";
import { promisify } from "util";
import { pool } from "../db";

const scryptAsync = promisify(scrypt);
const STAFF_EMAIL = "washi51214@gmail.com";
const PUBLIC_CODE = "WASHIREV01";
const SEED_TAG = "partner_review_seed_v1";

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const buf = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${buf.toString("hex")}.${salt}`;
}

async function ensureUser(input: {
  email: string;
  firstName: string;
  lastName: string;
  organizationId: string;
  role?: string;
}) {
  const existing = await pool.query(
    `SELECT id FROM users WHERE lower(email) = lower($1) LIMIT 1`,
    [input.email],
  );
  if (existing.rows[0]) {
    await pool.query(
      `UPDATE users
       SET organization_id = $2, first_name = $3, last_name = $4, role = $5::user_role, is_active = true
       WHERE id = $1`,
      [
        existing.rows[0].id,
        input.organizationId,
        input.firstName,
        input.lastName,
        input.role || "owner",
      ],
    );
    return existing.rows[0].id as string;
  }
  const password = await hashPassword("ReviewSeed123!");
  const inserted = await pool.query(
    `INSERT INTO users (
       username, password, email, first_name, last_name, role, organization_id, is_active, onboarding_completed
     ) VALUES ($1, $2, $3, $4, $5, $6::user_role, $7, true, true)
     RETURNING id`,
    [
      input.email.split("@")[0],
      password,
      input.email,
      input.firstName,
      input.lastName,
      input.role || "owner",
      input.organizationId,
    ],
  );
  return inserted.rows[0].id as string;
}

async function ensureOrg(input: {
  name: string;
  temporaryOwnerId: string;
  brandingName?: string;
}) {
  const existing = await pool.query(
    `SELECT id, owner_id FROM organizations WHERE name = $1 LIMIT 1`,
    [input.name],
  );
  if (existing.rows[0]) return existing.rows[0] as { id: string; owner_id: string };

  const inserted = await pool.query(
    `INSERT INTO organizations (name, owner_id, branding_name, country_code, preferred_currency, trial_enforced, is_active)
     VALUES ($1, $2, $3, 'GB', 'GBP', false, true)
     RETURNING id, owner_id`,
    [input.name, input.temporaryOwnerId, input.brandingName || input.name],
  );
  return inserted.rows[0] as { id: string; owner_id: string };
}

async function ensureBillingSub(input: {
  organizationId: string;
  planCode: string;
  status: string;
}) {
  const existing = await pool.query(
    `SELECT id FROM billing_subscriptions WHERE organization_id = $1 LIMIT 1`,
    [input.organizationId],
  );
  if (existing.rows[0]) {
    await pool.query(
      `UPDATE billing_subscriptions
       SET plan_code = $2, status = $3, updated_at = NOW()
       WHERE organization_id = $1`,
      [input.organizationId, input.planCode, input.status],
    );
    return;
  }
  await pool.query(
    `INSERT INTO billing_subscriptions (organization_id, plan_code, cycle, status, currency)
     VALUES ($1, $2, 'yearly', $3, 'GBP')`,
    [input.organizationId, input.planCode, input.status],
  );
}

async function main() {
  const staffRes = await pool.query(
    `SELECT id, email, role, organization_id, first_name, last_name
     FROM users WHERE lower(email) = lower($1)`,
    [STAFF_EMAIL],
  );
  const staff = staffRes.rows[0];
  if (!staff) throw new Error(`User not found: ${STAFF_EMAIL}`);
  const orgId = staff.organization_id as string;
  const orgRes = await pool.query(`SELECT id, name FROM organizations WHERE id = $1`, [orgId]);
  const org = orgRes.rows[0];
  if (!org) throw new Error(`Organisation not found for ${STAFF_EMAIL}`);

  console.log("Staff:", staff.email, "org:", org.name, orgId);

  await pool.query(
    `INSERT INTO partner_programme_config (key, value, updated_at)
     VALUES ('partner_programme_enabled', 'true', NOW())
     ON CONFLICT (key) DO UPDATE SET value = 'true', updated_at = NOW()`,
  );

  let policyId: string | null = null;
  const policyExisting = await pool.query(
    `SELECT id FROM partner_policy_versions ORDER BY created_at DESC LIMIT 1`,
  );
  if (policyExisting.rows[0]) {
    policyId = policyExisting.rows[0].id;
  } else {
    const policyIns = await pool.query(
      `INSERT INTO partner_policy_versions (
         version_label, own_discount_bps, influencer_commission_bps, min_payout_minor,
         attribution_days, payout_currency, eligible_plan_codes_json
       ) VALUES (
         'review-v1', 2000, 2000, 2500, 90, 'GBP', '["starter","pro","business"]'::jsonb
       ) RETURNING id`,
    );
    policyId = policyIns.rows[0].id;
  }

  let partnerId: string;
  const partnerExisting = await pool.query(
    `SELECT id FROM partners WHERE organization_id = $1 LIMIT 1`,
    [orgId],
  );
  if (partnerExisting.rows[0]) {
    partnerId = partnerExisting.rows[0].id;
    await pool.query(
      `UPDATE partners SET
         status = 'active',
         public_code = $2,
         legal_name = $3,
         display_name = $4,
         email = $5,
         partner_type = 'influencer',
         policy_version_id = $6,
         payout_verified = true,
         payout_hold = false,
         bank_details_json = $7::jsonb,
         approved_at = COALESCE(approved_at, NOW()),
         updated_at = NOW()
       WHERE id = $1`,
      [
        partnerId,
        PUBLIC_CODE,
        org.name || "Washi Review Partner",
        "Washi Partner",
        STAFF_EMAIL,
        policyId,
        JSON.stringify({
          accountName: "Washi Review Partner",
          sortCodeLast4: "1234",
          accountLast4: "5678",
          verifiedAt: new Date().toISOString(),
        }),
      ],
    );
  } else {
    const partnerIns = await pool.query(
      `INSERT INTO partners (
         organization_id, public_code, legal_name, display_name, email, partner_type,
         status, policy_version_id, payout_verified, payout_hold, bank_details_json, approved_at
       ) VALUES (
         $1, $2, $3, $4, $5, 'influencer', 'active', $6, true, false, $7::jsonb, NOW()
       ) RETURNING id`,
      [
        orgId,
        PUBLIC_CODE,
        org.name || "Washi Review Partner",
        "Washi Partner",
        STAFF_EMAIL,
        policyId,
        JSON.stringify({
          accountName: "Washi Review Partner",
          sortCodeLast4: "1234",
          accountLast4: "5678",
          verifiedAt: new Date().toISOString(),
        }),
      ],
    );
    partnerId = partnerIns.rows[0].id;
  }

  await pool.query(
    `INSERT INTO partner_users (partner_id, user_id, role)
     VALUES ($1, $2, 'owner')
     ON CONFLICT (partner_id, user_id) DO NOTHING`,
    [partnerId, staff.id],
  );

  // Accepted application for washi (historical)
  const appExisting = await pool.query(
    `SELECT id FROM partner_applications WHERE organization_id = $1 LIMIT 1`,
    [orgId],
  );
  if (!appExisting.rows[0]) {
    await pool.query(
      `INSERT INTO partner_applications (
         organization_id, applicant_user_id, legal_name, contact_email, message, status, partner_id, reviewed_at
       ) VALUES ($1, $2, $3, $4, $5, 'accepted', $6, NOW())`,
      [
        orgId,
        staff.id,
        org.name || "Washi Review Partner",
        STAFF_EMAIL,
        "Seed accepted application for review UI.",
        partnerId,
      ],
    );
  } else {
    await pool.query(
      `UPDATE partner_applications
       SET status = 'accepted', partner_id = $2, reviewed_at = COALESCE(reviewed_at, NOW()), updated_at = NOW()
       WHERE id = $1`,
      [appExisting.rows[0].id, partnerId],
    );
  }

  // Pending application from another org for admin Requests tab
  const pendingOrg = await ensureOrg({
    name: "Seed Pending Partner Co",
    brandingName: "Pending Partner Co",
    temporaryOwnerId: staff.id,
  });
  const pendingUserId = await ensureUser({
    email: "pending.partner.seed@inspect360.test",
    firstName: "Priya",
    lastName: "Shah",
    organizationId: pendingOrg.id,
  });
  await pool.query(`UPDATE organizations SET owner_id = $2 WHERE id = $1`, [
    pendingOrg.id,
    pendingUserId,
  ]);
  const pendingApp = await pool.query(
    `SELECT id FROM partner_applications
     WHERE organization_id = $1 AND status = 'pending' LIMIT 1`,
    [pendingOrg.id],
  );
  if (!pendingApp.rows[0]) {
    await pool.query(
      `INSERT INTO partner_applications (
         organization_id, applicant_user_id, legal_name, contact_email, message, status
       ) VALUES ($1, $2, $3, $4, $5, 'pending')`,
      [
        pendingOrg.id,
        pendingUserId,
        "Seed Pending Partner Co",
        "pending.partner.seed@inspect360.test",
        "Please review — seeded pending Partner Programme application.",
      ],
    );
  }

  const referrals = [
    {
      orgName: "Acme Seed Referrals Ltd",
      brandingName: "Acme Seed",
      email: "alex.rivera.seed@inspect360.test",
      firstName: "Alex",
      lastName: "Rivera",
      planCode: "pro",
      status: "active",
      registeredAt: "2026-12-07T10:00:00.000Z",
      commissions: [
        {
          key: `${SEED_TAG}:acme:open`,
          minor: 4200,
          status: "open",
          earning: "2026-12",
          due: "2027-01",
        },
        {
          key: `${SEED_TAG}:acme:paid`,
          minor: 2800,
          status: "paid",
          earning: "2026-11",
          due: "2026-12",
        },
      ],
    },
    {
      orgName: "Checkout Started Seed Org",
      brandingName: "Checkout Seed",
      email: "jamie.lee.seed@inspect360.test",
      firstName: "Jamie",
      lastName: "Lee",
      planCode: "pending",
      status: "incomplete",
      registeredAt: "2026-12-05T09:00:00.000Z",
      commissions: [] as Array<{
        key: string;
        minor: number;
        status: string;
        earning: string;
        due: string;
      }>,
    },
    {
      orgName: "Signup Only Seed Org",
      brandingName: "Signup Only",
      email: "sam.patel.seed@inspect360.test",
      firstName: "Sam",
      lastName: "Patel",
      planCode: null as string | null,
      status: null as string | null,
      registeredAt: "2026-12-01T08:00:00.000Z",
      commissions: [] as Array<{
        key: string;
        minor: number;
        status: string;
        earning: string;
        due: string;
      }>,
    },
    {
      orgName: "Churned Seed Referrals Ltd",
      brandingName: "Churned Seed",
      email: "morgan.blake.seed@inspect360.test",
      firstName: "Morgan",
      lastName: "Blake",
      planCode: "starter",
      status: "canceled",
      registeredAt: "2026-11-15T12:00:00.000Z",
      commissions: [
        {
          key: `${SEED_TAG}:churned:held`,
          minor: 1500,
          status: "held",
          earning: "2026-11",
          due: "2026-12",
        },
      ],
    },
  ];

  for (const ref of referrals) {
    const refOrg = await ensureOrg({
      name: ref.orgName,
      brandingName: ref.brandingName,
      temporaryOwnerId: staff.id,
    });
    const ownerId = await ensureUser({
      email: ref.email,
      firstName: ref.firstName,
      lastName: ref.lastName,
      organizationId: refOrg.id,
    });
    await pool.query(`UPDATE organizations SET owner_id = $2, branding_name = $3 WHERE id = $1`, [
      refOrg.id,
      ownerId,
      ref.brandingName,
    ]);

    if (ref.planCode) {
      await ensureBillingSub({
        organizationId: refOrg.id,
        planCode: ref.planCode,
        status: ref.status || "incomplete",
      });
    }

    const attr = await pool.query(
      `SELECT id FROM referral_attributions WHERE customer_organization_id = $1 LIMIT 1`,
      [refOrg.id],
    );
    if (!attr.rows[0]) {
      await pool.query(
        `INSERT INTO referral_attributions (
           customer_organization_id, partner_id, source_code, eligibility_status, registered_at, locked_at
         ) VALUES ($1, $2, $3, 'eligible', $4::timestamptz, NOW())`,
        [refOrg.id, partnerId, PUBLIC_CODE, ref.registeredAt],
      );
    } else {
      await pool.query(
        `UPDATE referral_attributions
         SET partner_id = $2, source_code = $3, eligibility_status = 'eligible', registered_at = $4::timestamptz
         WHERE id = $1`,
        [attr.rows[0].id, partnerId, PUBLIC_CODE, ref.registeredAt],
      );
    }

    for (const c of ref.commissions) {
      const existingLed = await pool.query(
        `SELECT id FROM commission_ledger WHERE source_economic_event_key = $1 LIMIT 1`,
        [c.key],
      );
      if (existingLed.rows[0]) {
        await pool.query(
          `UPDATE commission_ledger SET
             partner_id = $2,
             customer_organization_id = $3,
             commission_minor = $4,
             allocation_status = $5,
             earning_period_ym = $6,
             payout_due_ym = $7,
             paid_at = CASE WHEN $5 = 'paid' THEN COALESCE(paid_at, NOW()) ELSE NULL END,
             payout_comment = CASE WHEN $5 = 'paid' THEN COALESCE(payout_comment, 'Seed paid commission') ELSE payout_comment END
           WHERE id = $1`,
          [
            existingLed.rows[0].id,
            partnerId,
            refOrg.id,
            c.minor,
            c.status,
            c.earning,
            c.due,
          ],
        );
        continue;
      }
      await pool.query(
        `INSERT INTO commission_ledger (
           partner_id, customer_organization_id, source_type, policy_version_id,
           earning_period_ym, currency, eligible_amount_minor, rate_bps, commission_minor,
           entry_type, source_economic_event_key, allocation_status, payout_due_ym,
           paid_at, payout_comment, metadata_json
         ) VALUES (
           $1, $2, 'influencer', $3, $4, 'GBP', $5, 2000, $6, 'accrual', $7, $8, $9,
           $10::timestamptz, $11, $12::jsonb
         )`,
        [
          partnerId,
          refOrg.id,
          policyId,
          c.earning,
          Math.round(c.minor / 0.2),
          c.minor,
          c.key,
          c.status,
          c.due,
          c.status === "paid" ? new Date().toISOString() : null,
          c.status === "paid" ? "Seed paid commission" : null,
          JSON.stringify({ seed: SEED_TAG }),
        ],
      );
    }
  }

  const summary = await pool.query(
    `SELECT
       (SELECT count(*)::int FROM referral_attributions WHERE partner_id = $1) AS referrals,
       (SELECT count(*)::int FROM commission_ledger WHERE partner_id = $1 AND allocation_status IN ('open','held','allocated')) AS upcoming,
       (SELECT coalesce(sum(commission_minor),0)::int FROM commission_ledger WHERE partner_id = $1) AS lifetime_minor,
       (SELECT count(*)::int FROM partner_applications WHERE status = 'pending') AS pending_apps`,
    [partnerId],
  );

  console.log(
    JSON.stringify(
      {
        partnerId,
        publicCode: PUBLIC_CODE,
        orgId,
        review: summary.rows[0],
        portal: "Settings → Partner Programme (Overview + Payments)",
        admin: "Admin → Partner Programme (Requests + Partners + pending payouts)",
      },
      null,
      2,
    ),
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
