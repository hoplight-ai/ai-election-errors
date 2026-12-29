// Gate for the crawler count (lib/crawler.mjs, BOTCOUNT1, 2026-12-14), ported from In My
// Backyard's scripts/crawler-test.mjs. Run: npm run test:crawler.
// Offline: every post goes to a fake fetch and a fake waitUntil.
import assert from 'node:assert/strict';
import {
  CRAWLER_LIST, CRAWLER_NAMES, classifyCrawler, isPagePath, crawlerRow, countCrawler, sendCrawlerRow, isServed, SIGNAL_URL,
  COUNTED_HOSTS, TOOL,
} from '../lib/crawler.mjs';
import middleware, { config } from '../middleware.js';

let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log('ok   ' + name); } catch (e) { failures++; console.log('FAIL ' + name + '\n     ' + e.message); }
}

// THIS SITE.
const SITE = 'ai-election-errors';
const HOSTS = ['ai-election-errors.vercel.app'];
const ORIGIN = 'https://' + HOSTS[HOSTS.length - 1];
// Pages a crawler is counted on (the middleware hands them on, or rewrites them, unchanged).
const PAGES = ['/', '/report-ai-election-error'];
// Addresses on the public host that are pages by shape but never counted here (redirected by the
// host's cleanUrls or trailingSlash setting, or covered by another site's count).
const NOT_COUNTED = ['/ai-election-errors', '/ai-election-errors/', '/ai-election-errors/report-ai-election-error', '/report-ai-election-error.html', '/index'];

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';
const CUBOT = 'Mozilla/5.0 (Linux; Android 12; CUBOT KINGKONG 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

// Real-shaped labels for each listed crawler, with the version and contact text a caller sends.
const LABELS = {
  GPTBot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot',
  'OAI-SearchBot': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot',
  'ChatGPT-User': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
  ClaudeBot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
  'Claude-User': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)',
  'Claude-SearchBot': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +Claude-SearchBot@anthropic.com)',
  PerplexityBot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
  'Perplexity-User': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)',
  Amazonbot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Amazonbot/0.1; +https://developer.amazon.com/support/amazonbot) Chrome/119.0.6045.214 Safari/537.36',
  'Amzn-SearchBot': 'Mozilla/5.0 (compatible; Amzn-SearchBot/0.1) Chrome/119.0.6045.214 Safari/537.36',
  'Amzn-User': 'Mozilla/5.0 (compatible; Amzn-User/0.1) Chrome/119.0.6045.214 Safari/537.36',
  Bytespider: 'Mozilla/5.0 (Linux; Android 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 (compatible; Bytespider; spider-feedback@bytedance.com)',
  CCBot: 'CCBot/2.0 (https://commoncrawl.org/faq/)',
  'meta-externalagent': 'meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)',
  'meta-externalfetcher': 'meta-externalfetcher/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)',
  'meta-webindexer': 'meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)',
  DuckAssistBot: 'DuckAssistBot/1.2; (+http://duckduckgo.com/duckassistbot.html)',
  'MistralAI-User': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; MistralAI-User/1.0; +https://docs.mistral.ai/robots)',
  'MistralAI-Index': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; MistralAI-Index/1.0; +https://docs.mistral.ai/robots)',
  'MistralAI-Training': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; MistralAI-Training/1.0; +https://docs.mistral.ai/robots)',
  Googlebot: 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.69 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  Bingbot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36',
  DuckDuckBot: 'DuckDuckBot/1.1; (+http://duckduckgo.com/duckduckbot.html)',
  Applebot: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)',
  YandexBot: 'Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)',
  Baiduspider: 'Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)',
  iMessage: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0',
  TelegramBot: 'TelegramBot (like TwitterBot)',
  Slackbot: 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
  LinkedInBot: 'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
  Discordbot: 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
  WhatsApp: 'WhatsApp/2.23.20.0',
  Twitterbot: 'Twitterbot/1.0',
  facebookexternalhit: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
};

const req = (url, ua, method = 'GET', extra = {}) => new Request(url, { method, headers: { ...(ua ? { 'user-agent': ua } : {}), ...extra } });

function fakeFetch() {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url, init }); return new Response('{"ok":true}', { status: 202 }); };
  fn.calls = calls;
  return fn;
}
function fakeContext() {
  const pending = [];
  return { pending, waitUntil: (p) => pending.push(p) };
}

await check('this site is named ' + SITE + ' and counts only its public host(s)', () => {
  assert.equal(TOOL, SITE);
  assert.deepEqual([...COUNTED_HOSTS].sort(), [...HOSTS].sort());
});

await check('every listed crawler has a test label, and each maps to its own name', () => {
  assert.deepEqual(Object.keys(LABELS).sort(), [...CRAWLER_NAMES].sort());
  for (const { bot, kind } of CRAWLER_LIST) {
    assert.deepEqual(classifyCrawler(LABELS[bot]), { bot, kind }, bot);
  }
});

await check('the list is the same 34 names as hoplight.ai\'s count (20 AI, 6 search, 8 preview)', () => {
  assert.equal(CRAWLER_NAMES.length, 34);
  assert.equal(new Set(CRAWLER_NAMES).size, 34);
  const kinds = (k) => CRAWLER_LIST.filter((c) => c.kind === k).length;
  assert.deepEqual([kinds('ai'), kinds('search'), kinds('preview')], [20, 6, 8]);
});

await check('an unlisted robot is "other"; a phone maker named Cubot is a person', () => {
  assert.deepEqual(classifyCrawler('SomeNewCrawler/1.0'), { bot: 'other', kind: 'other' });
  assert.deepEqual(classifyCrawler('Mozilla/5.0 HeadlessChrome/120.0'), { bot: 'other', kind: 'other' });
  assert.equal(classifyCrawler(CUBOT), null);
});

await check('a normal browser label is no crawler', () => {
  for (const ua of [CHROME, SAFARI_IPHONE, FIREFOX, '', null, undefined]) assert.equal(classifyCrawler(ua), null, String(ua));
});

await check('pages count; assets, data, api routes, robots.txt and sitemap.xml do not', () => {
  for (const p of ['/', '/about', '/a/b', '/x.html', '/x.HTM', ...PAGES]) assert.equal(isPagePath(p), true, p);
  for (const p of ['/robots.txt', '/sitemap.xml', '/favicon.ico', '/icon-180.png', '/data.json', '/app.js', '/a/style.css', '/f.woff2',
    '/x.svg', '/x.webp', '/x.mjs', '/sw.js', '/manifest.webmanifest', '/api/signal', '/api', '/_vercel/insights/script.js', '/.well-known/security.txt', 'about']) {
    assert.equal(isPagePath(p), false, p);
  }
});

await check('the matcher keeps assets, api routes and Vercel\'s own files from running the middleware at all', () => {
  // Vercel compiles each matcher with path-to-regexp 6 to ^<matcher>[/#?]?$ (case-insensitive);
  // this is the same expression for a matcher whose one parameter is a whole-path group.
  const res = [].concat(config.matcher).map((m) => new RegExp('^' + m + '[/#?]?$', 'i'));
  const runs = (p) => res.some((re) => re.test(p));
  for (const p of ['/', '/about', '/a/b/', '/x.html', '/X.HTM', ...PAGES]) assert.equal(runs(p), true, p);
  for (const p of ['/robots.txt', '/sitemap.xml', '/favicon.ico', '/a/icon.png', '/data.json', '/app.js', '/s.css', '/f.woff2', '/sw.js',
    '/api/signal', '/_vercel/insights/script.js', '/.well-known/security.txt']) {
    assert.equal(runs(p), false, p);
  }
  // The form sends reports and asks for upload permission under the other site's prefix, where nothing
  // is ever counted (SKIP_PREFIXES): the middleware has no business on those requests either.
  for (const p of ['/' + SITE, '/' + SITE + '/', '/' + SITE + '/api/report', '/' + SITE + '/api/upload']) assert.equal(runs(p), false, p);
  assert.equal(runs('/' + SITE + '-other'), true);
});

await check('a crawler on a page of the public host makes one row, path without query', () => {
  assert.deepEqual(crawlerRow(req(ORIGIN + PAGES[0] + '?utm_source=x&q=secret', LABELS.GPTBot)), {
    kind: 'event', tool: SITE, action: 'bot', path: PAGES[0], props: { host: HOSTS[HOSTS.length - 1], bot: 'GPTBot', kind: 'ai' },
  });
  for (const h of HOSTS) assert.equal(crawlerRow(req('https://' + h + '/', LABELS.ClaudeBot)).props.host, h);
});

await check('a deploy address, another host, a POST, a HEAD, an asset, a redirected address and a browser make no row', () => {
  assert.equal(crawlerRow(req('https://' + SITE + '-abc123-hoplight.vercel.app/', LABELS.GPTBot)), null);
  assert.equal(crawlerRow(req('https://' + SITE + '-git-main-hoplight.vercel.app/', LABELS.GPTBot)), null);
  assert.equal(crawlerRow(req('https://example.com/', LABELS.GPTBot)), null);
  assert.equal(crawlerRow(req('http://localhost:3000/', LABELS.GPTBot)), null);
  assert.equal(crawlerRow(req(ORIGIN + '/', LABELS.GPTBot, 'POST')), null);
  assert.equal(crawlerRow(req(ORIGIN + '/', LABELS.GPTBot, 'HEAD')), null);
  assert.equal(crawlerRow(req(ORIGIN + '/icon-180.png', LABELS.GPTBot)), null);
  assert.equal(crawlerRow(req(ORIGIN + '/robots.txt', LABELS.GPTBot)), null);
  for (const p of NOT_COUNTED) assert.equal(crawlerRow(req(ORIGIN + p, LABELS.GPTBot)), null, p);
  assert.equal(crawlerRow(req(ORIGIN + '/', CHROME)), null);
  assert.equal(crawlerRow(req(ORIGIN + '/', null)), null);
});

await check('the post carries the row and nothing else: no raw label, no address, no Origin', async () => {
  const ua = LABELS.GPTBot + ' secret-marker-77';
  const r = new Request(ORIGIN + '/?q=1', { headers: { 'user-agent': ua, 'x-forwarded-for': '203.0.113.9', 'x-real-ip': '203.0.113.9', cookie: 'a=b', referer: 'https://x.test/' } });
  const f = fakeFetch();
  const ok = await sendCrawlerRow(crawlerRow(r), f);
  assert.equal(ok, true);
  assert.equal(f.calls.length, 1);
  const { url, init } = f.calls[0];
  assert.equal(url, SIGNAL_URL);
  assert.equal(url, 'https://hoplight.ai/api/signal');
  assert.equal(init.method, 'POST');
  assert.deepEqual(Object.keys(init.headers), ['Content-Type']);
  assert.equal(init.headers['Content-Type'], 'application/json');
  const body = JSON.parse(init.body);
  assert.deepEqual(body, { kind: 'event', tool: SITE, action: 'bot', path: '/', props: { host: HOSTS[HOSTS.length - 1], bot: 'GPTBot', kind: 'ai' } });
  for (const bad of ['Mozilla', 'openai.com', 'secret-marker', '203.0.113', 'cookie', 'x.test', 'q=1']) assert.ok(!init.body.includes(bad), bad);
  assert.ok(init.signal, 'a timeout signal is set');
});

await check('every label in the list leaves its raw text out of the body', async () => {
  for (const [bot, ua] of Object.entries(LABELS)) {
    const f = fakeFetch();
    await sendCrawlerRow(crawlerRow(req(ORIGIN + '/', ua)), f);
    const body = f.calls[0].init.body;
    if (ua.length > bot.length + 2) assert.ok(!body.includes(ua), bot);
    assert.ok(!body.includes('http') && !body.includes('Mozilla') && !body.includes('compatible'), bot);
  }
});

await check('a failing or hanging post never throws', async () => {
  const row = crawlerRow(req(ORIGIN + '/', LABELS.GPTBot));
  assert.equal(await sendCrawlerRow(row, async () => { throw new Error('down'); }), false);
  assert.equal(await sendCrawlerRow(row, async () => new Response('slow down', { status: 429 })), false);
  assert.equal(await sendCrawlerRow(row, async () => new Response('limit', { status: 403 })), false);
  assert.equal(countCrawler(row, undefined, { waitUntil: () => { throw new Error('boom'); } }), false);
});

await check('only a served answer counts: hand-on, next() and rewrite yes; redirect, 404, 401 and a sign-in page no', () => {
  assert.equal(isServed(undefined), true);
  assert.equal(isServed(new Response(null, { status: 200, headers: { 'x-middleware-next': '1' } })), true);
  assert.equal(isServed(new Response(null, { status: 200, headers: { 'x-middleware-rewrite': ORIGIN + '/x' } })), true);
  assert.equal(isServed(new Response(null, { status: 308, headers: { Location: ORIGIN + '/' } })), false);
  assert.equal(isServed(new Response('Not found', { status: 404 })), false);
  assert.equal(isServed(new Response('Not open.', { status: 401 })), false);
  assert.equal(isServed(new Response('<form>sign in</form>', { status: 200, headers: { 'content-type': 'text/html' } })), false);
});

// The middleware end to end, with a fake waitUntil and fetch swapped in.
const realFetch = globalThis.fetch;
async function throughMiddleware(url, ua, extra) {
  const f = fakeFetch();
  globalThis.fetch = f;
  const ctx = fakeContext();
  try {
    const answer = await middleware(req(url, ua, 'GET', extra), ctx);
    await Promise.all(ctx.pending);
    return { answer, posts: f.calls, waits: ctx.pending.length };
  } finally {
    globalThis.fetch = realFetch;
  }
}
function sameAnswer(a, b, label) {
  if (a === undefined || b === undefined) { assert.equal(a, b, label); return; }
  assert.equal(a.status, b.status, label);
  assert.deepEqual([...a.headers.entries()].sort(), [...b.headers.entries()].sort(), label);
}

await check('middleware: a crawler on each page posts one row after the answer, and gets the same answer a browser gets (handed on)', async () => {
  for (const p of PAGES) {
    const bot = await throughMiddleware(ORIGIN + p, LABELS.GPTBot);
    const person = await throughMiddleware(ORIGIN + p, CHROME);
    assert.equal(bot.waits, 1, p);
    assert.equal(bot.posts.length, 1, p);
    const body = JSON.parse(bot.posts[0].init.body);
    assert.equal(body.props.bot, 'GPTBot', p);
    assert.equal(body.path, p, p);
    assert.equal(person.waits, 0, p);
    assert.equal(person.posts.length, 0, p);
    assert.equal(bot.answer, undefined, p);
    sameAnswer(bot.answer, person.answer, p);
  }
});

await check('middleware: nothing is sent for a browser, an asset, robots.txt, a deploy address or a redirected address; every answer is handed on', async () => {
  const cases = [
    [ORIGIN + '/', CHROME], [ORIGIN + PAGES[PAGES.length - 1], SAFARI_IPHONE],
    [ORIGIN + '/icon-180.png', LABELS.GPTBot], [ORIGIN + '/robots.txt', LABELS.GPTBot], [ORIGIN + '/sitemap.xml', LABELS.Googlebot],
    [ORIGIN + '/api/signal', LABELS.GPTBot], [ORIGIN + '/data.json', LABELS.GPTBot],
    ['https://' + SITE + '-abc123-hoplight.vercel.app/', LABELS.GPTBot],
    ...NOT_COUNTED.map((p) => [ORIGIN + p, LABELS.GPTBot]),
  ];
  for (const [u, ua] of cases) {
    const r = await throughMiddleware(u, ua);
    assert.equal(r.posts.length, 0, u);
    assert.equal(r.waits, 0, u);
    assert.equal(r.answer, undefined, u);
  }
});

await check('middleware: with no context (tests, the local server) nothing is sent and nothing throws', async () => {
  const f = fakeFetch();
  globalThis.fetch = f;
  try {
    await middleware(req(ORIGIN + PAGES[0], LABELS.GPTBot));
    assert.equal(f.calls.length, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\ncrawler count: all checks pass');
