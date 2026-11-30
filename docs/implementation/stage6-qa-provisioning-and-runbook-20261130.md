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
- **Unapplied Defect #1 (already staged in `docs/sql/`):** `wow_private.can_read_wow_object` references nonexistent `public.offer_version_evidence` (`42P01`) and omits `EXISTS (... wow_private.offer_evidence_drafts ...)` on reviewer access for `offer-verifications/`. Fixed transaction regression `docs/sql/stage6-offer-evidence-storage-rls-regression.sql` to satisfy `business_member_revocation_ck` (`revoked_at`) and cover 11 roles × 3 keys (`33` assertions, including independent and affiliated super_admin).
- **Unapplied Defect #2 (newly discovered in Phase A RLS audit):** `public.business_representative_drafts` policy `business_representative_drafts_owner_select` and `public.wow_get_business_representative_draft(uuid)` check `wow_private.has_admin_permission(true)` without `AND NOT wow_private.is_business_member(business_id)`. Staged unapplied fix, rollback, and regression in `docs/sql/stage6-rep-drafts-conflict-guard-*.sql`.

---

## 3. Procedure to Obtain Temporary Restricted Write Access (Section B)

Because AGY's Supabase MCP runs with `read_only=true` (`supabase_read_only_user`, `transaction_read_only=on`) and zero DB passwords / `service_role` keys exist on the QA workstation or GitHub environment:

1. **Pre-change Snapshot:** Verify a current automated backup or manual snapshot exists for Development (`jfqmdnffqwkqevdhmtfi`) in Supabase Dashboard → *Database → Backups* per `docs/database-test-runbook.md`.
2. **Restricted Execution Channel (No Auto-Escalation):** Maintainer executes SQL either directly via Supabase Dashboard SQL Editor (Development) OR provides a time-bounded scoped `POSTGRES_URL` / Supabase CLI session for Development only — never enabling permanent broad write MCP config or `service_role` in client apps.
3. **Mandatory Verification Order Before Permanent Migration:**
   - Use exactly one outer BEGIN/ROLLBACK per test. Place the proposed DDL and the regression body (remove its standalone outer BEGIN and ROLLBACK statements) inside it. Never nest transaction boundaries or apply the DDL outside the test transaction. Confirm 33 offer-evidence assertions and nine representative roles (RLS and RPC checked separately).
   - Verify rollback companions (`*-rollback.sql`) cleanly restore exact pre-change definitions and verify no new residual synthetic rows, grants or Storage objects; preserve previously retained fixtures.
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

1. Use distinct dedicated reviewer and super_admin QA identities for only their approved cases. Require separate scoped grant/revocation approval and an operator-controlled expiry/revocation plan, not a standing grant or elevating the reviewer to super_admin by default.
2. Configure synthetic `BASIC` plan (`price=5000, currency='YER', duration_days=30, active=true`) via `wow_admin_configure_subscription_plan`.
3. Advance `BIZ-A` (already holding retained fixture) and second synthetic `BIZ-B` to `approved` via `wow_create_business_with_category` -> `wow_create_branch` -> `wow_submit_business_verification` -> `wow_admin_decide_business_verification` -> `wow_admin_set_business_categories`.
4. Upload synthetic objects via authorized client sessions to the 4 writable buckets (`wow-business-media`, `wow-offer-media`, `wow-verification-evidence`, `wow-complaint-evidence`), recording exact bucket/key pairs in the Stage 7 Cleanup Registry (since `storage.objects` has no client `DELETE` policy).
5. Create draft & published offers (`wow_create_offer`, `wow_save_offer_draft`, `wow_save_offer_evidence_draft`, `wow_attach_offer_media`, `wow_submit_offer`, `wow_admin_decide_offer`) and start trial (`wow_activate_business_trial`) + non-financial paid payment decision on `BIZ-B` (`wow_request_paid_subscription`, `wow_submit_subscription_payment`, `wow_admin_decide_subscription_payment` with `proof_key IS NULL`).
6. Submit synthetic rating (`wow_rate_offer`), complaint with evidence (`wow_submit_complaint` / `wow_attach_complaint_evidence`), merchant response request (`wow_admin_request_merchant_response`), proprietor reply (`wow_merchant_respond_complaint`), and moderation/closure (`wow_admin_update_complaint`).
7. Execute expanded CI/Playwright matrix covering W00–W09 end-to-end transitions; terminate all Clerk sessions; immediately deactivate temporary administrative memberships (including any explicitly approved QA super_admin) and revoke temporary employee memberships; preserve audit rows; preserve synthetic business/offer/complaint/storage records for Stage 7 cleanup.


## 5. Independent Development SQL verification — 2026-11-30

ChatGPT reviewer used its existing authorized Development SQL connection, not AGY's read-only MCP. Both proposals remain unapplied permanently. Executed exact proposal DDL and test bodies inside one transaction per suite, ending in ROLLBACK; no external payment, Storage binary writes or real Clerk sessions in these SQL tests.

| Suite | Actual result |
|---|---|
| Offer evidence regression, original PR #118 | 27/27 |
| Representative draft regression, original PR #118 | 7/7 roles (each RLS and RPC) |
| Expanded offer evidence regression with independent/affiliated super_admin | 33/33 |
| Expanded representative draft regression with independent/affiliated super_admin | 9/9 roles (each RLS and RPC) |
| Both proposals plus full Batch 1 SQL matrix | 7/7 grouped cases |
| Both proposals plus storage role matrix | 120/120, 20 allowed reads, 6 allowed uploads |
| Both proposals plus security catalog gate | 7/7, failed=NULL |
| Both proposals plus W08 cross-role regression | 24/24 |
| Proposal + explicit rollback companion (both separately) | Function-definition hashes and ACLs match baseline; representative policy hash matches baseline |

The expanded test files contain the exact tested role additions. Initial inventory 13 users, 3 businesses, 1 retained Storage object; post-rollback verification preserved the baseline and showed zero matching synthetic users/admin memberships. The tests simulate authenticated roles with SQL claims; they do not certify live signed role HTTP, positive physical uploads, all functional journeys or deployment. Permanent migrations require verified recoverable Development backup/snapshot and reviewed migration application. Existing read-only AGY connection stays unchanged; no need to share DB or Clerk secrets in chat. PR CI must be rerun for the updated branch. Do not close Batch 1 until remaining live acceptance gates pass.


## 6. Applied Development migrations — 2026-11-30

The project owner explicitly waived the full backup prerequisite for these two already rollback-tested Development fixes only. No full backup was created or verified; exact rollback SQL was previously tested. Production release backup/restore requirements are unchanged.

Applied with the authorized Development migration API, both success=true, then confirmed migration history and actual function/policy definitions:
- 20261130081848_stage6_offer_evidence_storage_rls_guard.sql
- 20261130081903_stage6_representative_draft_conflict_guard.sql

39 migrations recorded. The migration files added in this PR reproduce the applied SQL (header comment adjusted only). Do not reapply them manually. The earlier 'unapplied' and pre-change snapshot references in this historical runbook are superseded for these two fixes only.

Post-application actual regression on deployed Development schema, no temporary proposal DDL: offer evidence 33/33; representative draft 9/9 roles (RLS and RPC); grouped batch matrix 7/7; Storage 120/120 (20 allowed reads, 6 allowed uploads); catalog 7/7 failed=NULL; W08 24/24. All test DML rolled back; inventory 13 users, 3 businesses, 0 offers, 1 retained Storage object, zero residual matching synthetic users/admin memberships. No production change, no extra persistent grants, no fixture deletion. Live signed extended roles, positive uploads and W01–W09 remain outstanding. Keep AGY MCP read-only; AGY can continue other safe tasks and plan provisioning with explicit account isolation and immediate revocation.
