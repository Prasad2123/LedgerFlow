-- Migration 0006: Removable Demo Flag & Public Partner Inquiries

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_organizations_is_demo
  ON organizations (is_demo)
  WHERE is_demo = TRUE;

CREATE TABLE IF NOT EXISTS partner_inquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(200) NOT NULL,
  company_name VARCHAR(200) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(30),
  city VARCHAR(120),
  partner_type VARCHAR(80) NOT NULL DEFAULT 'reseller',
  message TEXT NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'new',
  ip_hash VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_inquiries_email_created
  ON partner_inquiries (lower(email), created_at DESC);
