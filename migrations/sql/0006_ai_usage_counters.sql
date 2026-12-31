-- Counts AI requests per company and overall for each day, and analyses per inspection.
-- Additive only. Applied automatically by scripts/migrate.mjs on deploy.

CREATE TABLE IF NOT EXISTS "ai_usage_counters" (
	"scope" varchar(160) NOT NULL,
	"period" varchar(16) NOT NULL,
	"used" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_counters_scope_period_pk" PRIMARY KEY("scope","period")
);
