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


## Owner-approved Development retention continuation

The owner explicitly elected to retain dedicated synthetic QA data and files until Stage 7 pre-release cleanup. This supersedes the immediate file-cleanup requirement above for the single reserved verification fixture. Security session termination and revocation of temporary privileged grants remain separate.

- The main-only protected live-auth run now exercises one immutable synthetic PDF in the approved Development business and owner path. It lists the reserved key, uploads once when absent, checks exact bytes and reuses existing identical content. It fails on collisions or ambiguous upload outcomes instead of replacing files. No DELETE grant or privileged credentials are introduced. The former optional WOW_E2E_STORAGE_VERIFICATION flag is no longer used by the harness; explicit run_live_auth is the protected execution opt-in.
- Storage checks cover owner GET/LIST/sign/download, nonowner and non-admin candidate denial, guest public URL denial, optional independent reviewer GET/LIST/sign/download, and unused signed URL expiration. Mock lifecycle/guard tests run in normal CI. Actual HTTP acceptance remains NOT_RUN until protected execution. Retention covers this fixed disposable fixture only; no public session artifacts or signed links.
- The existing three sessions now exercise nine W06/W07/W08 administrative read RPCs per actor, two own customer read RPCs per actor, and owner-only verification draft reads. Optional reviewer positive cases remain gated by the existing explicit reviewer flag and separately approved temporary account setup. Signed role read matrix is NOT_RUN.
- Added authenticated offer reload, back navigation, runtime exception check, owner logout and guest denial on dashboard/offers. Same-browser reauthentication as another identity remains NOT_RUN: connector rejected the attempted change; do not infer it from distinct browser contexts or logout alone.
- No standing administrative permissions added. Actual privileged review decisions, additional employee roles, other signed functional journeys and storage media types remain outstanding. This batch is not complete until the remaining protected tests are actually executed and evaluated.
