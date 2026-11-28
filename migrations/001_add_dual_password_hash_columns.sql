-- Required before deploying code that reads or writes these password columns.
-- Production execution requires explicit approval.
-- Confirm a backup and recovery plan before running this in production.
-- Do not execute automatically without authorization.
ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS password_salt TEXT,
    ADD COLUMN IF NOT EXISTS salt_password_hash TEXT,
    ADD COLUMN IF NOT EXISTS pepper_password_hash TEXT;
