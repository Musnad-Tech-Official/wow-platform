# Stage 6 — Batch 1 Coordinator & ChatGPT Action Checklist (Development Only)

**Verified Clean Baseline (`main` `e4cdc081766a19773418e72e4133b7761888ad6c`):**
- Migrations: **39/39 synced** (`supabase/migrations/` == live `supabase_migrations.schema_migrations`), including `20261130081848_stage6_offer_evidence_storage_rls_guard` and `20261130081903_stage6_representative_draft_conflict_guard`. **Do not re-apply existing migrations.**
- Security catalog gate (`stage6-security-catalog-gate.sql`): **7/7 PASS** (`failed=null`).
- Live protected run [`46371947470`](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/46371947470): **8/8 PASS** (3 existing OTP accounts, same-browser account switch, 37 Storage boundary denials, `NoSuchBucket` public endpoint fix).
- Local automation added on branch: `scripts/lib/stage6-batch1-extended.cjs`, `scripts/test-stage6-batch1-matrix-playwright.cjs`, `scripts/test-stage6-batch1-harness.cjs`.

---

## Single Consolidated Action List Required Before Final Extended Batch 1 Run

### 1. Project Coordinator — Clerk Development Isolated Identities & Protected Environment
Create isolated synthetic QA identities in **Clerk Development** (distinct test emails + `user_*` subjects, distinct from real accounts and never reusing historical compromised users) and supply/wire their runtime config for protected execution:
- Existing (`wow-merchant-e2e` already holds): `owner`, `nonowner` (`ownerB`), `candidate`
- Additional isolated QA accounts required:
  1. `empAssigned` (will receive branch `BR-A1` with `can_draft=true, can_submit=true, can_monitor=true`)
  2. `empUnassigned` (will receive `BR-A2` only, `can_draft=true`)
  3. `empZero` (all 4 employee capability booleans `false`)
  4. `empRevoked` (granted then revoked via `wow_set_employee_access(..., 'revoke')`)
  5. `custA`, `custB` (registered customers for cross-customer favorites, rating & complaint isolation)
  6. `admViewer` (temporary `admin_members` `role='viewer'`)
  7. `admReviewer` (temporary independent `admin_members` `role='reviewer'`, zero business affiliation)
  8. `admConflict` (temporary `admin_members` `role='reviewer'` AND active employee of `BIZ-A`)
  9. `userSuspended` (`public.users.account_status='suspended'`)

*(Note: Once created in Clerk Development, ensure Clerk webhook or `public.sync_clerk_user` creates their `public.users` rows in Development.)*

### 2. ChatGPT (Authorized Development SQL Channel) — Scoped Temporary Setup & Mandatory Revocation
After verifying the new QA `user_*` subjects exist in `public.users` (and keeping AGY Supabase MCP strictly `read_only=true`):
1. Grant temporary admin memberships ONLY in Development (logged with operator/timestamp):
   - `admViewer` -> `wow_private.admin_members(role='viewer', is_active=true)`
   - `admReviewer` -> `wow_private.admin_members(role='reviewer', is_active=true)` (strictly unaffiliated with `BIZ-A`/`BIZ-B`)
   - `admConflict` -> `wow_private.admin_members(role='reviewer', is_active=true)` (plus active member on `BIZ-A`)
   - Set `userSuspended` -> `UPDATE public.users SET account_status='suspended' WHERE id='<userSuspended>';`
   - Temporarily set one isolated `super_admin` QA operator (or run via existing authorized Development operator) to execute `wow_admin_configure_subscription_plan('BASIC', 5000.00, 'YER', 30, '{"max_offers":10}'::jsonb, true)`.
2. Ensure approved `BIZ-A` (`6b092933-1b0e-4db8-91ec-e14733353736`), secondary branch `BR-A2`, second business `BIZ-B` + `BR-B1`, employee grants/revocation (`wow_set_employee_access`), draft/published offers (`wow_create_offer`, `wow_save_offer_draft`, `wow_submit_offer`, `wow_admin_decide_offer`), trial (`wow_activate_business_trial`), non-financial payment (`wow_request_paid_subscription`, `wow_submit_subscription_payment`), and open complaint (`wow_submit_complaint`) are seeded using official app RPCs.
3. **Run automated E2E verification (`scripts/test-stage6-batch1-matrix-playwright.cjs`)** with exported Customer/Merchant/Admin web builds and `WOW_EXTENDED_ROLES_JSON` / `WOW_EXTENDED_FIXTURES_JSON`.
4. **Immediate Post-Run Deprovisioning (Mandatory Before Closing Batch 1):**
   - Set `is_active = false` on ALL temporary `admViewer`, `admReviewer`, `admConflict`, and any temporary QA `super_admin` rows in `wow_private.admin_members` (`0` permanent elevated grants).
   - Revoke temporary employee memberships or record active synthetic business IDs + exact 4-bucket Storage keys for Stage 7 cleanup (do NOT delete synthetic business/offer/complaint/Storage fixtures until Stage 7).
