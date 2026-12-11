'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { REQUIRED_ROLES, loadExtendedConfig } = require('./lib/stage6-extended-config.cjs');
const {
  PNG,
  PDF,
  assertUploadDenied,
  createProbeKeyFactory,
  verifyExtendedWritableStorage,
  verifyExtendedRoleAndWorkflowMatrix,
} = require('./lib/stage6-batch1-extended.cjs');

const { registerQASession, cleanupQASessions } = require('./lib/stage6-qa-session-lifecycle.cjs');

const runnerPath = path.resolve(__dirname, 'test-stage6-batch1-matrix-playwright.cjs');

test('Stage 6 Batch 1 extended Playwright runner parses cleanly without hardcoded test credentials', () => {
  const check = spawnSync(process.execPath, ['--check', runnerPath], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
  const src = fs.readFileSync(runnerPath, 'utf8');
  assert.match(src, /getToken\(\{ skipCache: true \}\)/);
  assert.match(src, /verifyExtendedWritableStorage/);
  // Follow the actual delegation rather than merely searching the top-level runner.
  assert.match(src, /await runObservedRpcMatrix\(\{/);
  const focused = fs.readFileSync(path.resolve(__dirname, 'lib/stage6-rpc-focus.cjs'), 'utf8');
  assert.match(focused, /await verifyExtendedRoleAndWorkflowMatrix\(\{/);
  assert.match(focused, /require\('\.\/stage6-batch1-extended\.cjs'\)/);
  assert.match(src, /await registerQASession\(\{ sessionList, context,/);
  assert.match(src, /await cleanupQASessions\(sessionList, \(page\) => endSession\(page\)\)/);
  assert.match(src, /if \(cleanupFailed\) \{/);
  assert.match(src, /phase = 'session cleanup'/);
  assert.match(src, /throw Error\('Signed Development check failed: ' \+ phase\)/);
  assert.match(src, /@clerk\/clerk-js@6\.40\.1\/dist\/clerk\.browser\.js/);
  assert.doesNotMatch(src, /@clerk\/clerk-js@latest/);
  assert.match(src, /probeNamespace,/);
  assert.match(src, /loadExtendedConfig\(process\.env\)/);
  assert.doesNotMatch(src, /\+clerk_test@|code:\s*['"]\d{6}['"]/i);
});

test('Extended 4 writable buckets + reserved bucket handle upload, signed read, expiry and cross-role privacy isolation', async () => {
  const project = 'https://jfqmdnffqwkqevdhmtfi.supabase.co';
  const businessId = '6b092933-1b0e-4db8-91ec-e14733353736';
  const draftVersionId = '11111111-1111-4111-8111-111111111111';
  const openComplaintId = '22222222-2222-4222-8222-222222222222';
  const actors = {
    owner: 'user_OwnerA1',
    empAssigned: 'user_EmpAss1',
    empUnassigned: 'user_EmpUn1',
    empRevoked: 'user_EmpRev1',
    custA: 'user_CustA1',
    custB: 'user_CustB1',
    nonowner: 'user_OwnerB1',
    admReviewer: 'user_AdmRev1',
    admConflict: 'user_AdmConf1',
    admViewer: 'user_AdmView1',
  };

  const store = new Map();
  const signed = new Map();
  const attemptedDenials = [];
  const probeNamespace = '12345:2';
  let serial = 0;
  let expired = false;
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status });

  const canRead = (actor, bucket, key) => {
    if (bucket === 'wow-business-media') return actor === 'owner' || actor === 'admReviewer';
    if (bucket === 'wow-offer-media') return ['empAssigned', 'owner', 'admReviewer'].includes(actor);
    if (bucket === 'wow-verification-evidence') return actor === 'empAssigned';
    if (bucket === 'wow-complaint-evidence') {
      if (key.includes(actors.custA)) return actor === 'custA' || actor === 'admReviewer';
      return actor === 'owner' || actor === 'admReviewer';
    }
    return false;
  };
  const canUpload = (actor, bucket, key) => {
    if (bucket === 'wow-business-media') return actor === 'owner';
    if (bucket === 'wow-offer-media') return actor === 'empAssigned';
    if (bucket === 'wow-verification-evidence') return actor === 'empAssigned';
    if (bucket === 'wow-complaint-evidence') {
      return key.includes(actors.custA) ? actor === 'custA' : actor === 'owner';
    }
    return false;
  };

  const request = async (actor, pathname, opts) => {
    if (actor === 'guest' && pathname.includes('/public/')) {
      return json({ statusCode: '404', error: 'Bucket not found', code: 'NoSuchBucket', message: 'Bucket not found' }, 400);
    }
    if (pathname.includes('/list/')) return json([]);
    const rest = pathname.replace('/storage/v1/object/', '');
    const parts = rest.split('/');
    const mode = ['authenticated', 'sign'].includes(parts[0]) ? parts.shift() : 'object';
    const bucket = parts.shift();
    const key = parts.join('/');

    if (mode === 'sign') {
      if (!canRead(actor, bucket, key)) return json({ code: 'AccessDenied' }, 403);
      const token = 'tok-' + (++serial);
      signed.set(token, { bucket, key, expiresIn: opts.json.expiresIn });
      return json({ signedURL: `/object/sign/${bucket}/${key}?token=${token}` });
    }
    if (opts.bytes) {
      if (!canUpload(actor, bucket, key)) {
        attemptedDenials.push(key);
        return json({ code: 'Unauthorized' }, 403);
      }
      if (store.has(`${bucket}:${key}`)) return json({ code: 'KeyAlreadyExists' }, 409);
      store.set(`${bucket}:${key}`, Buffer.from(opts.bytes));
      return json({});
    }
    if (!canRead(actor, bucket, key)) return json({ code: 'AccessDenied' }, 403);
    const bytes = store.get(`${bucket}:${key}`);
    return bytes ? new Response(bytes, { status: 200 }) : json({ code: 'NoSuchKey' }, 404);
  };

  const download = async (url) => {
    const info = signed.get(url.searchParams.get('token'));
    if (info.expiresIn === 5 && expired) return json({ code: 'InvalidJWT', message: 'jwt expired' }, 400);
    return new Response(store.get(`${info.bucket}:${info.key}`), { status: 200 });
  };

  const result = await verifyExtendedWritableStorage({
    project,
    businessId,
    draftVersionId,
    openComplaintId,
    actors,
    probeNamespace,
    request,
    download,
    sleep: async () => {
      expired = true;
    },
  });

  const expectedPrefix = createHash('sha256').update('wow-qa-probe-v1:' + probeNamespace).digest('hex').slice(0, 24);
  assert.ok(attemptedDenials.length > 0);
  assert.equal(new Set(attemptedDenials).size, attemptedDenials.length);
  assert.ok(attemptedDenials.every(key => key.split('/').pop().startsWith(expectedPrefix)));
  assert.equal(result.createdKeys.length, 5);
  assert.ok(result.createdKeys.every((entry) => entry.created === true));
  assert.ok(store.get(`wow-business-media:${businessId}/${actors.owner}/${'7c'.repeat(24)}.png`).equals(PNG));
  assert.ok(store.get(`wow-complaint-evidence:complaints/${actors.custA}/${openComplaintId}/${'7c'.repeat(24)}.pdf`).equals(PDF));

  // Verify customer-evidence leak to owner is caught loudly.
  await assert.rejects(
    verifyExtendedWritableStorage({
      project,
      businessId,
      draftVersionId,
      openComplaintId,
      actors,
      request: async (actor, pathname, opts) => {
        if (actor === 'owner' && pathname.includes(actors.custA) && pathname.includes('/authenticated/')) {
          return new Response(PDF, { status: 200 });
        }
        return request(actor, pathname, opts);
      },
      download,
      sleep: async () => {},
    }),
    /complaint-customer-evidence owner read denied/
  );
});

test('Extended 12-role RPC and workflow matrix enforces conflict, viewer, branch, privacy and suspended boundaries', async () => {
  const fixtures = {
    bizA: '6b092933-1b0e-4db8-91ec-e14733353736',
    bizB: 'ea9a5297-c677-4e61-84c9-94414fe8ec74',
    brA1: '613182f7-d3d3-48af-828d-090fbb223d95',
    brA2: '713182f7-d3d3-48af-828d-090fbb223d95',
    publishedOfferId: '33333333-3333-4333-8333-333333333333',
    pendingOfferVersionId: '44444444-4444-4444-8444-444444444444',
    pendingVerificationId: '55555555-5555-4555-8555-555555555555',
    openComplaintId: '66666666-6666-4666-8666-666666666666',
    pendingPaymentId: '77777777-7777-4777-8777-777777777777',
    confidentialMarker: 'SECRET_CUST_MARKER_42',
  };

  const rpcResult = async (actor, fn, args) => {
    if (actor === 'userSuspended') return { ok: false, status: 403, code: '42501', data: {} };
    if (actor === 'admConflict' && fn.startsWith('wow_admin_')) return { ok: false, status: 403, code: '42501', data: {} };
    if (actor === 'admConflict' && fn === 'wow_get_business_representative_draft') return { ok: false, status: 403, code: '42501', data: {} };
    if (actor === 'admViewer' && fn === 'wow_admin_get_effective_role') return { ok: true, status: 200, code: null, data: 'viewer' };
    if (actor === 'admViewer' && /decide|update/.test(fn)) return { ok: false, status: 403, code: '42501', data: {} };
    if (['empRevoked', 'empZero'].includes(actor) && fn === 'wow_create_offer') return { ok: false, status: 403, code: '42501', data: {} };
    if (actor === 'empUnassigned' && fn === 'wow_create_offer') return { ok: true, status: 200, code: null, data: '88888888-8888-4888-8888-888888888888' };
    if (actor === 'empUnassigned' && fn === 'wow_save_offer_draft') return { ok: false, status: 403, code: '42501', data: {} };
    if (actor === 'empAssigned' && /pause/.test(fn)) return { ok: false, status: 403, code: '42501', data: {} };
    if (actor === 'custA' && fn === 'wow_get_my_complaints') return { ok: true, status: 200, code: null, data: [{ id: fixtures.openComplaintId }] };
    if (actor === 'custB' && fn === 'wow_get_my_complaints') return { ok: true, status: 200, code: null, data: [] };
    if (actor === 'owner' && fn === 'wow_merchant_get_complaint') {
      return { ok: true, status: 200, code: null, data: { id: fixtures.openComplaintId, description: 'Generic merchant safe summary', updates: [] } };
    }
    if ((actor === 'nonowner' && args.p_business_id === fixtures.bizA) || (actor === 'owner' && args.p_business_id === fixtures.bizB)) {
      return { ok: false, status: 403, code: '42501', data: {} };
    }
    throw Error(`Unexpected simulated call: ${actor} ${fn}`);
  };

  const out = await verifyExtendedRoleAndWorkflowMatrix({ fixtures, rpcResult });
  assert.equal(out.passed.length, 6);
});


test('Fresh-key upload checks reject duplicate, missing, malformed and generic unauthorized evidence', async () => {
  const response = (body, status) => new Response(JSON.stringify(body), { status });
  await assertUploadDenied(response({ code: 'AccessDenied' }, 400), 'permission');
  await assert.rejects(assertUploadDenied(response({ code: 'KeyAlreadyExists' }, 409), 'duplicate'), /permission denial/);
  await assert.rejects(assertUploadDenied(response({ code: 'NoSuchKey' }, 404), 'missing'), /permission denial/);
  await assert.rejects(assertUploadDenied(response({ code: 'InvalidJWT' }, 401), 'invalid signed actor'), /permission denial/);
  await assert.rejects(assertUploadDenied(response({ code: 'InvalidMimeType' }, 400), 'mime'), /permission denial/);
});


// These mocks exercise the same helpers used by the live runner. No login,
// network request, provider token, or real account is used in public CI.
const lifecycleCases = [
  { name: 'normal login', expected: ['signout:A', 'close:A'] },
  { name: 'login fails after session creation', loginFail: true, expected: ['signout:A', 'close:A'] },
  { name: 'wrong JWT subject', mismatch: true, expected: ['signout:A', 'close:A'] },
  { name: 'page creation fails', pageFail: true, expected: ['close:A'] },
  { name: 'sign-out fails but subsequent session closes', signoutFail: true, two: true, cleanupFailed: true,
    expected: ['signout:A', 'close:A', 'signout:B', 'close:B'] },
  { name: 'context close fails but subsequent session closes', closeFail: true, two: true, cleanupFailed: true,
    expected: ['signout:A', 'close:A', 'signout:B', 'close:B'] },
];

for (const scenario of lifecycleCases) {
  test('QA lifecycle: ' + scenario.name, async () => {
    const sessionList = [];
    const events = [];
    const signedIn = new Set();
    const makeContext = (id) => ({
      newPage: async () => {
        assert.ok(sessionList.some(s => s.roleKey === id), 'context must be tracked before newPage');
        if (id === 'A' && scenario.pageFail) throw Error('page failure');
        return { id };
      },
      close: async () => {
        events.push('close:' + id);
        if (id === 'A' && scenario.closeFail) throw Error('context close failure');
      },
    });
    const register = (id) => registerQASession({
      sessionList, context: makeContext(id), roleKey: id, userId: id, origin: 'local-test',
      email: 'synthetic-' + id,
      login: async (page, origin, email) => {
        assert.equal(page.id, id);
        assert.equal(origin, 'local-test');
        assert.equal(email, 'synthetic-' + id);
        assert.equal(sessionList.find(s => s.roleKey === id).authPage, page);
        signedIn.add(id);
        if (id === 'A' && scenario.loginFail) throw Error('login failure');
        return id === 'A' && scenario.mismatch ? 'wrong' : id;
      },
      subjectOf: token => token,
    });
    if (scenario.loginFail || scenario.mismatch || scenario.pageFail) {
      await assert.rejects(register('A'), /login failure|Subject mismatch|page failure/);
      assert.equal(sessionList.length, 1);
    } else {
      assert.equal(await register('A'), sessionList[0]);
    }
    if (scenario.two) await register('B');
    const cleanupFailed = await cleanupQASessions(sessionList, async page => {
      events.push('signout:' + page.id);
      if (page.id === 'A' && scenario.signoutFail) throw Error('sign-out failure');
      signedIn.delete(page.id);
    });
    assert.deepEqual(events, scenario.expected);
    assert.equal(cleanupFailed, Boolean(scenario.cleanupFailed));
    assert.deepEqual([...signedIn], scenario.signoutFail ? ['A'] : []);
  });
}


test('QA negative probe keys are reconstructable and distinct by CI attempt', () => {
  const input = 'synthetic/' + '7c'.repeat(24) + '.pdf';
  const first = createProbeKeyFactory('12345:1');
  const replay = createProbeKeyFactory('12345:1');
  const secondAttempt = createProbeKeyFactory('12345:2');
  const a = first(input);
  const b = first(input);
  assert.equal(a, replay(input));
  assert.equal(b, replay(input));
  assert.notEqual(a, b);
  assert.notEqual(a, secondAttempt(input));
  assert.match(a, /^synthetic\/[0-9a-f]{48}\.pdf$/);
  assert.throws(() => createProbeKeyFactory('private value'), /Invalid QA run namespace/);
  assert.throws(() => first('synthetic/invalid.pdf'), /Invalid QA probe key/);
});


test('Protected configuration: valid synthetic JSON and safe failure labels', () => {
  const roles = Object.fromEntries(REQUIRED_ROLES.map((role,i) => [role, {email:'synthetic'+i+'@example.invalid',userId:'user_Test'+i}]));
  const fields = ['bizB','bizASecond','brA1','brA2','pendingPaymentId','draftOfferVersionId','publishedOfferId','pendingOfferVersionId','pendingVerificationId','openComplaintId'];
  const fixtures = Object.fromEntries(fields.map((field,i) => [field,'11111111-1111-4111-8111-'+String(i+1).padStart(12,'0')]));
  fixtures.bizA='6b092933-1b0e-4db8-91ec-e14733353736';
  fixtures.confidentialMarker='synthetic-test-marker';
  const env = {WOW_EXTENDED_ROLES_JSON:JSON.stringify(roles),WOW_EXTENDED_FIXTURES_JSON:JSON.stringify(fixtures),GITHUB_RUN_ID:'12345',GITHUB_RUN_ATTEMPT:'1'};
  assert.equal(loadExtendedConfig(env).probeNamespace,'12345:1');
  const reject = (changes, expected) => {
    assert.throws(() => loadExtendedConfig({...env,...changes}), error => error.message===expected && !error.message.includes('PRIVATE_SENTINEL'));
  };
  reject({WOW_EXTENDED_ROLES_JSON:''}, 'WOW_EXTENDED_ROLES_JSON: missing');
  reject({WOW_EXTENDED_ROLES_JSON:'PRIVATE_SENTINEL{'}, 'WOW_EXTENDED_ROLES_JSON: invalid JSON');
  reject({WOW_EXTENDED_ROLES_JSON:'null'}, 'WOW_EXTENDED_ROLES_JSON: expected JSON object');
  reject({WOW_EXTENDED_ROLES_JSON:JSON.stringify({...roles,owner:{email:'test@example.invalid',userId:'PRIVATE_SENTINEL'}})}, 'WOW_EXTENDED_ROLES_JSON: owner: invalid subject');
  reject({WOW_EXTENDED_ROLES_JSON:JSON.stringify({...roles,nonowner:roles.owner})}, 'WOW_EXTENDED_ROLES_JSON: nonowner: duplicate email');
  reject({WOW_EXTENDED_FIXTURES_JSON:''}, 'WOW_EXTENDED_FIXTURES_JSON: missing');
  reject({WOW_EXTENDED_FIXTURES_JSON:'PRIVATE_SENTINEL{'}, 'WOW_EXTENDED_FIXTURES_JSON: invalid JSON');
  reject({WOW_EXTENDED_FIXTURES_JSON:JSON.stringify({...fixtures,bizB:'PRIVATE_SENTINEL'})}, 'WOW_EXTENDED_FIXTURES_JSON: bizB: invalid UUID');
  reject({WOW_EXTENDED_FIXTURES_JSON:JSON.stringify({...fixtures,bizB:fixtures.bizA})}, 'WOW_EXTENDED_FIXTURES_JSON: businesses must be distinct');
  reject({GITHUB_RUN_ID:''}, 'GITHUB_RUN_ID: missing or invalid');
  reject({GITHUB_RUN_ATTEMPT:'PRIVATE_SENTINEL'}, 'GITHUB_RUN_ATTEMPT: missing or invalid');
});


const { merchantJourney, assertComplaintTitle } = require('./lib/stage6-merchant-journey.cjs');

test('Merchant journey: independent direct and in-app paths, scoped URL and safe diagnostics', async () => {
  const phases = [], calls = [];
  let failAt = null, current = 'http://127.0.0.1:1/', badScope = false;
  const privateName = 'PRIVATE_SENTINEL';
  const origin = 'http://127.0.0.1:1';
  const fixture = {bizA:'A',bizASecond:'A2',bizB:'B',openComplaintId:'12345678-C'};
  const locator = name => ({
    first() { return this; },
    locator(selector) { assert.equal(name, 'معلومات مصرح بها'); assert.equal(selector, '..'); return { getByText(title, opts) { assert.equal(opts.exact,true); return locator('detail:' + title); } }; },
    async waitFor(opts) { calls.push([name,opts.state]); if (failAt === name) throw Error(privateName); },
    async click() {
      calls.push([name,'click']);
      if (name === 'الشكاوى') current = origin + '/complaints?businessId=A';
      if (name === 'شكوى حالة 12345678') current = origin + '/complaints/details?complaintId=12345678-C&businessId=' + (badScope ? 'B' : 'A');
    },
    async isVisible() { return true; }
  });
  const page = {
    on() {},
    getByText(name) { return locator(name); },
    getByRole(role, {name}) { assert.ok(['button','tab'].includes(role)); return locator(name); },
    async goto(url) { current=url; return {status:()=>200}; },
    async reload() { return {status:()=>200}; },
    url() { return current; }
  };
  const args = {page,origin,fixtures:fixture,
    names:{a:privateName,aSecond:'second',b:'other',offer:'offer'},
    setPhase:phase=>phases.push(phase)};
  const logs=[];
  const original=console.log;
  console.log=(...values)=>logs.push(values.join(' '));
  try {
    await merchantJourney(args);
    assert.equal(phases.length,16);
    assert.equal(calls.filter(([name,state])=>name==='detail:offer'&&state==='visible').length,3);
    assert.equal(calls.filter(([name,state])=>name==='offer'&&state==='visible').length,0);
    assert.equal(phases.at(-1),'Merchant SPA: other owner rejected');
    assert.ok(calls.some(([name,state])=>name==='second'&&state==='visible'));
    assert.ok(calls.some(([name,state])=>name==='other'&&state==='hidden'));
    assert.ok(calls.some(([name,state])=>name==='شكوى حالة 12345678'&&state==='click'));
    failAt='تفاصيل الشكوى';
    await assert.rejects(merchantJourney(args), {message:'Merchant SPA checkpoint failed'});
    assert.equal(phases.at(-1),'Merchant SPA: complaint heading');
    assert.ok(logs.some(line=>line.includes('in-app complaint detail')));
    assert.ok(logs.some(line=>line.includes('FAIL: Merchant SPA diagnostic')));
    failAt=null;
    badScope=true;
    await assert.rejects(merchantJourney(args), {message:'Merchant SPA checkpoint failed'});
    assert.equal(phases.at(-1),'Merchant SPA: in-app complaint detail');
    assert.ok(logs.every(line=>!line.includes(privateName)&&!line.includes('12345678-C')));
  } finally { console.log=original; }
});


test('Merchant detail title assertion is strict and scoped, rejecting absent, hidden or ambiguous detail matches', async () => {
  const calls = [];
  let matches = 1, shown = true;
  const page = {
    getByText(text, opts) {
      assert.equal(text, 'معلومات مصرح بها');
      assert.equal(opts.exact, true);
      return {
        async waitFor(opts) { assert.equal(opts.state, 'visible'); },
        locator(selector) {
          assert.equal(selector, '..');
          return {getByText(title, opts) {
            assert.equal(title, 'expected exact title');
            assert.equal(opts.exact, true);
            return {async waitFor(opts) {
              calls.push(opts);
              assert.equal(matches, 1, 'strict detail title count');
              assert.equal(shown, true, 'detail title visible');
            }};
          }};
        }
      };
    }
  };
  await assertComplaintTitle(page, 'expected exact title');
  matches = 0;
  await assert.rejects(assertComplaintTitle(page, 'expected exact title'), /strict detail title count/);
  matches = 2;
  await assert.rejects(assertComplaintTitle(page, 'expected exact title'), /strict detail title count/);
  matches = 1;
  shown = false;
  await assert.rejects(assertComplaintTitle(page, 'expected exact title'), /detail title visible/);
  assert.deepEqual(calls, Array.from({length:4}, () => ({state:'visible',timeout:30000})));
});

require('./test-stage6-customer-acceptance-harness.cjs');

require('./test-stage6-rpc-focus-harness.cjs');

require('./test-stage6-team-positive-harness.cjs');
