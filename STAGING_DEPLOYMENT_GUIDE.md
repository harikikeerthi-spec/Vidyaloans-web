# VidyaLoans Isolated Staging & Load-Test Setup Guide

## 1. Security Fix Completed (IT User Passwords)
- Removed `GET /users/admin/it-users/:id/password` from `server/src/users/users.controller.ts`.
- Removed `plainPassword` storage and selection from `server/src/users/users.service.ts` (`create`, `createItUser`, `findItUsers`, `updateItPassword`).
- Removed `itApi.getPassword` from `frontend/lib/api.ts` and removed plaintext password viewing from `frontend/components/Admin/AdminITManagement.tsx` (keeping only hashed password reset).

## 2. Database & File Storage Isolation Requirements
- **PostgreSQL:** Provision a brand-new staging PostgreSQL database (AWS RDS or a separate Supabase staging project). **Do NOT copy or restore production student data.**
- **Schema Sync:** Run `cd server && npx prisma generate && npx prisma db push` against the empty staging database (or apply SQL migrations).
- **File Storage (S3):** Provision a dedicated staging S3 bucket (e.g. `vidyaloans-staging-uploads`) with an IAM policy scoped exclusively to that bucket.

## 3. Staging Branch & Environment Setup
1. Create a `staging` branch from `main` (for both backend and frontend deployments).
2. Configure backend environment variables from `server/.env.staging.example`.
3. Configure frontend environment variables from `frontend/.env.staging.example`.

## 4. Staging-Only Fixed OTP & Sandboxed Integrations
- Fixed OTP only activates when **both** `APP_ENV=staging` and `ENABLE_STAGING_FIXED_OTP=true` are set with a 6-digit `STAGING_FIXED_OTP`.
- Set `STAGING_RELAX_RATE_LIMITS=true` during load testing to avoid per-email cooldown blocks.
- External integrations are sandboxed when `STAGING_SANDBOX_INTEGRATIONS=true` alongside:
  - `SKIP_EMAIL_SENDING=true` (suppresses all SMTP dispatches in `EmailService`)
  - `AWS_SNS_MOCK_MODE=true` (disables live AWS SNS SMS in `AwsSnsService`)
  - `DIGILOCKER_MOCK_MODE=true` (returns deterministic mock DigiLocker tokens)
  - `OCR_MOCK_MODE=true`, `WHATSAPP_MOCK_MODE=true`, `INTEGRATIONS_SANDBOX_MODE=true`

## 5. Seed 100 Synthetic Student Accounts
Run on the staging server (with staging `.env` loaded):
```bash
cd server
APP_ENV=staging node scripts/seed-staging-students.js
```
This creates `student-load-001@staging.vidyaloans.in` through `student-load-100@staging.vidyaloans.in` (each with no active loan application) and writes `server/scratch/staging-students-manifest.json`.
To reset synthetic accounts between load tests:
```bash
APP_ENV=staging node scripts/seed-staging-students.js --reset
```
