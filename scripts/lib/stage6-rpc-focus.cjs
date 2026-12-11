'use strict';

// Focused acceptance uses the existing exact-fixture, signed RPC matrix.
// Diagnostic output is limited to source-defined aliases, methods and statuses.
const { verifyExtendedRoleAndWorkflowMatrix } = require('./stage6-batch1-extended.cjs');
const { REQUIRED_ROLES } = require('./stage6-extended-config.cjs');
const METHODS = new Set([
  'wow_admin_get_effective_role', 'wow_list_business_team',
  'wow_merchant_list_accessible_businesses', 'wow_get_business_representative_draft',
  'wow_admin_decide_offer', 'wow_admin_decide_business_verification_checked',
  'wow_admin_update_complaint', 'wow_admin_decide_subscription_payment',
  'wow_create_offer', 'wow_save_offer_draft', 'wow_set_business_pause',
  'wow_set_branch_pause', 'wow_get_my_complaints', 'wow_merchant_get_complaint',
  'wow_rate_offer', 'wow_get_business_billing', 'wow_create_branch',
]);
const CODES = new Set(['42501', '22023', '23505', '23503', 'PGRST202', 'PGRST301']);
function readExtendedScope(env) {
  const value = env.WOW_EXTENDED_SCOPE;
  if (value === undefined || value === 'full') return 'full';
  if (value === 'rpc') return 'rpc';
  if (value === 'privacy') return 'privacy';
  if (value === 'lifecycle') return 'lifecycle';
  if (value === 'w08') return 'w08';
  throw Error('Invalid protected acceptance scope');
}
function check(ok) { if (!ok) throw Error('RPC authorization window mismatch'); }
function isSuccess(r) { return r?.ok === true && r.status >= 200 && r.status < 300; }
function isDenied(r) { return r?.ok === false && [401,403].includes(r.status) && r.code === '42501'; }

async function verifyRpcWindow({ fixtures, roles, call, setPhase, boundary }) {
  for (const [actor, expected] of [['admViewer','viewer'],['admReviewer','reviewer'],['admConflict','reviewer']]) {
    const r = await call(actor, 'wow_admin_get_effective_role', {});
    check(isSuccess(r) && r.data === expected);
  }
  const team = await call('owner', 'wow_list_business_team', {p_business_id: fixtures.bizA});
  check(isSuccess(team) && Array.isArray(team.data));
  // Exact intended permissions and branch membership; never rely on a denial
  // from an accidentally revoked employee or non-admin as proof of isolation.
  const specs = [
    ['empAssigned', true, true, true, [fixtures.brA1]],
    ['empUnassigned', true, false, false, [fixtures.brA2]],
    ['empZero', false, false, false, [fixtures.brA1]],
    ['admConflict', false, false, false, [fixtures.brA1]],
    ['empRevoked', false, false, false, []],
  ];
  for (const [actor,draft,submit,monitor,branches] of specs) {
    setPhase('RPC '+boundary+': exact team '+actor);
    const matches = team.data.filter(x => x.user_id === roles[actor].userId);
    check(matches.length === 1);
    const row = matches[0];
    check(row.role === 'employee' && row.status === (actor === 'empRevoked' ? 'revoked' : 'active') &&
      row.can_draft === draft && row.can_submit === submit && row.can_monitor === monitor &&
      row.can_pause === false && Array.isArray(row.branch_ids) &&
      row.branch_ids.length === branches.length && branches.every(id => row.branch_ids.includes(id)));
  }
  // A suspended actor with an actual signed subject must be denied this read.
  // The operator independently verifies the account_status in Development.
  const suspended = await call('userSuspended', 'wow_merchant_list_accessible_businesses', {});
  check(isDenied(suspended));
}

async function runObservedRpcMatrix({ fixtures, roles, rpcResult, setPhase = () => {}, log = () => {} }) {
  let phase = 'RPC matrix: initialization';
  let boundary = 'preflight';
  const mark = value => { phase = value; setPhase(value); };
  const call = async (actor, method, body) => {
    if (!REQUIRED_ROLES.includes(actor) || !METHODS.has(method)) throw Error('Unexpected RPC diagnostic label');
    mark('RPC ' + boundary + ': ' + actor + ' ' + method);
    log('CHECK: ' + phase);
    const r = await rpcResult(actor, method, body);
    // Do not print raw errors, actual data, tokens, URLs or fixture IDs.
    const status = Number.isInteger(r?.status) && r.status >= 100 && r.status <= 599 ? r.status : 'unknown';
    const code = CODES.has(r?.code) ? r.code : (r?.code == null ? 'none' : 'other');
    log('RESULT: ' + phase + '; HTTP ' + status + '; code ' + code);
    return r;
  };
  try {
    await verifyRpcWindow({fixtures, roles, call, setPhase:mark, boundary});
    log('PASS: RPC authorization window preflight');
    boundary = 'matrix';
    const result = await verifyExtendedRoleAndWorkflowMatrix({fixtures, rpcResult:call});
    boundary = 'postflight';
    await verifyRpcWindow({fixtures, roles, call, setPhase:mark, boundary});
    log('PASS: RPC authorization window postflight');
    return result;
  } catch {
    // The last phase refers to the RPC whose response/assertion failed, or
    // the exact role/branch projection that failed readiness. No raw cause.
    throw Error(phase + ' failed');
  }
}

module.exports = { readExtendedScope, runObservedRpcMatrix };
