'use strict';
// Real running Expo Web application, real Clerk guest state, no preview=1 and NO cloud writes.
// Opt in: WOW_MERCHANT_WEB_URL=http://127.0.0.1:8081 node scripts/test-merchant-guest-playwright.cjs
const { test, before, after } = require('node:test');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const rootUrl = process.env.WOW_MERCHANT_WEB_URL;
const exportDir = process.env.WOW_MERCHANT_WEB_EXPORT_DIR;
const expectProductionPreviewDenied = process.env.WOW_EXPECT_PRODUCTION_PREVIEW_DENIED === '1';
// Cold Metro development sessions must compile the first web bundle on demand.
// Keep the static-export diagnostic bounded to its original 12 seconds.
const bootstrapTimeoutMs = rootUrl
  ? Math.min(60000, Math.max(12000, Number(process.env.WOW_MERCHANT_BOOTSTRAP_TIMEOUT_MS) || 60000))
  : 12000;
if (!rootUrl && !exportDir) {
  throw new Error('Provide WOW_MERCHANT_WEB_URL or WOW_MERCHANT_WEB_EXPORT_DIR.');
}
let origin = rootUrl ? new URL(rootUrl).origin : null;
if (rootUrl && process.env.WOW_ALLOW_REMOTE_GUEST_TEST !== '1' &&
    !['localhost', '127.0.0.1'].includes(new URL(origin).hostname)) {
  throw new Error('Guest browser testing is limited to localhost by default.');
}

let staticServer = null;
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};
before(async () => {
  if (!exportDir) return;
  const root = path.resolve(exportDir);
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    throw new Error('Expo web export does not contain index.html.');
  }
  staticServer = http.createServer((request, response) => {
    let requestedPath;
    try { requestedPath = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
    catch { response.writeHead(400); response.end(); return; }
    const relativePath = requestedPath.replace(/^\/+/, '');
    let target = path.resolve(root, relativePath);
    if (target !== root && !target.startsWith(root + path.sep)) {
      response.writeHead(403); response.end(); return;
    }
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
    if (!fs.existsSync(target) && !path.extname(target) && fs.existsSync(target + '.html')) target += '.html';
    if (!fs.existsSync(target)) {
      // SPA history fallback applies only to routes, never missing JS/CSS/fonts.
      // Otherwise Chromium can receive HTML for JavaScript and remain blank.
      if (path.extname(requestedPath)) {
        response.writeHead(404);
        response.end('Not found');
        return;
      }
      target = path.join(root, 'index.html');
    }
    try {
      response.setHeader('Content-Type', mime[path.extname(target).toLowerCase()] || 'application/octet-stream');
      fs.createReadStream(target).on('error', () => { if (!response.headersSent) response.writeHead(500); response.end(); }).pipe(response);
    } catch { response.writeHead(500); response.end(); }
  });
  await new Promise((resolve, reject) => {
    staticServer.once('error', reject);
    staticServer.listen(0, '127.0.0.1', resolve);
  });
  origin = `http://127.0.0.1:${staticServer.address().port}`;
});
let browserPromise;
async function browser() {
  if (!browserPromise) browserPromise = chromium.launch({ headless: true, args: ['--no-sandbox'] });
  return browserPromise;
}
after(async () => {
  if (browserPromise) await (await browserPromise).close();
  if (staticServer) await new Promise(resolve => staticServer.close(resolve));
});

// This targeted test can run alone via --test-name-pattern=MER-BOOTSTRAP.
// It diagnoses why *every* Merchant page may be blank without requiring 13
// consecutive 20-second waitFor timeouts.
function safeDiagnostic(value) {
  return String(value)
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[url]')
    .replace(/\b(?:pk_(?:test|live)|sb_(?:secret|publishable))_[A-Za-z0-9_-]+\b/g, '[key]')
    .replace(/\beyJ[A-Za-z0-9._-]+\b/g, '[jwt]')
    .slice(0, 600);
}

// Keep diagnostics bounded even if the page's execution context is stalled.
async function boundedPageState(page) {
  let timer;
  try {
    return await Promise.race([
      page.evaluate(() => ({
        readyState: document.readyState,
        rootElements: document.getElementById('root')?.childElementCount ?? null,
        bodyTextLength: document.body?.innerText?.length ?? null,
      })).catch(() => ({ readyState: '<script failed>', rootElements: null })),
      new Promise(resolve => {
        timer = setTimeout(() => resolve({ readyState: '<diagnostic timeout>', rootElements: null }), 2_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Log local Metro endpoint paths, but no external paths, query strings, headers,
// cookies, tokens, response bodies or account data.
function diagnosticRequest(request, origin) {
  const url = new URL(request.url());
  const target = url.origin === origin ? url.hostname + url.pathname : url.hostname;
  return safeDiagnostic(request.method() + ' ' + request.resourceType() + ' ' + target);
}

test('MER-BOOTSTRAP: exported Merchant web renders guest gate or reports exact browser failure', async () => {
  const context = await (await browser()).newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  const httpErrors = [];
  const pending = new Map();
  let navigationStatus = null;
  let stage = 'navigation';
  const startedAt = Date.now();
  const record = (list, value) => { if (list.length < 8) list.push(safeDiagnostic(value)); };
  page.on('pageerror', error => record(pageErrors, error.message));
  page.on('console', message => {
    if (message.type() === 'error') record(consoleErrors, message.text());
  });
  page.on('request', request => pending.set(request, {
    label: diagnosticRequest(request, origin), startedAt: Date.now(),
  }));
  page.on('requestfinished', request => pending.delete(request));
  page.on('requestfailed', request => {
    pending.delete(request);
    record(failedRequests, diagnosticRequest(request, origin) + ' ' + (request.failure()?.errorText || 'failed'));
  });
  page.on('response', response => {
    if (response.request().isNavigationRequest() && response.request().frame() === page.mainFrame()) {
      navigationStatus = response.status();
    }
    if (response.status() >= 400) {
      record(httpErrors, response.status() + ' ' + diagnosticRequest(response.request(), origin));
    }
  });
  try {
    // Keep the same failure thresholds and authorization assertions. The
    // original navigation timeout occurred outside the diagnostic catch.
    try {
      await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 30_000 });
      stage = 'guest-gate';
      await page.getByText('تسجيل الدخول مطلوب').first().waitFor({ timeout: bootstrapTimeoutMs });
    } catch (error) {
      const state = await boundedPageState(page);
      throw new Error('Merchant guest bootstrap did not render. ' + JSON.stringify({
        stage,
        elapsedMs: Date.now() - startedAt,
        pathname: new URL(page.url()).pathname,
        navigationStatus,
        ...state,
        pendingRequests: [...pending.values()].slice(0, 8).map(({label, startedAt}) => ({
          label, elapsedMs: Date.now() - startedAt,
        })),
        pageErrors: pageErrors.slice(0, 4),
        consoleErrors: consoleErrors.slice(0, 4),
        failedRequests: failedRequests.slice(0, 8),
        httpErrors: httpErrors.slice(0, 8),
        waitError: safeDiagnostic(error.message),
      }));
    }
    assert.deepEqual(pageErrors, [], 'Merchant guest gate must not trigger uncaught browser exceptions');
  } finally {
    await context.close();
  }
});

const routes = [
  ['/', 'MER-03'],
  ['/offers', 'MER-04'],
  ['/business/onboarding', 'MER-02-01'],
  ['/business/onboarding/representative', 'MER-02-02'],
  ['/business/onboarding/branches', 'MER-02-03'],
  ['/business/onboarding/review', 'MER-02-04'],
  ['/business/onboarding/status', 'MER-02-05'],
];

for (const [pathname, screen] of routes) {
  test(`${screen}: real guest cannot access merchant workspace (${pathname})`, async () => {
    const context = await (await browser()).newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const unintendedWrites = [];
    const runtimeErrors = [];
    page.on('pageerror', error => runtimeErrors.push(error.message));
    page.on('request', request => {
      const url = request.url();
      const method = request.method();
      const tableMutation = /\/rest\/v1\//.test(url) && ['PATCH', 'PUT', 'DELETE'].includes(method);
      const postTable = /\/rest\/v1\//.test(url) && method === 'POST' && !/\/rpc\//.test(url);
      const mutationRpc = /\/rest\/v1\/rpc\/wow_(?:create|update|delete|save|submit|set|approve|reject|upload)/.test(url);
      if (tableMutation || postTable || mutationRpc) unintendedWrites.push(`${method} ${new URL(url).pathname}`);
    });
    try {
      const pageUrl = new URL(pathname, origin);
      if (expectProductionPreviewDenied) pageUrl.searchParams.set('preview', '1');
      assert.equal(pageUrl.searchParams.get('preview'), expectProductionPreviewDenied ? '1' : null);
      await page.goto(pageUrl.href, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.getByText('تسجيل الدخول مطلوب').first().waitFor({ timeout: 20_000 });
      await page.getByRole('button', { name: 'تسجيل الدخول عبر Google' }).first().waitFor({ timeout: 10_000 });
      await page.getByRole('button', { name: 'تسجيل الدخول عبر Facebook' }).first().waitFor({ timeout: 10_000 });
      assert.equal(unintendedWrites.length, 0, `Unexpected guest mutations: ${unintendedWrites.join(', ')}`);
      assert.deepEqual(runtimeErrors, [], `Browser errors: ${runtimeErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}


// Synthetic rendering checks complement, but never replace, authenticated E2E.
const previewScreens = [
  ['/business/onboarding', 'لنبدأ بإضافة نشاطك التجاري', 'MER-02-01'],
  ['/business/onboarding/representative', 'حدّد ممثلك المفوض', 'MER-02-02'],
  ['/business/onboarding/branches', 'أضف فروع نشاطك', 'MER-02-03'],
  ['/business/onboarding/review', 'ملخص الطلب', 'MER-02-04'],
  ['/business/onboarding/status', 'حالة التأهيل', 'MER-02-05'],
];
for (const [pathname, expected, name] of previewScreens) {
  test(name + ': development preview renders without cloud writes', { skip: expectProductionPreviewDenied }, async () => {
    const context = await (await browser()).newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const unintendedWrites = [];
    const runtimeErrors = [];
    page.on('pageerror', error => runtimeErrors.push(error.message));
    page.on('request', request => {
      const url = request.url();
      const method = request.method();
      const postTable = /\/rest\/v1\//.test(url) && method === 'POST' && !/\/rpc\//.test(url);
      const tableWrite = /\/rest\/v1\//.test(url) && ['PATCH','PUT','DELETE'].includes(method);
      const writeRpc = method === 'POST' && /\/rest\/v1\/rpc\/wow_(?:create|update|delete|save|submit|set|approve|reject|upload)/.test(url);
      if (postTable || tableWrite || writeRpc) unintendedWrites.push(method+' '+new URL(url).pathname);
    });
    try {
      const url = new URL(pathname, origin);
      url.searchParams.set('preview', '1');
      url.searchParams.set('businessId', 'dev-synthetic-business-uuid');
      await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      const ready = page.getByText(expected, { exact: false }).first();
      await ready.waitFor({ timeout: 20_000 });
      const {checkResponsiveWidths}=require('./lib/stage6-responsive-check.cjs');
      await checkResponsiveWidths(page, ready, name + ' development fixture');
      assert.deepEqual(unintendedWrites, [], 'Synthetic preview attempted a cloud mutation.');
      assert.deepEqual(runtimeErrors, [], 'Preview browser runtime errors.');
    } finally {
      await context.close();
    }
  });
}

test('MER-01-02 account recovery is reachable from unauthenticated merchant sign-in', async () => {
  const context = await (await browser()).newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const runtimeErrors = [];
  page.on('pageerror', error => runtimeErrors.push(error.message));
  try {
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.getByRole('button', { name: 'استعادة الوصول إلى الحساب' }).waitFor({ timeout: 20_000 });
    await page.getByRole('button', { name: 'استعادة الوصول إلى الحساب' }).click();
    await page.getByText('استعادة الوصول إلى حساب التاجر').waitFor({ timeout: 20_000 });
    await page.getByRole('button', { name: 'استعادة حساب Google' }).waitFor();
    await page.getByRole('button', { name: 'استعادة حساب Facebook' }).waitFor();
    await page.getByText(/لا تعيد ملكية نشاط أو تفويضًا ملغى/).waitFor();
    assert.deepEqual(runtimeErrors, [], 'Recovery page must have no runtime errors');
  } finally {
    await context.close();
  }
});

test('MER-01: dedicated merchant sign-in renders legal links and fits compact/desktop viewports', async () => {
 const context=await (await browser()).newContext({viewport:{width:320,height:844}});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  const url=new URL('/sign-in',origin);if(expectProductionPreviewDenied)url.searchParams.set('preview','1');
  await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:30000});
  await page.getByText('تسجيل الدخول مطلوب',{exact:true}).waitFor({timeout:20000});
  const {widths}=require('./lib/stage6-responsive-check.cjs');
  for(const width of widths){
   await page.setViewportSize({width,height:844});
   await page.getByRole('button',{name:'تسجيل الدخول عبر Google',exact:true}).waitFor();
   await page.getByRole('button',{name:'شروط الخدمة',exact:true}).waitFor();
   await page.getByRole('button',{name:'سياسة الخصوصية',exact:true}).waitFor();
   await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),'sign-in horizontal overflow at '+width);
  }
  assert.deepEqual(errors,[]);
 }finally{await context.close();}
});

test('Stage 6: Merchant recovery preserves safe guest history and rejects direct workspace reload', async()=>{
 const {checkResponsiveWidths}=require('./lib/stage6-responsive-check.cjs');
 const context=await (await browser()).newContext({viewport:{width:320,height:900}});
 const page=await context.newPage();const errors=[];
 page.on('pageerror',e=>errors.push(safeDiagnostic(e.message)));
 try{
  await page.goto(origin+'/sign-in',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'استعادة الوصول إلى الحساب'}).click();
  await checkResponsiveWidths(page,page.getByText('استعادة الوصول إلى حساب التاجر',{exact:true}),'Merchant recovery');
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.getByText('تسجيل الدخول مطلوب',{exact:true}).waitFor({timeout:20000});
  await page.goto(origin+'/offers',{waitUntil:'domcontentloaded'});
  await page.getByText('تسجيل الدخول مطلوب',{exact:true}).waitFor({timeout:20000});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByText('تسجيل الدخول مطلوب',{exact:true}).waitFor({timeout:20000});
  assert.deepEqual(errors,[]);
 }finally{await context.close();}
});


test('MER-09: production guest preserves complaint deep-link destination and scope without private access', { skip: !expectProductionPreviewDenied }, async () => {
  const context=await (await browser()).newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  const errors=[], writes=[];
  page.on('pageerror',e=>errors.push(safeDiagnostic(e.message)));
  page.on('request',request=>{
    const method=request.method(),url=new URL(request.url());
    if (/\/rest\/v1\//.test(url.pathname) &&
        (['PATCH','PUT','DELETE'].includes(method) ||
         (method==='POST'&&!url.pathname.includes('/rpc/')) ||
         /\/rpc\/wow_(?:create|update|delete|save|submit|set|approve|reject|upload)/.test(url.pathname))) writes.push(method);
  });
  const complaintId='11111111-1111-4111-8111-111111111111';
  const businessId='22222222-2222-4222-8222-222222222222';
  const destination=new URL('/complaints/details',origin);
  destination.searchParams.set('complaintId',complaintId);
  destination.searchParams.set('businessId',businessId);
  const verify=async()=>{
    await page.getByText('تسجيل الدخول مطلوب',{exact:true}).first().waitFor({timeout:20000});
    const actual=new URL(page.url());
    assert.equal(actual.origin,destination.origin);
    assert.equal(actual.pathname,destination.pathname,'Production complaint route must not silently reset to home');
    assert.equal(actual.searchParams.get('complaintId'),complaintId);
    assert.equal(actual.searchParams.get('businessId'),businessId);
    assert.equal(await page.getByText('تفاصيل الشكوى',{exact:true}).count(),0,'Private complaint page must remain gated');
  };
  try {
    await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
    await page.getByText('تسجيل الدخول مطلوب',{exact:true}).first().waitFor({timeout:20000});
    await page.goto(destination.href,{waitUntil:'domcontentloaded'});
    await verify();
    await page.reload({waitUntil:'domcontentloaded'});
    await verify();
    assert.deepEqual(errors,[]);
    assert.deepEqual(writes,[]);
  } finally { await context.close(); }
});
