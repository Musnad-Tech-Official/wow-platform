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
  verifyExtendedRoleAndWorkflowMatrix,
} = require('./lib/stage6-batch1-extended.cjs');
const { registerQASession, cleanupQASessions } = require('./lib/stage6-qa-session-lifecycle.cjs');

const SUPABASE_ORIGIN = 'https://jfqmdnffqwkqevdhmtfi.supabase.co';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLERK_ID_RE = /^user_[A-Za-z0-9]+$/;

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

const REQUIRED_ROLES = [
  'owner',
  'nonowner',
  'empAssigned',
  'empUnassigned',
  'empZero',
  'empRevoked',
  'custA',
  'custB',
  'admViewer',
  'admReviewer',
  'admConflict',
  'userSuspended',
];

function loadExtendedConfig() {
  const raw = process.env.WOW_EXTENDED_ROLES_JSON;
  if (!raw) throw Error('Missing WOW_EXTENDED_ROLES_JSON protected configuration.');
  const roles = JSON.parse(raw);
  const seenEmails = new Set();
  const seenIds = new Set();
  for (const key of REQUIRED_ROLES) {
    const entry = roles[key];
    assert.ok(entry?.email && entry?.userId, `Missing isolated identity for role ${key}`);
    assert.match(entry.userId, CLERK_ID_RE, `Invalid Clerk subject for role ${key}`);
    assert.equal(seenEmails.has(entry.email), false, `Duplicate email for role ${key}`);
    assert.equal(seenIds.has(entry.userId), false, `Duplicate subject for role ${key}`);
    seenEmails.add(entry.email);
    seenIds.add(entry.userId);
  }
  const fixturesRaw = process.env.WOW_EXTENDED_FIXTURES_JSON;
  if (!fixturesRaw) throw Error('Missing WOW_EXTENDED_FIXTURES_JSON fixture descriptors.');
  const fixtures = JSON.parse(fixturesRaw);
  for (const field of [
    'bizA',
    'bizB',
    'bizASecond',
    'brA1',
    'brA2',
    'pendingPaymentId',
    'draftOfferVersionId',
    'publishedOfferId',
    'pendingOfferVersionId',
    'pendingVerificationId',
    'openComplaintId',
  ]) {
    assert.match(String(fixtures[field] || ''), UUID_RE, `Invalid or missing fixture UUID: ${field}`);
  }
  assert.equal(fixtures.bizA, '6b092933-1b0e-4db8-91ec-e14733353736', 'Only approved retained QA business');
  assert.equal(new Set([fixtures.bizA, fixtures.bizB, fixtures.bizASecond]).size, 3, 'Three distinct QA business fixtures required');
  assert.notEqual(fixtures.brA1, fixtures.brA2, 'Branch fixtures must be distinct');
  assert.ok(typeof fixtures.confidentialMarker === 'string' && fixtures.confidentialMarker.length >= 12, 'Distinct synthetic confidential marker required');
  return { roles, fixtures };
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

function createSpaServer(exportDir, authHtml) {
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
  const { roles, fixtures } = loadExtendedConfig();
  const runId = process.env.GITHUB_RUN_ID;
  const attempt = process.env.GITHUB_RUN_ATTEMPT;
  if (!/^\d{1,24}$/.test(runId || '') || !/^\d{1,8}$/.test(attempt || '')) {
    throw Error('GitHub run ID and attempt are required for cleanup reconciliation');
  }
  const probeNamespace = runId + ':' + attempt;
  phase = 'local web servers';
  const authHtml =
    '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
    `<script async crossorigin="anonymous" data-clerk-publishable-key="${pk}" src="https://${clerkDomain}/npm/@clerk/clerk-js@6.40.1/dist/clerk.browser.js"></script>` +
    '</body></html>';

  const merchantServer = createSpaServer(process.env.WOW_MERCHANT_WEB_EXPORT_DIR || '', authHtml);
  const customerServer = createSpaServer(process.env.WOW_CUSTOMER_WEB_EXPORT_DIR || '', authHtml);
  const adminServer = createSpaServer(process.env.WOW_ADMIN_WEB_EXPORT_DIR || '', authHtml);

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
    for (const roleKey of REQUIRED_ROLES) {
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

    phase = 'RPC matrix';
    // 2. Full 12-role RPC authorization, conflict-of-interest, pause, and privacy matrix.
    const matrixRes = await verifyExtendedRoleAndWorkflowMatrix({ fixtures, rpcResult });
    console.log(`PASS: Batch 1 RPC role/workflow groups=${matrixRes.passed.join(',')}`);

    // 3. Real Playwright SPA journeys: Customer (W00-W02), Merchant multi-business & complaint switch (W03-W09), Admin (W06-W07).
    phase = 'Customer SPA';
    const custUi = await sessions.custA.context.newPage();
    try {
      await custUi.goto(`${origins.customer}/offer/${fixtures.publishedOfferId}`, { waitUntil: 'domcontentloaded' });
      await custUi.getByText(published.data.title, { exact: true }).first().waitFor({ timeout: 30000 });
    } finally {
      await custUi.close();
    }

    phase = 'Merchant SPA';
    const ownerUi = await sessions.owner.context.newPage();
    try {
      await ownerUi.goto(`${origins.merchant}/?businessId=${fixtures.bizA}`, { waitUntil: 'domcontentloaded' });
      await ownerUi.getByText('لوحة التاجر', { exact: true }).first().waitFor({ timeout: 30000 });
      await ownerUi.getByLabel('النشاط الحالي: ' + a.name, { exact: true }).first().waitFor({ timeout: 30000 });
      await ownerUi.goto(`${origins.merchant}/complaints/details?complaintId=${fixtures.openComplaintId}&businessId=${fixtures.bizA}`, {
        waitUntil: 'domcontentloaded',
      });
      await ownerUi.getByText('تفاصيل الشكوى', { exact: true }).first().waitFor({ timeout: 30000 });
      await ownerUi.getByText(published.data.title, { exact: true }).first().waitFor({ timeout: 30000 });
      await ownerUi.goto(`${origins.merchant}/?businessId=${fixtures.bizASecond}`, { waitUntil: 'domcontentloaded' });
      await ownerUi.getByLabel('النشاط الحالي: ' + aSecond.name, { exact: true }).first().waitFor({ timeout: 30000 });
      await ownerUi.goto(`${origins.merchant}/?businessId=${fixtures.bizB}`, { waitUntil: 'domcontentloaded' });
      await ownerUi.getByText('لوحة التاجر', { exact: true }).first().waitFor({ timeout: 30000 });
      await ownerUi.getByLabel('النشاط الحالي: ' + b.name, { exact: true }).waitFor({ state: 'hidden', timeout: 30000 });
    } finally {
      await ownerUi.close();
    }

    phase = 'Admin SPA';
    const adminUi = await sessions.admReviewer.context.newPage();
    try {
      await adminUi.setViewportSize({ width: 1440, height: 900 });
      await adminUi.goto(`${origins.admin}/verifications`, { waitUntil: 'domcontentloaded' });
      await adminUi.getByText('الأنشطة والفروع وطلبات المراجعة', { exact: false }).first().waitFor({ timeout: 30000 });
    } finally {
      await adminUi.close();
    }
    console.log('PASS: Batch 1 authenticated Customer, Merchant multi-business, and Admin SPA checks.');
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
  }
  } catch {
    // Keep role/phase diagnostics only. Assertion actual/expected, browser traces,
    // HTTP bodies and provider errors may contain private IDs, URLs or tokens.
    throw Error('Signed Development check failed: ' + phase);
  }
});
