-- Preparation only. Do not execute against production without approval.
ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS password_salt TEXT,
    ADD COLUMN IF NOT EXISTS salt_password_hash TEXT,
    ADD COLUMN IF NOT EXISTS pepper_password_hash TEXT;
