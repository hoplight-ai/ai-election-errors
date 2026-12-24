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
