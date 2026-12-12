// scripts/test-merchant-final-8.cjs
// Verification Test Suite for MUSNAD-WOW Merchant Final 8 Screens
// Screens: MER-12, MER-07, MER-07-01, MER-10, MER-11, MER-11-01, MER-08, MER-09
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { resolve } = require('node:path');
const crypto = require('node:crypto');

const repoRoot = resolve(__dirname, '..');
const read = (relPath) => readFileSync(resolve(repoRoot, relPath), 'utf8');
const readBinary = (relPath) => readFileSync(resolve(repoRoot, relPath));

function computeSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

// ============================================================================
// 1. Artwork & Mascot Provenance (All 8 Approved Mascots and Reference Screens)
// ============================================================================
test('FINAL-8: All 8 Approved Mascots match exact SHA-256 and byte counts', () => {
  const expectedMascots = [
    {
      role: 'MER-12 Business Account mascot (Empty Beacon)',
      path: 'packages/assets/assets/illustrations/merchant/WOW_MER-12_MASCOT.webp',
      sha256: 'a7a6a6b7da297ce8d9b7513308810966feebec0e45dce39d30ea41c1b39a6c85',
      bytes: 83740,
    },
    {
      role: 'MER-07 Branches List mascot (Search Checklist)',
      path: 'packages/assets/assets/illustrations/merchant/WOW_MER-07_MASCOT.png',
      sha256: '0f614f8752ab34bfeff15721deac5343a737944b8a259ebc4bfc8c37b6562b27',
      bytes: 853035,
    },
    {
      role: 'MER-07-01 Branch Editor mascot (Security Checklist Shield)',
      path: 'packages/assets/assets/illustrations/merchant/WOW_MER-07-01_MASCOT.png',
      sha256: '8d516582a25ce996debefe0bc741466f099b793d522cac6857b767f0611bb4ff',
      bytes: 905412,
    },
    {
      role: 'MER-10 Subscription & Billing mascot (Calendar Clock)',
      path: 'packages/assets/assets/illustrations/merchant/WOW_MER-10_MASCOT.png',
      sha256: '4d1482dfd4bf7e69469563aeb549e6710de2b1e2b60ccc348a580a08efce2737',
      bytes: 874149,
    },
    {
      role: 'MER-11 Team Management mascot (ID Badge Checklist)',
      path: 'packages/assets/assets/illustrations/merchant/WOW_MER-11_MASCOT.png',
      sha256: '92536a20f9149a171a62afbb41beacc46b58f5b838c8ac6327e24fc4a307f55e',
      bytes: 983329,
    },
    {
      role: 'MER-11-01 Team Permissions Editor mascot (Review Pen Clipboard)',
      path: 'packages/assets/assets/illustrations/merchant/WOW_MER-11-01_MASCOT.png',
      sha256: '705847197e17b068221aea24e5060027fe33a2fdb3b2eb1fc9c0f2f8439b9b04',
      bytes: 1087572,
    },
    {
      role: 'MER-08 Complaints List mascot (Folder Magnifier)',
      path: 'packages/assets/assets/illustrations/merchant/WOW_MER-08_MASCOT.png',
      sha256: 'd0698759820fdd03a81bd30683599666a53a8a1ae13a06011834ad8689ac3b40',
      bytes: 867879,
    },
    {
      role: 'MER-09 Complaint Details mascot (Small Search)',
      path: 'packages/assets/assets/illustrations/merchant/WOW_MER-09_MASCOT.png',
      sha256: '326261c6697f30772e7288cecbfc81071492e3522a8335dc387700b56ed8e953',
      bytes: 305511,
    },
  ];

  for (const item of expectedMascots) {
    assert(existsSync(resolve(repoRoot, item.path)), `File missing: ${item.path}`);
    const buf = readBinary(item.path);
    assert.equal(buf.length, item.bytes, `Byte length mismatch for ${item.role}`);
    const actualSha = computeSha256(buf);
    assert.equal(actualSha, item.sha256, `SHA-256 mismatch for ${item.role}`);
  }
});

test('FINAL-8: All 8 Historical Reference Screenshots match exact SHA-256 and byte counts', () => {
  const expectedReferences = [
    {
      id: 'MER-12',
      path: 'packages/assets/assets/reference/MER-12_ORIGINAL.png',
      sha256: '79dcc8109dc6e80a487b55243b85c3a87b2386e6db8e7374b765680b59cf04b3',
      bytes: 71805,
    },
    {
      id: 'MER-07',
      path: 'packages/assets/assets/reference/MER-07_ORIGINAL.png',
      sha256: 'a694b82c4dda91eff1736ef5a24af09d461a1d5cfaf49b0c0ff8520539dcc58f',
      bytes: 34962,
    },
    {
      id: 'MER-07-01',
      path: 'packages/assets/assets/reference/MER-07-01_ORIGINAL.png',
      sha256: 'e64cea67c0cd131aa30543bcbb12072ba92a2c1b81e9cb8a423b79ff40813fd5',
      bytes: 73174,
    },
    {
      id: 'MER-10',
      path: 'packages/assets/assets/reference/MER-10_ORIGINAL.png',
      sha256: 'f9c72469556e7a7be56cba0c697e527af3ab7c7e904b3cf16df007465bbf25f0',
      bytes: 80134,
    },
    {
      id: 'MER-11',
      path: 'packages/assets/assets/reference/MER-11_ORIGINAL.png',
      sha256: 'd60869e2bf319823ed4168fc64656e7e979e029d17354ea9dcb2ca3fb0d7baac',
      bytes: 45711,
    },
    {
      id: 'MER-11-01',
      path: 'packages/assets/assets/reference/MER-11-01_ORIGINAL.png',
      sha256: '42295e5c99cec5965e65cc13a3a0b8662e62a3d712bc4e4ba499ff25f2adebd7',
      bytes: 75719,
    },
    {
      id: 'MER-08',
      path: 'packages/assets/assets/reference/MER-08_ORIGINAL.png',
      sha256: '8bdab7cc34c7c5d784f3864438b3b7527cd76106350ac82a280cb775e38d4ed8',
      bytes: 46887,
    },
    {
      id: 'MER-09',
      path: 'packages/assets/assets/reference/MER-09_ORIGINAL.png',
      sha256: '51452e4cbe023dcee45eca038bd6b89d7982dbb5d6fe429dee30b9d2bfe3c6ef',
      bytes: 53758,
    },
  ];

  for (const item of expectedReferences) {
    assert(existsSync(resolve(repoRoot, item.path)), `Reference file missing: ${item.path}`);
    const buf = readBinary(item.path);
    assert.equal(buf.length, item.bytes, `Byte length mismatch for ${item.id}`);
    const actualSha = computeSha256(buf);
    assert.equal(actualSha, item.sha256, `SHA-256 mismatch for ${item.id}`);
  }
});

test('FINAL-8: Asset manifest and @wow/assets export all 8 mascots with runtime role', () => {
  const manifest = JSON.parse(read('packages/assets/asset-manifest.json'));
  const mascotIds = [
    'mer-12-account-mascot',
    'mer-07-branches-mascot',
    'mer-07-01-branch-editor-mascot',
    'mer-10-subscription-mascot',
    'mer-11-team-mascot',
    'mer-11-01-team-editor-mascot',
    'mer-08-complaints-mascot',
    'mer-09-complaint-details-mascot',
  ];

  for (const id of mascotIds) {
    const entry = manifest.items.find((e) => e.id === id);
    assert(entry, `Asset manifest entry missing for ${id}`);
    assert.equal(entry.category, 'illustrations.merchant');
    assert.equal(entry.role, 'approved-runtime');
  }

  const assetIndex = read('packages/assets/src/index.ts');
  assert(assetIndex.includes('mer12AccountMascot: require("../assets/illustrations/merchant/WOW_MER-12_MASCOT.webp")'));
  assert(assetIndex.includes('mer07BranchesMascot: require("../assets/illustrations/merchant/WOW_MER-07_MASCOT.png")'));
  assert(assetIndex.includes('mer0701BranchEditorMascot: require("../assets/illustrations/merchant/WOW_MER-07-01_MASCOT.png")'));
  assert(assetIndex.includes('mer10SubscriptionMascot: require("../assets/illustrations/merchant/WOW_MER-10_MASCOT.png")'));
  assert(assetIndex.includes('mer11TeamMascot: require("../assets/illustrations/merchant/WOW_MER-11_MASCOT.png")'));
  assert(assetIndex.includes('mer1101TeamEditorMascot: require("../assets/illustrations/merchant/WOW_MER-11-01_MASCOT.png")'));
  assert(assetIndex.includes('mer08ComplaintsMascot: require("../assets/illustrations/merchant/WOW_MER-08_MASCOT.png")'));
  assert(assetIndex.includes('mer09ComplaintDetailsMascot: require("../assets/illustrations/merchant/WOW_MER-09_MASCOT.png")'));
});

// ============================================================================
// 2. Route Architecture & Expo Router Wiring
// ============================================================================
test('FINAL-8: All 8 Dedicated Routes exist and are gated with MerchantRouteGate', () => {
  const routes = [
    'apps/merchant/src/app/business/account.tsx',
    'apps/merchant/src/app/business/branches/index.tsx',
    'apps/merchant/src/app/business/branches/editor.tsx',
    'apps/merchant/src/app/business/subscription.tsx',
    'apps/merchant/src/app/business/team/index.tsx',
    'apps/merchant/src/app/business/team/editor.tsx',
    'apps/merchant/src/app/complaints/index.tsx',
    'apps/merchant/src/app/complaints/details.tsx',
  ];

  for (const route of routes) {
    assert(existsSync(resolve(repoRoot, route)), `Route file missing: ${route}`);
    const content = read(route);
    assert(
      content.includes('<MerchantRouteGate') || content.includes('MerchantRouteGate'),
      `Route ${route} must be protected by MerchantRouteGate`
    );
    assert(
      content.includes('<ActiveBusinessProvider') || content.includes('ActiveBusinessProvider'),
      `Route ${route} must have ActiveBusinessProvider scope`
    );
  }
});

// ============================================================================
// 3. Bottom Navigation Functional Wiring
// ============================================================================
test('FINAL-8: Bottom navigation has active paths for businesses, complaints, and more', () => {
  const navContent = read('apps/merchant/src/features/navigation/MerchantBottomNav.tsx');
  assert(navContent.includes("'/business/branches'"), 'MerchantBottomNav must wire businesses tab to /business/branches');
  assert(navContent.includes("'/complaints'"), 'MerchantBottomNav must wire complaints tab to /complaints');
  assert(navContent.includes("'/business/account'"), 'MerchantBottomNav must wire more tab to /business/account');
  assert(!navContent.includes("tab.id === 'complaints' ? undefined"), 'Complaints tab must not be disabled');
  assert(!navContent.includes("tab.id === 'more' ? undefined"), 'More tab must not be disabled');
});

// ============================================================================
// 4. Migration SQL & Security Isolation
// ============================================================================
test('FINAL-8: Migration SQL covers profile revision media and merchant complaint RPCs with security definer', () => {
  const migrationPath = 'supabase/migrations/20261113192750_merchant_final_8_revisions_complaints.sql';
  assert(existsSync(resolve(repoRoot, migrationPath)), `Migration missing: ${migrationPath}`);
  const sql = read(migrationPath);

  // Check profile revisions support logo_url and cover_url
  assert(sql.includes('logo_url'), 'Migration must support logo_url in profile revisions');
  assert(sql.includes('cover_url'), 'Migration must support cover_url in profile revisions');

  // Check complaint RPCs
  assert(sql.includes('wow_merchant_get_complaint'), 'Migration must create wow_merchant_get_complaint');
  assert(sql.includes('wow_merchant_respond_complaint'), 'Migration must create wow_merchant_respond_complaint');
  assert(sql.includes('SECURITY DEFINER'), 'Complaint RPCs must be SECURITY DEFINER');
  assert(sql.includes('wow-complaint-evidence'), 'Evidence keys must be validated against wow-complaint-evidence bucket');
});

// ============================================================================
// 5. Typed API Exports & Customer Interactions
// ============================================================================
test('FINAL-8: @wow/api exports typed complaint queries, mutations, and models', () => {
  const apiIndex = read('packages/api/src/index.ts');
  assert(apiIndex.includes('useMerchantComplaint'), '@wow/api must export useMerchantComplaint');
  assert(apiIndex.includes('useMerchantRespondComplaint'), '@wow/api must export useMerchantRespondComplaint');

  const customerInteractions = read('packages/api/src/customer-interactions.ts');
  assert(customerInteractions.includes('getMerchantComplaint'), 'customer-interactions must provide getMerchantComplaint');
  assert(customerInteractions.includes('merchantRespondComplaint'), 'customer-interactions must provide merchantRespondComplaint');
  assert(customerInteractions.includes('MerchantComplaintDetail'), 'customer-interactions must define MerchantComplaintDetail');
});

// ============================================================================
// 6. UI Feature Components & Specification Conformance
// ============================================================================
test('FINAL-8: Feature screens enforce approved UX/UI rules and RTL layout', () => {
  const screens = [
    {
      name: 'MER-12 MerchantAccountScreen',
      path: 'apps/merchant/src/features/account/components/MerchantAccountScreen.tsx',
      tokens: ['mer12AccountMascot', 'MerchantScaffold', 'ActiveBusinessContext', 'useSubmitProfileRevision'],
    },
    {
      name: 'MER-07 MerchantBranchesScreen',
      path: 'apps/merchant/src/features/branches/components/MerchantBranchesScreen.tsx',
      tokens: ['mer07BranchesMascot', 'MerchantScaffold', 'useBusinessBranches', 'إضافة فرع'],
    },
    {
      name: 'MER-07-01 MerchantBranchEditorScreen',
      path: 'apps/merchant/src/features/branches/components/MerchantBranchEditorScreen.tsx',
      tokens: ['mer0701BranchEditorMascot', 'MerchantScaffold', 'BranchEditorForm', 'حفظ بيانات الفرع'],
    },
    {
      name: 'MER-10 MerchantSubscriptionScreen',
      path: 'apps/merchant/src/features/subscription/components/MerchantSubscriptionScreen.tsx',
      tokens: ['mer10SubscriptionMascot', 'MerchantScaffold', 'useBusinessBilling', 'نموذج الاستحقاق'],
    },
    {
      name: 'MER-11 MerchantTeamScreen',
      path: 'apps/merchant/src/features/team/components/MerchantTeamScreen.tsx',
      tokens: ['mer11TeamMascot', 'MerchantScaffold', 'useBusinessTeam', 'إضافة موظف'],
    },
    {
      name: 'MER-11-01 MerchantTeamEditorScreen',
      path: 'apps/merchant/src/features/team/components/MerchantTeamEditorScreen.tsx',
      tokens: ['mer1101TeamEditorMascot', 'MerchantScaffold', 'TeamEditorForm', 'can_draft', 'can_submit', 'can_pause', 'can_monitor'],
    },
    {
      name: 'MER-08 MerchantComplaintsScreen',
      path: 'apps/merchant/src/features/complaints/components/MerchantComplaintsScreen.tsx',
      tokens: ['mer08ComplaintsMascot', 'MerchantScaffold', 'useBusinessComplaints', 'شكاوى النشاط'],
    },
    {
      name: 'MER-09 MerchantComplaintDetailsScreen',
      path: 'apps/merchant/src/features/complaints/components/MerchantComplaintDetailsScreen.tsx',
      tokens: ['mer09ComplaintDetailsMascot', 'MerchantScaffold', 'useMerchantComplaint', 'useMerchantRespondComplaint', 'الرد الرسمي'],
    },
  ];

  for (const s of screens) {
    assert(existsSync(resolve(repoRoot, s.path)), `Feature component missing: ${s.path}`);
    const src = read(s.path);
    for (const token of s.tokens) {
      assert(src.includes(token), `${s.name} must include ${token}`);
    }
  }
});


// FINAL-8 SECURITY REGRESSION: these are static contract guards, not live RLS tests.
test('FINAL-8 SECURITY REGRESSION: merchant complaint details fail closed', () => {
  const src = read('apps/merchant/src/features/complaints/components/MerchantComplaintDetailsScreen.tsx');
  assert(src.includes('const detail: MerchantComplaintDetail | null = isSyntheticPreview'));
  assert(!src.includes('isSyntheticPreview || !serverDetail'), 'Real lookup must not fall back to a fake complaint');
  assert(src.includes('if (!detail)'), 'Missing, unauthorized, or failed lookup needs an explicit state');
  assert(src.includes('responseRequested'), 'Owner response requires an explicit request');
  assert(src.includes('requestedUpdate?.message'), 'Administration request must come from case data');
});

test('FINAL-8 SECURITY REGRESSION: complaint SQL protects identity and admin notes', () => {
  const sql = read('supabase/migrations/20261113192750_merchant_final_8_revisions_complaints.sql');
  assert(sql.includes('wow_admin_request_merchant_response'), 'Missing audited admin request RPC');
  assert(sql.includes("req.visibility='proprietor_safe'"), 'Reply demand must be proprietor-visible');
  assert(sql.includes("u.visibility='proprietor_safe'"), 'Admin-only notes must not appear in owner projection');
  assert(!sql.includes("'description', CASE WHEN v_is_owner THEN c.description"),
    'Raw customer complaint text may contain identifying information');
  assert(sql.includes('No unanswered administrative request for proprietor'),
    'Proprietor must not submit unsolicited or duplicate official responses');
});

test('FINAL-8 REGRESSION: live IDs, active staff, and eligible branch delegation', () => {
  const cases = read('apps/merchant/src/features/complaints/components/MerchantComplaintsScreen.tsx');
  assert(!cases.includes('String(idx + 1)'), 'Never invent sequential case IDs from pagination');
  assert(cases.includes('statusFilter'), 'Missing complaint status filter');
  const team = read('apps/merchant/src/features/team/components/MerchantTeamScreen.tsx');
  assert(team.includes('statusTab') && team.includes("member.status === statusTab"),
    'Active and revoked staff must be separated');
  assert(!team.includes("idx === 0 ? 'موظف المبيعات' : 'موظف سابق'"),
    'Never fabricate names for real users');
  const editor = read('apps/merchant/src/features/team/components/MerchantTeamEditorScreen.tsx');
  assert(editor.includes("branch.status === 'approved'"), 'Only eligible branches can be delegated');
  assert(editor.includes('isEditMode ? "تعديل صلاحيات الموظف" : "إضافة موظف مفوض"'),
    'Editor title must respect the actual mode');
});

test('FINAL-8 DELEGATION: scoped navigation uses a server authorization projection', () => {
  const context = read('apps/merchant/src/features/business/context/ActiveBusinessContext.tsx');
  assert(context.includes('useAccessibleMerchantBusinesses()'),
    'The merchant context must include eligible delegated activity memberships');
  assert(!context.includes('useMyBusinesses()'),
    'Owner-only business listing cannot be used as the delegated merchant navigation source');
  const api = read('packages/api/src/businesses.ts');
  assert(api.includes("wow_merchant_list_accessible_businesses"),
    'Missing delegated business API contract');
  const sql = read('supabase/migrations/20261113204859_merchant_delegate_business_scope.sql');
  for (const guard of ["m.status='active'", "br.status='approved'", "m.user_id=v_actor",
      'b.owner_user_id=v_actor', "x.owner_user_id=v_actor", 'FROM PUBLIC,anon']) {
    assert(sql.includes(guard), 'Missing delegated business RLS guard: ' + guard);
  }
});

test('FINAL-8 DELEGATION: privileged screens and account queries fail closed', () => {
  const account = read('apps/merchant/src/features/account/components/MerchantAccountScreen.tsx');
  assert(account.includes('useBusinessBilling(isOwner ? activeBusinessId : null)'));
  assert(account.includes('useBusinessTeam(isOwner ? activeBusinessId : null)'));
  assert(account.includes('useMyProfileRevisions(isOwner ? activeBusinessId : null)'));
  for (const path of [
    'apps/merchant/src/features/team/components/MerchantTeamScreen.tsx',
    'apps/merchant/src/features/subscription/components/MerchantSubscriptionScreen.tsx',
  ]) {
    const src = read(path);
    assert(src.includes('if (!isOwner && !isSyntheticPreview)'),
      path + ' is missing an explicit owner-only navigation guard');
  }
});

test('FINAL-8 BRANCHES: approved revisions and safe draft cancellation', () => {
  const src = read('apps/merchant/src/features/branches/components/MerchantBranchEditorScreen.tsx');
  assert(src.includes("initialBranch.status === 'approved'"));
  assert(src.includes('submitProfileRevision.mutateAsync'));
  assert(src.includes("initialBranch.status === 'draft'"));
  assert(src.includes("saved !== true"));
  assert(src.includes('Number.isFinite(latitude)'));
  assert(src.includes('confirmCancelOpen'));
});

test('FINAL-8 BILLING: no fabricated real plan options or duplicate pending requests', () => {
  const src = read('apps/merchant/src/features/subscription/components/MerchantSubscriptionScreen.tsx');
  assert(src.includes('useSubscriptionPlans()'));
  assert(src.includes('availablePlans.map'));
  assert(src.includes('let known = pendingPaid;'));
  assert(src.includes('known = refreshed.data.subscriptions.find'));
  assert(src.includes('known?.id ?? await requestPaidMutation.mutateAsync'));
  assert(src.includes('refreshed.data.business_id !== activeBusinessId'));
  assert(src.includes('const refreshed = await refetchBilling()'));
  assert(src.includes('paymentAlreadySubmitted'));
});

test('FINAL-8 BUSINESS SWITCH: keyed screens discard profile/media and payment drafts', () => {
  const account = read('apps/merchant/src/features/account/components/MerchantAccountScreen.tsx');
  const billing = read('apps/merchant/src/features/subscription/components/MerchantSubscriptionScreen.tsx');
  for (const [src, component] of [[account, 'MerchantAccountScreen'], [billing, 'MerchantSubscriptionScreen']]) {
    assert(src.includes(`function ${component}Content()`),
      component + ' should isolate business-scoped local state in a keyed child');
    assert(src.includes(`<${component}Content key={activeBusinessId ?? 'no-business'} />`),
      component + ' does not remount when activeBusinessId changes');
    assert(!src.includes('useEffect(() => {'),
      component + ' must not synchronously reset drafts in a React effect');
  }
  for (const guard of ['setDraftDesc(activeBusiness?.description', 'setDraftPhone(activeBusiness?.contact_phone',
    'setDraftLogo(null)', 'setDraftCover(null)']) {
    assert(account.includes(guard), 'Account draft initialization/reset guard missing: ' + guard);
  }
  for (const guard of ['useState(\'\')', 'paymentStatusLabel', 'paymentStatusDescription',
    '{paymentStatusLabel}', '{paymentStatusDescription}']) {
    assert(billing.includes(guard), 'Billing state or status guard missing: ' + guard);
  }
  assert(!billing.includes('بانتظار إثبات إداري'),
    'Billing must not use a static waiting-payment status');
  assert(!billing.includes('لا يعالج التطبيق دفعات حقيقية في هذه المعاينة'),
    'Production payment explanation must not describe preview-only behavior');
  const complaintDetails = read('apps/merchant/src/features/complaints/components/MerchantComplaintDetailsScreen.tsx');
  assert(complaintDetails.includes('function MerchantComplaintDetailsContent()'),
    'MerchantComplaintDetailsScreen should isolate reply/evidence drafts in a keyed child');
  assert(complaintDetails.includes("key={`${activeBusinessId ?? 'no-business'}:${params.complaintId ?? 'none'}`}"),
    'MerchantComplaintDetailsScreen must remount when activeBusinessId or complaintId changes');
  assert(!complaintDetails.includes('useEffect(() => {'),
    'MerchantComplaintDetailsScreen must not synchronously reset drafts in a React effect');
});

test('FINAL-8 COMPLAINT PAGINATION: every authorized case remains reachable beyond first 50', () => {
  const source = read('apps/merchant/src/features/complaints/components/MerchantComplaintsScreen.tsx');
  for (const token of [
    'pageSize = 50',
    'pageIndex * pageSize',
    'limit: pageSize + 1, offset',
    'serverComplaints.slice(0, pageSize)',
    'hasNextPage',
    "pageIndex + 1",
    "setPageIndex((prev) => prev + 1)",
    "setPageIndex((prev) => Math.max(prev - 1, 0))",
    "key={activeBusinessId ?? 'no-business'}",
  ]) assert(source.includes(token), 'Missing complaint pagination guard: ' + token);
});


test('WOW-BATCH-01: merchant reply prevents duplicate upload and consumes only the completed request', async () => {
  const source = read('apps/merchant/src/features/complaints/components/MerchantComplaintDetailsScreen.tsx');
  const start = source.indexOf('  const handleSendResponse = async () => {');
  const end = source.indexOf('  const isClosed =', start);
  assert(start >= 0 && end > start, 'Locate real merchant reply handler');
  assert.match(source, /const submissionLock = useRef\(false\)/);
  const ts = require(require.resolve('typescript', { paths: [resolve(repoRoot, 'apps/merchant')] }));
  const compiled = ts.transpileModule(source.slice(start, end), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const noop = () => {};
  const calls = [];
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const lock = { current: false };
  const completed = { current: null };
  const make = (requestId, { fail = false, preview = false, message = 'merchant explanation' } = {}) => {
    const args = {
      complaintId: 'case', canRespond: true, submitting: false, requestedUpdate: { id: requestId },
      submissionLock: lock, completedRequest: completed, setCompletedRequestId: noop,
      setSubmitting: noop, setSendError: noop, setSendSuccess: noop, isSyntheticPreview: preview,
      setConfirmModalOpen: noop, setResponseMessage: noop, setSubmissionPhase: noop, setEvidenceFiles: noop,
      evidenceFiles: [{ bytes: [1], mimeType: 'image/png' }],
      uploadEvidenceMutation: { mutateAsync: async () => { calls.push('upload'); await pending; return { key: 'synthetic' }; } },
      respondMutation: { mutateAsync: async () => { calls.push('reply'); if (fail) throw Error('synthetic failure'); } },
      responseMessage: message, refetchDetail: noop,
    };
    return new Function(...Object.keys(args), compiled + '\nreturn handleSendResponse;')(...Object.values(args));
  };
  const h = make('request-1');
  const a = h();
  const b = h();
  try { assert.deepEqual(calls, ['upload']); assert.equal(lock.current, true); }
  finally { release(); await Promise.all([a, b]); }
  assert.deepEqual(calls, ['upload', 'reply']);
  assert.equal(completed.current, 'request-1');
  assert.equal(lock.current, false);
  await h();
  assert.deepEqual(calls, ['upload', 'reply'], 'A confirmed request must not resend even with a stale closure');
  await make('request-2', { fail: true })();
  assert.equal(lock.current, false);
  assert.equal(completed.current, 'request-1', 'Failure cannot consume the new request');
  await make('request-2')();
  assert.equal(completed.current, 'request-2', 'A new request remains answerable');
  assert.deepEqual(calls, ['upload', 'reply', 'upload', 'reply', 'upload', 'reply']);
  await make('request-3', { message: 'x' })();
  await make('request-3', { preview: true })();
  assert.equal(calls.length, 6, 'Invalid and preview submissions do not write');
});


test('WOW-BATCH-01: merchant team, billing and profile writes lock synchronous duplicate submissions', async () => {
  const paths = [
    ['team/components/MerchantTeamEditorScreen.tsx', 'handleSave', ['grant']],
    ['subscription/components/MerchantSubscriptionScreen.tsx', 'handleExecuteAction', ['subscription', 'payment']],
    ['account/components/MerchantAccountScreen.tsx', 'handleSubmitRevision', ['logo', 'revision']],
  ];
  const ts = require(require.resolve('typescript', { paths: [resolve(repoRoot, 'apps/merchant')] }));
  const noop = () => {};
  for (const [index, [path, handler, expected]] of paths.entries()) {
    const source = read('apps/merchant/src/features/' + path);
    const start = source.indexOf('  const ' + handler + ' = async () => {');
    const end = source.indexOf('\n  };', start) + 5;
    assert(start >= 0 && end > start, 'Locate actual handler: ' + handler);
    assert.match(source, /const submissionStatus = useRef</);
    const compiled = ts.transpileModule(source.slice(start, end), {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const calls = [];
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const lock = { current: 'idle' };
    let fail = false;
    const mut = (name, result) => ({ mutateAsync: async () => {
      calls.push(name);
      await pending;
      if (fail) throw Error('synthetic failure');
      return result;
    } });
    const args = [
      { saving: false, isEditMode: false, initialMember: null, employeeIdentifier: 'user_test',
        isSyntheticPreview: false, selectedBranchIds: ['b'], availableBranches: [{ id: 'b', status: 'approved' }],
        confirmedScope: true, businessId: 'biz', setFormError: noop, setFormSuccess: noop,
        setSaving: noop, setTimeout: noop, onBack: noop, setAccessMutation: mut('grant', 'ok'),
        canDraft: true, canSubmit: false, canMonitor: true, canPause: false },
      { submitting: false, isOwner: true, activeBusinessId: 'biz', isSyntheticPreview: false,
        billingLoading: false, billingError: null, billing: {}, hasTrial: true, pendingPaid: null,
        plansLoading: false, plansError: null, selectedPlanAvailable: true, setSubmitting: noop,
        setActionSuccess: noop, setActionError: noop, setTimeout: noop, setRequestModalOpen: noop,
        isPaidActive: false, activateTrialMutation: mut('trial', 'trial'), paymentAlreadySubmitted: false,
        selectedPlan: 'BASIC', requestPaidMutation: mut('subscription', 'sub'),
        acknowledgedRequest: { current: null }, paymentUnconfirmed: { current: false },
        refetchBilling: async () => ({ isError: false, data: { business_id: 'biz', subscriptions: [], payments: [] } }),
        paymentRef: 'synthetic reference', submitPaymentMutation: mut('payment', 'payment') },
      { activeBusinessId: 'biz', isOwner: true, submittingRev: false, setSubmittingRev: noop,
        setRevSuccessMsg: noop, setRevErrorMsg: noop, isSyntheticPreview: false, setTimeout: noop,
        setEditModalOpen: noop, draftDesc: 'desc', draftPhone: 'phone',
        draftLogo: { bytes: [1], mimeType: 'image/png' }, draftCover: null, setUploadingMedia: noop,
        mediaUploadMutation: mut('logo', { key: 'synthetic' }), setDraftLogo: noop,
        setDraftCover: noop, submitRevisionMutation: mut('revision', 'rev') },
    ][index];
    args.submissionStatus = lock;
    const h = new Function(...Object.keys(args), compiled + '\nreturn ' + handler + ';')(...Object.values(args));
    const a = h(), b = h();
    try { assert.deepEqual(calls, [expected[0]], handler); assert.equal(lock.current, 'pending'); }
    finally { release(); await Promise.all([a, b]); }
    assert.deepEqual(calls, expected);
    assert.equal(lock.current, 'success');
    await h();
    assert.deepEqual(calls, expected, 'Stale success closure cannot dispatch another write: ' + handler);
    lock.current = 'idle'; fail = true;
    await h();
    assert.equal(lock.current, 'idle', 'Failed operation permits retry: ' + handler);
    fail = false;
    const before = calls.length;
    await h();
    assert.deepEqual(calls.slice(before), expected);
    assert.equal(lock.current, 'success');
  }
});


test('WOW-BATCH-01: revoke confirmation dispatches once, blocks stale success and allows a failed retry', async () => {
  const source = read('apps/merchant/src/features/team/components/MerchantTeamScreen.tsx');
  const start = source.indexOf('  const handleConfirmRevoke = async () => {');
  const end = source.indexOf('\n  };', start) + 5;
  assert(start >= 0 && end > start);
  const code = source.slice(start, end).replace(/catch \(err: unknown\)/g, 'catch (err)');
  const noop = () => {};
  let calls = 0, release, fail = false;
  const pending = new Promise(resolve => { release = resolve; });
  const lock = { current: 'idle' };
  const args = { targetMember: { user_id: 'user_Test', role: 'employee', status: 'active' },
    activeBusinessId: 'biz', isOwner: true, isSyntheticPreview: false, revokeModalOpen: true,
    revokeStatus: lock, setRevoking: noop, setRevokeSuccess: noop, setRevokeError: noop,
    setTimeout: noop, setRevokeModalOpen: noop,
    setAccessMutation: { mutateAsync: async () => { calls++; await pending; if (fail) throw Error('synthetic'); } } };
  const make = changes => { const a = { ...args, ...changes }; return new Function(...Object.keys(a), code + '\nreturn handleConfirmRevoke;')(...Object.values(a)); };
  const h = make({});
  const a = h(), b = h();
  try { assert.equal(calls, 1); assert.equal(lock.current, 'pending'); }
  finally { release(); await Promise.all([a,b]); }
  await h(); assert.equal(calls, 1); assert.equal(lock.current, 'success');
  lock.current = 'idle'; fail = true; await h(); assert.equal(lock.current, 'idle');
  fail = false; await h(); assert.equal(calls, 3); assert.equal(lock.current, 'success');
  lock.current = 'idle';
  await make({isOwner:false})(); await make({revokeModalOpen:false})(); await make({targetMember:{role:'employee',status:'revoked'}})();
  assert.equal(calls, 3);
  assert.match(source, /MerchantTeamScreenContent key=\{activeBusinessId/);
});

test('WOW-BATCH-01: acknowledged branch save cannot submit another revision from stale confirmation', async () => {
  const source = read('apps/merchant/src/features/branches/components/MerchantBranchEditorScreen.tsx');
  const start=source.indexOf('  const handleSave = async () => {'), end=source.indexOf('\n  };',start)+5;
  assert(start>=0&&end>start);
  const code=source.slice(start,end).replace(/catch \(err: unknown\)/g,'catch (err)');
  const noop=()=>{};
  let count=0,fail=false;
  const committed={current:false},busy={current:false};
  const args={saving:false,busy,committed,name:'Branch',city:'City',addressLine:'Test address',district:'',lat:'',lon:'',
    isEditMode:true,branchId:'br',initialBranch:{status:'approved'},businessId:'biz',setFormError:noop,setFormSuccess:noop,
    setSaving:noop,isSyntheticPreview:false,setTimeout:noop,onBack:noop,businessApproved:true,onReview:noop,
    submitProfileRevision:{mutateAsync:async()=>{count++;if(fail)throw Error('synthetic');}},
    updateBranchMutation:{mutateAsync:async()=>true},createdBranchId:{current:null},createBranchMutation:{mutateAsync:async()=>{throw Error('unexpected');}}};
  const h=new Function(...Object.keys(args),code+'\nreturn handleSave;')(...Object.values(args));
  fail=true;await h();assert.equal(committed.current,false);assert.equal(busy.current,false);
  fail=false;await Promise.all([h(),h()]);await h();assert.equal(count,2);assert.equal(committed.current,true);
});

test('WOW-BATCH-01: partial billing success reconciles before retry, preserving exact subscription and avoiding a recorded payment', async () => {
  const source=read('apps/merchant/src/features/subscription/components/MerchantSubscriptionScreen.tsx');
  const start=source.indexOf('  const handleExecuteAction = async () => {'),end=source.indexOf('\n  };',start)+5;
  assert(start>=0&&end>start);
  const code=source.slice(start,end).replace(/catch \(err: unknown\)/g,'catch (err)');
  const noop=()=>{};
  for(const scenario of ['payment-failed','payment-committed','request-committed','refresh-failed','wrong-business']){
    const calls=[],lock={current:'idle'},acknowledgedRequest={current:null},paymentUnconfirmed={current:false};
    let stored=null,payments=[],first=true;
    const args={submitting:false,submissionStatus:lock,isOwner:true,activeBusinessId:'biz',isSyntheticPreview:false,
      billingLoading:false,billingError:null,billing:{},hasTrial:true,pendingPaid:null,plansLoading:false,plansError:null,selectedPlanAvailable:true,
      setSubmitting:noop,setActionSuccess:noop,setActionError:noop,setTimeout:noop,setRequestModalOpen:noop,isPaidActive:false,activateTrialMutation:{mutateAsync:noop},
      paymentAlreadySubmitted:false,selectedPlan:'BASIC',paymentRef:'synthetic',acknowledgedRequest,paymentUnconfirmed,
      requestPaidMutation:{mutateAsync:async()=>{calls.push('request');stored={id:'sub',kind:'paid',status:'pending',plan_snapshot:{code:'BASIC'}};if(scenario==='request-committed')throw Error('lost response');return 'sub';}},
      submitPaymentMutation:{mutateAsync:async input=>{calls.push('payment:'+input.subscriptionId);if(first){if(scenario==='payment-committed')payments=[{subscription_id:'sub',status:'submitted'}];throw Error('lost response');}return 'pay';}},
      refetchBilling:async()=>{calls.push('refresh');return {isError:scenario==='refresh-failed',data:{business_id:scenario==='wrong-business'?'other':'biz',subscriptions:stored?[stored]:[],payments}};}};
    const h=new Function(...Object.keys(args),code+'\nreturn handleExecuteAction;')(...Object.values(args));
    await h();first=false;await h();
    assert.equal(calls.filter(x=>x==='request').length,1,scenario);
    assert.equal(calls.filter(x=>x==='refresh').length,1,scenario);
    assert.equal(calls.filter(x=>x==='payment:sub').length,scenario==='payment-failed'?2:scenario==='request-committed'?1:1,scenario);
    if(scenario==='payment-failed'||scenario==='request-committed')assert.equal(lock.current,'success');
    else assert.equal(lock.current,'idle');
  }
});


test('WOW-BATCH-01: latest rejected revision stays selectable without substituting historical approvals or wrong scope', () => {
  const ts=require(require.resolve('typescript',{paths:[resolve(repoRoot,'apps/merchant')]}));
  const h={};
  new Function('exports',ts.transpileModule(read('apps/merchant/src/features/offers/offer-detail-versions.ts'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText)(h);
  const base={business_id:'biz',offer_id:'offer'};
  const older={...base,id:'v1',version_no:1,review_status:'approved'};
  const approved={...base,id:'v2',version_no:2,review_status:'approved'};
  const rejected={...base,id:'v3',version_no:3,review_status:'rejected'};
  const pending={...base,id:'v4',version_no:4,review_status:'pending'};
  const draft={...base,id:'v5',version_no:5,review_status:'draft'};
  const select=(rows,current='v2')=>h.selectOfferDetailVersions(rows,'biz','offer',current);
  assert.deepEqual(select([older,rejected,approved]),{publishedVersion:approved,pendingVersion:rejected});
  assert.deepEqual(select([older,rejected,approved,pending]),{publishedVersion:approved,pendingVersion:pending});
  assert.deepEqual(select([older,rejected,approved,draft]),{publishedVersion:approved,pendingVersion:draft});
  assert.deepEqual(select([older,approved,{...rejected,business_id:'other'},{...pending,offer_id:'other'}]),{publishedVersion:approved,pendingVersion:null});
  assert.deepEqual(select([older,approved],'missing'),{publishedVersion:null,pendingVersion:null});
  assert.deepEqual(select([older,approved,{...rejected,id:'old-rejection',version_no:1}]),{publishedVersion:approved,pendingVersion:null});
  assert.deepEqual(select([rejected],null),{publishedVersion:null,pendingVersion:rejected});
  assert.equal(h.offerRevisionReviewStatus('rejected','needs_info'),'needs_changes');
  assert.equal(h.offerRevisionReviewStatus('rejected','rejected'),'rejected');
  assert.equal(h.offerRevisionReviewStatus('rejected',null),'rejected');
  assert.equal(h.offerRevisionReviewStatus('approved','needs_info'),'approved');
  assert.equal(h.offerRevisionReviewStatus(null,null),'unknown');
  const screen=read('apps/merchant/src/features/offers/components/OfferDetailsScreen.tsx');
  assert.match(screen,/item.id === offerId && item.business_id === effectiveBusinessId/);
  assert.match(screen,/selectOfferDetailVersions\(/);
  assert.match(screen,/offerRevisionReviewStatus\(activeVersion\?\.review_status/);
  assert.match(screen,/reviewNotesQuery\.isError/);
  assert.match(screen,/reviewNotesQuery\.isPending/);
  assert.match(screen,/!scopeReady \|\| !activeVersion/);
  assert.match(screen,/النسخة التي لم تعتمد/);
  assert.match(screen,/إعادة تحميل ملاحظات المراجعة/);
});
