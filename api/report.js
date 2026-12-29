// Receives one report and files it as a JSON record in the private Blob store.
// Each record is one row of the archive: reports/<yyyy>/<mm>/<id>.json
import { del, get, list, put } from '@vercel/blob';
import { createHash } from 'node:crypto';
import { validateReport } from '../lib/schema.js';

// The storage library would otherwise retry for many minutes, long after the person has given up.
process.env.VERCEL_BLOB_RETRIES ||= '2';

const MIN_FILL_MS = 4000;
const RESEND_MS = 60 * 60 * 1000;
const FIRST_MONTH = Date.UTC(2026, 8); // the form opened in September 2026
const NOT_SAVED = 'We could not save your report. Please try again in a minute.';

export async function POST(request) {
  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: 'Could not read the form.' }, { status: 400 });
  }

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return Response.json({ error: 'Could not read the form.' }, { status: 400 });
  }

  // Bots fill the hidden field or submit faster than a person can type. The form always sends its time.
  if (input.website || typeof input.elapsed_ms !== 'number' || input.elapsed_ms < MIN_FILL_MS) {
    return Response.json({ ok: true, id: 'received' });
  }

  const { report, contact, errors } = validateReport(input);
  if (errors.length) return Response.json({ error: errors.join(' ') }, { status: 400 });

  const h = request.headers;
  const now = new Date();
  const anonymous = report.reporting_mode === 'anonymous';
  report.received_at = now.toISOString();
  // Coarse location from the network. The raw address is never stored. Anonymous reports keep
  // country and state only.
  report.network_location = {
    country: h.get('x-vercel-ip-country') || null,
    region: h.get('x-vercel-ip-country-region') || null,
    city: anonymous ? null : safeDecode(h.get('x-vercel-ip-city')),
  };
  // A one-way fingerprint that groups a burst of reports from one connection (spam), and nothing
  // more. For anonymous reports it changes every day, so reports cannot be linked across days.
  const ip = (h.get('x-forwarded-for') || '').split(',')[0].trim();
  // Without the secret salt the fingerprint could be worked back to the address, so none is kept.
  const secret = process.env.REPORTER_HASH_SALT;
  if (!secret) console.warn('REPORTER_HASH_SALT is not set: no spam fingerprint stored');
  const salt = secret + (anonymous ? now.toISOString().slice(0, 10) : '');
  report.reporter_hash = ip && secret ? createHash('sha256').update(salt + ip).digest('hex').slice(0, 16) : null;
  report.user_agent = anonymous ? null : (h.get('user-agent') || '').slice(0, 300);
  report.schema_version = 3; // 3: source (first_hand | passed_on) and the passed-on fields

  const contactPath = `contacts/${report.id}.json`;
  try {
    // The same report can arrive twice: the first reply was lost, or saving failed part way. Within the
    // hour the newer version takes the first one's place, so what is kept matches what the person last
    // chose. After that a filed report stays as it was filed.
    const filed = await findFiled(report.id, now);
    if (filed && !(now - Date.parse(filed.report.received_at) <= RESEND_MS)) {
      if (filed.report.reporting_mode === report.reporting_mode) return Response.json({ ok: true, id: report.id });
      console.error('resend refused: already filed with a different reporting mode');
      return Response.json({ error: NOT_SAVED }, { status: 500 });
    }
    if (filed) report.received_at = filed.report.received_at;

    // Contact details are filed apart from the report, under a different folder, so exports and
    // anything shared never carry them by accident. An anonymous report leaves none behind.
    if (contact) await putJson(contactPath, { ...contact, received_at: report.received_at }, true);
    else await del(contactPath);
    try {
      await putJson(filed?.path || reportPath(report.id, now), report, !!filed);
    } catch (err) {
      // The store may have saved it and only its answer been lost: that is a success.
      const saved = await findFiled(report.id, now).catch(() => null);
      const stands = saved?.report.reporting_mode === report.reporting_mode
        && (!filed || JSON.stringify(saved.report) === JSON.stringify(report));
      if (!stands) {
        // When the store could not be read back, the copy on file before this send is what still stands.
        if (contact && !(saved ?? filed)?.report.has_contact) await del(contactPath);
        throw err;
      }
    }
  } catch (err) {
    console.error('report store failed', err);
    return Response.json({ error: NOT_SAVED }, { status: 500 });
  }

  await deleteRemovedFiles(report.id, input.attachments);
  return Response.json({ ok: true, id: report.id });
}

const reportPath = (id, date) => `reports/${date.getUTCFullYear()}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${id}.json`;

const putJson = (path, data, allowOverwrite) => put(path, JSON.stringify(data, null, 2), {
  access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite,
});

// The report already filed under this id, in whichever month it arrived, or null.
async function findFiled(id, now) {
  const paths = [];
  for (let m = new Date(FIRST_MONTH); m <= now; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1))) {
    paths.push(reportPath(id, m));
  }
  const found = await Promise.all(paths.map(async (path) => {
    const res = await read(path);
    return res?.statusCode === 200 ? { path, report: JSON.parse(await new Response(res.stream).text()) } : null;
  }));
  return found.find(Boolean) || null;
}

// The library retries writes but not reads.
async function read(path, tries = 3) {
  try {
    return await get(path, { access: 'private', useCache: false });
  } catch (err) {
    if (tries <= 1) throw err;
    await new Promise((r) => setTimeout(r, 150));
    return read(path, tries - 1);
  }
}

// A file uploads as soon as it is picked, so one the person then removed is still in storage. Anything
// the sent form names is kept, whether or not it passed the checks. A failure here never fails the report.
async function deleteRemovedFiles(id, sent) {
  const abortSignal = AbortSignal.timeout(4000);
  try {
    const named = new Set((Array.isArray(sent) ? sent : []).map((a) => a?.pathname));
    const { blobs } = await list({ prefix: `attachments/${id}/`, limit: 1000, abortSignal });
    const removed = blobs.map((b) => b.pathname).filter((p) => !named.has(p));
    if (removed.length) await del(removed, { abortSignal });
  } catch (err) {
    console.error('removed files not deleted', err);
  }
}

function safeDecode(v) {
  if (!v) return null;
  try { return decodeURIComponent(v); } catch { return v; }
}
