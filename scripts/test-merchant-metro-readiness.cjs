'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { metroEntry, prepareMetroWeb } = require('./lib/merchant-metro-readiness.cjs');

const root = 'http://127.0.0.1:19006/';
const entry = new URL('/index.bundle?platform=web&dev=true', root).href;
const html = '<html><script defer src="/index.bundle?platform=web&amp;dev=true"></script></html>';
const response = (body, type, status = 200) => new Response(body, { status, headers: { 'content-type': type } });

test('Metro readiness resolves the exact web entry and consumes the entire bundle', async () => {
  const urls = [];
  const result = await prepareMetroWeb(root, { fetchImpl: async (url, opts) => {
    urls.push(url);
    assert.equal(opts.redirect, 'error');
    assert.ok(opts.signal instanceof AbortSignal);
    return url === root ? response(html, 'text/html') : response('/* bundle */', 'application/javascript');
  }});
  assert.deepEqual(urls, [root, entry]);
  assert.equal(result.bytes, 12);
});

test('Metro readiness rejects missing, external, wrong-platform and ambiguous entries', () => {
  assert.throws(() => metroEntry('<html></html>', new URL(root).origin), /exactly one/);
  assert.throws(() => metroEntry('<script src="https://example.invalid/a.bundle?platform=web"></script>', new URL(root).origin), /origin/);
  assert.throws(() => metroEntry('<script src="/a.bundle?platform=ios"></script>', new URL(root).origin), /platform/);
  assert.throws(() => metroEntry(html + '<script src="/another.bundle?platform=web"></script>', new URL(root).origin), /exactly one/);
});

test('Metro readiness refuses non-local roots before network access', async () => {
  await assert.rejects(prepareMetroWeb('https://example.invalid/', { fetchImpl: () => assert.fail('network used') }), /local root/);
});

test('Metro readiness rejects an unsuccessful or non-HTML root', async () => {
  for (const res of [response('missing', 'text/html', 404), response('{}', 'application/json')]) {
    await assert.rejects(prepareMetroWeb(root, { fetchImpl: async () => res }), /root not ready/);
  }
});

test('Metro readiness fails on unsuccessful, non-JavaScript or empty bundle', async () => {
  for (const res of [response('failed', 'application/javascript', 500), response('<html/>', 'text/html'), response('', 'application/javascript')]) {
    await assert.rejects(prepareMetroWeb(root, { fetchImpl: async url => url === root ? response(html, 'text/html') : res }), /entry not ready|empty/);
  }
});

test('Metro readiness shares one bounded abort signal with the bundle download', async () => {
  let rootSignal;
  await assert.rejects(prepareMetroWeb(root, { timeoutMs: 20, fetchImpl: async (url, opts) => {
    if (url === root) {
      rootSignal = opts.signal;
      return response(html, 'text/html');
    }
    assert.equal(opts.signal, rootSignal);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('abort budget not enforced')), 250);
      if (opts.signal.aborted) { clearTimeout(timer); reject(opts.signal.reason); return; }
      opts.signal.addEventListener('abort', () => { clearTimeout(timer); reject(opts.signal.reason); }, { once: true });
    });
  }}), { name: 'TimeoutError' });
});
