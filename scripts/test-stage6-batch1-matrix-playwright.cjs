'use strict';
// Extended Stage 6 Batch 1 live E2E Playwright + HTTP runner (Development only).
// Exercises all 12 roles, W00-W09 positive/negative/conflict journeys,
// multi-business switching, same-browser account switching, and positive upload/read/sign
// across all 4 writable Storage buckets + wow-payment-proofs denial.
// Never log emails, OTPs, bearer tokens, user IDs, or private Storage URLs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const {
  verifyExtendedWritableStorage,
} = require('./lib/stage6-batch1-extended.cjs');
const { registerQASession, cleanupQASessions } = require('./lib/stage6-qa-session-lifecycle.cjs');
const { merchantJourney } = require('./lib/stage6-merchant-journey.cjs');
const { verifyCustomerDiscovery, verifyCustomerFavorites, verifyFavoritesBrowser } = require('./lib/stage6-customer-acceptance.cjs');

const SUPABASE_ORIGIN = 'https://jfqmdnffqwkqevdhmtfi.supabase.co';
const { REQUIRED_ROLES, loadExtendedConfig } = require('./lib/stage6-extended-config.cjs');
const { readExtendedScope, runObservedRpcMatrix } = require('./lib/stage6-rpc-focus.cjs');
const { runObservedPrivacy } = require('./lib/stage6-privacy-acceptance.cjs');
const { runObservedLifecycle } = require('./lib/stage6-positive-lifecycle.cjs');

const pk = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
const supabase = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publicKey = process.env.EXPO_PUBLIC_SUPABASE_KEY;
const otp = process.env.WOW_E2E_TEST_OTP;

if (!pk?.startsWith('pk_test_') || !supabase || !publicKey?.startsWith('sb_publishable_')) {
  throw Error('Missing or invalid public Development configuration.');
}
const clerkDomain = Buffer.from(pk.slice(8), 'base64').toString('utf8').replace(/\$$/, '');
if (!/^[a-z0-9-]+\.clerk\.accounts\.dev$/.test(clerkDomain)) {
  throw Error('Only Clerk Development domains are accepted.');
}
let supabaseOrigin;
try { supabaseOrigin = new URL(supabase).origin; } catch { throw Error('Invalid Development Supabase URL.'); }
if (supabaseOrigin !== SUPABASE_ORIGIN) {
  throw Error('Only approved Development Supabase project is accepted.');
}
if (!otp || !/^\d{6}$/.test(otp)) {
  throw Error('Valid protected test OTP environment variable is required.');
}


const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function createSpaServer(exportDir, authHtml, authOnly = false) {
  // The RPC-only mode serves just the existing pinned Clerk auth harness,
  // never app files or a new authentication mechanism.
  if (authOnly) return http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/__wow_e2e_auth') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(authHtml);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  const root = path.resolve(exportDir);
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    throw Error(`Missing Expo web export at ${root}`);
  }
  const server = http.createServer((req, res) => {
    let p;
    try {
      p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }
    if (p === '/__wow_e2e_auth') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(authHtml);
      return;
    }
    let f = path.resolve(root, p.replace(/^\/+/, ''));
    if (f !== root && !f.startsWith(root + path.sep)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f) && !path.extname(f) && fs.existsSync(f + '.html')) f += '.html';
    if (!fs.existsSync(f)) {
      if (path.extname(p)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      f = path.join(root, 'index.html');
    }
    res.setHeader('Content-Type', mime[path.extname(f)] || 'application/octet-stream');
    fs.createReadStream(f)
      .on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      })
      .pipe(res);
  });
  return server;
}

function sub(token) {
  const parts = token.split('.');
  if (parts.length !== 3) throw Error('Invalid JWT shape');
  const c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  if (!c.sub || !c.exp || c.exp * 1000 < Date.now() + 10000) {
    throw Error('Missing subject or expired JWT');
  }
  return c.sub;
}

async function login(page, originUrl, email) {
  await page.goto(`${originUrl}/__wow_e2e_auth`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.Clerk), null, { timeout: 30000 });
  return page.evaluate(
    async ({ email: userEmail, otp: code }) => {
      const clerk = window.Clerk;
      if (!clerk.loaded) await clerk.load();
      const si = clerk.client.signIn;
      const created = await si.create({ identifier: userEmail });
      if (created?.error) throw Error('Sign-in create rejected: ' + created.error.code);
      const flow = created && typeof created.prepareFirstFactor === 'function' ? created : si;
      if (flow.emailCode && typeof flow.emailCode.sendCode === 'function') {
        const sent = await flow.emailCode.sendCode();
        if (sent?.error) throw Error('Email code refused: ' + sent.error.code);
        const tried = await flow.emailCode.verifyCode({ code });
        if (tried?.error) throw Error('OTP rejected: ' + tried.error.code);
        if (flow.status !== 'complete') throw Error('OTP sign-in not complete: ' + flow.status);
        await flow.finalize({ navigate: async () => {} });
      } else {
        const factor = (flow.supportedFirstFactors || []).find((f) => f.strategy === 'email_code');
        if (!factor) throw Error('Clerk email code not offered.');
        await flow.prepareFirstFactor({ strategy: 'email_code', emailAddressId: factor.emailAddressId });
        const result = await flow.attemptFirstFactor({ strategy: 'email_code', code });
        if (result.status !== 'complete') throw Error('OTP not complete: ' + result.status);
        await clerk.setActive({ session: result.createdSessionId });
      }
      const token = await clerk.session?.getToken();
      if (!token) throw Error('Clerk session token unavailable.');
      return token;
    },
    { email, otp }
  );
}

async function endSession(page) {
  await page.evaluate(async () => {
    const clerk = window.Clerk;
    if (!clerk) throw Error('Clerk unavailable during session cleanup');
    if (clerk.session) await clerk.signOut();
    if (clerk.session) throw Error('QA session cleanup did not sign out');
  });
}

test('Stage 6 Batch 1 extended signed Development checks', { timeout: 900000 }, async () => {
  let phase = 'configuration';
  try {
  let config;
  try { config = loadExtendedConfig(process.env); }
  catch (error) {
    // The dedicated validator only emits source-defined diagnostic labels.
    console.log('FAIL: protected configuration: ' + error.message);
    throw Error('Protected configuration rejected');
  }
  const { roles, fixtures, probeNamespace } = config;
  const scope = readExtendedScope(process.env);
  const rpcOnly = scope === 'rpc';
  const privacyOnly = scope === 'privacy';
  const lifecycleOnly = scope === 'lifecycle';
  const w08Only = scope === 'w08';
  const authOnly = rpcOnly || privacyOnly || lifecycleOnly || w08Only;
  console.log('Acceptance scope: ' + (authOnly ? scope + '-only' : 'full'));
  console.log('PASS: protected configuration shape');
  phase = 'local web servers';
  const authHtml =
    '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
    `<script async crossorigin="anonymous" data-clerk-publishable-key="${pk}" src="https://${clerkDomain}/npm/@clerk/clerk-js@6.40.1/dist/clerk.browser.js"></script>` +
    '</body></html>';

  const merchantServer = createSpaServer(process.env.WOW_MERCHANT_WEB_EXPORT_DIR || '', authHtml, authOnly);
  const customerServer = createSpaServer(process.env.WOW_CUSTOMER_WEB_EXPORT_DIR || '', authHtml, authOnly);
  const adminServer = createSpaServer(process.env.WOW_ADMIN_WEB_EXPORT_DIR || '', authHtml, authOnly);

  const listen = (srv) => new Promise((resolve, reject) => srv.listen(0, '127.0.0.1', (e) => (e ? reject(e) : resolve())));
  await Promise.all([listen(merchantServer), listen(customerServer), listen(adminServer)]);

  const origins = {
    merchant: `http://127.0.0.1:${merchantServer.address().port}`,
    customer: `http://127.0.0.1:${customerServer.address().port}`,
    admin: `http://127.0.0.1:${adminServer.address().port}`,
  };

  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const sessions = {};
  const sessionList = [];
  try {
    const sessionRoles = privacyOnly ? ['custA','custB','admViewer','admReviewer','admConflict','userSuspended'] : w08Only ? ['owner','nonowner','admViewer','admReviewer','custA','custB'] : lifecycleOnly ? ['owner','nonowner','admViewer','admReviewer','custA'] : REQUIRED_ROLES;
    for (const roleKey of sessionRoles) {
      phase = 'sign-in ' + roleKey;
      const { email, userId } = roles[roleKey];
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const targetOrigin = roleKey.startsWith('cust') ? origins.customer : roleKey.startsWith('adm') ? origins.admin : origins.merchant;
      const session = await registerQASession({ sessionList, context, roleKey, userId, origin: targetOrigin, email, login, subjectOf: sub });
      const { authPage } = session;
      const tokenProvider = async () => {
        const fresh = await authPage.evaluate(async () => {
          const clerk = window.Clerk;
          if (!clerk?.session) throw Error('Active Clerk session required');
          return clerk.session.getToken({ skipCache: true });
        });
        if (!fresh || sub(fresh) !== userId) throw Error(`Fresh token subject mismatch for ${roleKey}`);
        return fresh;
      };
      session.tokenProvider = tokenProvider;
      sessions[roleKey] = session;
    }

    const requestStorage = async (actor, pathname, options) => {
      const headers = { apikey: publicKey };
      if (actor !== 'guest') headers.Authorization = 'Bearer ' + (await sessions[actor].tokenProvider());
      if (options.json) headers['Content-Type'] = 'application/json';
      if (options.bytes) {
        headers['Content-Type'] = options.contentType;
        headers['x-upsert'] = 'false';
        headers['cache-control'] = 'no-store';
      }
      return fetch(new URL(pathname, supabase), {
        method: options.method,
        headers,
        body: options.bytes ?? (options.json ? JSON.stringify(options.json) : undefined),
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      });
    };

    const rpcResult = async (actor, method, body) => {
      const headers = { apikey: publicKey, 'Content-Type': 'application/json' };
      if (actor !== 'guest') headers.Authorization = 'Bearer ' + (await sessions[actor].tokenProvider());
      const res = await fetch(new URL(`/rest/v1/rpc/${method}`, supabase), {
        method: 'POST',
        redirect: 'error',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(18000),
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, code: data?.code ?? null, data };
    };

    if (privacyOnly) {
      phase = 'privacy matrix';
      const result = await runObservedPrivacy({roles, rpcResult, probeNamespace,
        setPhase: value => { phase = value; }, log: message => console.log(message)});
      console.log('PASS: signed privacy checks=' + result.passed.length);
      return;
    }

    if (lifecycleOnly || w08Only) {
      phase = 'positive lifecycle';
      const result = await runObservedLifecycle({roles, fixtures, rpcResult, requestStorage, project:supabase, probeNamespace, extension:w08Only?'w08':null,
        download: url => fetch(url, {cache:'no-store',redirect:'error',signal:AbortSignal.timeout(18000)}),
        setPhase: value => { phase = value; }, log: message => console.log(message)});
      console.log('PASS: signed positive lifecycle checks=' + result.passed.length);
      if (w08Only) console.log('PASS: signed W08 checks=' + result.w08.passed.length);
      return;
    }

    phase = 'signed fixture preflight';
    // Validate actual signed scope and fixture identity before performing any writes.
    const ownerScope = await rpcResult('owner', 'wow_merchant_list_accessible_businesses', {});
    const otherScope = await rpcResult('nonowner', 'wow_merchant_list_accessible_businesses', {});
    assert.ok(ownerScope.ok && Array.isArray(ownerScope.data), 'Owner business scope unavailable');
    assert.ok(otherScope.ok && Array.isArray(otherScope.data), 'Other owner business scope unavailable');
    const a = ownerScope.data.find(x => x.id === fixtures.bizA);
    const aSecond = ownerScope.data.find(x => x.id === fixtures.bizASecond);
    const b = otherScope.data.find(x => x.id === fixtures.bizB);
    assert.ok(a?.name && aSecond?.name && b?.name, 'Expected three named QA businesses');
    assert.ok(a.name !== aSecond.name && !ownerScope.data.some(x => x.id === fixtures.bizB) && !otherScope.data.some(x => x.id === fixtures.bizA), 'Business fixture scopes must be distinct');
    assert.equal(a.owner_user_id, roles.owner.userId, 'QA A owner mismatch');
    assert.equal(aSecond.owner_user_id, roles.owner.userId, 'QA A second owner mismatch');
    assert.equal(b.owner_user_id, roles.nonowner.userId, 'QA B owner mismatch');
    const published = await rpcResult('guest', 'wow_public_get_offer', { p_offer_id: fixtures.publishedOfferId });
    assert.ok(published.ok && published.data?.id === fixtures.publishedOfferId && published.data.title && published.data.business_id === fixtures.bizA, 'Published QA offer not visible in public discovery');

    // Check the signed detail and administrative queue before UI reads.
    // Never log actual response bodies, fixture names or subjects.
    phase = 'signed complaint detail preflight';
    const complaint = await rpcResult('owner', 'wow_merchant_get_complaint', { p_complaint_id: fixtures.openComplaintId });
    assert.ok(complaint.ok && complaint.data?.id === fixtures.openComplaintId &&
      complaint.data.offer_id === fixtures.publishedOfferId && complaint.data.offer_title === published.data.title,
      'Signed complaint detail fixture mismatch');
    console.log('PASS: signed complaint detail preflight');
    phase = 'signed admin verification preflight';
    const adminRole = await rpcResult('admReviewer', 'wow_admin_get_effective_role', {});
    const adminQueue = await rpcResult('admReviewer', 'wow_admin_list_business_verifications',
      { p_status: 'submitted', p_limit: 25, p_offset: 0 });
    assert.ok(adminRole.ok && adminRole.data === 'reviewer' && adminQueue.ok && Array.isArray(adminQueue.data) &&
      adminQueue.data.some(x => x.id === fixtures.pendingVerificationId),
      'Signed admin role or verification fixture mismatch');
    console.log('PASS: signed admin verification preflight');

    const runRpcMatrix = async () => {
      phase = 'RPC matrix';
      const matrixRes = await runObservedRpcMatrix({
        fixtures, roles, rpcResult, setPhase: value => { phase = value; },
        log: message => console.log(message),
      });
      console.log('PASS: Batch 1 RPC role/workflow groups=' + matrixRes.passed.join(','));
    };
    if (rpcOnly) {
      await runRpcMatrix();
      return;
    }

    // Each signed read-only app journey is independent. Capture all available
    // evidence in one protected run, without performing writes if any UI fails.
    const uiFailures = [];
    const verifyUi = async (label, context, action) => {
      phase = label + ' SPA: page creation';
      let page;
      try {
        page = await context.newPage();
        phase = label + ' SPA';
        await action(page);
        console.log('PASS: ' + label + ' authenticated SPA');
      } catch {
        uiFailures.push(phase);
        console.log('FAIL: signed UI phase: ' + phase);
      } finally {
        if (page) {
          try { await page.close(); } catch {
            uiFailures.push(label + ' SPA: page cleanup');
            console.log('FAIL: signed UI page cleanup: ' + label);
          }
        }
      }
    };
    await verifyUi('Customer', sessions.custA.context, async custUi => {
      await custUi.goto(`${origins.customer}/offer/${fixtures.publishedOfferId}`, { waitUntil: 'domcontentloaded' });
      await custUi.getByText(published.data.title, { exact: true }).first().waitFor({ timeout: 30000 });
    });
    await verifyUi('Merchant', sessions.owner.context, async ownerUi => {
      await merchantJourney({
        page: ownerUi, origin: origins.merchant, fixtures,
        names: { a: a.name, aSecond: aSecond.name, b: b.name, offer: published.data.title },
        setPhase: value => { phase = value; },
      });
    });
    await verifyUi('Admin', sessions.admReviewer.context, async adminUi => {
      await adminUi.setViewportSize({ width: 1440, height: 900 });
      const heading = adminUi.getByText('الأنشطة والفروع وطلبات المراجعة', { exact: true }).first();
      try {
        phase = 'Admin SPA: verification navigation';
        const response = await adminUi.goto(`${origins.admin}/verifications`, { waitUntil: 'domcontentloaded' });
        assert.equal(response?.status(), 200);
        phase = 'Admin SPA: verification heading';
        await heading.waitFor({ timeout: 30000 });
        assert.equal(new URL(adminUi.url()).pathname, '/verifications');
        phase = 'Admin SPA: signed verification record';
        await adminUi.getByText('معرّف الطلب: ' + fixtures.pendingVerificationId, { exact: true }).first().waitFor({ timeout: 30000 });
      } catch {
        const flags = {};
        for (const [key,label] of Object.entries({
          heading: 'الأنشطة والفروع وطلبات المراجعة',
          dashboard: 'لوحة العمليات',
          login: 'تسجيل الدخول عبر موفر الهوية المعتمد (Google)',
          denied: 'غير مصرّح بالدخول إلى مساحة الإدارة',
          loading: 'جارٍ التحقق من الصلاحيات الإدارية على الخادم...',
          accessError: 'تعذر تأكيد الصلاحية الإدارية',
          queryError: 'تعذر تحميل طلبات التأهيل',
        })) flags[key] = await adminUi.getByText(label, { exact: true }).first().isVisible().catch(() => false);
        let route = 'unavailable';
        try {
          const url = new URL(adminUi.url());
          route = url.origin !== origins.admin ? 'other-origin' : ['/', '/verifications', '/sign-in'].includes(url.pathname) ? url.pathname : 'other-route';
        } catch { /* No raw URL or identifier in diagnostic. */ }
        console.log('FAIL: Admin SPA diagnostic ' + JSON.stringify({ phase, route, flags }));
        throw Error('Signed admin verification UI failed');
      }
    });
    if (uiFailures.length) {
      phase = uiFailures[0];
      throw Error('Signed read-only UI checks failed');
    }
    console.log('PASS: Batch 1 authenticated Customer, Merchant multi-business, and Admin SPA checks.');

    phase = 'Customer discovery: preflight';
    if (published.data.business?.name !== a.name) throw Error('Public fixture name mismatch');
    const discovery = await verifyCustomerDiscovery({
      fixtures, published: published.data, rpcResult,
      setPhase: value => { phase = value; },
    });
    console.log('PASS: Customer public discovery checks=' + discovery.passed);

    // Unfiltered owner-scoped reads: RLS must enforce isolation, not a user filter.
    const readSaved = async (actor, kind) => {
      if (!['custA', 'custB'].includes(actor) || !['offer', 'business'].includes(kind)) {
        throw Error('Invalid QA favorite read scope');
      }
      const table = kind === 'offer' ? 'saved_offers' : 'saved_businesses';
      const url = new URL('/rest/v1/' + table, supabase);
      url.searchParams.set('select', 'id,user_id,' + kind + '_id,created_at');
      url.searchParams.set('limit', '2');
      const res = await fetch(url, {
        method: 'GET', redirect: 'error', cache: 'no-store',
        headers: { apikey: publicKey, Authorization: 'Bearer ' + (await sessions[actor].tokenProvider()) },
        signal: AbortSignal.timeout(18000),
      });
      const data = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, data };
    };
    phase = 'Customer favorites: preflight';
    const favorites = await verifyCustomerFavorites({
      fixtures, roles, rpcResult, readSaved,
      verifyPage: (actor, populated) => verifyFavoritesBrowser({
        context: sessions[actor].context, origin: origins.customer,
        names: { offer: published.data.title, business: a.name }, populated,
      }),
      setPhase: value => { phase = value; },
    });
    console.log('PASS: Customer favorites checks=' + favorites.passed + '; cleanup verified');

    phase = 'Storage';
    // 1. Positive + negative + expiry Storage verification across all 4 writable buckets + reserved bucket.
    const actorIds = Object.fromEntries(REQUIRED_ROLES.map((k) => [k, roles[k].userId]));
    const storageRes = await verifyExtendedWritableStorage({
      project: supabase,
      businessId: fixtures.bizA,
      draftVersionId: fixtures.draftOfferVersionId,
      openComplaintId: fixtures.openComplaintId,
      actors: actorIds,
      probeNamespace,
      request: requestStorage,
      download: (url) => fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(18000) }),
    });
    console.log(`PASS: Batch 1 Storage 4-writable-buckets + reserved checks=${storageRes.totalChecks}`);

    // 2. Full 12-role RPC authorization matrix, with exact window pre/post checks.
    await runRpcMatrix();


  } finally {
    let cleanupFailed = await cleanupQASessions(sessionList, (page) => endSession(page));
    // Complete remaining teardown even if closing the browser itself fails.
    try {
      await browser.close();
    } catch {
      cleanupFailed = true;
    }
    const serverResults = await Promise.allSettled([
      new Promise((resolve, reject) => merchantServer.close((error) => error ? reject(error) : resolve())),
      new Promise((resolve, reject) => customerServer.close((error) => error ? reject(error) : resolve())),
      new Promise((resolve, reject) => adminServer.close((error) => error ? reject(error) : resolve())),
    ]);
    if (serverResults.some(result => result.status === 'rejected')) cleanupFailed = true;
    if (cleanupFailed) {
      phase = 'session cleanup';
      throw Error('Batch 1 QA session cleanup failed; revoke active sessions before retry.');
    }
    console.log('PASS: QA browser sign-out and context cleanup');
  }
  } catch {
    // Keep role/phase diagnostics only. Assertion actual/expected, browser traces,
    // HTTP bodies and provider errors may contain private IDs, URLs or tokens.
    throw Error('Signed Development check failed: ' + phase);
  }
});
