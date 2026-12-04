'use strict';

// Readiness is separate from browser rendering: compile the actual local web
// entry bundle before the unchanged MER-BOOTSTRAP navigation timeout starts.
const { performance } = require('node:perf_hooks');

function metroEntry(html, origin) {
  const entries = new Set();
  for (const match of html.matchAll(/<script\b[^>]*>/gi)) {
    const src = match[0].match(/\s+src\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    if (!src) continue;
    const url = new URL((src[1] ?? src[2]).replace(/&amp;/gi, '&'), origin);
    if (!url.pathname.endsWith('.bundle')) continue;
    if (url.origin !== origin || url.username || url.password ||
        url.searchParams.get('platform') !== 'web') {
      throw Error('Invalid Metro web entry origin or platform');
    }
    entries.add(url.href);
  }
  if (entries.size !== 1) throw Error('Expected exactly one local Metro web entry bundle');
  return [...entries][0];
}

async function prepareMetroWeb(root, { timeoutMs = 60000, fetchImpl = fetch } = {}) {
  const url = new URL(root);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw Error('Metro readiness requires a local root URL');
  }
  const started = performance.now();
  const signal = AbortSignal.timeout(timeoutMs);
  // No redirect, retry, credential, or response-body logging.
  const html = await fetchImpl(url.href, { signal, redirect: 'error' });
  if (!html.ok || !/^text\/html\b/i.test(html.headers.get('content-type') || '')) {
    throw Error('Metro root not ready: HTTP ' + html.status);
  }
  const entry = metroEntry(await html.text(), url.origin);
  const bundle = await fetchImpl(entry, { signal, redirect: 'error' });
  if (!bundle.ok || !/^(?:application|text)\/(?:java|ecma)script\b/i.test(bundle.headers.get('content-type') || '')) {
    throw Error('Metro entry not ready: HTTP ' + bundle.status);
  }
  let bytes = 0;
  if (bundle.body) {
    for await (const chunk of bundle.body) bytes += chunk.byteLength;
  }
  if (!bytes) throw Error('Metro entry bundle is empty');
  return { bytes, elapsedMs: Math.round(performance.now() - started) };
}

module.exports = { metroEntry, prepareMetroWeb };
if (require.main === module) {
  prepareMetroWeb(process.argv[2]).then(result => {
    console.log('Merchant Metro web entry ready: ' + result.bytes + ' bytes in ' + result.elapsedMs + 'ms');
  }).catch(error => {
    // Native fetch errors may contain URLs; do not print arbitrary details.
    console.error('Merchant Metro web entry readiness failed: ' +
      (error.name === 'TimeoutError' ? '60s compilation budget exceeded' : 'invalid or unavailable local entry'));
    process.exitCode = 1;
  });
}
