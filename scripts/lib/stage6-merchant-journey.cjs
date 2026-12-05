'use strict';
// Fixed checkpoints and bounded, content-free diagnostics. Never log raw URLs,
// page text, screenshots, cookies, provider responses, IDs or exception payloads.
// The complaint list can remain mounted but hidden after router.push.
// Resolve the title only inside the unique authorized-information detail section.
// Strict locator semantics intentionally reject ambiguous or missing detail fields.
function complaintTitleLocator(page, title) {
  return page.getByText('معلومات مصرح بها', { exact: true })
    .locator('..').getByText(title, { exact: true });
}
async function assertComplaintTitle(page, title, timeout = 30000) {
  await page.getByText('معلومات مصرح بها', { exact: true })
    .waitFor({ state: 'visible', timeout });
  await complaintTitleLocator(page, title).waitFor({ state: 'visible', timeout });
}
async function merchantJourney({ page, origin, fixtures, names, setPhase }) {
  const diagnostics = { pageErrors: 0, failedRequests: 0, httpErrors: 0 };
  const failures = [];
  let firstFailure = null;
  page.on('pageerror', () => { diagnostics.pageErrors++; });
  page.on('requestfailed', () => { diagnostics.failedRequests++; });
  page.on('response', response => { if (response.status() >= 400) diagnostics.httpErrors++; });
  const text = label => page.getByText(label, { exact: true }).first();
  const selected = name => page.getByRole('button', { name: 'النشاط الحالي: ' + name, exact: true }).first();
  const visible = locator => locator.waitFor({ state: 'visible', timeout: 30000 });
  const navigate = async (route) => {
    const response = await page.goto(origin + route, { waitUntil: 'domcontentloaded' });
    if (response?.status() !== 200) throw Error('Merchant navigation failed');
  };
  let checkpoint = 'dashboard navigation';
  const step = async (name, action) => {
    checkpoint = name;
    setPhase('Merchant SPA: ' + name);
    await action();
    console.log('PASS: Merchant SPA: ' + name);
  };
  const checkPath = (route) => {
    const expected = new URL(origin + route);
    const actual = new URL(page.url());
    if (actual.origin !== expected.origin || actual.pathname !== expected.pathname ||
        [...expected.searchParams].some(([key,value]) => actual.searchParams.get(key) !== value)) {
      throw Error('Merchant route or scope mismatch');
    }
  };
  const safePath = () => {
    try {
      const u = new URL(page.url());
      if (u.origin !== origin) return 'other-origin';
      return ['/', '/complaints', '/complaints/details', '/sign-in', '/oauth-callback'].includes(u.pathname) ? u.pathname : 'other-route';
    } catch { return 'unavailable'; }
  };
  const complaintRoute = '/complaints/details?complaintId=' + fixtures.openComplaintId + '&businessId=' + fixtures.bizA;
  const report = async () => {
    const flags = {};
    for (const [key, locator] of Object.entries({
      login: text('تسجيل الدخول مطلوب'),
      dashboard: text('لوحة التاجر'),
      selectedA: selected(names.a),
      selectedSecond: selected(names.aSecond),
      selectedOther: selected(names.b),
      noSelection: selected('اختر النشاط التجاري'),
      scopeError: text('تعذّر تحميل الأنشطة المصرح بها'),
      complaintError: text('تعذر تحميل الشكوى'),
      complaintList: text('شكاوى النشاط'),
      complaintHeading: text('تفاصيل الشكوى'),
      complaintUnavailable: text('الحالة غير متاحة'),
      complaintLoading: text('جارٍ تحميل الشكوى...'),
      complaintAuthorizedInfo: text('معلومات مصرح بها'),
      complaintExpectedTitle: complaintTitleLocator(page, names.offer),
      complaintGlobalFirstTitle: text(names.offer),
    })) flags[key] = await locator.isVisible().catch(() => false);
    let scope = null;
    try {
      const params = new URL(page.url()).searchParams;
      scope = { businessA: params.get('businessId') === fixtures.bizA,
        businessSecond: params.get('businessId') === fixtures.bizASecond,
        businessOther: params.get('businessId') === fixtures.bizB,
        complaintMatches: params.get('complaintId') === fixtures.openComplaintId };
    } catch { /* Do not log malformed or private URL values. */ }
    console.log('FAIL: Merchant SPA diagnostic ' + JSON.stringify({checkpoint, path: safePath(), scope, ...diagnostics, flags}));
    if (!firstFailure) firstFailure = checkpoint;
    failures.push(checkpoint);
  };
  const independently = async (action) => {
    try { await action(); } catch { await report(); }
  };
  // Check the direct deep link and the real in-app navigation independently.
  // A working tab/card path must never turn a broken deep link into a PASS.
  await independently(async () => {
    await step('dashboard navigation', () => navigate('/?businessId=' + fixtures.bizA));
    await step('dashboard heading', () => visible(text('لوحة التاجر')));
    await step('business A selection', () => visible(selected(names.a)));
    await step('complaint navigation', () => navigate(complaintRoute));
    await step('complaint heading', () => visible(text('تفاصيل الشكوى')));
    await step('complaint offer title', () => assertComplaintTitle(page, names.offer));
    await step('complaint direct scope', () => checkPath(complaintRoute));
  });
  await independently(async () => {
    await step('in-app complaint dashboard', async () => {
      await navigate('/?businessId=' + fixtures.bizA);
      await visible(text('لوحة التاجر'));
      await visible(selected(names.a));
    });
    await step('in-app complaint list', async () => {
      await page.getByRole('tab', { name: 'الشكاوى', exact: true }).click();
      await visible(text('شكاوى النشاط'));
      checkPath('/complaints?businessId=' + fixtures.bizA);
    });
    await step('in-app complaint detail', async () => {
      const caseLabel = 'شكوى حالة ' + fixtures.openComplaintId.slice(0,8).toUpperCase();
      await page.getByRole('button', {name: caseLabel, exact: true}).click();
      await visible(text('تفاصيل الشكوى'));
      await assertComplaintTitle(page, names.offer);
      checkPath(complaintRoute);
    });
    await step('complaint reload', async () => {
      const response = await page.reload({waitUntil:'domcontentloaded'});
      if (response?.status() !== 200) throw Error('Merchant reload failed');
      await visible(text('تفاصيل الشكوى'));
      await assertComplaintTitle(page, names.offer);
      checkPath(complaintRoute);
    });
  });
  await independently(async () => {
    await step('second business navigation', () => navigate('/?businessId=' + fixtures.bizASecond));
    await step('second business selection', async () => {
      await visible(selected(names.aSecond));
      checkPath('/?businessId=' + fixtures.bizASecond);
    });
    await step('other owner navigation', () => navigate('/?businessId=' + fixtures.bizB));
    await step('other owner dashboard', () => visible(text('لوحة التاجر')));
    // Absence alone could pass while the authorized business list is loading.
    // The application deliberately resolves an inaccessible deep link to null.
    await step('other owner rejected', async () => {
      const placeholder = selected('اختر النشاط التجاري');
      await visible(placeholder);
      await placeholder.click();
      // Wait for the modal to contain actual authorized businesses. This
      // proves the list has loaded, rather than accepting an initial blank state.
      await visible(page.getByRole('button', { name: names.a, exact: true }).first());
      await visible(page.getByRole('button', { name: names.aSecond, exact: true }).first());
      await page.getByRole('button', { name: names.b, exact: true }).waitFor({ state: 'hidden', timeout: 30000 });
      await page.getByRole('button', { name: 'إغلاق', exact: true }).first().click();
      await visible(placeholder);
      await selected(names.b).waitFor({ state: 'hidden', timeout: 30000 });
      checkPath('/?businessId=' + fixtures.bizB);
    });
  });
  if (failures.length) {
    setPhase('Merchant SPA: ' + firstFailure);
    throw Error('Merchant SPA checkpoint failed');
  }
}
module.exports = { merchantJourney, complaintTitleLocator, assertComplaintTitle };
