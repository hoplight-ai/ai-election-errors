// Pulls every report out of private storage into exports/ as one JSONL file and one CSV,
// ready to load into a database or spreadsheet.
//   npm run export      (needs BLOB_READ_WRITE_TOKEN in .env.local, from `vercel env pull`)
import { list, get } from '@vercel/blob';
import { mkdirSync, writeFileSync } from 'node:fs';
import { CONTACT_KEYS, toCsv } from './export-csv.mjs';

// One stored record, or null when it cannot be read or is not a record (cut short, empty, a list).
async function record(path) {
  try {
    const res = await get(path, { access: 'private' });
    if (res?.statusCode !== 200) return null;
    const row = JSON.parse(await new Response(res.stream).text());
    return row && typeof row === 'object' && !Array.isArray(row) ? row : null;
  } catch { return null; }
}

const rows = [];
const unread = []; // listed in storage but not readable: named at the end, never dropped in silence
let cursor;
do {
  const page = await list({ prefix: 'reports/', cursor, limit: 1000 });
  for (const b of page.blobs) {
    const row = await record(b.pathname);
    if (!row) { unread.push(b.pathname); continue; }
    rows.push(row);
  }
  cursor = page.hasMore ? page.cursor : undefined;
} while (cursor);

rows.sort((a, b) => String(a.received_at).localeCompare(String(b.received_at)));
// Contact fields found inside a report are lifted out of it, and leave only with --with-contacts.
const inside = [];
for (const r of rows) {
  const found = {};
  for (const k of CONTACT_KEYS) { if (r[k]) found[k] = r[k]; delete r[k]; }
  if (Object.keys(found).length) inside.push({ report_id: r.id, ...found });
}
mkdirSync('exports', { recursive: true });
const stamp = new Date().toISOString().slice(0, 10);
writeFileSync(`exports/reports-${stamp}.jsonl`, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

writeFileSync(`exports/reports-${stamp}.csv`, toCsv(rows));
console.log(`${rows.length} reports -> exports/reports-${stamp}.jsonl and .csv (no contact details)`);

// Contact details come out only when asked for, into their own file.
if (process.argv.includes('--with-contacts')) {
  const contacts = [];
  let c;
  do {
    const page = await list({ prefix: 'contacts/', cursor: c, limit: 1000 });
    for (const b of page.blobs) {
      const row = await record(b.pathname);
      if (!row) { unread.push(b.pathname); continue; }
      contacts.push(row);
    }
    c = page.hasMore ? page.cursor : undefined;
  } while (c);
  contacts.push(...inside);
  writeFileSync(`exports/contacts-${stamp}.jsonl`, contacts.map((x) => JSON.stringify(x)).join('\n') + '\n');
  console.log(`${contacts.length} contact records -> exports/contacts-${stamp}.jsonl`);
}
if (inside.length) {
  console.log(`${inside.length} report(s) had contact fields inside them: ${process.argv.includes('--with-contacts') ? 'written to the contacts file' : 'left out (--with-contacts exports them)'}`);
}

if (unread.length) {
  console.error(`INCOMPLETE: ${unread.length} could not be read and are missing from the export:`);
  for (const p of unread) console.error(`  ${p}`);
  process.exitCode = 1;
}
