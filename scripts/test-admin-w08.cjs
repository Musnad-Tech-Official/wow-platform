'use strict';
// W08 first tranche: admin queue/read-only detail contract. Authenticated
// reviewer writes and private evidence are separate acceptance gates.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const root = resolve(__dirname, '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

test('W08 administrative routes are protected and validate complaint identifiers', () => {
  for (const p of ['complaints.tsx', 'ratings.tsx', 'complaints/[id].tsx']) {
    const s = read('apps/admin/src/app/' + p);
    assert.match(s, /W06GuardedPage/);
  }
  const detail = read('apps/admin/src/app/complaints/[id].tsx');
  assert.match(detail, /\[0-9a-f\]/);
  assert.match(detail, /معرّف الشكوى غير صالح/);
  const shell = read('apps/admin/src/features/shell/AdminShell.tsx');
  assert.match(shell, /navTo\('\/complaints'\)/);
  assert.match(shell, /navTo\('\/ratings'\)/);
});

test('W08 queue lists use existing server-authorized RPC hooks and bounded pagination', () => {
  const q = read('apps/admin/src/features/w08/ModerationQueues.tsx');
  assert.match(q, /useAdminComplaints\(\{ status, offset, limit: PAGE_SIZE \}\)/);
  assert.match(q, /useAdminRatings\(\{ moderationStatus: status, offset, limit: PAGE_SIZE \}\)/);
  assert.match(q, /const PAGE_SIZE = 25/);
  assert.match(q, /W06Paging/);
  assert.match(q, /query\.isError/);
  assert.match(q, /query\.isPending/);
  assert.match(q, /query\.isSuccess/);
  assert.doesNotMatch(q, /MOCK|setTimeout|getPublicUrl|service_role/);
});

test('W08 complaint details render allowlisted fields without disclosing raw RPC objects', () => {
  const s = read('apps/admin/src/features/w08/ComplaintDetail.tsx');
  assert.match(s, /useAdminComplaint\(id\)/);
  assert.match(s, /record\(query\.data\?\.complaint\)/);
  assert.match(s, /query\.isPending/);
  assert.match(s, /query\.isError/);
  assert.doesNotMatch(s, /JSON\.stringify\(query\.data|private_evidence_keys|storage_key|signedURL|publicUrl/);
});

test('W08 rating moderation requires verified reviewer, reason and independent confirmation', () => {
  const route = read('apps/admin/src/app/ratings.tsx');
  const queue = read('apps/admin/src/features/w08/ModerationQueues.tsx');
  const editor = read('apps/admin/src/features/w08/RatingDecision.tsx');
  assert.match(route, /<AdminRatingsQueue role=\{role\}/);
  assert.match(queue, /<RatingDecision key=\{item\.id/);
  assert.match(editor, /canSubmitW06Decision\(role\)/);
  assert.match(editor, /useAdminModerateRating\(\)/);
  assert.match(editor, /choice !== currentStatus/);
  assert.match(editor, /note\.length >= 5 && note\.length <= 2000/);
  assert.match(editor, /confirmed && !mutation\.isPending/);
  assert.match(editor, /if \(!valid \|\| !choice\) return/);
  assert.match(editor, /await mutation\.mutateAsync\(\{ ratingId, status: choice, reason: note \}\)/);
  assert.match(editor, /disabled=\{!valid\}/);
  assert.doesNotMatch(editor, /service_role|getPublicUrl|\.from\(/);
});

test('W08 complaint decisions require role, validated notes and explicit confirmation', () => {
  const route = read('apps/admin/src/app/complaints/[id].tsx');
  const detail = read('apps/admin/src/features/w08/ComplaintDetail.tsx');
  const action = read('apps/admin/src/features/w08/ComplaintActions.tsx');
  assert.match(route, /<AdminComplaintDetail id=\{id\} role=\{role\}/);
  assert.match(detail, /<ComplaintActions key=\{id \+ ':' \+ status\}/);
  assert.match(action, /canSubmitW06Decision\(role\)/);
  assert.match(action, /status !== 'closed'/);
  assert.match(action, /useAdminRequestMerchantResponse\(\)/);
  assert.match(action, /useAdminUpdateComplaint\(\)/);
  assert.match(action, /normalizedNote\.length >= 5 && normalizedNote\.length <= 3000/);
  assert.match(action, /normalizedOutcome\.length >= 5 && normalizedOutcome\.length <= 2000/);
  assert.match(action, /normalizedRequest\.length >= 5 && normalizedRequest\.length <= 3000/);
  assert.match(action, /confirmUpdate && !busy/);
  assert.match(action, /confirmRequest && !busy/);
  assert.match(action, /if \(!readyUpdate \|\| !selected\) return/);
  assert.match(action, /if \(!readyRequest\) return/);
  assert.match(action, /await update\.mutateAsync\(/);
  assert.match(action, /await request\.mutateAsync\(/);
  assert.match(action, /disabled=\{!readyUpdate\}/);
  assert.match(action, /disabled=\{!readyRequest\}/);
  assert.doesNotMatch(action, /service_role|getPublicUrl|\.from\(/);
});


test('AUD-036: reviewer-only complaint evidence opens via short-lived signed storage URL',()=>{
 const panel=read('apps/admin/src/features/w08/ComplaintEvidenceReview.tsx');
 const api=read('packages/api/src/admin-review-evidence.ts');
 assert.match(panel,/role==='reviewer'\|\|role==='super_admin'/);
 assert.match(panel,/private_evidence_count/);
 assert.match(panel,/requireWowApiSession\(api\)/);
 assert.match(panel,/signAdminComplaintEvidence\(client,complaintId,refs\[i\]\)/);
 assert.match(api,/parts\[2\] !== complaintId/);
 assert.match(api,/storage\.from\(wowStorageBuckets\.complaint\)\s*\.createSignedUrl\(reference, 60\)/);
 assert.doesNotMatch(panel,/console\.|getPublicUrl|JSON\.stringify\(complaint/);
});


// Execute the actual UI handlers with delayed mutations. Two events can invoke
// the same render's closures before TanStack publishes isPending to React.
function moderationHandlers(source, complaint, mutation, otherMutation, lock, ready = true) {
  const start = source.indexOf(complaint ? '  async function submitUpdate()' : '  async function submit()');
  const end = source.indexOf(complaint ? '  if (!canDecide)' : '  return (\n    <View', start);
  assert(start >= 0 && end > start, 'Locate real moderation handlers');
  const block = source.slice(start, end);
  const noop = () => {};
  const names = complaint
    ? ['readyUpdate', 'selected', 'update', 'complaintId', 'normalizedNote', 'normalizedOutcome', 'setSelected', 'setNote', 'setOutcome', 'setConfirmUpdate', 'readyRequest', 'request', 'normalizedRequest', 'setRequestMessage', 'setConfirmRequest', 'submissionLock']
    : ['valid', 'choice', 'mutation', 'ratingId', 'note', 'setChoice', 'setReason', 'setConfirmed', 'submissionLock'];
  const values = complaint
    ? [ready, 'closed', mutation, 'complaint', 'internal note', 'public outcome', noop, noop, noop, noop, ready, otherMutation, 'merchant request', noop, noop, lock]
    : [ready, 'excluded', mutation, 'rating', 'reason', noop, noop, noop, lock];
  return new Function(...names, block + '\nreturn ' + (complaint ? '{ submitUpdate, submitRequest }' : '{ submit }'))(...values);
}

test('W08: complaint decisions and merchant requests share a synchronous in-flight lock', async () => {
  const source = read('apps/admin/src/features/w08/ComplaintActions.tsx');
  assert.match(source, /const submissionLock = useRef\(false\)/);
  for (const first of ['submitUpdate', 'submitRequest']) {
    const calls = [];
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const mut = kind => ({ mutateAsync: async input => { calls.push({ kind, input }); await pending; } });
    const lock = { current: false };
    const h = moderationHandlers(source, true, mut('update'), mut('request'), lock);
    const a = h[first]();
    const b = h.submitUpdate();
    const c = h.submitRequest();
    try {
      assert.equal(calls.length, 1);
      assert.equal(calls[0].kind, first === 'submitUpdate' ? 'update' : 'request');
      assert.equal(lock.current, true);
    } finally {
      release();
      await Promise.all([a, b, c]);
    }
    assert.equal(lock.current, false);
  }
});

test('W08: duplicate rating moderation events dispatch a single request before React renders', async () => {
  const source = read('apps/admin/src/features/w08/RatingDecision.tsx');
  assert.match(source, /const submissionLock = useRef\(false\)/);
  let count = 0;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const lock = { current: false };
  const h = moderationHandlers(source, false, { mutateAsync: async () => { count++; await pending; } }, null, lock);
  const a = h.submit();
  const b = h.submit();
  try { assert.equal(count, 1); assert.equal(lock.current, true); }
  finally { release(); await Promise.all([a, b]); }
  assert.equal(lock.current, false);
});

test('W08: invalid confirmations cannot start writes, and rejected writes release the lock', async () => {
  for (const [path, complaint, actions] of [
    ['ComplaintActions.tsx', true, ['submitUpdate', 'submitRequest']],
    ['RatingDecision.tsx', false, ['submit']],
  ]) {
    const source = read('apps/admin/src/features/w08/' + path);
    let count = 0;
    const failed = { mutateAsync: async () => { count++; throw Error('synthetic failure'); } };
    for (const action of actions) {
      const lock = { current: false };
      await moderationHandlers(source, complaint, failed, failed, lock, false)[action]();
      assert.equal(lock.current, false);
      const before = count;
      await moderationHandlers(source, complaint, failed, failed, lock)[action]();
      assert.equal(count, before + 1);
      assert.equal(lock.current, false);
      await moderationHandlers(source, complaint, failed, failed, lock)[action]();
      assert.equal(count, before + 2);
      assert.equal(lock.current, false);
    }
    assert.equal(count, actions.length * 2);
  }
});
