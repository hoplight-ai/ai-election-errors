// A stand-in for the private Blob store, so the real functions and the real SDK can be tested with no
// network. Writes, lists and deletes go to a local server; reads are answered from the same map.
import http from 'node:http';
import { createRequire } from 'node:module';

// The same undici the storage SDK uses.
const { MockAgent, getGlobalDispatcher, setGlobalDispatcher } = createRequire(createRequire(import.meta.url).resolve('@vercel/blob'))('undici');

export async function fakeStore() {
  const files = new Map();
  const state = { failWrites: '', failReads: false, failLists: false, storeThenFail: '', unreadable: new Set(), broken: new Set() };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      const url = new URL(req.url, 'http://store');
      const send = (code, out) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(out)); };
      if (url.pathname === '/delete') {
        for (const p of JSON.parse(body).urls) files.delete(p);
        return send(200, null);
      }
      if (req.method === 'GET') {
        if (state.failLists) return send(503, { error: { code: 'service_unavailable' } });
        const prefix = url.searchParams.get('prefix') || '';
        return send(200, { hasMore: false, blobs: [...files.keys()].filter((p) => p.startsWith(prefix)).map((pathname) => ({ pathname, url: `http://store/${pathname}`, size: 1, uploadedAt: new Date() })) });
      }
      const pathname = url.searchParams.get('pathname');
      if (state.failWrites && pathname.startsWith(state.failWrites)) return send(503, { error: { code: 'service_unavailable' } });
      if (files.has(pathname) && req.headers['x-allow-overwrite'] !== '1') {
        return send(400, { error: { code: 'bad_request', message: 'This blob already exists, use `allowOverwrite: true` if you want to overwrite it.' } });
      }
      files.set(pathname, body);
      if (state.storeThenFail && pathname.startsWith(state.storeThenFail)) { state.storeThenFail = ''; return send(503, { error: { code: 'service_unavailable' } }); }
      return send(200, { url: `http://store/${pathname}`, pathname });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  for (const k of ['VERCEL_OIDC_TOKEN', 'BLOB_STORE_ID', 'HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete process.env[k];
  Object.assign(process.env, {
    VERCEL_BLOB_API_URL: `http://127.0.0.1:${server.address().port}`,
    BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_teststore_notasecret',
    VERCEL_BLOB_RETRIES: '0',
    REPORTER_HASH_SALT: 'test-salt',
  });
  // Reads go through undici to the store's own host; every other host but this machine is refused.
  const agent = new MockAgent();
  agent.disableNetConnect();
  agent.enableNetConnect(/^127\.0\.0\.1:/);
  const before = getGlobalDispatcher();
  setGlobalDispatcher(agent);
  agent.get('https://teststore.private.blob.vercel-storage.com').intercept({ path: () => true, method: 'GET' }).reply(({ path }) => {
    if (typeof state.failReads === 'number' && state.failReads > 0) { state.failReads -= 1; return { statusCode: 500, data: 'down' }; }
    if (state.failReads === true) return { statusCode: 500, data: 'down' };
    const p = decodeURIComponent(path.split('?')[0].slice(1));
    if (state.broken.has(p)) return { statusCode: 500, data: 'down' };
    if (!files.has(p) || state.unreadable.has(p)) return { statusCode: 404, data: '' };
    return { statusCode: 200, data: files.get(p) };
  }).persist();
  const close = () => { setGlobalDispatcher(before); server.closeAllConnections(); return new Promise((r) => server.close(r)); };
  return { files, state, close, unref: () => server.unref() };
}
