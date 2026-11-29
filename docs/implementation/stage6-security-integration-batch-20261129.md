# Stage 6 — security and integration batch checkpoint, 2026-11-29

Baseline main: 84e27dfb4e8abcb470fb68ec0cde8034b194e792. Development only. Prior real OTP run 46199558143 passed on 52efd16d8a4833d0b5d1d1830c78d7e866931fe6. PR #112 guest/fixture responsive and release preflight CI 46202297604 passed; not a new live-auth run.

## Executed evidence on connected Development database
| Suite | Result | Scope |
|---|---|---|
| w06-billing-decision-transaction-smoke.sql | PASS | synthetic payment decision, conflict/role denial, audit; no external payment |
| w06-profile-revision-decision-transaction-smoke.sql | PASS | synthetic profile approval/rejection, role/conflict denial and audit |
| w07-offer-decision-transaction-smoke.sql | PASS | synthetic offer moderation, required evidence, conflicts and audit |
| w07-category-management-transaction-smoke.sql | PASS | viewer/reviewer/super-admin permissions and assignment audit |
| stage6a-w08-cross-role-regression.sql | 24/24 PASS | synthetic complaint/rating lifecycle, role isolation and redaction; explicit outer BEGIN/ROLLBACK |
| stage6-storage-role-matrix.sql | 120/120 PASS | 60 combinations, 20 allowed reads, 6 allowed uploads; no binary objects |
| stage6-security-catalog-gate.sql | 7/7 PASS | new read-only name allowlist, fixed empty search_path, RLS, direct DML and private-bucket checks |

All DML suites explicitly rolled back. Post-run inventory: 13 users, 3 businesses, 0 offers, 0 Storage objects, 0 matching residual synthetic users, 0 matching residual synthetic admin memberships. No persistent grant, schema mutation, or production change. Repeated suites are regression evidence, not additional unique test counts.

Catalog gate requires passed=checks and failed IS NULL. It detects unexpected exposed SECURITY DEFINER names and extra overloads, not all signature/body changes or internal authorization. Any intentional API expansion requires review rather than automatic allowlist acceptance.

## Still required in the same security/integration batch

- Real same-browser sign-out, account switch, authenticated navigation and cache isolation; existing React/query tests and prior distinct-browser OTP are partial evidence only. Attempted live-harness expansion was not accepted by the tool; no unverified code is claimed.
- W06/W07 real authorized reviewer read/decision, role conflict and denial, assigned/unassigned/zero-permission employee, suspended identity and other role scenarios. Use dedicated isolated QA fixtures, record exact scoped grants and revocation; do not permanently elevate default candidate or normal users. Current optional reviewer and storage flags are disabled.
- Storage actual HTTP list/read/upload/sign/expiry/denial and cleanup. Current owner upload test assumes exact-key DELETE is available; deployed Storage policy set has no DELETE policy. Before uploading, establish operator-controlled cleanup via supported Storage API or dashboard, verify the exact disposable key and absence after removal. Never delete metadata directly, publish session artifacts, grant general client DELETE, or commit a privileged key. Do not run the existing optional upload mode unchanged.
- Full W00–W09 signed application workflows: source, guest, synthetic SQL and selected OTP checks do not close end-to-end gates. Test isolated fixtures and record lifecycle for each remaining mutation.
- Main-only protected CI manual dispatch remains unavailable from this connector. Physical-device and social provider acceptance are separate subsequent gates.

Stage 6 remains OPEN; no release GO. No environment changes made.
