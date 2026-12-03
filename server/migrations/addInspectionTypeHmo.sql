-- Add HMO as an inspection type (third after check_out in app UI order).
-- Run as creativecloud on Contabo (inspect360_dev / inspect360).
-- Tip: ALTER TYPE ... ADD VALUE often must run outside a transaction.

ALTER TYPE inspection_type ADD VALUE IF NOT EXISTS 'hmo';
