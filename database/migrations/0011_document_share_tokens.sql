-- 0011_document_share_tokens.sql
-- Secure tokenized read-only public links for customer document & PDF sharing.

CREATE TABLE IF NOT EXISTS document_share_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token VARCHAR(128) NOT NULL UNIQUE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  document_type VARCHAR(30) NOT NULL
    CHECK (document_type IN ('INVOICE', 'QUOTATION', 'SALES_ORDER', 'CREDIT_NOTE', 'SALES_RETURN', 'PAYMENT_RECEIPT')),
  document_id UUID NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_share_tokens_lookup
  ON document_share_tokens (organization_id, document_type, document_id, expires_at DESC);

ALTER TABLE document_share_tokens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON document_share_tokens;
CREATE POLICY tenant_isolation_policy ON document_share_tokens
  USING (
    NULLIF(current_setting('app.current_organization_id', true), '') IS NULL
    OR organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_organization_id', true), '') IS NULL
    OR organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  );
