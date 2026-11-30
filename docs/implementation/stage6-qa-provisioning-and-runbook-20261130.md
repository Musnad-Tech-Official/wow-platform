# Stage 6 — Batch 1 Execution Evidence & Scoped Provisioning Runbook (2026-11-30)

Scope: Development only (`project_ref=jfqmdnffqwkqevdhmtfi`). Preserves approved product contracts, frozen Stage 4 register, and non-production/non-deployment constraints. No secrets, JWTs, OTPs, emails, user IDs, signed URLs, or permanent elevated grants are committed.

---

## 1. Completed Live Protected Verification (`Run 46371947470`)

After merging PR [#117](https://github.com/Musnad-Tech-Official/wow-platform/pull/117) into `main` at commit `b2f797535cafb2d185b4510545243aa2185af9e9`, protected `workflow_dispatch` (`run_live_auth=true`) completed in GitHub Actions Run [`46371947470`](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/46371947470) with **8/8 applicable jobs SUCCEEDED** (`Frozen lockfile install with pnpm 12` skipped as PR-only):

- `Integrity, assets, types, lint and API tests` (`141690602929`): **SUCCESS**
- `Customer Expo web deep links and onboarding guest safety` (`141691223185`): **SUCCESS**
- `Merchant Expo dev-server browser guest smoke` (`141691223141`): **SUCCESS**
- `Production Expo web rejects crafted preview guest links` (`141691223181`): **SUCCESS**
- `Admin Expo Web hydration and production guest access gate` (`141691223316`): **SUCCESS**
- `Merchant iOS and Android production JS export` (`141691223278`): **SUCCESS**
- `Customer and Admin Android/iOS production JS exports` (`141691223217`): **SUCCESS**
- `Real Clerk OTP and Supabase profile RLS (development only)` (`141691223088`): **SUCCESS** (`144.3s`)
  - Signed real Clerk OTP sessions (`OWNER`, `NONOWNER`, non-admin `CANDIDATE`) verified profile, business, branch RLS isolation, unauthorized branch denial (`42501`), and evidence-required gate (`22023`).
  - W06/W07/W08 signed read matrix: `allowed=7, denied=29`; non-admin Clerk account denied all W07 admin RPCs.
  - `verifyRetainedStorage` (`wow-verification-evidence`): reused immutable retained object bytes, verified hidden listing across 4 actors, denied nonowner/candidate/guest read & sign, verified **`guest public read denied` (fixed `NoSuchBucket` probe)**, owner signed download, and unused 5s signed URL expiry.
  - `verifyAllBucketsBoundary` (`37/37 PASS` live HTTP): verified guest `public`/`authenticated`/`sign`/`list`/`upload` denials (`25/25`) and cross-actor / disallowed-MIME / nonexistent-target / reserved-bucket (`wow-payment-proofs`) refusals (`12/12`) across all 5 buckets.
  - `same-browser-account-switch`: verified owner logout, `/offers` guest gate, same-browser OTP re-authentication as `NONOWNER`, navigation across `/`, `/?businessId=<ownerBiz>`, and `/offers?businessId=<ownerBiz>` with zero leaked owner DOM or non-Clerk `localStorage`/`sessionStorage` values, and clean post-switch logout.

---

## 2. Read-Only Database Audit Findings (Development, Supabase MCP)

- Verified via `supabase_read_only_user` (`transaction_read_only = on`): `0` missing `search_path=""` settings across `pg_proc`; `20` active domain triggers intact in `pg_trigger`; `14` authenticated-only `SELECT` policies (`0` anon table grants, `0` client DML grants); `subscription_payments_proof_disabled_ck` intact.
- **Unapplied Defect #1 (already staged in `docs/sql/`):** `wow_private.can_read_wow_object` references nonexistent `public.offer_version_evidence` (`42P01`) and omits `EXISTS (... wow_private.offer_evidence_drafts ...)` on reviewer access for `offer-verifications/`. Fixed transaction regression `docs/sql/stage6-offer-evidence-storage-rls-regression.sql` to satisfy `business_member_revocation_ck` (`revoked_at`) and cover 9 roles × 3 keys (`27` assertions).
- **Unapplied Defect #2 (newly discovered in Phase A RLS audit):** `public.business_representative_drafts` policy `business_representative_drafts_owner_select` and `public.wow_get_business_representative_draft(uuid)` check `wow_private.has_admin_permission(true)` without `AND NOT wow_private.is_business_member(business_id)`. Staged unapplied fix, rollback, and regression in `docs/sql/stage6-rep-drafts-conflict-guard-*.sql`.

---

## 3. Procedure to Obtain Temporary Restricted Write Access (Section B)

Because Supabase MCP runs with `read_only=true` (`supabase_read_only_user`, `transaction_read_only=on`) and zero DB passwords / `service_role` keys exist on the QA workstation or GitHub environment:

1. **Pre-change Snapshot:** Verify a current automated backup or manual snapshot exists for Development (`jfqmdnffqwkqevdhmtfi`) in Supabase Dashboard → *Database → Backups* per `docs/database-test-runbook.md`.
2. **Restricted Execution Channel (No Auto-Escalation):** Maintainer executes SQL either directly via Supabase Dashboard SQL Editor (Development) OR provides a time-bounded scoped `POSTGRES_URL` / Supabase CLI session for Development only — never enabling permanent broad write MCP config or `service_role` in client apps.
3. **Mandatory Verification Order Before Permanent Migration:**
   - Run `docs/sql/stage6-offer-evidence-storage-rls-regression.sql` inside `BEGIN ... ROLLBACK;` on a test transaction with the proposed function, OR test inside an outer `BEGIN; \i proposed; \i regression; ROLLBACK;`. Confirm `27` checks pass without touching persistent data.
   - Run `docs/sql/stage6-rep-drafts-conflict-guard-regression.sql` inside `BEGIN ... ROLLBACK;` (`7` role checks PASS).
   - Verify rollback companions (`*-rollback.sql`) cleanly restore exact pre-change definitions and re-verify zero leftover objects.
   - Apply both approved fixes as timestamped files under `supabase/migrations/` (after `db push` / SQL Editor application records them in `supabase_migrations.schema_migrations`), then run `docs/sql/stage6-security-catalog-gate.sql` (`failed IS NULL`, `7/7`), `docs/sql/stage6-storage-role-matrix.sql` (`120/120`), `docs/sql/stage6a-w08-cross-role-regression.sql` (`24/24`), and `docs/sql/stage6-batch1-full-role-matrix-verify.sql` (`ROLLBACK` only).

---

## 4. Scoped QA Identities, Fixtures & Revocation Ledger Plan (Sections C & D)

Current `wow-merchant-e2e` holds only 3 non-admin accounts (`OWNER`, `NONOWNER`, `CANDIDATE`), and Development DB holds `3` draft businesses, `0` employees/revoked users, `0` reviewers/viewers, `0` offers/complaints/ratings/payments, and `2` unpriced inactive plans.

### 4.1 Accounts Required in Clerk Development + `wow-merchant-e2e` Secrets

| Logical Role | Dedicated Target | Temp Admin Grant | Temp Business Scope | Notes / Revocation Trigger |
|---|---|---|---|---|
| `CUST_A`, `CUST_B` | `qa-cust-a@...`, `qa-cust-b@...` | None | None | Non-privileged; retain until Stage 7 cleanup |
| `EMP_ASSIGNED` | `qa-emp-br1@...` | None | `BIZ-A` active employee (`can_draft`, `can_submit`, branch `BR-A1` only) | Tested in browser & API; revoke on batch end |
| `EMP_UNASSIGNED` | `qa-emp-unassigned@...` | None | `BIZ-A` active employee (`can_draft` on `BR-A2` only) | Proves cross-branch denial (`42501`) |
| `EMP_ZERO` | `qa-emp-zero@...` | None | `BIZ-A` active employee (4 booleans `false`, `BR-A1`) | Proves zero-capability refusal |
| `EMP_REVOKED` | `qa-emp-revoked@...` | None | Granted then revoked via `wow_set_employee_access(..., 'revoke')` | `status='revoked'`, `revoked_at IS NOT NULL` |
| `ADM_VIEWER` | `qa-viewer@...` | `admin_members.role='viewer'`, `is_active=true` | None | Read-only admin UI/RPCs; **revoke `is_active=false` immediately after test** |
| `ADM_REVIEWER` | `qa-reviewer@...` | `admin_members.role='reviewer'`, `is_active=true` | None (strictly unaffiliated) | Execute W06/W07/W08 approvals; **revoke immediately after test** |
| `ADM_CONFLICT` | Reuse `EMP_ZERO` or `qa-conflict@...` | `admin_members.role='reviewer'`, `is_active=true` | Active employee on `BIZ-A` | Must fail all admin review RPCs & Storage reads on `BIZ-A`; **revoke immediately after test** |
| `USER_SUSPENDED` | `qa-suspended@...` | None | None (`users.account_status='suspended'`) | Must fail all private RPCs & Storage |

### 4.2 Seeding Sequence via Approved Application RPCs (Non-Financial)

1. Temporarily assign `ADM_REVIEWER` / `super_admin` in `wow_private.admin_members` (logged with timestamp, operator, and expiry).
2. Configure synthetic `BASIC` plan (`price=5000, currency='YER', duration_days=30, active=true`) via `wow_admin_configure_subscription_plan`.
3. Advance `BIZ-A` (already holding retained fixture) and second synthetic `BIZ-B` to `approved` via `wow_create_business_with_category` -> `wow_create_branch` -> `wow_submit_business_verification` -> `wow_admin_decide_business_verification` -> `wow_admin_set_business_categories`.
4. Upload synthetic objects via authorized client sessions to the 4 writable buckets (`wow-business-media`, `wow-offer-media`, `wow-verification-evidence`, `wow-complaint-evidence`), recording exact bucket/key pairs in the Stage 7 Cleanup Registry (since `storage.objects` has no client `DELETE` policy).
5. Create draft & published offers (`wow_create_offer`, `wow_save_offer_draft`, `wow_save_offer_evidence_draft`, `wow_attach_offer_media`, `wow_submit_offer`, `wow_admin_decide_offer`) and start trial (`wow_activate_business_trial`) + non-financial paid payment decision on `BIZ-B` (`wow_request_paid_subscription`, `wow_submit_subscription_payment`, `wow_admin_decide_subscription_payment` with `proof_key IS NULL`).
6. Submit synthetic rating (`wow_rate_offer`), complaint with evidence (`wow_submit_complaint` / `wow_attach_complaint_evidence`), merchant response request (`wow_admin_request_merchant_response`), proprietor reply (`wow_merchant_respond_complaint`), and moderation/closure (`wow_admin_update_complaint`).
7. Execute expanded CI/Playwright matrix covering W00–W09 end-to-end transitions; terminate all Clerk sessions; immediately set `is_active=false` on temporary `ADM_VIEWER`/`ADM_REVIEWER`/`ADM_CONFLICT` rows (`DELETE` audit rows preserved as needed or reverted per runbook); preserve synthetic business/offer/complaint/storage records for Stage 7 cleanup.
