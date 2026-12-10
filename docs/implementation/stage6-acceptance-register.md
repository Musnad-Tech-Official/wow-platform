# Stage 6 — acceptance register and first execution evidence

Baseline: main 31a688daa355921009b90ab3a61e016257115ae3 (Stage 5 implementation closure). CI 45490447243 passed applicable jobs. Keep approved Stage 4 acceptance-transfer register and frozen backlog authoritative. This is not final product acceptance.

| Workstream | Evidence obtained | Remaining gate / status |
|---|---|---|
| AUD-003 / W08 | 24/24 cross-role SQL cases under authenticated DB role, synthetic JWT claims; full rollback | signed Clerk JWT + HTTP, actual browser workflow, storage; PARTIAL |
| AUD-012 | 41 unindexed FK advisor findings, 12 unused-index INFO findings | measure each high-impact FK join/delete and write cost; no blanket index creation; OPEN |
| AUD-040 | 1,000 saved IDs per account, two accounts, RLS isolates; 5 full reads median 0.733 ms/max 0.904; 5 limit-24 reads median 0.663/max 0.720 ms | API keyset paging + virtualized rows implemented on branch, CI and large-list browser/native metrics pending; PARTIAL |
| AUD-060 | Advisor names users, business_members, saved_offers, saved_businesses. All four inspected policy definitions already use scalar SELECT auth.jwt(); saved_offers actual EXPLAIN confirms InitPlan loops=1 | verify remaining three actual plans, compare representative data; do not rewrite based on advisor warning alone; PARTIAL |
| AUD-008 / 011 / 046–048 | Previous source/guest checks | signed login/logout/return, role error, two businesses, account switch/cache isolation and history; NOT_RUN |
| AUD-015 / 016 / 021 / 022 / 043 | previous transactional SQL only | cross-role real JWT and Storage GET/LIST/sign/upload, concurrency; NOT_RUN |
| AUD-017–019 / 034 / 038 and 5A–5D | existing SQL + public browser gates; W08 additional cases above | real workflows with authorized role matrix; NOT_RUN |
| AUD-039 / 041 / 061 / 062 / 063 | previous source/browser limited checks | all screens widths 320/375/430/599/600/639/640/768/1023/1024/1439/1440/1920, RTL themes, focus/keyboard, device, approved visual references; NOT_RUN |
| AUD-052 / 054 / 056 / 059 | existing route and development redirect setup | real provider flows, recovery/linking preserving subjects; do not disable legacy factors until validated; BLOCKED for protected auth setup |

## Real-session prerequisites (not provisioned or verified)
- Existing public CI uses trusted main + manual workflow_dispatch + protected wow-merchant-e2e environment. Connector rejects environments endpoint and lacks environment/secret write and manual dispatch. Do not add secrets to PRs, repo, logs or public artifacts; do not enable automatic credentialed execution on public PRs.
- Dedicated QA identities only, distinct subject IDs; fresh sessions; exact fixture inventory and cleanup/rollback. Guest, two unrelated customers, two businesses, owner, assigned/unassigned/zero-permission employee, viewer, independent reviewer, conflicted reviewer, super_admin and suspended roles. Elevated memberships only for scoped test window after protected setup. Do not grant permanent reviewer or super_admin access.
- Existing manual OTP test is not Google/Facebook acceptance. Existing optional Storage checks require isolated fixture and scoped cleanup. No standing DELETE policy or broad service role for client tests.
- Historical credential incident remains urgent: three affected profiles are suspended in Supabase; Clerk read confirms three users not banned or locked, password_enabled false. Provider session revocation, identity containment and historical scan remain unverified; no provider action available. Do not use those accounts for tests.

## Measurement interpretation
Benchmark used rollback-only inserts of 1,000 draft offers and two sets of 1,000 saved offers; 5 executions each, actual authenticated role with synthetic claims. Not a production workload, network or browser performance result. No residual synthetic users/businesses/offers/saves. API page size 200; request ordering uses created_at DESC/id DESC with cursor and duplicate guard. Grid keeps existing breakpoints, uses FlatList row virtualization (initial 4 rows, 4 per batch, window 5); 1,001-ID contract tests added, pending CI. No new persistent migration. 

## Additional Stage 6 execution
- AUD-060: 8/8 rollback cases passed for users, business_members and saved_businesses with distinct owners/employee/suspended actor. EXPLAIN ANALYZE shows actual InitPlans with loops 0 or 1 as applicable. Together with saved_offers benchmark, all four flagged policies already use initplans. No policy rewrite justified. This resolves the specific initplan finding within measured SQL scope; real JWT/session acceptance remains open.
- AUD-012: independently enumerated all 41 uncovered FK column sets from pg_constraint/pg_index. Most tables empty or not analyzed; no production workload available. Measured reverse saved_offers lookup against 10,000 synthetic records: 5 runs each, 0.766 ms median seq scan vs 0.021 ms median bitmap heap scan with candidate index; both returned 10 rows. Rollback, not deployed. Need remaining high-impact workload, write/maintenance and parent-delete frequency measurements before blanket indexing. 
- AUD-046/052/061/062: added real browser guest/recovery/welcome responsive checks at all 13 agreed widths, guest reload/back behavior. Pending CI on latest commit; not authenticated navigation or all-screen reference acceptance.
- Real OTP harness: fresh Clerk JWT provider per request, separate auth tabs, explicit session cleanup, exact-key Storage cleanup only after confirmed successful upload. Ambiguous upload failure requires operator inventory before retry, not deletion. Syntax/source invariant test added to public verify gate; no actual OTP run. Never publish real-session screenshot artifacts to a public repository. Optional screenshot and Storage flags remain disabled by default. 
- First PR #107 candidate passed quality and all three app browser gates. Subsequent changes require new CI. No persistent migrations.

## Direct execution continuation

- User chose temporary fixtures and direct Development execution rather than mandatory new protected CI environment setup. Do not commit login credentials or enable credentialed public PR workflows. Existing protected job remains optional, unchanged.
- Local runner outbound DNS verification failed for GitHub and the exact Development Supabase host. Clerk connector does not issue test sessions or revoke them. Real signed JWT, provider OAuth and physical Storage HTTP remain BLOCKED; no persistent Clerk fixtures created solely for SQL.
- Storage helper role matrix: 10 synthetic identities across two businesses, 6 private key types, 60 combinations with read/upload predicates checked independently = 120/120 assertions. 20 allowed reads and 6 allowed uploads. Actual database authenticated role with synthetic claims; does not create storage.objects records or physical files. Script: docs/sql/stage6-storage-role-matrix.sql.
- Rollback verified: zero synthetic users/businesses remaining, baseline 13 users / 2 businesses / 0 offers / 0 complaints, zero public buckets or public tables without RLS. No schema or production change. Together with prior 170 SQL assertions, 290 recorded cases across separate suites; not full E2E acceptance.
- PR #107 merged at 81197c69393e47089e3a70e4d86f2f83062a3c69 after 8/8 applicable PR gates passed; main CI 45505147601 still running at last check. This additional PR adds test/evidence only. Stage 6 remains OPEN for actual sessions, Storage, devices and other unresolved acceptance gates.

## Verified signed Development acceptance reconciliation — 2026-12-09

This dated addendum supersedes historical NOT_RUN/BLOCKED descriptions **only for the exact scopes evidenced below**. The Stage 4 frozen acceptance transfer remains authoritative; Stage 6 is not closed. No new protected execution, migration, role grant, deployment or fixture deletion was performed for this reconciliation.

| Scope | Actual observed result | Evidence and limitations |
|---|---|---|
| Initial Clerk OTP, account switch and storage boundaries | PASS, earlier scope | [46371947470](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/46371947470); see the provisioning runbook for its exact assertions. |
| Authenticated three-app SPA and extended Storage | PASS for these sub-scopes; enclosing run FAILED | [47708100881 / job 146275090569](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/47708100881/job/146275090569): explicit SPA pass, 122 signed HTTP Storage checks across four writable buckets and reserved payment-proof denial, session cleanup; final RPC matrix failed. Do not relabel the full run green. |
| RPC role/workflow isolation | PASS, six groups | [47717290285 / attempt 6 / job 147020396910](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/47717290285/job/147020396910), commit caf025ab04dad7bf6e35a9e469441e81f88cecad. Exact authorization window pre/postflight, conflict reviewer, viewer, employee/revoked/branch, W08 privacy, suspended actor and cross-business owner boundaries; session cleanup PASS. |
| FR-011 privacy intake and moderation | PASS, 36/36 | [47937126155 / job 147041661522](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/47937126155/job/147041661522), commit 4433245dc9a34f560c16fc91dfd9f34fd34835e2. Real signed role checks, concurrent idempotency, three request kinds, isolation, moderation, self-review denial, exact four retained requests, postflight roles and session cleanup. Two requests intentionally remain submitted in that run's final projection; retain, do not blindly rerun an empty-baseline harness. |
| Positive lifecycle and PT409 | PASS, 50/50 | [47982955459 / attempt 2 / job 147871060266](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/47982955459/job/147871060266), commit e1ee64f33f650ec8654116e1ee73467e0c155e01. Actual signed sessions, fresh business/primary branch, four physical uploads and permitted downloads, exact stale review HTTP 409, approvals, offer, 30-day trial, public projections, owner pause and postflight roles. Session cleanup PASS. |
| Merchant visual contrast | PASS for targeted preview coverage | [PR 136](https://github.com/Musnad-Tech-Official/wow-platform/pull/136), [47988377413](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/47988377413), eight applicable PR gates, browser suite 47/47; targeted text contrast >=4.5 in light/dark across six routes. Not full accessibility/native/reference acceptance. |
| Latest main public quality gates | PASS 7/7 | [47992978561](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/47992978561), main 06a36cddf63f5d49c6768ff90a3416357bf12f62; protected jobs and PR-only lockfile gate skipped, not counted as passed. |
| Development catalog | PASS 7/7 | Re-executed SELECT from docs/sql/stage6-security-catalog-gate.sql (transaction wrapper omitted for connector); failed=NULL. Read-only aggregate, not an independent signed authorization test. |

Direct postflight read-only Development reconciliation: zero active viewer/reviewer rows; zero active employee memberships; zero active cron jobs; exact latest lifecycle tag identifies one paused business; two retained lifecycle-tagged businesses, zero unpaused. The scheduled fallback for attempt 2 is absent. No cleanup deletion. These observations confirm current restored state, not a claim about every historical session or production. Preserve synthetic objects/records for the existing Stage 7 cleanup registry.

### Remaining gates
- Reconcile all W00–W09 and AUD acceptance rows against the separate evidence types above; not every positive workflow or native UI interaction is certified. Do not sum overlapping test suites or call the full extended run successful.
- AUD-012: complete workload-specific FK/index cost and benefit assessment. AUD-040: large-list network/browser/native measurements. No blanket indexes.
- AUD-039/041/061/062/063: all-screen reference comparison, responsive RTL/themes, keyboard/focus and accessibility checks beyond covered previews.
- AUD-059: actual OAuth/provider recovery/linking and subject continuity; historical credential scan/containment evidence still requires verification. Physical Android/iOS device testing remains distinct from JS exports.
- Stage 7 and 8 remain unopened for release; no deployment or production write. Further protected dispatch requires the existing main-only authorization and independent bounded restoration, not a weakened guard. No replay of the completed lifecycle/privacy mutation scopes without fresh baseline and explicit fixture reconciliation.

## WOW-BATCH-01 functional acceptance crosswalk — 2026-12-11

APR-013 / DEC-015; ACES V4. Owner-authorized roadmap in canonical Drive WOW-QA-001. This is an evidence index, not a second requirements authority or blanket acceptance. Main baseline a58fa66228f8713a5eaac2dd7cf8bca1c5ecc3b1. All 13 requirements reviewed against existing scope; partial means at least one acceptance dimension remains. Evidence from older commits is scoped and needs impact-based regression.

| Requirement | Existing observed evidence | Outstanding functional acceptance |
|---|---|---|
| FR-001 / W01 | Signed public discovery 5 checks, lifecycle public offer/business/media and pause hiding | actual search/filter and details, empty/error/expiry cases in browser and affected regression |
| FR-002 / W02 | Signed favorites 9 checks with cleanup, signed Customer SPA, historical OTP/account switch | complete saved-business/offer UI positive/negative and account-switch regression on exact current candidate |
| FR-003 / W03 | Lifecycle signed fresh business/primary branch/representative/evidence upload/submit/approval; rollback draft cases | actual onboarding/resume and invalid/duplicate/concurrent UI/API cases, resubmit/rejection |
| FR-004 / W03 | Signed fresh business image/profile approval/pause; SQL profile/branch/revision/media regression | signed revision rejection, branch pause/resume and UI roundtrip |
| FR-005 / W04 | Signed offer idempotency, proof, media, submit/approve, visibility; SQL 56 lifecycle +34 media cases | signed rejected/needs-info/resubmit, all kinds/branch scope, editor positive UI and concurrency |
| FR-006 / W05 | Signed six-group role isolation incl. revoked/zero/unassigned branch; rollback employee lifecycle | signed owner grant/update/revoke UI/API and post-revocation session |
| FR-007 / W05 | Signed trial before-offer denial/idempotency/exact 30 days; SQL paid and entitlement cases | signed paid request, manual payment verification/rejection, agreement and actual approved terms |
| FR-008 / W06 | Signed independent initial approval, stale review denial, evidence downloads and viewer denial; rollback branch/profile/billing | positive signed branch/revision decisions, billing/agreement and superadmin scope |
| FR-009 / W07 | Signed offer approval/category assignment/public visibility and private-proof denial; SQL rejection/needs-info | signed category administration, rejected/needs-info offer and UI review |
| FR-010 / W08 | Signed complaint detail preflight, Merchant SPA, six-group isolation/redaction and physical Storage; historical SQL W08 | signed positive rating, complaint intake/reply/request/moderation and lifecycle UI |
| FR-011 / privacy | Signed 36/36 privacy role/intake/status/idempotency; SQL 22/22 | actual customer/admin privacy UI, legal/retention decisions outside routine functional closure |
| FR-012 / W09 | Three authenticated SPA sub-scopes, main public CI 7/7, Merchant candidate 49/49 | signed navigation/recovery/cache regressions; device/OAuth/visual/assistive gates assigned to 02/04 |
| FR-013 / W00 | 7/7 catalog per prior evidence, six RPC groups, 122 Storage checks (failed enclosing run), scoped lifecycle/privacy | remaining authorization cases accompanying uncovered workflows; incident/security/recovery gates in 03/06 |

Evidence: [signed Customer/SPA/Storage subscopes](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/47708100881/job/146275090569) (overall failed RPC); [RPC](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/47717290285/job/147020396910); [privacy](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/47937126155/job/147041661522); [lifecycle](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/47982955459/job/147871060266); [current main](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/48200043101); [Merchant 49 checks](https://github.com/Musnad-Tech-Official/wow-platform/actions/runs/48193218065). The privacy retained-request description above is the run's terminal projection only; canonical QA records document subsequent exact cleanup of four synthetic requests/eight events. Do not infer present fixture state or rerun a mutation suite without fresh scoped inventory.

PR #121 superseded: compared all changes in the sole test file; complete diagnostic/bootstrap block (4,071 characters) byte-identical in main. Closed unmerged, keeping subsequent main improvements. Historical timeout root cause remains unconfirmed.

Next verification: distinguish signed/API gaps from public preview regressions; do not repeat accepted lifecycle/privacy scopes blindly. Existing protected first dispatch requires qualified operator capability; no public secrets, permission changes or fixture activation in this docs-only candidate. No production action. Stage 6 remains OPEN.
