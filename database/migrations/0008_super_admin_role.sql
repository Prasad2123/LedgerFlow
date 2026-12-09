-- Migration: 0008_super_admin_role.sql
-- Description: Platform Super Admin role, password hash storage, and login tracking on users

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS platform_role VARCHAR(30) NOT NULL DEFAULT 'USER',
  ADD COLUMN IF NOT EXISTS password_hash TEXT,
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_users_platform_role;
ALTER TABLE users
  ADD CONSTRAINT chk_users_platform_role CHECK (platform_role IN ('USER', 'SUPER_ADMIN'));

CREATE INDEX IF NOT EXISTS idx_users_platform_role ON users (platform_role);
