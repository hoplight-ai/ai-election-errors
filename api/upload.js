// Issues short-lived upload tokens so the browser can send screenshots straight to the
// private Blob store. Nothing uploaded through here is publicly readable.
import { createHash, randomUUID } from 'node:crypto';
import { del, list, put } from '@vercel/blob';
import { handleUpload } from '@vercel/blob/client';

// The storage library would otherwise retry for many minutes.
process.env.VERCEL_BLOB_RETRIES ||= '2';

const ALLOWED = [
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
  'application/pdf', 'video/mp4', 'video/quicktime', 'video/webm', 'text/plain',
];
const MAX_BYTES = 50 * 1024 * 1024;
// Files one connection can send in a day (UTC). High on purpose: a hotline or an office shares one
// connection, and if hoplight.ai's address reaches us in place of the visitor's, everyone behind it does.
const DAILY_FILES = 200;
class LimitReached extends Error {}
const PATH = /^attachments\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[\w.\- ]{1,120}$/;

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Bad request' }, { status: 400 });
  }
  // A list holding one good path reads as that path to the pattern below: only text is a path.
  if (body?.type === 'blob.generate-client-token' && typeof body.payload?.pathname !== 'string') {
    return Response.json({ error: 'Bad request' }, { status: 400 });
  }
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!PATH.test(pathname)) throw new Error('Bad upload path');
        await countUpload(request);
        return {
          allowedContentTypes: ALLOWED,
          maximumSizeInBytes: MAX_BYTES,
          // One permission, one file: the form gives every file its own path, and none can be written twice.
          addRandomSuffix: false,
          allowOverwrite: false,
        };
      },
      onUploadCompleted: async () => {},
    });
    return Response.json(result);
  } catch (err) {
    if (err instanceof LimitReached) {
      console.warn('daily upload limit reached for one connection');
      return Response.json({ error: 'Too many uploads' }, { status: 429 });
    }
    console.error('upload token refused', err);
    return Response.json({ error: 'Bad request' }, { status: 400 });
  }
}

// Counts one file against the sender's connection, or refuses it. Each count is an empty file named by a
// one-way mark that changes daily, differs from the one on reports, and is cleared the next day.
async function countUpload(request) {
  const day = new Date().toISOString().slice(0, 10);
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  const secret = process.env.REPORTER_HASH_SALT || process.env.BLOB_READ_WRITE_TOKEN;
  const who = ip && secret ? createHash('sha256').update(`upload|${secret}|${day}|${ip}`).digest('hex').slice(0, 16) : 'shared';
  const prefix = `limits/${day}/${who}/`;
  const used = async () => (await list({ prefix, limit: DAILY_FILES + 1 })).blobs.length;

  const before = await used();
  if (before >= DAILY_FILES) throw new LimitReached();
  const mark = `${prefix}${randomUUID()}`;
  await put(mark, '1', { access: 'private', contentType: 'text/plain', addRandomSuffix: false });
  // Counted again after the mark is down, so requests sent all at once cannot slip past together.
  if (await used() > DAILY_FILES) {
    await del(mark);
    throw new LimitReached();
  }
  if (before === 0) await clearOldCounts(day);
}

async function clearOldCounts(day) {
  try {
    const { blobs } = await list({ prefix: 'limits/', limit: 1000 });
    const old = blobs.map((b) => b.pathname).filter((p) => !p.startsWith(`limits/${day}/`));
    if (old.length) await del(old);
  } catch (err) {
    console.error('old upload counts not cleared', err);
  }
}
