// Audits what is actually in storage against the privacy promises on the page:
//   1. no report file contains an email address, a contact field, or a phone number in the group name
//      (phone numbers in free text are not checked: AI answers quote election offices' numbers)
//   2. no uploaded image still carries EXIF or XMP data (GPS, camera, time stamps)
//   3. anonymous reports carry no ZIP, city or browser string
//   npm run check:privacy     (exits 1 on any breach)
import { list, get } from '@vercel/blob';
import { groupNameOnly } from '../lib/schema.js';
import { CONTACT_KEYS } from './export-csv.mjs';

async function* all(prefix) {
  let cursor;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    yield* page.blobs;
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
}
const bytes = async (p) => {
  const r = await get(p, { access: 'private' }).catch(() => null); // a failed read is reported, not fatal
  return r?.statusCode === 200 ? new Uint8Array(await new Response(r.stream).arrayBuffer()) : null;
};

// Images are told by their first bytes, not their name: an upload can carry any name.
const isImage = (s) => /^(\xff\xd8\xff|\x89PNG|GIF8|RIFF[\s\S]{4}WEBP|II\*\0|MM\0\*)/.test(s) || /^[\s\S]{4}ftyp(hei|hev|mif1|msf1|avif)/.test(s);
function webpHides(s) {
  if (!/^RIFF[\s\S]{4}WEBP/.test(s)) return false;
  for (let i = 12; i + 8 <= s.length;) {
    if (/^(EXIF|XMP )$/.test(s.slice(i, i + 4))) return true;
    const n = s.charCodeAt(i + 4) + s.charCodeAt(i + 5) * 256 + s.charCodeAt(i + 6) * 65536 + s.charCodeAt(i + 7) * 16777216;
    i += 8 + n + (n % 2);
  }
  return false;
}
// A PNG is read block by block: the letters eXIf inside the picture data are not an eXIf block.
function pngHides(s) {
  if (!s.startsWith('\x89PNG')) return false;
  let i = 8;
  while (i + 8 <= s.length) {
    if (s.slice(i + 4, i + 8) === 'eXIf') return true;
    const n = s.charCodeAt(i) * 16777216 + s.charCodeAt(i + 1) * 65536 + s.charCodeAt(i + 2) * 256 + s.charCodeAt(i + 3);
    i += 12 + n;
  }
  // Blocks that do not add up to the file cannot be trusted to show where each one starts: search it whole.
  return i !== s.length && s.includes('eXIf');
}
const hidesData = (s) => /Exif\0\0|http:\/\/ns\.adobe\.com\/xap\/1\.0\/|XML:com\.adobe\.xmp|Raw profile type (exif|xmp|APP1)/.test(s)
  || pngHides(s) || webpHides(s);
const contactMarks = (s) => (s.match(/[\p{Nd}@]/gu) || []).length;

const breaches = [];
let reports = 0, images = 0;
for await (const b of all('reports/')) {
  reports++;
  const raw = await bytes(b.pathname);
  if (!raw) { breaches.push(`${b.pathname}: could not be read, so not checked`); continue; }
  const text = new TextDecoder().decode(raw);
  let r = null;
  try { r = JSON.parse(text); } catch { /* cut short or empty */ }
  if (!r || typeof r !== 'object' || Array.isArray(r)) { breaches.push(`${b.pathname}: is not a report record, so not checked`); continue; }
  // One character before the @ is enough to tell, and keeps a long unbroken answer from stalling the check.
  if (/[^@\s"]@[^@\s"]+\.[a-z]{2,}/i.test(text)) breaches.push(`${b.pathname}: contains an email address`);
  if (CONTACT_KEYS.some((k) => r[k])) breaches.push(`${b.pathname}: carries a contact field`);
  if (r.passed_on_org && contactMarks(groupNameOnly(r.passed_on_org)) < contactMarks(r.passed_on_org)) breaches.push(`${b.pathname}: group name carries contact details`);
  if (r.reporting_mode === 'anonymous' && (r.reporter_zip || r.network_location?.city || r.user_agent)) {
    breaches.push(`${b.pathname}: anonymous report carries ZIP, city or browser string`);
  }
}
for await (const b of all('attachments/')) {
  const buf = await bytes(b.pathname);
  if (!buf) { breaches.push(`${b.pathname}: could not be read, so not checked`); continue; }
  const s = Buffer.from(buf).toString('latin1'); // one character per byte
  if (!isImage(s)) continue;
  images++;
  if (hidesData(s)) breaches.push(`${b.pathname}: image still has hidden data`);
}
console.log(`checked ${reports} reports, ${images} images`);
for (const x of breaches) console.log('BREACH', x);
if (breaches.length) process.exit(1);
console.log('PASS: no contact details in reports, no hidden image data');
