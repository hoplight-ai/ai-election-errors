// Pulls every report out of private storage into exports/ as one JSONL file and one CSV,
// ready to load into a database or spreadsheet.
//   npm run export      (needs BLOB_READ_WRITE_TOKEN in .env.local, from `vercel env pull`)
import { list, get } from '@vercel/blob';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toCsv } from './export-csv.mjs';

const rows = [];
const unread = []; // listed in storage but not readable: named at the end, never dropped in silence
let cursor;
do {
  const page = await list({ prefix: 'reports/', cursor, limit: 1000 });
  for (const b of page.blobs) {
    const res = await get(b.pathname, { access: 'private' });
    if (res?.statusCode !== 200) { unread.push(b.pathname); continue; }
    rows.push(JSON.parse(await new Response(res.stream).text()));
  }
  cursor = page.hasMore ? page.cursor : undefined;
} while (cursor);

rows.sort((a, b) => String(a.received_at).localeCompare(String(b.received_at)));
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
      const res = await get(b.pathname, { access: 'private' });
      if (res?.statusCode !== 200) { unread.push(b.pathname); continue; }
      contacts.push(JSON.parse(await new Response(res.stream).text()));
    }
    c = page.hasMore ? page.cursor : undefined;
  } while (c);
  writeFileSync(`exports/contacts-${stamp}.jsonl`, contacts.map((x) => JSON.stringify(x)).join('\n') + '\n');
  console.log(`${contacts.length} contact records -> exports/contacts-${stamp}.jsonl`);
}

if (unread.length) {
  console.error(`INCOMPLETE: ${unread.length} could not be read and are missing from the export:`);
  for (const p of unread) console.error(`  ${p}`);
  process.exitCode = 1;
}
