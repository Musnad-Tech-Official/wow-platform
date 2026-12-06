'use strict';
// Protected Development acceptance helper. No credentials, fixture IDs or raw
// provider/API errors are logged. This module does not create sessions or roles.
const { randomUUID } = require('node:crypto');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTORS = ['custA', 'custB'];
const KINDS = ['offer', 'business'];
function requireCheck(ok, label) { if (!ok) throw Error(label); }
function success(result) { return result?.ok === true && result.status >= 200 && result.status < 300; }
function assertRows(result, actorId, kind, target, expected) {
  const rows = result?.data;
  requireCheck(success(result) && Array.isArray(rows), 'Favorite read failed');
  requireCheck(rows.length === (expected ? 1 : 0), 'Favorite scope/count mismatch');
  if (expected) {
    const r = rows[0];
    requireCheck(r && UUID.test(r.id) && r.user_id === actorId && r[kind + '_id'] === target &&
      typeof r.created_at === 'string' && Number.isFinite(Date.parse(r.created_at)), 'Favorite projection mismatch');
  }
}

async function verifyCustomerDiscovery({ fixtures, published, rpcResult, setPhase = () => {} }) {
  let phase = 'Customer discovery: preflight';
  const step = async (name, fn) => { phase = 'Customer discovery: ' + name; setPhase(phase); await fn(); };
  try {
    const { bizA, publishedOfferId } = fixtures;
    requireCheck(UUID.test(bizA) && UUID.test(publishedOfferId) && published?.id === publishedOfferId &&
      published.business_id === bizA && typeof published.title === 'string' && published.title.trim(), 'Invalid public fixture');
    let business;
    await step('public business detail', async () => {
      const r = await rpcResult('guest', 'wow_public_get_business', { p_business_id: bizA });
      business = r?.data;
      requireCheck(success(r) && business?.id === bizA && Array.isArray(business.offers) &&
        business.offers.some(o => o.id === publishedOfferId && o.title === published.title), 'Public business mismatch');
    });
    await step('public category', async () => {
      const r = await rpcResult('guest', 'wow_public_list_categories', {});
      requireCheck(success(r) && Array.isArray(r.data) && Array.isArray(business.categories) &&
        business.categories.some(c => UUID.test(c.id) && r.data.some(x => x.id === c.id)), 'Public category mismatch');
    });
    await step('title search', async () => {
      const r = await rpcResult('guest', 'wow_public_search_businesses', {
        p_query: published.title, p_city: null, p_district: null, p_category_id: null,
        p_sort: 'recent', p_limit: 50, p_offset: 0,
      });
      requireCheck(success(r) && Array.isArray(r.data?.items) && r.data.items.some(b => b.id === bizA &&
        Array.isArray(b.offers) && b.offers.some(o => o.offer_id === publishedOfferId && o.title === published.title)), 'Public search mismatch');
    });
    await step('combined filter', async () => {
      const branch = published.branches?.find(b => typeof b.city === 'string' && b.city.trim());
      const category = business.categories.find(c => UUID.test(c.id));
      requireCheck(branch && category, 'Filter fixture incomplete');
      const r = await rpcResult('guest', 'wow_public_search_businesses', {
        p_query: published.title, p_city: branch.city, p_district: branch.district ?? null,
        p_category_id: category.id, p_sort: 'discount', p_limit: 50, p_offset: 0,
      });
      requireCheck(success(r) && Array.isArray(r.data?.items) && r.data.items.some(b => b.id === bizA &&
        Array.isArray(b.offers) && b.offers.some(o => o.offer_id === publishedOfferId)), 'Combined filter mismatch');
    });
    await step('empty search', async () => {
      const r = await rpcResult('guest', 'wow_public_search_businesses', {
        p_query: randomUUID(), p_city: null, p_district: null, p_category_id: null,
        p_sort: 'name', p_limit: 20, p_offset: 0,
      });
      requireCheck(success(r) && r.data?.total === 0 && Array.isArray(r.data.items) && !r.data.items.length, 'Empty search mismatch');
    });
    return { passed: 5 };
  } catch { throw Error(phase + ' failed'); }
}

// readSaved MUST request unfiltered rows from the saved table (not filter by
// user_id). The two exact retained QA accounts must start empty. The check
// fails on leaks or unrelated rows; cleanup only removes the two target IDs.
async function verifyCustomerFavorites({ fixtures, roles, rpcResult, readSaved, verifyPage, setPhase = () => {} }) {
  let phase = 'Customer favorites: preflight';
  const step = async (name, fn) => { phase = 'Customer favorites: ' + name; setPhase(phase); await fn(); };
  const targets = { offer: fixtures.publishedOfferId, business: fixtures.bizA };
  const ids = Object.fromEntries(ACTORS.map(a => [a, roles[a]?.userId]));
  let eligibleForCleanup = false;
  let failure = null;
  const read = async (actor, kind, expected) => assertRows(await readSaved(actor, kind), ids[actor], kind, targets[kind], expected);
  const readBoth = async (actor, expected) => { for (const kind of KINDS) await read(actor, kind, expected); };
  const write = async (actor, kind, save) => {
    const r = await rpcResult(actor, 'wow_set_saved_' + kind, { ['p_' + kind + '_id']: targets[kind], p_save: save });
    requireCheck(success(r) && r.data === save, 'Favorite mutation not confirmed');
  };
  const writeBoth = async (actor, save) => { for (const kind of KINDS) await write(actor, kind, save); };
  try {
    requireCheck(Object.values(targets).every(v => UUID.test(v)) && Object.values(ids).every(v => /^user_[A-Za-z0-9]+$/.test(v)) &&
      ids.custA !== ids.custB && typeof verifyPage === 'function', 'Invalid favorite fixture');
    await step('empty baseline', async () => { for (const actor of ACTORS) await readBoth(actor, false); });
    // No writes, including cleanup writes, if baseline fails.
    eligibleForCleanup = true;
    await step('A add and idempotent retry', async () => {
      await writeBoth('custA', true); await readBoth('custA', true);
      await writeBoth('custA', true); await readBoth('custA', true);
    });
    await step('B cannot see A', async () => { await readBoth('custB', false); });
    await step('A populated browser and reload', async () => verifyPage('custA', true));
    await step('B empty browser', async () => verifyPage('custB', false));
    await step('B independent add', async () => { await writeBoth('custB', true); await readBoth('custB', true); await readBoth('custA', true); });
    await step('A remove B unaffected', async () => { await writeBoth('custA', false); await readBoth('custA', false); await readBoth('custB', true); });
    await step('A empty browser B populated browser', async () => { await verifyPage('custA', false); await verifyPage('custB', true); });
    await step('B remove', async () => { await writeBoth('custB', false); await readBoth('custB', false); });
  } catch { failure = phase + ' failed'; }
  finally {
    if (eligibleForCleanup) {
      let cleanupFailed = false;
      // Continue cleanup even after an individual failure or an ambiguous write.
      for (const actor of ACTORS) for (const kind of KINDS) {
        try { await write(actor, kind, false); } catch { cleanupFailed = true; }
      }
      for (const actor of ACTORS) for (const kind of KINDS) {
        try { await read(actor, kind, false); } catch { cleanupFailed = true; }
      }
      if (cleanupFailed) {
        setPhase('Customer favorites: cleanup');
        throw Error('Customer favorites: cleanup failed; reconcile exact QA favorites before retry');
      }
    }
  }
  if (failure) throw Error(failure);
  return { passed: 9, cleanupVerified: true };
}

// New browser pages are opened only inside the existing verified QA contexts.
// Exact accessible card labels come from FavoriteOfferCard/FavoriteBusinessCard.
async function verifyFavoritesBrowser({ context, origin, names, populated }) {
  let page;
  try {
    page = await context.newPage();
    const response = await page.goto(origin + '/favorites', { waitUntil: 'domcontentloaded' });
    requireCheck(response?.status() === 200, 'Favorite route unavailable');
    const check = async () => {
      const route = new URL(page.url());
      requireCheck(route.origin === origin && route.pathname === '/favorites', 'Favorite route mismatch');
      const offerTab = page.getByRole('tab', { name: /^العروض المحفوظة،/ });
      const businessTab = page.getByRole('tab', { name: /^التجار المحفوظون،/ });
      await offerTab.waitFor({ state: 'visible', timeout: 30000 });
      await offerTab.click();
      const offer = populated ? page.getByRole('button', { name: `عرض ${names.offer} من ${names.business}`, exact: true }) :
        page.getByText('لا توجد عروض محفوظة', { exact: true });
      await offer.waitFor({ state: 'visible', timeout: 30000 });
      await businessTab.click();
      const business = populated ? page.getByRole('button', { name: `متجر ${names.business}`, exact: true }) :
        page.getByText('لا يوجد تجار محفوظون', { exact: true });
      await business.waitFor({ state: 'visible', timeout: 30000 });
      const after = new URL(page.url());
      requireCheck(after.origin === origin && after.pathname === '/favorites', 'Favorite route changed');
    };
    // Wait for actual tab UI, not just the first retained title or a heading.
    await check();
    const reload = await page.reload({ waitUntil: 'domcontentloaded' });
    requireCheck(reload?.status() === 200, 'Favorite reload failed');
    await check();
  } catch { throw Error('Customer favorites browser checkpoint failed'); }
  finally { if (page) await page.close().catch(() => { throw Error('Customer favorites browser page cleanup failed'); }); }
}
module.exports = { verifyCustomerDiscovery, verifyCustomerFavorites, verifyFavoritesBrowser };
