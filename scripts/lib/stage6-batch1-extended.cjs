'use strict';
// Extended Stage 6 Batch 1 verification helpers:
// 1. Positive idempotent upload/get/sign/expiry + cross-role isolation across all 4 writable
//    Storage buckets (plus wow-payment-proofs reservation enforcement) with zero DELETE.
// 2. Full 12-role W00-W09 workflow, conflict-of-interest, pause, and privacy matrix over real HTTP RPCs.
const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const { resolveStorageSignedUrl } = require('./resolve-storage-signed-url.cjs');
const {
  storageError,
  assertStorageDenied,
  assertHiddenStorageList,
  runStorageChecks,
} = require('./stage6-retained-storage.cjs');

const PROJECT = 'https://jfqmdnffqwkqevdhmtfi.supabase.co';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLERK_ID_RE = /^user_[A-Za-z0-9]+$/;

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
  'hex'
);
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'
);

function assertDevIds({ project, businessId, offerVersionId, complaintId, actorIds }) {
  assert.equal(new URL(project).origin, PROJECT, 'Only approved Development Supabase is permitted');
  assert.equal(businessId, '6b092933-1b0e-4db8-91ec-e14733353736', 'Only approved retained QA business is permitted');
  for (const [label, id] of [
    ['businessId', businessId],
    ['offerVersionId', offerVersionId],
    ['complaintId', complaintId],
  ]) {
    if (id !== undefined) assert.match(String(id), UUID_RE, 'Invalid UUID for ' + label);
  }
  for (const [role, id] of Object.entries(actorIds || {})) {
    if (id !== undefined) assert.match(String(id), CLERK_ID_RE, 'Invalid Clerk subject ID for ' + role);
  }
}

// Public run identifier only; do not derive probe filenames from private fixture data.
function createProbeKeyFactory(runNamespace) {
  if (runNamespace !== undefined && !/^\d{1,24}:\d{1,8}$/.test(runNamespace)) {
    throw Error('Invalid QA run namespace');
  }
  const prefix = runNamespace === undefined
    ? randomBytes(12).toString('hex')
    : createHash('sha256').update('wow-qa-probe-v1:' + runNamespace).digest('hex').slice(0, 24);
  let serial = 0;
  return (key) => {
    if (!/[0-9a-f]{48}(?=\.[a-z]+$)/.test(key)) throw Error('Invalid QA probe key');
    // Stable per attempt, unique for every planned probe; prefix permits exact
    // metadata reconciliation even if the HTTP request times out or CI is cancelled.
    serial += 1;
    return key.replace(/[0-9a-f]{48}(?=\.[a-z]+$)/, prefix + serial.toString(16).padStart(24, '0'));
  };
}

async function assertUploadDenied(response, label, guest = false) {
  assert.equal(response.ok, false, label + ' unexpectedly allowed');
  const detail = await storageError(response);
  assert.ok(!detail.conflict && !detail.missing && !detail.bucketNotPublic && !detail.invalidMime &&
    [400, 401, 403].includes(response.status) && (detail.forbidden || (guest && detail.authRequired)),
    label + ' must be a permission denial, not a missing/duplicate/invalid object HTTP ' + response.status);
}

async function ensureRetainedObject({ request, base, bucket, key, actor, bytes, contentType, exact }) {
  let res = await request(actor, `${base}authenticated/${bucket}/${key}`, { method: 'GET' });
  let created = false;
  if (!res.ok) {
    const detail = await storageError(res);
    assert.ok(
      (res.status === 404 || res.status === 400) && detail.missing,
      `${bucket} preflight read failed HTTP ${res.status}`
    );
    const uploaded = await request(actor, `${base}${bucket}/${key}`, {
      method: 'POST',
      bytes,
      contentType,
    });
    if (!uploaded.ok) {
      const err = await storageError(uploaded);
      assert.ok(
        [400, 409].includes(uploaded.status) && err.conflict,
        `${bucket} immutable upload failed HTTP ${uploaded.status}`
      );
    } else {
      created = true;
    }
    res = await request(actor, `${base}authenticated/${bucket}/${key}`, { method: 'GET' });
  }
  await exact(res, `${bucket} ${actor} reserved object`);
  return { created };
}

/**
 * Verifies real idempotent upload -> authenticated read -> sign -> download -> expiry
 * and cross-role denial across the remaining writable buckets + reserved bucket.
 */
async function verifyExtendedWritableStorage({
  project,
  businessId,
  draftVersionId,
  openComplaintId,
  actors, // { owner, empAssigned, empUnassigned, empRevoked, custA, custB, nonowner, admReviewer, admConflict, admViewer }
  request,
  download,
  probeNamespace,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  assertDevIds({
    project,
    businessId,
    offerVersionId: draftVersionId,
    complaintId: openComplaintId,
    actorIds: actors,
  });

  const base = '/storage/v1/object/';
  const hex = '7c'.repeat(24);
  const objects = [
    {
      name: 'business-media',
      bucket: 'wow-business-media',
      key: `${businessId}/${actors.owner}/${hex}.png`,
      bytes: PNG,
      contentType: 'image/png',
      uploader: 'owner',
      allowedReaders: ['owner', 'admReviewer'],
      deniedReaders: ['empAssigned', 'empUnassigned', 'empRevoked', 'nonowner', 'admConflict', 'admViewer', 'guest'],
      deniedUploaders: ['empAssigned', 'nonowner', 'admReviewer', 'guest'],
    },
    {
      name: 'offer-media',
      bucket: 'wow-offer-media',
      key: `${businessId}/${draftVersionId}/${actors.empAssigned}/${hex}.png`,
      bytes: PNG,
      contentType: 'image/png',
      uploader: 'empAssigned',
      allowedReaders: ['empAssigned', 'owner', 'admReviewer'],
      deniedReaders: ['empUnassigned', 'empRevoked', 'nonowner', 'admConflict', 'admViewer', 'custA', 'guest'],
      deniedUploaders: ['empUnassigned', 'empRevoked', 'nonowner', 'custA', 'guest'],
    },
    {
      name: 'offer-verification-evidence',
      bucket: 'wow-verification-evidence',
      key: `offer-verifications/${businessId}/${actors.empAssigned}/${hex}.pdf`,
      bytes: PDF,
      contentType: 'application/pdf',
      uploader: 'empAssigned',
      // Only uploader (+ owner when referenced in offer_evidence_drafts, + independent reviewer when referenced)
      allowedReaders: ['empAssigned'],
      deniedReaders: ['empUnassigned', 'empRevoked', 'nonowner', 'admConflict', 'admViewer', 'custA', 'guest'],
      deniedUploaders: ['empUnassigned', 'empRevoked', 'nonowner', 'custA', 'guest'],
    },
    {
      name: 'complaint-customer-evidence',
      bucket: 'wow-complaint-evidence',
      key: `complaints/${actors.custA}/${openComplaintId}/${hex}.pdf`,
      bytes: PDF,
      contentType: 'application/pdf',
      uploader: 'custA',
      allowedReaders: ['custA', 'admReviewer'],
      // Merchant owner must NEVER download customer's private complaint evidence.
      deniedReaders: ['custB', 'owner', 'empAssigned', 'admConflict', 'admViewer', 'guest'],
      deniedUploaders: ['custB', 'empAssigned', 'guest'],
    },
    {
      name: 'complaint-merchant-reply-evidence',
      bucket: 'wow-complaint-evidence',
      key: `complaints/${actors.owner}/${openComplaintId}/${'7d'.repeat(24)}.pdf`,
      bytes: PDF,
      contentType: 'application/pdf',
      uploader: 'owner',
      allowedReaders: ['owner', 'admReviewer'],
      // Customer must NEVER download merchant's private response evidence.
      deniedReaders: ['custA', 'custB', 'empAssigned', 'admConflict', 'admViewer', 'guest'],
      deniedUploaders: ['empAssigned', 'nonowner', 'custB', 'guest'],
    },
  ];

  const createdKeys = [];
  const checks = [];
  const nextProbeKey = createProbeKeyFactory(probeNamespace);

  for (const obj of objects) {
    const exact = async (response, label) => {
      assert.equal(response.ok, true, `${label} HTTP ${response.status}`);
      assert.ok(Buffer.from(await response.arrayBuffer()).equals(obj.bytes), `${label} unexpected bytes`);
    };

    const { created } = await ensureRetainedObject({
      request,
      base,
      bucket: obj.bucket,
      key: obj.key,
      actor: obj.uploader,
      bytes: obj.bytes,
      contentType: obj.contentType,
      exact,
    });
    createdKeys.push({ bucket: obj.bucket, key: obj.key, created });

    const sign = (actor, seconds) =>
      request(actor, `${base}sign/${obj.bucket}/${obj.key}`, {
        method: 'POST',
        json: { expiresIn: seconds },
      });

    checks.push([
      `${obj.name} guest public read denied`,
      async () =>
        assertStorageDenied(
          await request('guest', `${base}public/${obj.bucket}/${obj.key}`, { method: 'GET' }),
          `${obj.name} public URL`,
          { guest: true, publicEndpoint: true }
        ),
    ]);

    const filename = obj.key.split('/').pop();
    const prefix = obj.key.slice(0, -filename.length - 1);
    for (const listActor of [obj.uploader, 'nonowner', 'guest']) {
      if (!actors[listActor] && listActor !== 'guest') continue;
      checks.push([
        `${obj.name} ${listActor} listing hidden`,
        () =>
          assertHiddenStorageList(
            (a) => request(a, `${base}list/${obj.bucket}`, { method: 'POST', json: { prefix, limit: 50, offset: 0, search: filename } }),
            listActor
          ),
      ]);
    }

    for (const reader of obj.allowedReaders) {
      if (!actors[reader]) continue;
      checks.push([
        `${obj.name} ${reader} signed read+download`,
        async () => {
          await exact(await request(reader, `${base}authenticated/${obj.bucket}/${obj.key}`, { method: 'GET' }), `${obj.name} ${reader} read`);
          const sRes = await sign(reader, 30);
          assert.equal(sRes.ok, true, `${obj.name} ${reader} signing HTTP ${sRes.status}`);
          const data = await sRes.json();
          const url = resolveStorageSignedUrl(data.signedURL || data.signedUrl, project, obj.bucket, obj.key);
          await exact(await download(url), `${obj.name} ${reader} download`);
        },
      ]);
    }

    for (const deniedActor of obj.deniedReaders) {
      if (deniedActor !== 'guest' && !actors[deniedActor]) continue;
      const isGuest = deniedActor === 'guest';
      checks.push(
        [
          `${obj.name} ${deniedActor} read denied`,
          async () =>
            assertStorageDenied(
              await request(deniedActor, `${base}authenticated/${obj.bucket}/${obj.key}`, { method: 'GET' }),
              `${obj.name} ${deniedActor} read`,
              { guest: isGuest }
            ),
        ],
        [
          `${obj.name} ${deniedActor} sign denied`,
          async () =>
            assertStorageDenied(await sign(deniedActor, 30), `${obj.name} ${deniedActor} sign`, { guest: isGuest }),
        ]
      );
    }

    for (const deniedUploader of obj.deniedUploaders) {
      if (deniedUploader !== 'guest' && !actors[deniedUploader]) continue;
      const isGuest = deniedUploader === 'guest';
      const probeKey = nextProbeKey(obj.key);
      checks.push([
        `${obj.name} ${deniedUploader} upload denied`,
        async () => {
          // Never probe a retained positive object: a duplicate conflict is not authorization evidence.
          await assertUploadDenied(
            await request(deniedUploader, `${base}${obj.bucket}/${probeKey}`, {
              method: 'POST',
              bytes: obj.bytes,
              contentType: obj.contentType,
            }),
            `${obj.name} ${deniedUploader} upload`,
            isGuest
          );
        },
      ]);
    }
  }

  // Verify expiry once on wow-offer-media (short-lived signed URL check).
  checks.push([
    'wow-offer-media unused signed URL expiry',
    async () => {
      const offerObj = objects.find((o) => o.bucket === 'wow-offer-media');
      const sRes = await request('empAssigned', `${base}sign/${offerObj.bucket}/${offerObj.key}`, {
        method: 'POST',
        json: { expiresIn: 5 },
      });
      assert.equal(sRes.ok, true, `wow-offer-media expiry sign HTTP ${sRes.status}`);
      const data = await sRes.json();
      const url = resolveStorageSignedUrl(data.signedURL || data.signedUrl, project, offerObj.bucket, offerObj.key);
      await sleep(15000);
      await assertStorageDenied(await download(url), 'wow-offer-media expired signed URL', { expiry: true });
    },
  ]);

  // Verify reserved wow-payment-proofs remains completely closed across all roles.
  for (const actor of ['owner', 'admReviewer', 'custA', 'guest']) {
    if (actor !== 'guest' && !actors[actor]) continue;
    const isGuest = actor === 'guest';
    const pk = nextProbeKey(`payment-proofs/${businessId}/${actors.owner}/${'00'.repeat(24)}.pdf`);
    checks.push([
      `wow-payment-proofs ${actor} upload denied`,
      async () =>
        assertUploadDenied(
          await request(actor, `${base}wow-payment-proofs/${pk}`, {
            method: 'POST',
            bytes: PDF,
            contentType: 'application/pdf',
          }),
          `payment proof ${actor} upload`,
          isGuest
        ),
    ]);
  }

  await runStorageChecks(checks);
  return { createdKeys, totalChecks: checks.length };
}

function assertPrivilegeDenied(res, label) {
  assert.equal(res.ok, false, `SECURITY: ${label} unexpectedly succeeded`);
  assert.ok(
    [401, 403].includes(res.status) && String(res.code) === '42501',
    `${label} denied for unexpected reason HTTP ${res.status} code ${String(res.code)}`
  );
}

/**
 * Verifies W00-W09 authorization, conflict-of-interest, pause/availability, privacy redaction,
 * and suspended/revoked/viewer/unassigned boundaries via official RPCs only.
 */
async function verifyExtendedRoleAndWorkflowMatrix({ fixtures, rpcResult }) {
  const {
    bizA,
    bizB,
    brA1,
    brA2,
    publishedOfferId,
    pendingOfferVersionId,
    pendingVerificationId,
    openComplaintId,
    confidentialMarker,
    pendingPaymentId,
  } = fixtures;

  const passed = [];

  // 1. Conflicted reviewer must be denied on representative draft, offer decision, verification, complaint, and payment on bizA.
  assertPrivilegeDenied(
    await rpcResult('admConflict', 'wow_get_business_representative_draft', { p_business_id: bizA }),
    'admConflict representative draft read'
  );
  assertPrivilegeDenied(
    await rpcResult('admConflict', 'wow_admin_decide_offer', {
      p_version_id: pendingOfferVersionId,
      p_decision: 'rejected',
      p_reason: 'Conflict refusal probe',
    }),
    'admConflict offer decision'
  );
  assertPrivilegeDenied(
    await rpcResult('admConflict', 'wow_admin_decide_business_verification_checked', {
      p_verification_id: pendingVerificationId,
      p_decision: 'rejected',
      p_reason: 'Conflict verification probe',
      p_expected_submission_id: null,
      p_expected_evidence_refs: null,
    }),
    'admConflict verification decision'
  );
  assertPrivilegeDenied(
    await rpcResult('admConflict', 'wow_admin_update_complaint', {
      p_complaint_id: openComplaintId,
      p_status: 'investigating',
      p_note: 'Conflict complaint note',
      p_public_outcome: null,
    }),
    'admConflict complaint update'
  );
  passed.push('conflict-reviewer-isolation');

  // 2. Viewer can read effective role='viewer' & read queues, denied all review/admin mutations.
  const viewerRole = await rpcResult('admViewer', 'wow_admin_get_effective_role', {});
  assert.equal(viewerRole.ok, true, 'viewer role RPC failed');
  assert.equal(viewerRole.data, 'viewer');
  assertPrivilegeDenied(
    await rpcResult('admViewer', 'wow_admin_decide_offer', {
      p_version_id: pendingOfferVersionId,
      p_decision: 'rejected',
      p_reason: 'Viewer write attempt',
    }),
    'admViewer offer write'
  );
  if (pendingPaymentId) {
    assertPrivilegeDenied(
      await rpcResult('admViewer', 'wow_admin_decide_subscription_payment', {
        p_payment_id: pendingPaymentId,
        p_approve: false,
        p_note: 'Viewer payment rejection attempt',
      }),
      'admViewer payment write'
    );
  }
  passed.push('viewer-read-only-enforced');

  // 3. Revoked, zero-perm, and unassigned-branch employees denied mutations outside scope.
  for (const empActor of ['empRevoked', 'empZero']) {
    assertPrivilegeDenied(
      await rpcResult(empActor, 'wow_create_offer', { p_business_id: bizA }),
      `${empActor} create offer`
    );
  }
  const unassignedOffer = await rpcResult('empUnassigned', 'wow_create_offer', { p_business_id: bizA });
  assert.equal(unassignedOffer.ok, true, 'Assigned-to-other-branch employee must be able to create a scoped draft');
  assert.match(String(unassignedOffer.data), UUID_RE, 'Expected created draft identifier');
  {
    // empUnassigned has brA2 only; saving a draft targeting brA1 MUST be denied (42501).
    assertPrivilegeDenied(
      await rpcResult('empUnassigned', 'wow_save_offer_draft', {
        p_offer_id: unassignedOffer.data,
        p_payload: {
          title: 'Cross-Branch Attempt',
          offer_kind: 'product',
          items: [{ item_type: 'product', name: 'Test item' }],
          branches: [brA1],
        },
      }),
      'empUnassigned draft targeting unassigned brA1'
    );
  }
  assertPrivilegeDenied(
    await rpcResult('empAssigned', 'wow_set_business_pause', { p_business_id: bizA, p_pause: true }),
    'empAssigned non-owner business pause'
  );
  if (brA2) {
    assertPrivilegeDenied(
      await rpcResult('empAssigned', 'wow_set_branch_pause', { p_branch_id: brA2, p_pause: true }),
      'empAssigned unassigned branch pause'
    );
  }
  passed.push('employee-revoked-zero-branch-isolation');

  // 4. Customer isolation & complaint privacy redaction.
  const myComplaintsB = await rpcResult('custB', 'wow_get_my_complaints', { p_limit: 50, p_offset: 0 });
  assert.equal(myComplaintsB.ok, true);
  assert.ok(Array.isArray(myComplaintsB.data), 'Customer complaint list must be an array');
  const myComplaintsA = await rpcResult('custA', 'wow_get_my_complaints', { p_limit: 50, p_offset: 0 });
  assert.equal(myComplaintsA.ok, true);
  assert.ok(Array.isArray(myComplaintsA.data) && myComplaintsA.data.some(c => c.id === openComplaintId), 'Customer A must see the actual fixture complaint');
  assert.equal(
    (myComplaintsB.data || []).some((c) => c.id === openComplaintId),
    false,
    'SECURITY: custB saw custA complaint'
  );
  const merchantCmp = await rpcResult('owner', 'wow_merchant_get_complaint', { p_complaint_id: openComplaintId });
  assert.equal(merchantCmp.ok, true, 'owner failed reading sanitized complaint projection');
  assert.equal(merchantCmp.data?.id, openComplaintId, 'Merchant must read the intended complaint, not null or an unrelated row');
  const serializedCmp = JSON.stringify(merchantCmp.data);
  assert.equal(
    Object.prototype.hasOwnProperty.call(merchantCmp.data || {}, 'user_id'),
    false,
    'SECURITY: complaint leaked customer user_id to merchant'
  );
  if (confidentialMarker) {
    assert.equal(
      serializedCmp.includes(confidentialMarker),
      false,
      'SECURITY: complaint leaked confidential customer description marker to merchant'
    );
  }
  passed.push('w08-privacy-redaction-and-cross-customer-isolation');

  // 5. Suspended actor denied all authenticated endpoints.
  for (const [fn, args] of [
    ['wow_merchant_list_accessible_businesses', {}],
    ['wow_get_my_complaints', { p_limit: 1, p_offset: 0 }],
    ['wow_rate_offer', { p_offer_id: publishedOfferId, p_conformity: 'matches', p_experience_stars: 5 }],
  ]) {
    assertPrivilegeDenied(await rpcResult('userSuspended', fn, args), `userSuspended ${fn}`);
  }
  passed.push('suspended-actor-denials');

  // 6. Owner business B cannot mutate business A's team, branches, or billing.
  assertPrivilegeDenied(
    await rpcResult('nonowner', 'wow_get_business_billing', { p_business_id: bizA }),
    'nonowner read bizA billing'
  );
  assertPrivilegeDenied(
    await rpcResult('nonowner', 'wow_create_branch', {
      p_business_id: bizA,
      p_name: 'Forbidden',
      p_city: 'Aden',
      p_address_line: 'Forbidden address line',
    }),
    'nonowner create branch in bizA'
  );
  assertPrivilegeDenied(
    await rpcResult('owner', 'wow_get_business_billing', { p_business_id: bizB }),
    'owner read bizB billing'
  );
  passed.push('cross-business-owner-boundaries');

  return { passed };
}

module.exports = {
  PNG,
  PDF,
  ensureRetainedObject,
  createProbeKeyFactory,
  assertUploadDenied,
  verifyExtendedWritableStorage,
  verifyExtendedRoleAndWorkflowMatrix,
};
