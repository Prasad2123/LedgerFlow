-- Migration: 0004_suppliers_terms.sql
-- Description: Add credit_limit and payment_terms columns to suppliers table (matching schema.ts)

ALTER TABLE suppliers
  ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_terms VARCHAR(100) DEFAULT 'Due on Receipt';
