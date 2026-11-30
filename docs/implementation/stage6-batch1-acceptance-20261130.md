# Stage 6 — Batch 1 QA Execution, Root-Cause Fixes & Consolidated Evidence (2026-11-30)

Scope: Development only (`project_ref=jfqmdnffqwkqevdhmtfi`, Supabase MCP read-only). Baseline: `main` (`915b86068ace8d31d0cbc617ebb6ec4a2138d045`); working branch: `qa/stage6-batch1-acceptance`. No secrets, JWTs, OTPs, emails, user IDs, signed URLs, permanent role grants, or DB schema mutations are included or applied.

---

## 1. Environment & Readiness Summary

- **OS / Runtime (non-interactive):** Linux (`v22.23.5` active via `fnm` symlink in `~/.local/bin` while preserving global Node `v26.13.1`), `pnpm 10.21.0`, Git, GitHub CLI (`gh`, `WRITE` repo access), Playwright Chromium (`1.64.1`).
- **Skipped Local Container Test:** `scripts/test-customer-discovery.cjs` Test #13 (`Live database integration` requiring local container `supabase_db_wow-platform`) is **SKIPPED** (Docker/local Supabase intentionally omitted per Phase 1 decision). Live Development PostgreSQL was inspected read-only via Supabase MCP (`current_user = supabase_read_only_user`, `transaction_read_only = on`).
- **Live Development Inventory Observed (Read-Only):**
  - `37/37` applied migrations match `supabase/migrations/` 1:1.
  - `37/37` tables across `public` (`26`) and `wow_private` (`11`) have RLS enabled; `anon` has zero `SELECT/INSERT/UPDATE/DELETE` privileges; `authenticated` has zero `INSERT/UPDATE/DELETE` privileges and zero `SELECT` on all 23 RLS-no-policy tables.
  - `docs/sql/stage6-security-catalog-gate.sql`: **7/7 checks PASS** (`failed = null`).
  - `storage.buckets`: 5 buckets, all `public = false` (`wow-business-media`, `wow-offer-media`, `wow-verification-evidence`, `wow-complaint-evidence`, `wow-payment-proofs`); `storage.objects` holds `1` retained QA verification PDF (`142` bytes).
  - Baseline data: `13` users (`9` active, `4` deleted), `3` businesses (`all draft`), `3` branches, `3` active owner memberships (`0` employees/revoked), `2` `super_admin` in `wow_private.admin_members` (`0` `reviewer`/`viewer`), `1` active category, `2` inactive null-price subscription plans, `0` offers/complaints/ratings/verifications/revisions/payments/subscriptions.

---

## 2. Batch 1 Item Status (`docs/implementation/stage6-agy-handoff.md`)

| Item | Scope | Status | Evidence / Notes |
|---|---|---|---|
| **C.1** | Storage check failure diagnosis & fix (run `46357296733`) | **FIXED_LOCAL / PENDING_PROTECTED_CI** | Live probe confirmed `/storage/v1/object/public/<bucket>/<key>` returns HTTP `400` `NoSuchBucket` for private buckets (`public=false`). Updated `scripts/lib/stage6-retained-storage.cjs` so `NoSuchBucket` passes **only** on `publicEndpoint: true` (never masks owner preflight or authenticated/sign calls). Unit regression added; protected live re-run awaits PR merge to `main`. |
| **C.2** | Auth, sessions, same-browser account switch & cache isolation | **FIXED_LOCAL / PENDING_PROTECTED_CI** | Added same-browser logout → nonowner OTP login → forged `?businessId=` / `/offers?businessId=` navigation and web storage leak assertions in `scripts/test-merchant-live-auth-playwright.cjs`. Fixed missing `businesses.accessible(userId)` (and `.mine`/`.detail`/`.branches`) query invalidations in `@wow/api` and keyed complaint response/evidence drafts by `activeBusinessId:complaintId` in `MerchantComplaintDetailsScreen`. |
| **C.3** | Full role & permission matrix (`reviewer`, `viewer`, `super_admin`, employees, suspended) | **PARTIAL / BLOCKED_PROVISIONING** | Protected workflow `wow-merchant-e2e` provides 3 non-admin/owner OTP identities; Development DB has `0` employees, `0` revoked staff, `0` reviewers/viewers. Offline/mocked RBAC checks and SQL rollback matrices exist, while live Clerk+HTTP role-matrix execution requires maintainer-approved temporary provisioning (Section 5). |
| **C.4** | Four writable buckets + reserved `wow-payment-proofs` | **PARTIAL / SQL_FIX_PROPOSED** | Live `guest` HTTP verified `25/25` denials (`public`, `authenticated`, `sign`, `list`, `upload`) across all 5 buckets. Added `verifyAllBucketsBoundary` (`37` non-mutating cross-role boundary checks across all 5 buckets). Live `pg_proc` audit uncovered broken `public.offer_version_evidence` reference (`42P01`) + unscoped reviewer clause in `wow_private.can_read_wow_object`; proposed unapplied SQL fix + rollback + regression in `docs/sql/`. Positive physical upload/read/sign tests for `wow-business-media`, `wow-offer-media`, `wow-complaint-evidence` require maintainer-approved retained fixtures (no `DELETE` policy). |
| **C.5** | End-to-end journeys `W00–W09` | **PARTIAL (`W00` PASS / `W01–W09` BLOCKED_FIXTURE_AND_CI)** | `W00` live anon HTTP + Customer dev/prod Playwright (`8/8`) + Merchant/Admin guest prod Playwright verified. `W01–W09` unit/contract/preview UI suites pass locally; live authenticated end-to-end transitions cannot pass against Development DB yet due to draft-only businesses, `0` offers/complaints/plans-with-price, and `main`-restricted protected CI. |
| **C.6–C.8** | Root-cause bundling, fixes & final local regression | **DONE (for fixed code paths)** | All unit, query, repository integrity, design foundation, `verify-ui-v08.sh`, and `verify-local-quality.sh web` checks re-run clean after final edits. |

---

## 3. Root Causes Found & Fixes Implemented

1. **Supabase Private Bucket Public-URL Envelope Mismatch (`C.1`):**
   - **Root cause:** `GET /storage/v1/object/public/<private-bucket>/<key>` returns HTTP `400` with `{"statusCode":"404","error":"Bucket not found","code":"NoSuchBucket"}`. `storageError()` in `scripts/lib/stage6-retained-storage.cjs` previously matched only object-not-found (`NoSuchKey`, etc.), causing `guest public read denied` to fail in run `46357296733`.
   - **Fix:** Classified `bucketNotPublic` separately from `missing` in `scripts/lib/stage6-retained-storage.cjs` and accepted `400 + bucketNotPublic` strictly when `publicEndpoint: true`. Added `verifyAllBucketsBoundary()` covering all 5 buckets non-mutatingly and added negative/positive unit regressions in `scripts/test-stage6-live-harness.cjs` (ensuring `NoSuchBucket` on `owner` preflight or `/object/authenticated/` still fails loudly).

2. **Latent SQL Bug in `wow_private.can_read_wow_object(text, text)` for `offer-verifications/` (`C.4`, Unapplied Proposal):**
   - **Root cause:** Live function audit via `pg_get_functiondef` showed migration `20261113192750` (carried into `20261114223935` and current Development) replaced `wow_private.offer_evidence_drafts` with non-existent `public.offer_version_evidence` and detached `EXISTS (...)` from the `v_is_reviewer` clause. Non-uploaders/revoked staff evaluated against an existing `offer-verifications/` key would trigger `42P01: relation "public.offer_version_evidence" does not exist`.
   - **Fix Proposed (Not Applied Without Approval):** Authored `docs/sql/stage6-offer-evidence-storage-rls-proposed.sql`, `docs/sql/stage6-offer-evidence-storage-rls-rollback.sql`, and `docs/sql/stage6-offer-evidence-storage-rls-regression.sql` restoring `wow_private.offer_evidence_drafts`, scoped active owner read access (`is_business_owner` + `EXISTS`), and reviewer `EXISTS` validation.

3. **Missing `businesses.accessible` Cache Invalidation on Business/Verification Mutations (`C.2`):**
   - **Root cause:** `ActiveBusinessContext` derives active business state from `useAccessibleMerchantBusinesses()` (`wowQueryKeys.businesses.accessible(userId)`), whereas `useCreateBusiness`, `useCreateBusinessWithCategory`, `useUpdateBusinessDraft`, `useSetBusinessPause`, `useUpdateMerchantDraft`, `useSubmitBusinessVerification`, and `useResubmitBusinessVerification` invalidated `businesses.mine` / `businesses.detail` / `verifications.business` without invalidating `businesses.accessible(userId)` (and `useResubmitBusinessVerification` did not refresh business/branch queries).
   - **Fix:** Added targeted invalidations in `packages/api/src/query/hooks/use-businesses.ts`, `use-merchant-operations.ts`, and `use-verifications.ts`, plus live mutation-invalidation regressions in `scripts/test-query.cjs`.

4. **Unkeyed Draft State Across Business/Complaint Switching (`C.2`):**
   - **Root cause:** `apps/merchant/src/features/complaints/components/MerchantComplaintDetailsScreen.tsx` kept local `responseMessage`, `evidenceFiles`, and modal/error state mounted when `activeBusinessId` or `complaintId` changed.
   - **Fix:** Moved screen state into `MerchantComplaintDetailsContent` keyed by `${activeBusinessId ?? 'no-business'}:${params.complaintId ?? 'none'}` and added static enforcement in `scripts/test-merchant-final-8.cjs`.

5. **Missing Live Same-Browser Account Switch Verification (`C.2`):**
   - **Fix:** Extended `scripts/test-merchant-live-auth-playwright.cjs` post-logout phase to sign in as `NONOWNER` inside the same browser context, test `/`, `/?businessId=<ownerBusiness>`, and `/offers?businessId=<ownerBusiness>`, verify zero leaked owner UI text and zero leaked owner business/app storage entries in `localStorage`/`sessionStorage`, and enforce the contract in `scripts/test-stage6-live-harness.cjs`.

---

## 4. Direct Live HTTP Probes Observed (Development, Anon/Guest Only)

- **Storage Guest Probes (25/25 verified denials, 5 buckets):** `wow-business-media`, `wow-offer-media`, `wow-verification-evidence`, `wow-complaint-evidence`, `wow-payment-proofs` each returned:
  - `GET /object/public/...` → `400 NoSuchBucket` (`Bucket not found`)
  - `GET /object/authenticated/...` → `400 NoSuchKey` (`Object not found`)
  - `POST /object/sign/...` → `400 NoSuchKey` (`Object not found`)
  - `POST /object/list/...` → `200 []` (`array(0)`)
  - `POST /object/...` → `400 AccessDenied` (`new row violates row-level security policy`)
- **RPC Anon Probes:**
  - `wow_public_list_categories`: `200 array(1)`
  - `wow_public_search_businesses` (`p_sort: 'recent'`): `200 items(0)/total(0)` (draft businesses stay hidden)
  - `wow_public_get_business` (`6b092933-1b0e-4db8-91ec-e14733353736` draft): `200 null`
  - `wow_public_get_offer` / `wow_public_get_offer_media` (absent UUID): `200 null` / `200 array(0)`
  - Authenticated-only / Admin RPCs (`wow_merchant_list_accessible_businesses`, `wow_create_business`, `wow_submit_business_verification`, `wow_create_offer`, `wow_submit_complaint`, `wow_admin_list_categories`, `wow_admin_list_business_verifications`, `wow_admin_list_pending_offers`): all denied `401` (`42501`).

---

## 5. Maintainer Approval & Scoped Provisioning Requests (Before Re-Run / Batch 2)

1. **Merge & Protected CI Re-Run:** Approve/merge `qa/stage6-batch1-acceptance` into `main`, then dispatch `.github/workflows/ci.yml` (`run_live_auth=true`) on `wow-merchant-e2e` to capture protected live OTP runs of `verifyRetainedStorage`, `verifyAllBucketsBoundary`, and `same-browser-account-switch`.
2. **Database Migration Approval (`docs/sql/stage6-offer-evidence-storage-rls-proposed.sql`):** Confirm Development DB snapshot/backup evidence per `docs/database-test-runbook.md`, apply the proposed `can_read_wow_object` fix, execute rollback-only `docs/sql/stage6-offer-evidence-storage-rls-regression.sql` + `docs/sql/stage6-security-catalog-gate.sql`, and verify `passed = checks`.
3. **Scoped QA Provisioning Plan (Temporary & Reversible):**
   - Provision isolated test identities / temporary DB records strictly in Development (`wow-merchant-e2e` secret store / test window only): `reviewer` (independent + affiliated conflict pair), `viewer`, `employee` (assigned-branch `can_draft`, unassigned-branch, zero-permission, and revoked), `suspended` user, `approved`/`published` business & offer fixtures, `open` complaint, and an active sample subscription plan with numeric price (`SAR`/`YER`), plus one retained disposable fixture per remaining writable bucket (`wow-business-media`, `wow-offer-media`, `wow-complaint-evidence`) with explicit Stage 7 cleanup tracking.
   - Maintain a written grant/revocation log so every temporary elevated `wow_private.admin_members` / `business_members` permission is revoked immediately at Batch closeout.
