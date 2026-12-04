'use strict';
// Fixed checkpoints and bounded, content-free diagnostics. Never log raw URLs,
// page text, screenshots, cookies, provider responses, IDs or exception payloads.
async function merchantJourney({ page, origin, fixtures, names, setPhase }) {
  const diagnostics = { pageErrors: 0, failedRequests: 0, httpErrors: 0 };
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
  try {
    await step('dashboard navigation', () => navigate('/?businessId=' + fixtures.bizA));
    await step('dashboard heading', () => visible(text('لوحة التاجر')));
    await step('business A selection', () => visible(selected(names.a)));
    await step('complaint navigation', () => navigate('/complaints/details?complaintId=' + fixtures.openComplaintId + '&businessId=' + fixtures.bizA));
    await step('complaint heading', () => visible(text('تفاصيل الشكوى')));
    await step('complaint offer title', () => visible(text(names.offer)));
    await step('second business navigation', () => navigate('/?businessId=' + fixtures.bizASecond));
    await step('second business selection', () => visible(selected(names.aSecond)));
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
    });
  } catch {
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
    })) {
      flags[key] = await locator.isVisible().catch(() => false);
    }
    console.log('FAIL: Merchant SPA diagnostic ' + JSON.stringify({checkpoint, ...diagnostics, flags}));
    throw Error('Merchant SPA checkpoint failed');
  }
}
module.exports = { merchantJourney };
