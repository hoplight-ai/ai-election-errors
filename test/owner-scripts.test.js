// The export and the privacy audit, run for real as the owner runs them, against a stand-in store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const b64 = (v) => ({ b64: Buffer.from(typeof v === 'string' || Buffer.isBuffer(v) ? v : JSON.stringify(v), 'latin1').toString('base64') });
function run(script, files, args = []) {
  const cwd = mkdtempSync(join(tmpdir(), 'aee-'));
  try {
    const seed = Buffer.from(JSON.stringify(files)).toString('base64');
    const r = spawnSync(process.execPath, ['--import', at('./helpers/preload-store.mjs'), at(`../scripts/${script}`), ...args], { cwd, env: { ...process.env, SEED: seed }, encoding: 'utf8', timeout: 20000 });
    let out = [];
    try { out = readdirSync(join(cwd, 'exports')).map((f) => [f, readFileSync(join(cwd, 'exports', f), 'utf8')]); } catch { /* none written */ }
    return { status: r.status, text: r.stdout + r.stderr, out: Object.fromEntries(out) };
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}
const rec = (o) => ({ id: 'r1', received_at: '2026-10-01T00:00:00.000Z', reporting_mode: 'anonymous', ...o });
const audit = (files) => run('check-privacy.mjs', files);

test('the export writes what it can read, names what it could not, and exits with a failure', () => {
  const { status, text, out } = run('export-reports.mjs', { 'reports/2026/10/a.json': b64(rec()), 'reports/2026/10/b.json': { unreadable: true } });
  assert.equal(status, 1, text);
  assert.match(text, /reports\/2026\/10\/b\.json/);
  assert.match(Object.entries(out).find(([f]) => f.endsWith('.jsonl'))[1], /"id":"r1"/);
});

test('the contact export does the same', () => {
  const { status, text } = run('export-reports.mjs', { 'contacts/a.json': { unreadable: true } }, ['--with-contacts']);
  assert.equal(status, 1, text);
  assert.match(text, /contacts\/a\.json/);
});

test('a complete export still succeeds', () => {
  assert.equal(run('export-reports.mjs', { 'reports/2026/10/a.json': b64(rec()) }).status, 0);
});

test('the audit passes clean reports and clean images', () => {
  const { status, text } = audit({ 'reports/2026/10/a.json': b64(rec({ passed_on_org: 'County Help Line' })), 'attachments/x/a.png': b64('\x89PNG\r\n\x1a\nIHDR'), 'attachments/x/b.jpg': b64('\xff\xd8\xff\xe0JFIF') });
  assert.equal(status, 0, text);
});

test('the audit catches a phone number in the group name and contact fields in a report', () => {
  for (const bad of [{ passed_on_org: 'Hotline 555-010-1234' }, { contact_phone: '555-010-1234' }]) {
    const { status, text } = audit({ 'reports/2026/10/a.json': b64(rec(bad)) });
    assert.equal(status, 1, text);
    assert.match(text, /BREACH/);
  }
});

test('one unreadable file does not hide the breaches in the others', () => {
  const { status, text } = audit({ 'reports/2026/10/a.json': { unreadable: true }, 'reports/2026/10/b.json': b64(rec({ prompt: 'pat@example.org' })) });
  assert.equal(status, 1);
  assert.match(text, /a\.json/);
  assert.match(text, /b\.json: contains an email/);
});

const webp = (() => {
  const chunk = (id, data) => { const h = Buffer.alloc(8); h.write(id, 'latin1'); h.writeUInt32LE(data.length, 4); return Buffer.concat([h, data, Buffer.alloc(data.length % 2)]); };
  const body = Buffer.concat([Buffer.from('WEBP'), chunk('VP8 ', Buffer.from('abc')), chunk('EXIF', Buffer.from('II*\0rest'))]);
  return Buffer.concat([chunk('RIFF', body)]);
})();
for (const [name, file, data] of [
  ['a WebP EXIF chunk', 'a.webp', webp],
  ['XMP in a JPEG', 'a.jpg', '\xff\xd8\xff\xe1  http://ns.adobe.com/xap/1.0/\0exif:GPSLatitude'],
  ['XMP in a PNG', 'a.png', '\x89PNG\r\n\x1a\niTXtXML:com.adobe.xmp\0GPS'],
  ['a raw EXIF profile in a PNG', 'a.png', '\x89PNG\r\n\x1a\ntEXtRaw profile type exif\0'],
  ['EXIF in an image with no extension', 'photo', '\xff\xd8\xff\xe1  Exif\0\0II*\0'],
]) {
  test(`the audit catches ${name}`, () => {
    const { status, text } = audit({ [`attachments/x/${file}`]: b64(data) });
    assert.equal(status, 1, text);
    assert.match(text, /BREACH/);
  });
}

// The Vercel CLI uploads the whole folder and does not read .gitignore, and with no framework every
// uploaded file is served. So the folder the export writes into has to be named in .vercelignore.
test('a deploy made from the owner\'s folder leaves the exports and env files behind', () => {
  const dir = /mkdirSync\('([^']+)'/.exec(readFileSync(at('../scripts/export-reports.mjs'), 'utf8'))[1];
  let lines = [];
  try { lines = readFileSync(at('../.vercelignore'), 'utf8').split('\n').map((l) => l.trim()); } catch { /* no file: nothing is held back */ }
  assert.ok([dir, `/${dir}`, `${dir}/`, `/${dir}/`].some((l) => lines.includes(l)), `.vercelignore does not hold back ${dir}/`);
  assert.ok(lines.includes('.env*'), '.vercelignore does not hold back .env files');
});

const jsonl = (out, start) => Object.entries(out).find(([f]) => f.startsWith(start) && f.endsWith('.jsonl'))?.[1] ?? '';

// The form's first day kept the contact fields inside the report itself.
test('contact fields inside an old report stay out of the reports file, and go to the contacts file when asked for', () => {
  const old = { 'reports/2026/09/a.json': b64(rec({ contact_email: 'pat@example.org', contact_name: 'Pat Sample', prompt: 'p' })) };
  const plain = run('export-reports.mjs', old);
  assert.equal(plain.status, 0, plain.text);
  assert.ok(!/pat@example\.org|Pat Sample/.test(Object.values(plain.out).join('')), 'the default export carries contact details');
  assert.match(jsonl(plain.out, 'reports-'), /"id":"r1"/);
  assert.match(plain.text, /1 report.* contact/);
  const asked = run('export-reports.mjs', old, ['--with-contacts']);
  assert.ok(!/pat@example\.org/.test(jsonl(asked.out, 'reports-')));
  assert.deepEqual(JSON.parse(jsonl(asked.out, 'contacts-').trim()), { report_id: 'r1', contact_email: 'pat@example.org', contact_name: 'Pat Sample' });
});

for (const [what, bad] of [['cut short', '{"id":"r9","prom'], ['empty', ''], ['not a record', 'null'], ['a list', '[1]']]) {
  test(`a stored report that is ${what} is named and left out; the export and the audit still cover the rest`, () => {
    const files = { 'reports/2026/10/a.json': b64(rec({ prompt: 'pat@example.org' })), 'reports/2026/10/bad.json': b64(bad) };
    const ex = run('export-reports.mjs', files);
    assert.equal(ex.status, 1, ex.text);
    assert.match(ex.text, /INCOMPLETE[\s\S]*reports\/2026\/10\/bad\.json/);
    assert.equal(jsonl(ex.out, 'reports-').trim().split('\n').length, 1);
    assert.match(jsonl(ex.out, 'reports-'), /"id":"r1"/);
    const au = audit(files);
    assert.equal(au.status, 1);
    assert.match(au.text, /BREACH reports\/2026\/10\/bad\.json/);
    assert.match(au.text, /a\.json: contains an email/);
  });
}

test('a long answer with no spaces does not stall the audit', () => {
  const timed = (response) => { const t = Date.now(); const r = audit({ 'reports/2026/10/a.json': b64(rec({ response })) }); assert.equal(r.status, 0, r.text); return Date.now() - t; };
  const words = timed('word '.repeat(12000));
  const run1 = timed('a'.repeat(60000));
  assert.ok(run1 < words + 1500, `60,000 letters took ${run1} ms, the same length in words ${words} ms`);
});

const png = (...chunks) => Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), ...chunks.map(([type, data]) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  return Buffer.concat([len, Buffer.from(type, 'latin1'), Buffer.from(data, 'latin1'), Buffer.alloc(4)]);
})]);
test('a clean PNG whose picture data happens to hold the letters eXIf passes; a real eXIf block does not', () => {
  const clean = audit({ 'attachments/x/a.png': b64(png(['IHDR', '\0'.repeat(13)], ['IDAT', 'x\x9c..eXIf..'], ['IEND', ''])) });
  assert.equal(clean.status, 0, clean.text);
  const real = audit({ 'attachments/x/a.png': b64(png(['IHDR', '\0'.repeat(13)], ['eXIf', 'II*\0GPS'], ['IDAT', 'x\x9c'], ['IEND', ''])) });
  assert.equal(real.status, 1, real.text);
  assert.match(real.text, /hidden data/);
});

test('a read the store answers with an error is named; the export and the audit still cover the rest', () => {
  const files = { 'reports/2026/10/a.json': b64(rec({ prompt: 'pat@example.org' })), 'reports/2026/10/down.json': { ...b64(rec()), broken: true } };
  const ex = run('export-reports.mjs', files);
  assert.equal(ex.status, 1, ex.text);
  assert.match(ex.text, /INCOMPLETE[\s\S]*reports\/2026\/10\/down\.json/);
  assert.match(jsonl(ex.out, 'reports-'), /"id":"r1"/);
  const au = audit(files);
  assert.equal(au.status, 1);
  assert.match(au.text, /BREACH reports\/2026\/10\/down\.json: could not be read/);
  assert.match(au.text, /a\.json: contains an email/);
});

test('a PNG whose blocks do not add up is searched whole, so a real eXIf block in it is still caught', () => {
  const good = png(['IHDR', '\0'.repeat(13)], ['eXIf', 'II*\0GPS'], ['IEND', '']);
  const huge = Buffer.from(good); huge.writeUInt32BE(0xffffffff, 8);
  const short = Buffer.from(good); short.writeUInt32BE(12, 8);
  for (const file of [huge, short]) {
    const r = audit({ 'attachments/x/a.png': b64(file) });
    assert.equal(r.status, 1, r.text);
    assert.match(r.text, /hidden data/);
  }
});
