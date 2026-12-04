'use strict';
// All thrown messages are authored constants or fixed, source-defined field/role names.
// Never include actual secret contents, JSON.parse errors, or assertion actual/expected values.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLERK_ID_RE = /^user_[A-Za-z0-9]+$/;
const REQUIRED_ROLES = Object.freeze([
  'owner', 'nonowner', 'empAssigned', 'empUnassigned', 'empZero', 'empRevoked',
  'custA', 'custB', 'admViewer', 'admReviewer', 'admConflict', 'userSuspended',
]);
const REQUIRED_FIXTURES = Object.freeze([
  'bizA', 'bizB', 'bizASecond', 'brA1', 'brA2', 'pendingPaymentId',
  'draftOfferVersionId', 'publishedOfferId', 'pendingOfferVersionId',
  'pendingVerificationId', 'openComplaintId',
]);
function readObject(env, name) {
  const raw = env[name];
  if (typeof raw !== 'string' || !raw.trim()) throw Error(name + ': missing');
  let result;
  try { result = JSON.parse(raw); } catch { throw Error(name + ': invalid JSON'); }
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw Error(name + ': expected JSON object');
  return result;
}
function loadExtendedConfig(env) {
  const roles = readObject(env, 'WOW_EXTENDED_ROLES_JSON');
  const seenEmails = new Set();
  const seenIds = new Set();
  for (const key of REQUIRED_ROLES) {
    const entry = roles[key];
    const label = 'WOW_EXTENDED_ROLES_JSON: ' + key;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw Error(label + ': missing identity');
    if (typeof entry.email !== 'string' || !entry.email.trim()) throw Error(label + ': missing email');
    if (typeof entry.userId !== 'string' || !CLERK_ID_RE.test(entry.userId)) throw Error(label + ': invalid subject');
    if (seenEmails.has(entry.email)) throw Error(label + ': duplicate email');
    if (seenIds.has(entry.userId)) throw Error(label + ': duplicate subject');
    seenEmails.add(entry.email);
    seenIds.add(entry.userId);
  }
  const fixtures = readObject(env, 'WOW_EXTENDED_FIXTURES_JSON');
  for (const field of REQUIRED_FIXTURES) {
    if (typeof fixtures[field] !== 'string' || !UUID_RE.test(fixtures[field])) throw Error('WOW_EXTENDED_FIXTURES_JSON: ' + field + ': invalid UUID');
  }
  if (fixtures.bizA !== '6b092933-1b0e-4db8-91ec-e14733353736') throw Error('WOW_EXTENDED_FIXTURES_JSON: bizA: wrong reserved business');
  if (new Set([fixtures.bizA, fixtures.bizB, fixtures.bizASecond]).size !== 3) throw Error('WOW_EXTENDED_FIXTURES_JSON: businesses must be distinct');
  if (fixtures.brA1 === fixtures.brA2) throw Error('WOW_EXTENDED_FIXTURES_JSON: branches must be distinct');
  if (typeof fixtures.confidentialMarker !== 'string' || fixtures.confidentialMarker.length < 12) throw Error('WOW_EXTENDED_FIXTURES_JSON: confidentialMarker: invalid marker');
  const runId = env.GITHUB_RUN_ID;
  const attempt = env.GITHUB_RUN_ATTEMPT;
  if (!/^\d{1,24}$/.test(runId || '')) throw Error('GITHUB_RUN_ID: missing or invalid');
  if (!/^\d{1,8}$/.test(attempt || '')) throw Error('GITHUB_RUN_ATTEMPT: missing or invalid');
  return { roles, fixtures, probeNamespace: runId + ':' + attempt };
}
module.exports = { REQUIRED_ROLES, loadExtendedConfig };
