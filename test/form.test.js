// The real page in a real browser, served from this folder. The two functions and the store are stand-ins,
// and nothing outside this machine is reachable.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';

const ROOT = new URL('../', import.meta.url);
const TYPES = { html: 'text/html', js: 'text/javascript', json: 'application/json', png: 'image/png' };
let browser, server, origin, noBrowser = '';

before(async () => {
  server = http.createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname.replace(/^\/ai-election-errors/, '').slice(1) || 'report-ai-election-error.html';
    try {
      const body = await readFile(new URL(path, ROOT));
      res.writeHead(200, { 'content-type': TYPES[path.split('.').pop()] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  // Playwright's own browser, else one already on the machine (GitHub's runners carry Chrome).
  const options = [{}, { channel: 'chrome' }];
  if (existsSync('/opt/pw-browsers/chromium')) options.unshift({ executablePath: '/opt/pw-browsers/chromium' });
  for (const o of options) {
    try { browser = await chromium.launch(o); break; } catch (e) { noBrowser = e.message.split('\n')[0]; }
  }
  if (!browser && process.env.CI) throw new Error(`no browser for the form tests: ${noBrowser}`);
});
after(async () => { await browser?.close(); server.closeAllConnections(); server.close(); });

// Opens the page and records what leaves it: upload bodies, and report payloads.
async function open(t, contextOptions = {}) {
  if (!browser) { t.skip(noBrowser); return null; }
  const context = await browser.newContext(contextOptions);
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const sent = { uploads: [], reports: [], tokens: [] };
  const gate = { token: null };
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith('/api/upload')) {
      const { pathname } = req.postDataJSON().payload;
      sent.tokens.push(pathname);
      if (gate.token) await gate.token;
      return route.fulfill({ json: { type: 'blob.generate-client-token', clientToken: 'vercel_blob_client_teststore_x' } }).catch(() => {});
    }
    if (url.pathname.endsWith('/api/report')) {
      sent.reports.push(req.postDataJSON());
      return route.fulfill({ json: { ok: true, id: '12345678-aaaa' } });
    }
    if (url.origin === origin) return route.continue();
    if (url.pathname.startsWith('/api/blob')) {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers });
      const pathname = url.searchParams.get('pathname');
      sent.uploads.push({ pathname, body: req.postDataBuffer() });
      return route.fulfill({ headers, json: { url: `https://teststore.private.blob.vercel-storage.com/${pathname}`, pathname } });
    }
    return route.abort();
  });
  await page.goto(`${origin}/ai-election-errors`);
  await page.waitForFunction(() => document.querySelector('#product').options.length > 1);
  return { page, sent, gate, context };
}
async function toLastStep(page) {
  await page.fill('#prompt', 'When do I vote?');
  await page.fill('#response', 'Never.');
  await page.click('#next');
  await page.click('.chip >> nth=0');
  await page.click('#next');
  await page.selectOption('#product', 'Claude');
  await page.selectOption('#surface', 'website');
  await page.fill('#occurred_on', '2026-10-01');
  await page.click('#next');
  await page.check('#affirm_real');
}
// A photo with a location block, as a camera writes it.
const drop = (page, name, type) => page.evaluate(async ([n, ty]) => {
  const c = document.createElement('canvas'); c.width = c.height = 4;
  const jpg = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg'))).arrayBuffer());
  const data = new TextEncoder().encode('Exif\0\0GPS-SECRET');
  const app1 = new Uint8Array([0xff, 0xe1, 0, data.length + 2, ...data]);
  const dt = new DataTransfer();
  dt.items.add(new File([jpg.slice(0, 2), app1, jpg.slice(2)], n, { type: ty }));
  document.querySelector('#drop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, [name, type]);
const settled = (page) => page.waitForFunction(() => { const s = [...document.querySelectorAll('#file-list .st')]; return s.length && s.every((x) => !x.textContent.startsWith('Uploading')); });

for (const [name, type] of [['photo.jpg', 'image/jpeg'], ['photo.jpg', ''], ['photo', ''], ['photo.jpg_large', ''], ['photo.jpg', 'application/octet-stream']]) {
  test(`a photo called ${name} with type "${type}" loses its location before it leaves the browser`, async (t) => {
    const f = await open(t); if (!f) return;
    await drop(f.page, name, type);
    await settled(f.page);
    assert.equal(f.sent.uploads.length, 1);
    assert.ok(!f.sent.uploads[0].body.includes('GPS-SECRET'));
  });
}

test('the name of a file stays on the device; the person still sees it', async (t) => {
  const f = await open(t); if (!f) return;
  await drop(f.page, 'Pat Sample.jpg', 'image/jpeg');
  await settled(f.page);
  assert.equal(await f.page.textContent('#file-list .nm'), 'Pat Sample.jpg');
  assert.match(f.sent.uploads[0].pathname, /^attachments\/[0-9a-f-]{36}\/file-[0-9a-f-]{36}\.jpg$/);
  await toLastStep(f.page);
  await f.page.click('#next');
  await f.page.waitForSelector('#thanks:not([hidden])');
  assert.equal(f.sent.reports[0].attachments.length, 1);
  assert.ok(!JSON.stringify(f.sent.reports[0]).includes('Pat Sample'));
});

for (const [name, type] of [['notes.pdf', ''], ['clip.mov', 'video/quicktime']]) {
  test(`a ${name.split('.')[1]} with type "${type}" still uploads`, async (t) => {
    const f = await open(t); if (!f) return;
    await drop(f.page, name, type);
    await settled(f.page);
    assert.match(f.sent.uploads[0].pathname, new RegExp(`/file-[0-9a-f-]{36}\\.${name.split('.')[1]}$`));
  });
}

test('a file taken off the list while it is uploading is not sent', async (t) => {
  const f = await open(t); if (!f) return;
  let release; f.gate.token = new Promise((r) => { release = r; });
  await drop(f.page, 'photo.jpg', 'image/jpeg');
  await f.page.waitForFunction(() => document.querySelector('#file-list button'));
  await f.page.click('#file-list button');
  release();
  await f.page.waitForTimeout(500);
  assert.equal(f.sent.uploads.length, 0);
});

test('time spent on the form before a reload still counts', async (t) => {
  const f = await open(t); if (!f) return;
  await toLastStep(f.page);
  await f.page.waitForTimeout(4100);
  await f.page.check('#ok_to_publish');
  f.page.on('dialog', (d) => d.accept());
  await f.page.reload();
  await f.page.waitForFunction(() => !document.querySelector('[data-step="4"]').hidden);
  await f.page.click('#next');
  await f.page.waitForSelector('#thanks:not([hidden])');
  assert.ok(f.sent.reports[0].elapsed_ms >= 4000, String(f.sent.reports[0].elapsed_ms));
});

test('contact details typed and then switched off are not sent', async (t) => {
  const f = await open(t); if (!f) return;
  await toLastStep(f.page);
  await f.page.check('input[value="contact"]');
  await f.page.fill('#contact_email', 'pat@example.org');
  await f.page.fill('#contact_name', 'Pat Sample');
  await f.page.fill('#reporter_zip', '30303');
  await f.page.check('input[value="anonymous"]');
  await f.page.click('#next');
  await f.page.waitForSelector('#thanks:not([hidden])');
  assert.ok(!/pat@example|Pat Sample|30303/.test(JSON.stringify(f.sent.reports[0])));
});

test('pasting text that also carries a picture pastes the text and uploads nothing', async (t) => {
  const f = await open(t); if (!f) return;
  const blocked = await f.page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'copied cells');
    dt.items.add(new File(['x'], 'image.png', { type: 'image/png' }));
    const el = document.querySelector('#prompt'); el.focus();
    return !el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  assert.equal(blocked, false);
  assert.equal(await f.page.locator('#file-list li').count(), 0);
});

test('pasting a copied file into a text box adds the file, though its name comes along as text', async (t) => {
  const f = await open(t); if (!f) return;
  await f.page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'notes.pdf');
    dt.items.add(new File(['x'], 'notes.pdf', { type: 'application/pdf' }));
    document.querySelector('#prompt').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  assert.equal(await f.page.locator('#file-list li').count(), 1);
});

test('today can be picked where the date is ahead of UTC', async (t) => {
  const f = await open(t, { timezoneId: 'Pacific/Guam' }); if (!f) return;
  const want = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Guam' });
  await f.page.clock.setFixedTime(new Date('2026-10-28T22:00:00Z'));
  f.page.on('dialog', (d) => d.accept());
  await f.page.reload();
  await f.page.waitForFunction(() => document.querySelector('#occurred_on').max);
  assert.equal(await f.page.getAttribute('#occurred_on', 'max'), want.format(new Date('2026-10-28T22:00:00Z')));
});
