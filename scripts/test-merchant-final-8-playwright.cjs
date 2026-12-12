// scripts/test-merchant-final-8-playwright.cjs
// Playwright Browser Test & Screenshot Capture for MUSNAD-WOW Merchant Final 8 Screens
// Screens: MER-12, MER-07, MER-07-01, MER-10, MER-11, MER-11-01, MER-08, MER-09
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execSync } = require('node:child_process');
const { chromium } = require('playwright');
const { complaintTitleLocator, assertComplaintTitle } = require('./lib/stage6-merchant-journey.cjs');

const rootUrl = process.env.WOW_MERCHANT_WEB_URL;
const exportDir = process.env.WOW_MERCHANT_WEB_EXPORT_DIR || path.resolve(__dirname, '../apps/merchant/dist');
const screenshotDir = path.resolve(__dirname, '../rendered_screenshots');
const scrollDiagnosticDir = path.resolve(__dirname, '../rendered_screenshots_scroll');
const darkDiagnosticDir = path.resolve(__dirname, '../rendered_screenshots_dark');
const previous13ScreensDir = path.resolve(__dirname, '../rendered_screenshots_previous13');

let staticServer = null;
let origin = rootUrl ? new URL(rootUrl).origin : null;
let browser = null;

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
  if (!fs.existsSync(screenshotDir)) {
    fs.mkdirSync(screenshotDir, { recursive: true });
  }
  if (!fs.existsSync(scrollDiagnosticDir)) {
    fs.mkdirSync(scrollDiagnosticDir, { recursive: true });
  }
  if (!fs.existsSync(darkDiagnosticDir)) {
    fs.mkdirSync(darkDiagnosticDir, { recursive: true });
  }
  if (!fs.existsSync(previous13ScreensDir)) {
    fs.mkdirSync(previous13ScreensDir, { recursive: true });
  }

  if (!rootUrl) {
    const root = path.resolve(exportDir);
    if (!fs.existsSync(path.join(root, 'index.html'))) {
      throw new Error(`Expo web export does not contain index.html at ${root}`);
    }

    staticServer = http.createServer((request, response) => {
      let requestedPath;
      try {
        requestedPath = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      } catch {
        response.writeHead(400);
        response.end();
        return;
      }
      const relativePath = requestedPath.replace(/^\/+/, '');
      let target = path.resolve(root, relativePath);
      if (target !== root && !target.startsWith(root + path.sep)) {
        response.writeHead(403);
        response.end();
        return;
      }
      if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
        target = path.join(target, 'index.html');
      }
      if (!fs.existsSync(target) && !path.extname(target) && fs.existsSync(target + '.html')) {
        target += '.html';
      }
      if (!fs.existsSync(target)) {
        target = path.join(root, 'index.html');
      }
      try {
        response.setHeader(
          'Content-Type',
          mime[path.extname(target).toLowerCase()] || 'application/octet-stream'
        );
        fs.createReadStream(target)
          .on('error', () => {
            if (!response.headersSent) response.writeHead(500);
            response.end();
          })
          .pipe(response);
      } catch {
        response.writeHead(500);
        response.end();
      }
    });

    await new Promise((resolve) => {
      staticServer.listen(0, '127.0.0.1', () => {
        origin = `http://127.0.0.1:${staticServer.address().port}`;
        resolve();
      });
    });
  }

  browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
});

after(async () => {
  if (browser) await browser.close();
  if (staticServer) await new Promise((resolve) => staticServer.close(resolve));
});

const final8Screens = [
  { id: 'MER-12', path: '/business/account', name: 'Business Account & Revisions', screenshot: 'MER-12_LIGHT_PHONE.png' },
  { id: 'MER-07', path: '/business/branches', name: 'Branches Management', screenshot: 'MER-07_LIGHT_PHONE.png' },
  { id: 'MER-07-01', path: '/business/branches/editor', name: 'Branch Editor', screenshot: 'MER-07-01_LIGHT_PHONE.png' },
  { id: 'MER-10', path: '/business/subscription', name: 'Subscription & Entitlements', screenshot: 'MER-10_LIGHT_PHONE.png' },
  { id: 'MER-11', path: '/business/team', name: 'Team & Delegated Roles', screenshot: 'MER-11_LIGHT_PHONE.png' },
  { id: 'MER-11-01', path: '/business/team/editor', name: 'Team Permissions Editor', screenshot: 'MER-11-01_LIGHT_PHONE.png' },
  { id: 'MER-08', path: '/complaints', name: 'Merchant Complaints List', screenshot: 'MER-08_LIGHT_PHONE.png' },
  { id: 'MER-09', path: '/complaints/details', name: 'Complaint Details & Official Response', screenshot: 'MER-09_LIGHT_PHONE.png' },
];


const previewHeadings = {
  '/business/account': 'حساب النشاط',
  '/business/branches': 'فروع النشاط',
  '/business/branches/editor': 'بيانات الفرع',
  '/business/subscription': 'الاشتراك والصلاحية',
  '/business/team': 'الموظفون المفوضون',
  '/business/team/editor': /إضافة موظف مفوض|تعديل صلاحيات الموظف/,
  '/complaints': 'شكاوى النشاط',
  '/complaints/details': 'تفاصيل الشكوى',
  '/business/onboarding': 'لنبدأ بإضافة نشاطك التجاري',
  '/business/onboarding/representative': 'حدّد ممثلك المفوض',
  '/business/onboarding/branches': 'أضف فروع نشاطك',
  '/business/onboarding/review': 'ملخص الطلب',
  '/business/onboarding/status': 'حالة التأهيل',
  '/': 'لوحة التاجر',
  '/offers': 'إدارة العروض',
  '/offers/details': 'تفاصيل العرض وحالته',
};

async function openPreview(page, url) {
  // Live Metro and Clerk maintain active requests, so networkidle is not a
  // readiness contract. Require HTTP success and rendered screen content.
  const response = await page.goto(url.href, {
    waitUntil: 'domcontentloaded', timeout: 30_000,
  });
  assert.equal(response?.status(), 200, 'Preview HTML must load: ' + url.pathname);
  const heading = previewHeadings[url.pathname];
  if (heading) {
    await page.getByText(heading, { exact: typeof heading === 'string' })
      .first().waitFor({ state: 'visible', timeout: 20_000 });
  }
  await page.waitForFunction(() => {
    const body = document.body?.innerText?.trim() || '';
    return body.length > 20 &&
      !body.includes('تسجيل الدخول مطلوب') &&
      !/Hydration failed|Uncaught Error|Requiring unknown module/.test(body);
  }, undefined, { timeout: 20_000 });
  assert.equal(await page.getByText('تسجيل الدخول مطلوب').count(), 0,
    'Development preview must render the requested screen: ' + url.pathname);
  // Font loading is independent of the development WebSocket lifecycle.
  await page.evaluate(() => Promise.race([
    document.fonts?.ready ?? Promise.resolve(),
    new Promise(resolve => setTimeout(resolve, 1500)),
  ]));
}

for (const screen of final8Screens) {
  test(`PLAYWRIGHT GUEST: ${screen.id} (${screen.path}) gates real unauthenticated access`, async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const unintendedWrites = [];
    const runtimeErrors = [];

    page.on('pageerror', (err) => runtimeErrors.push(err.message));
    page.on('request', (req) => {
      const url = req.url();
      const method = req.method();
      const tableMutation = /\/rest\/v1\//.test(url) && ['PATCH', 'PUT', 'DELETE'].includes(method);
      const postTable = /\/rest\/v1\//.test(url) && method === 'POST' && !/\/rpc\//.test(url);
      const mutationRpc =
        /\/rest\/v1\/rpc\/wow_(?:create|update|delete|save|submit|set|approve|reject|upload)/.test(url);
      if (tableMutation || postTable || mutationRpc) {
        unintendedWrites.push(`${method} ${new URL(url).pathname}`);
      }
    });

    try {
      const pageUrl = new URL(screen.path, origin);
      await page.goto(pageUrl.href, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.getByText('تسجيل الدخول مطلوب').first().waitFor({ timeout: 20_000 });
      await page.getByRole('button', { name: 'تسجيل الدخول عبر Google' }).first().waitFor({ timeout: 10_000 });
      await page.getByRole('button', { name: 'تسجيل الدخول عبر Facebook' }).first().waitFor({ timeout: 10_000 });

      assert.equal(
        unintendedWrites.length,
        0,
        `Unexpected guest mutations on ${screen.path}: ${unintendedWrites.join(', ')}`
      );
      assert.deepEqual(runtimeErrors, [], `Browser runtime errors on ${screen.path}: ${runtimeErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });

  test(`PLAYWRIGHT PREVIEW & SCREENSHOT: ${screen.id} renders in 390x844 light mode`, async () => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      colorScheme: 'light',
    });
    const page = await context.newPage();
    const runtimeErrors = [];
    page.on('pageerror', (err) => runtimeErrors.push(err.message));

    try {
      const pageUrl = new URL(screen.path + '?preview=1', origin);
      await openPreview(page, pageUrl);
      await page.waitForTimeout(1000); // Allow fonts and images to settle

      const screenshotPath = path.join(screenshotDir, screen.screenshot);
      await page.screenshot({ path: screenshotPath, fullPage: false });
      // Expo's ScrollView uses an internal scroller. Playwright fullPage=true
      // captures only the same 390x844 viewport; scroll the actual content
      // container and save supplementary phone frames instead.
      const scrollArea = await page.evaluate(() => {
        const candidates = Array.from(document.querySelectorAll('*')).filter((el) => {
          const view = getComputedStyle(el);
          return el.scrollHeight > el.clientHeight + 80 &&
            el.clientHeight >= 180 && el.clientWidth >= 240 &&
            (view.overflowY === 'auto' || view.overflowY === 'scroll');
        });
        candidates.sort((left, right) =>
          (right.scrollHeight - right.clientHeight) -
          (left.scrollHeight - left.clientHeight)
        );
        const selected = candidates[0];
        if (!selected) return null;
        selected.setAttribute('data-wow-scroll-diagnostic', '1');
        return {
          maxScroll: selected.scrollHeight - selected.clientHeight,
          visibleHeight: selected.clientHeight,
        };
      });
      if (scrollArea) {
        const steps = Math.min(8, Math.max(1,
          Math.ceil(scrollArea.maxScroll / Math.max(scrollArea.visibleHeight * 0.72, 150))
        ));
        for (let segment = 1; segment <= steps; segment++) {
          const offset = Math.round((scrollArea.maxScroll * segment) / steps);
          await page.locator('[data-wow-scroll-diagnostic="1"]')
            .evaluate((node, value) => { node.scrollTop = value; }, offset);
          await page.waitForTimeout(150);
          const fileName = screen.id + '_LIGHT_SCROLL_' + String(segment).padStart(2, '0') + '.png';
          await page.screenshot({ path: path.join(scrollDiagnosticDir, fileName), fullPage: false });
        }
      }

      assert(fs.existsSync(screenshotPath), `Screenshot missing: ${screenshotPath}`);
      const stats = fs.statSync(screenshotPath);
      assert(stats.size > 10000, `Screenshot suspiciously small (${stats.size} bytes) for ${screen.id}`);
      assert.deepEqual(runtimeErrors, [], `Runtime errors in preview mode on ${screen.path}: ${runtimeErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}


for (const screen of final8Screens) {
  test(`PLAYWRIGHT DARK & RESPONSIVE: ${screen.id} renders without errors or horizontal overflow`, async () => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      colorScheme: 'dark',
    });
    const page = await context.newPage();
    const runtimeErrors = [];
    page.on('pageerror', (error) => runtimeErrors.push(error.message));
    try {
      await openPreview(page, new URL(screen.path + '?preview=1', origin));
      await page.waitForTimeout(300);
      const pathName = path.join(darkDiagnosticDir, screen.id + '_DARK_PHONE.png');
      await page.screenshot({ path: pathName, fullPage: false });
      assert(fs.existsSync(pathName) && fs.statSync(pathName).size > 10000,
        'Missing dark screenshot for ' + screen.id);
      const sizes = await page.evaluate(() => ({
        viewport: window.innerWidth,
        document: document.documentElement.scrollWidth,
      }));
      assert(sizes.document <= sizes.viewport + 2,
        `Horizontal overflow on ${screen.id} in dark mode: ${JSON.stringify(sizes)}`);
      assert.deepEqual(runtimeErrors, [], 'Dark-mode runtime errors for ' + screen.id);
    } finally {
      await context.close();
    }
  });
}


// These are the thirteen merchant screens implemented before the final-eight batch.
// This test is an actual Expo Web runtime check, NOT proof of authenticated E2E.
// MER-01-01 (sign-in) is checked through the guest suites. MER-01-02 (recovery)
// remains a separate product completeness gate until safely implemented.
const previous13Screens = [
  ['MER-02-01', '/business/onboarding'],
  ['MER-02-02', '/business/onboarding/representative'],
  ['MER-02-03', '/business/onboarding/branches'],
  ['MER-02-04', '/business/onboarding/review'],
  ['MER-02-05', '/business/onboarding/status'],
  ['MER-03', '/'],
  ['MER-04', '/offers'],
  ['MER-05-01', '/offers/editor'],
  ['MER-05-02', '/offers/editor/pricing'],
  ['MER-05-03', '/offers/editor/branches'],
  ['MER-05-04', '/offers/editor/evidence'],
  ['MER-05-05', '/offers/editor/review'],
  ['MER-06', '/offers/details'],
];

for (const [screenId, pathname] of previous13Screens) {
  test(`PLAYWRIGHT LEGACY: ${screenId} renders in light and dark without guest bypass or runtime errors`, async () => {
    for (const scheme of ['light', 'dark']) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        colorScheme: scheme,
      });
      const page = await context.newPage();
      const runtimeErrors = [];
      const mutationRequests = [];
      page.on('pageerror', (error) => runtimeErrors.push(error.message));
      page.on('request', (request) => {
        const url = request.url(), method = request.method();
        if ((/\/rest\/v1\//.test(url) && ['PATCH', 'PUT', 'DELETE'].includes(method)) ||
            (method === 'POST' && /\/rest\/v1\/rpc\/wow_(?:create|update|delete|save|submit|set|approve|reject)/.test(url))) {
          mutationRequests.push(method + ' ' + new URL(url).pathname);
        }
      });
      try {
        await openPreview(page, new URL(pathname + '?preview=1', origin));
        await page.waitForTimeout(200);
        const textLength = await page.locator('body').evaluate((body) =>
          (body.innerText || body.textContent || '').trim().length
        );
        assert(textLength > 20,
          `${screenId}: a usable screen did not render in ${scheme} mode`);
        assert.equal(await page.getByText('تسجيل الدخول مطلوب').count(), 0,
          `${screenId}: a development preview unexpectedly shows guest gate`);
        const fileName = screenId + '_' + scheme.toUpperCase() + '_PHONE.png';
        const destination = path.join(previous13ScreensDir, fileName);
        await page.screenshot({ path: destination, fullPage: false });
        assert(fs.existsSync(destination) && fs.statSync(destination).size > 10000,
          `${screenId}: screenshot missing in ${scheme} mode`);
        const sizes = await page.evaluate(() => ({
          document: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
        }));
        assert(sizes.document <= sizes.viewport + 3,
          `${screenId}: horizontal overflow in ${scheme}: ${JSON.stringify(sizes)}`);
        assert.deepEqual(runtimeErrors, [], `${screenId}: React errors in ${scheme}`);
        assert.deepEqual(mutationRequests, [],
          `${screenId}: a development preview must not modify cloud records`);
      } finally {
        await context.close();
      }
    }
  });
}

test('PLAYWRIGHT INTERACTION: complaint filters show only selected status', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const page = await context.newPage();
  try {
    await openPreview(page, new URL('/complaints?preview=1', origin));
    await page.getByRole('tab', { name: 'مغلقة' }).click();
    await page.getByText('CASE-008').waitFor();
    assert.equal(await page.getByText('CASE-018').count(), 0);
    await page.getByRole('tab', { name: 'الكل' }).click();
    await page.getByText('CASE-018').waitFor();
  } finally {
    await context.close();
  }
});

// DEC-013: discriminate a retained hidden list match from a missing detail title.
// Real Expo development preview only; synthetic records, no signed acceptance claim.
test('PLAYWRIGHT DIAGNOSTIC: MER-09 detail title versus retained list match', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  try {
    const offer = 'سماعات لاسلكية مع ضمان المحل';
    await openPreview(page, new URL('/complaints?preview=1', origin));
    const card = page.getByRole('button', { name: 'شكوى CASE-018', exact: true });
    await card.getByText(offer, { exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    await card.click();
    await page.getByText('تفاصيل الشكوى', { exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    const route = new URL(page.url());
    assert.equal(route.pathname, '/complaints/details');
    assert.equal(route.searchParams.get('complaintId'), 'case-018-uuid');
    assert.equal(route.searchParams.get('preview'), '1');
    const authorized = page.getByText('معلومات مصرح بها', { exact: true });
    await authorized.waitFor({ state: 'visible', timeout: 20000 });
    const section = authorized.locator('..');
    const globalMatches = page.getByText(offer, { exact: true });
    const detailMatches = complaintTitleLocator(page, offer);
    await assertComplaintTitle(page, offer, 20000);
    const result = {
      exactMatches: await globalMatches.count(),
      firstVisible: await globalMatches.first().isVisible(),
      detailMatches: await detailMatches.count(),
      detailVisible: await detailMatches.isVisible(),
    };
    assert.equal(result.detailMatches, 1);
    assert.equal(result.detailVisible, true);
    const wrongOffer = 'ملحقات هاتف مختارة';
    assert.ok(await page.getByText(wrongOffer, { exact: true }).count() > 0, 'unrelated title remains mounted in list');
    assert.equal(await section.getByText(wrongOffer, { exact: true }).count(), 0);
    await assert.rejects(assertComplaintTitle(page, wrongOffer, 500), {name: 'TimeoutError'});
    console.log('MER-09 title locator evidence: ' + JSON.stringify(result));
    // Do not require a hidden screen to remain mounted in future router versions.
    console.log('MER-09 hidden-first mechanism reproduced: ' +
      (result.exactMatches > 1 && !result.firstVisible && result.detailVisible));
    const response = await page.reload({waitUntil:'domcontentloaded'});
    assert.equal(response?.status(), 200);
    await assertComplaintTitle(page, offer, 20000);
    assert.equal(new URL(page.url()).pathname, route.pathname);
    assert.equal(new URL(page.url()).searchParams.get('complaintId'), 'case-018-uuid');
    assert.equal(new URL(page.url()).searchParams.get('preview'), '1');
  } finally {
    await context.close();
  }
});

test('PLAYWRIGHT INTERACTION: delegated team active/former tabs remain separate', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const page = await context.newPage();
  try {
    await openPreview(page, new URL('/business/team?preview=1', origin));
    await page.getByRole('tab', { name: /السابقون/ }).click();
    await page.getByText('موظف سابق').waitFor();
    await page.getByRole('tab', { name: /النشطون/ }).click();
    await page.getByText('موظف المبيعات').waitFor();
  } finally {
    await context.close();
  }
});

test('PLAYWRIGHT INTERACTION: merchant reply requires explicit review before send', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const page = await context.newPage();
  try {
    await openPreview(page, new URL('/complaints/details?preview=1', origin));
    await page.getByPlaceholder('رد موضوعي يستند إلى الوقائع المتاحة')
      .fill('أوضح تفاصيل العرض وسياسة السعر المعلن للإدارة.');
    await page.getByRole('button', { name: 'معاينة إرسال الرد' }).click();
    await page.getByText('تأكيد إرسال الرد للإدارة').waitFor();
    await page.getByRole('button', { name: 'تعديل الرد' }).click();
    assert.equal(await page.getByText('تم تسجيل الرد وإشعار فريق المراجعة الإدارية.').count(), 0);
  } finally {
    await context.close();
  }
});

test('PLAYWRIGHT RESPONSIVE: subscription card does not expand document horizontally', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme });
    const page = await context.newPage();
    try {
      await openPreview(page, new URL('/business/subscription?preview=1', origin));
      const metrics = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        windowWidth: window.innerWidth,
      }));
      assert(metrics.documentWidth <= metrics.windowWidth + 2,
        `Subscription horizontal overflow in ${colorScheme} mode: ${JSON.stringify(metrics)}`);
    } finally {
      await context.close();
    }
  }
});

test('PLAYWRIGHT INTERACTION: branch cancellation protects unsaved edits', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const page = await context.newPage();
  try {
    await openPreview(page, new URL('/business/branches/editor?preview=1&mode=new', origin));
    await page.getByPlaceholder('الفرع الرئيسي أو اسم الفرع').fill('فرع معاينة غير محفوظ');
    await page.getByRole('button', { name: 'إلغاء', exact: true }).click();
    await page.getByText('هل تريد إلغاء التغييرات غير المحفوظة؟').waitFor();
    await page.getByRole('button', { name: 'متابعة التحرير' }).click();
    await page.getByPlaceholder('الفرع الرئيسي أو اسم الفرع')
      .waitFor({ state: 'visible' });
  } finally {
    await context.close();
  }
});

test('PLAYWRIGHT INTERACTION: staff permissions cancellation protects unsaved edits', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const page = await context.newPage();
  try {
    await openPreview(page, new URL('/business/team/editor?preview=1&mode=new', origin));
    await page.getByPlaceholder('معرّف المستخدم المسجل (user_...)').fill('user_preview_example');
    await page.getByRole('button', { name: 'إلغاء', exact: true }).click();
    await page.getByText('إلغاء تعديل الصلاحيات؟').waitFor();
    await page.getByRole('button', { name: 'متابعة التحرير' }).click();
    await page.getByPlaceholder('معرّف المستخدم المسجل (user_...)')
      .waitFor({ state: 'visible' });
  } finally {
    await context.close();
  }
});

test('PLAYWRIGHT: Package all 8 screenshots into WOW_MERCHANT_FINAL_8_RENDERED_SCREENSHOTS.zip', () => {
  const zipPath = path.resolve(__dirname, '../WOW_MERCHANT_FINAL_8_RENDERED_SCREENSHOTS.zip');
  if (fs.existsSync(zipPath)) {
    fs.unlinkSync(zipPath);
  }

  // Create ZIP using standard zip command
  execSync(
    `cd "${screenshotDir}" && zip -9 "${zipPath}" MER-12_LIGHT_PHONE.png MER-07_LIGHT_PHONE.png MER-07-01_LIGHT_PHONE.png MER-10_LIGHT_PHONE.png MER-11_LIGHT_PHONE.png MER-11-01_LIGHT_PHONE.png MER-08_LIGHT_PHONE.png MER-09_LIGHT_PHONE.png`,
    { stdio: 'inherit' }
  );

  assert(fs.existsSync(zipPath), 'ZIP archive was not created');
  const zipStats = fs.statSync(zipPath);
  assert(zipStats.size > 50000, `ZIP archive size too small: ${zipStats.size}`);
});

test('PLAYWRIGHT RESPONSIVE: dashboard SVG and offer hero actions remain usable', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme });
    try {
      const page = await context.newPage();
      const warnings = [];
      page.on('console', message => {
        if (/Invalid DOM property.*transform-/i.test(message.text())) warnings.push('invalid SVG transform property');
      });
      await openPreview(page, new URL('/?preview=1', origin));
      await page.getByText('حصة العروض قيد المراجعة').first().waitFor({ state: 'visible', timeout: 10000 });
      assert.deepEqual(warnings, [], 'dashboard SVG DOM warnings: ' + colorScheme);
      await openPreview(page, new URL('/offers?preview=1', origin));
      for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        for (const name of ['دليل العروض', 'إنشاء عرض جديد']) {
          const button = page.getByRole('button', { name, exact: true }).first();
          await button.waitFor({ state: 'visible', timeout: 10000 });
          const bounds = await button.evaluate(el => {
            const rect = el.getBoundingClientRect();
            let left = 0, right = window.innerWidth;
            for (let parent = el.parentElement; parent; parent = parent.parentElement) {
              if (/hidden|clip|auto|scroll/.test(getComputedStyle(parent).overflowX)) {
                const parentRect = parent.getBoundingClientRect();
                left = Math.max(left, parentRect.left);
                right = Math.min(right, parentRect.right);
              }
            }
            return { width: rect.width, height: rect.height, unclipped: rect.left >= left - 1 && rect.right <= right + 1 };
          });
          assert(bounds.unclipped && bounds.width >= 44 && bounds.height >= 44,
            'Offer action clipped or undersized: ' + colorScheme + ' ' + width + ' ' + name + ' ' + JSON.stringify(bounds));
        }
      }
    } finally {
      await context.close();
    }
  }
});

test('PLAYWRIGHT CONTRAST: selected offer controls and status text in both themes', async () => {
  const targets = [
    ['/offers/editor', ['منتج', 'النشاط التجاري:']],
    ['/offers/editor/pricing', ['تخفيض سعري']],
    ['/offers/editor/branches', ['فرع التحرير', 'فرع مؤهل']],
    ['/offers/editor/evidence', ['تم رفع المستند الخاص بنجاح', 'تم الحفظ والرفع']],
    ['/offers/editor/review', ['قائمة التدقيق قبل الإرسال', 'تعديل']],
    ['/offers/details', ['معتمد']],
  ];
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme });
    try {
      const page = await context.newPage();
      for (const [route, labels] of targets) {
        await openPreview(page, new URL(route + '?preview=1', origin));
        for (const label of labels) {
          const locator = page.getByText(label, { exact: label !== 'النشاط التجاري:' }).first();
          await locator.waitFor({ state: 'visible', timeout: 10000 });
          const result = await locator.evaluate(el => {
            // Keep legacy computed RGB exact; modern CSS colors need browser-managed sRGB conversion.
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 1;
            const ctx = canvas.getContext('2d', { colorSpace: 'srgb', colorType: 'float16', willReadFrequently: true });
            const parse = value => {
              const rgb = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/);
              if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
              if (!CSS.supports('color', value)) throw Error('Unsupported computed color: ' + value);
              if (!ctx || ctx.getContextAttributes().colorType !== 'float16') throw Error('High precision sRGB conversion unavailable');
              // Canvas silently ignores an unsupported fillStyle. Verify from two distinct sentinels.
              ctx.fillStyle = '#010203'; ctx.fillStyle = value; const first = ctx.fillStyle;
              ctx.fillStyle = '#040506'; ctx.fillStyle = value;
              if (first !== ctx.fillStyle) throw Error('Canvas cannot resolve computed color: ' + value);
              ctx.clearRect(0, 0, 1, 1); ctx.fillRect(0, 0, 1, 1);
              const { data, pixelFormat } = ctx.getImageData(0, 0, 1, 1, { colorSpace: 'srgb', pixelFormat: 'rgba-float16' });
              if (pixelFormat !== 'rgba-float16' || data.length !== 4 || !Array.from(data).every(Number.isFinite)) throw Error('Invalid sRGB conversion: ' + value);
              // Contrast is measured on the standard sRGB display gamut.
              const clamp = n => Math.min(1, Math.max(0, n));
              return [clamp(data[0]) * 255, clamp(data[1]) * 255, clamp(data[2]) * 255, clamp(data[3])];
            };
            const mix = (foreground, background) => foreground.slice(0,3).map((c,i) => c * foreground[3] + background[i] * (1 - foreground[3])).concat(1);
            const layers = [];
            for (let node = el; node; node = node.parentElement) layers.push(getComputedStyle(node));
            let background = [255,255,255,1];
            for (const layer of [...layers].reverse()) background = mix(parse(layer.backgroundColor), background);
            const foreground = mix(parse(layers[0].color), background);
            const luminance = rgb => rgb.slice(0,3).reduce((total, channel, i) => {
              const n = channel / 255, linear = n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
              return total + linear * [0.2126,0.7152,0.0722][i];
            },0);
            const a = luminance(foreground), b = luminance(background);
            return { ratio: (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05), opacity: layers.reduce((n,s) => n*Number(s.opacity),1) };
          });
          assert(result.ratio >= 4.5 && result.opacity >= 0.99,
            'Text contrast below 4.5:1: ' + colorScheme + ' ' + route + ' ' + label + ' ' + JSON.stringify(result));
        }
      }
    } finally { await context.close(); }
  }
});
test('PLAYWRIGHT ACCESSIBILITY: completed offer step is reachable and usable at phone widths', async () => {
  const failures = [];
  for (const colorScheme of ['light', 'dark']) {
    for (const width of [320, 375, 430]) {
      const context = await browser.newContext({ viewport: { width, height: 844 }, colorScheme });
      try {
        const page = await context.newPage();
        const label = `${width}px ${colorScheme}`;
        await openPreview(page, new URL('/offers/editor/pricing?preview=1', origin));
        const completed = page.getByRole('button', { name: 'خطوة 1: التعريف (مكتملة)', exact: true });
        await completed.waitFor({ state: 'visible', timeout: 10000 });
        const target = await completed.boundingBox();
        const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        const reached = async () => completed.evaluate(element => element === document.activeElement);
        for (let attempt = 0; attempt < 35 && !(await reached()); attempt++) {
          await page.keyboard.press('Tab');
        }
        const keyboard = await reached();
        let returned = false;
        if (keyboard) {
          await page.keyboard.press('Enter');
          try {
            await page.waitForURL(url => url.pathname.replace(/\/$/, '') === '/offers/editor', { timeout: 5000 });
            returned = true;
          } catch (error) {
            if (error.name !== 'TimeoutError') throw error;
          }
        }
        const observation = { width: target?.width, height: target?.height, documentWidth, keyboard, returned };
        console.log('Offer editor accessibility probe:', label, observation);
        if (!target || target.width < 48 || target.height < 48 || target.x < -1 ||
            target.x + target.width > width + 1 || documentWidth > width + 1 || !keyboard || !returned) {
          failures.push(label + ' ' + JSON.stringify(observation));
        }
      } finally {
        await context.close();
      }
    }
  }
  assert.deepEqual(failures, [], 'Completed offer step must be at least 48×48 and usable by keyboard without horizontal overflow.');
});

test('PLAYWRIGHT ACCESSIBILITY: offer review step targets fit without overlap at 320px', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const width = 320;
    const context = await browser.newContext({ viewport: { width, height: 844 }, colorScheme });
    try {
      const page = await context.newPage();
      await openPreview(page, new URL('/offers/editor/review?preview=1', origin));
      const buttons = page.getByRole('button', { name: /^خطوة [1-4]: .+ \(مكتملة\)$/ });
      await buttons.first().waitFor({ state: 'visible', timeout: 10000 });
      assert.equal(await buttons.count(), 4, colorScheme + ': expected four completed steps');
      const targets = await buttons.evaluateAll(elements => elements.map(element => {
        const rect = element.getBoundingClientRect();
        return { label: element.getAttribute('aria-label'), left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      }));
      const byLeft = [...targets].sort((a, b) => a.left - b.left);
      const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      const tabbed = [];
      for (let attempt = 0; attempt < 45 && tabbed.length < targets.length; attempt++) {
        await page.keyboard.press('Tab');
        const label = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
        if (targets.some(target => target.label === label) && !tabbed.includes(label)) tabbed.push(label);
      }
      console.log('Offer editor review accessibility probe:', colorScheme, { targets, documentWidth, tabbed });
      assert(documentWidth <= width + 1, colorScheme + ': horizontal document overflow');
      for (const [index, target] of byLeft.entries()) {
        assert(target.width >= 48 && target.height >= 48, colorScheme + ': undersized ' + target.label);
        assert(target.left >= -1 && target.right <= width + 1, colorScheme + ': out of viewport ' + target.label);
        if (index > 0) {
          assert(target.left >= byLeft[index - 1].right - 0.5, colorScheme + ': overlapping ' + target.label);
        }
      }
      assert.deepEqual(tabbed, targets.map(target => target.label), colorScheme + ': all step buttons must be reachable in order');
      await page.keyboard.press('Enter');
      await page.waitForURL(url => url.pathname.replace(/\/$/, '') === '/offers/editor/evidence', { timeout: 5000 });
    } finally {
      await context.close();
    }
  }
});


test('PLAYWRIGHT FUNCTIONAL: latest rejected revision remains visible with its own review note', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme });
    const writes = [];
    const errors = [];
    try {
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', request => {
        const u = new URL(request.url());
        const method = request.method();
        if ((/\/rest\/v1\//.test(u.pathname) && (['PATCH', 'PUT', 'DELETE'].includes(method) || (method === 'POST' && !u.pathname.includes('/rpc/')))) ||
            (method === 'POST' && /\/rest\/v1\/rpc\/wow_(?:create|update|delete|save|submit|set|approve|reject|upload|attach)/.test(u.pathname)) ||
            (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && /\/storage\/v1\/object\//.test(u.pathname) && !u.pathname.includes('/sign/'))) writes.push(method + ' ' + u.pathname);
      });
      await openPreview(page, new URL('/offers/details?preview=1&reviewPreview=needs_info', origin));
      const note = page.getByText('يرجى توضيح تفاصيل الضمان (معاينة تجريبية).', { exact: true });
      await page.getByRole('button', { name: 'النسخة التي لم تعتمد', exact: true }).click();
      await page.getByText('يحتاج تعديل', { exact: true }).first().waitFor({ state: 'visible' });
      await page.getByText('تعديل العرض الذي يحتاج معلومات إضافية', { exact: true }).first().waitFor({ state: 'visible' });
      await note.waitFor({ state: 'visible' });
      await page.getByRole('button', { name: 'النسخة المعتمدة', exact: true }).click();
      await page.getByText('معتمد', { exact: true }).first().waitFor({ state: 'visible' });
      await note.waitFor({ state: 'hidden' });
      assert.deepEqual(writes, [], 'review revision inspection must not mutate cloud data');
      assert.deepEqual(errors, [], 'review revision inspection must not throw');
    } finally {
      await context.close();
    }
  }
});

test('PLAYWRIGHT FUNCTIONAL: offer editor validates and preserves draft across all five preview steps', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme });
    const writes = [];
    const errors = [];
    try {
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', request => {
        const u = new URL(request.url());
        const method = request.method();
        const tableWrite = /\/rest\/v1\//.test(u.pathname) && (
          ['PATCH', 'PUT', 'DELETE'].includes(method) || (method === 'POST' && !u.pathname.includes('/rpc/')));
        const rpcWrite = method === 'POST' && /\/rest\/v1\/rpc\/wow_(?:create|update|delete|save|submit|set|approve|reject|upload|attach)/.test(u.pathname);
        const storageWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && /\/storage\/v1\/object\//.test(u.pathname) && !u.pathname.includes('/sign/');
        if (tableWrite || rpcWrite || storageWrite) writes.push(method + ' ' + u.pathname);
      });
      const next = name => page.getByRole('button', { name, exact: true });
      const route = path => page.waitForURL(u => u.pathname.replace(/\/$/, '') === path && u.searchParams.get('preview') === '1', { timeout: 10000 });
      const title = 'عرض قبول محرر واو';
      const terms = 'شروط اختبار المسودة؛ لا توجد رسوم إضافية.';
      await openPreview(page, new URL('/offers/editor?preview=1', origin));
      const titleInput = page.getByPlaceholder('مثلاً: صيانة أولية لجهازك أو خصم خاص');
      const nextPricing = next('التالي: الانتقال إلى السعر والمزايا');
      await titleInput.fill('');
      assert.equal(await nextPricing.isDisabled(), true, 'empty title must block progression');
      await titleInput.fill(title);
      await next('نوع العرض: تصفية').click();
      await next('نوع العرض: خدمة').click();
      await next('تحرير بنود العرض').click();
      await page.getByLabel('البند 1: الاسم', { exact: true }).fill('خدمة صيانة تجريبية');
      await page.getByLabel('البند 1: الكمية', { exact: true }).fill('0');
      assert.equal(await nextPricing.isDisabled(),true,'zero item quantity must block progression');
      await page.getByLabel('البند 1: الكمية', { exact: true }).fill('2.125');
      await page.getByLabel('البند 1: الوحدة', { exact: true }).fill('ساعة');
      await next('البند 1: إضافة خاصية').click();
      await page.getByLabel('البند 1: اسم الخاصية 1', { exact: true }).fill('الضمان');
      await page.getByLabel('البند 1: قيمة الخاصية 1', { exact: true }).fill('شهر');
      await next('إضافة بند').click();
      assert.equal(await nextPricing.isDisabled(),true,'missing item name must block progression');
      await next('البند 2: منتج').click();
      await page.getByLabel('البند 2: الاسم', { exact: true }).fill('ملحق تجريبي');
      await next('إضافة بند').click();
      await next('إزالة البند الأخير').click();
      assert.equal(await page.getByLabel('البند 3: الاسم', {exact:true}).count(),0);
      await nextPricing.click();
      await route('/offers/editor/pricing');
      const price = page.getByPlaceholder('المبلغ الفعلي المطلوب');
      const reference = page.getByPlaceholder('اختياري (مثلاً: السعر المعتاد قبل الخصم)');
      await price.fill('1e999');
      assert.equal(await price.inputValue(),'1e999','invalid amount must not silently become another amount');
      const nextBranches = next('التالي: الانتقال إلى الفروع والمدة');
      assert.equal(await nextBranches.isDisabled(), true, 'nonfinite price must block progression');
      await price.fill('-12000');
      assert.equal(await nextBranches.isDisabled(),true,'negative amount must not become positive');
      await price.fill('١٢٠٠٠');
      assert.equal(await price.inputValue(),'12000','Arabic numeral input must preserve its value');
      await reference.fill('10000');
      assert.equal(await nextBranches.isDisabled(), true, 'reference below final price must block progression');
      await reference.fill('15000');
      await page.getByRole('button', { name: 'نوع الفائدة: هدية أو ميزة إضافية', exact: true }).click();
      await page.getByPlaceholder('الكميات، المستثنيات، حدود الاستخدام، أو شروط الضمان...').fill(terms);
      await nextBranches.click();
      await route('/offers/editor/branches');
      const branch = page.getByRole('checkbox', { name: 'فرع التحرير: فرع مؤهل', exact: true });
      const pendingBranch = page.getByRole('checkbox', { name: 'فرع صيانة: بانتظار تأهيل الفرع', exact: true });
      assert.equal(await pendingBranch.isDisabled(), true, 'unapproved branch must stay unavailable');
      await branch.click();
      const nextEvidence = next('التالي: الانتقال إلى المستندات الداعمة');
      assert.equal(await nextEvidence.isDisabled(), true, 'no eligible branch must block progression');
      await branch.click();
      await nextEvidence.click();
      await route('/offers/editor/evidence');
      await next('التالي: الانتقال إلى المراجعة والإرسال').click();
      await route('/offers/editor/review');
      await page.getByText(title, { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
      await page.getByText('خدمة صيانة تجريبية',{exact:true}).waitFor({state:'visible',timeout:10000});
      await page.getByText('ملحق تجريبي',{exact:true}).waitFor({state:'visible',timeout:10000});
      await page.getByText('الضمان: شهر',{exact:true}).waitFor({state:'visible',timeout:10000});
      await page.getByText('12000 YER', { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
      await page.getByText(/نوع الفائدة: هدية أو ميزة إضافية/).waitFor({ state: 'visible', timeout: 10000 });
      await page.getByText('الشروط: ' + terms, { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
      await next('تعديل تعريف العرض').click();
      await route('/offers/editor');
      assert.equal(await titleInput.inputValue(), title, 'draft title lost during navigation');
      assert.equal(await page.getByLabel('البند 1: الكمية',{exact:true}).inputValue(),'2.125','item quantity lost during navigation');
      assert.equal(await page.getByLabel('البند 2: الاسم',{exact:true}).inputValue(),'ملحق تجريبي','second item lost during navigation');
      await nextPricing.click();
      await route('/offers/editor/pricing');
      assert.equal(await price.inputValue(), '12000', 'draft price lost during navigation');
      assert.equal(await reference.inputValue(), '15000', 'reference price lost during navigation');
      await nextBranches.click();
      await route('/offers/editor/branches');
      await nextEvidence.click();
      await route('/offers/editor/evidence');
      await next('التالي: الانتقال إلى المراجعة والإرسال').click();
      await route('/offers/editor/review');
      await next('إرسال للمراجعة: تقديم العرض لإدارة واو').click();
      await route('/offers/details');
      assert.equal(new URL(page.url()).searchParams.get('submitted'),'1','confirmed preview submit must navigate to details');
      assert.deepEqual(writes, [], 'preview must not attempt cloud mutations');
      assert.deepEqual(errors, [], 'preview must not trigger uncaught browser errors');
    } finally { await context.close(); }
  }
});
