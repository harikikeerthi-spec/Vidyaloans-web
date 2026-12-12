-- Dynamic user/student registration & OTP verification tracking columns
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "emailVerified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "phoneVerified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "phoneVerifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "isRegistered" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "registrationSource" TEXT DEFAULT 'otp_registration',
  ADD COLUMN IF NOT EXISTS "last_login_at" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "User_isRegistered_idx" ON "User"("isRegistered");
CREATE INDEX IF NOT EXISTS "User_emailVerified_idx" ON "User"("emailVerified");

-- Backfill existing users who already authenticated via OTP login
UPDATE "User"
SET
  "emailVerified" = true,
  "emailVerifiedAt" = COALESCE("emailVerifiedAt", "last_login_at", "createdAt"),
  "isRegistered" = true,
  "registrationSource" = COALESCE("registrationSource", 'otp_registration')
WHERE ("last_login_at" IS NOT NULL OR ("refreshToken" IS NOT NULL AND "refreshToken" <> ''))
  AND COALESCE("registrationSource", '') NOT IN (
    'bulk_import', 'marketing_upload', 'marketing_lead',
    'inquiry', 'callback', 'fasttrack', 'manual_entry', 'caller_lead'
  );

-- Refresh PostgREST schema cache so Supabase API sees the new columns immediately
NOTIFY pgrst, 'reload schema';
