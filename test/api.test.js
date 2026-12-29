// The two server functions, run for real against a stand-in store (test/helpers/fake-store.js).
import { test, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { fakeStore } from './helpers/fake-store.js';

let store, report, upload;
before(async () => {
  store = await fakeStore();
  report = (await import('../api/report.js')).POST;
  upload = (await import('../api/upload.js')).POST;
  mock.method(console, 'error', () => {});
});
after(() => store.close());
beforeEach(() => { store.files.clear(); Object.assign(store.state, { failWrites: '', failReads: false, storeThenFail: '' }); process.env.REPORTER_HASH_SALT = 'test-salt'; });

const HEADERS = {
  'x-forwarded-for': '203.0.113.7', 'x-vercel-ip-country': 'US', 'x-vercel-ip-country-region': 'GA',
  'x-vercel-ip-city': 'Testville', 'user-agent': 'TestBrowser',
};
const base = {
  issue_types: ['outdated'], prompt: 'p', response: 'r', occurred_on: '2026-10-01', product: 'Claude',
  surface: 'website', affirm_real: true, elapsed_ms: 9999, reporting_mode: 'anonymous',
};
const withContact = { ...base, reporting_mode: 'contact', contact_email: 'pat@example.org', contact_name: 'Pat Sample', reporter_zip: '30303' };
const post = async (body, fn = report) => {
  const res = await fn(new Request('https://form.test/api', { method: 'POST', headers: HEADERS, body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};
const uuid = () => crypto.randomUUID();
const reports = (id) => [...store.files].filter(([p]) => p.startsWith('reports/') && p.endsWith(`${id}.json`)).map(([, v]) => JSON.parse(v));
const contact = (id) => { const v = store.files.get(`contacts/${id}.json`); return v && JSON.parse(v); };
const age = (id, ms) => {
  for (const [p, v] of store.files) if (p.endsWith(`${id}.json`)) {
    const r = JSON.parse(v);
    store.files.set(p, JSON.stringify({ ...r, received_at: new Date(Date.parse(r.received_at) - ms).toISOString() }));
  }
};
const HOUR = 3600e3;

test('a contact report files the contact details apart from the report', async () => {
  const id = uuid();
  assert.equal((await post({ ...withContact, draft_id: id })).status, 200);
  assert.equal(contact(id).email, 'pat@example.org');
  assert.ok(!JSON.stringify(reports(id)).includes('pat@example.org'));
});

test('a failed contact report leaves no contact details behind', async () => {
  const id = uuid();
  store.state.failWrites = 'reports/';
  assert.equal((await post({ ...withContact, draft_id: id })).status, 500);
  assert.equal(contact(id), undefined);
});

test('switching to anonymous after an error keeps no contact details', async () => {
  const id = uuid();
  store.files.set(`contacts/${id}.json`, JSON.stringify({ report_id: id, email: 'pat@example.org', received_at: new Date().toISOString() }));
  assert.equal((await post({ ...base, draft_id: id })).status, 200);
  assert.equal(contact(id), undefined);
  assert.equal(reports(id)[0].reporting_mode, 'anonymous');
});

test('switching to anonymous when the first reply was lost makes the stored report anonymous too', async () => {
  const id = uuid();
  await post({ ...withContact, draft_id: id, prompt: 'first version' });
  assert.equal((await post({ ...base, draft_id: id, prompt: 'second version' })).status, 200);
  assert.equal(contact(id), undefined);
  const [r, ...more] = reports(id);
  assert.equal(more.length, 0);
  assert.equal(r.reporting_mode, 'anonymous');
  assert.equal(r.prompt, 'second version');
  assert.equal(r.reporter_zip, '');
  assert.equal(r.user_agent, null);
  assert.equal(r.network_location.city, null);
});

test('a filed report stays as it was filed', async () => {
  const id = uuid();
  await post({ ...withContact, draft_id: id });
  age(id, 2 * HOUR);
  const before = JSON.stringify([...store.files]);
  await post({ ...withContact, draft_id: id, contact_email: 'other@example.com' });
  assert.equal((await post({ ...base, draft_id: id, prompt: 'changed' })).status, 500); // not told it went through
  assert.equal(JSON.stringify([...store.files]), before);
});

test('an anonymous report stays anonymous, however old it is', async () => {
  const id = uuid();
  await post({ ...base, draft_id: id });
  const [path] = [...store.files.keys()];
  const old = JSON.parse(store.files.get(path));
  store.files.clear();
  const shot = `attachments/${id}/shot.png`;
  store.files.set(`reports/2026/09/${id}.json`, JSON.stringify({ ...old, received_at: '2026-09-25T00:00:00.000Z' }));
  store.files.set(shot, 'x');
  const before = JSON.stringify([...store.files]);
  assert.equal((await post({ ...withContact, draft_id: id })).status, 500);
  await post({ ...base, draft_id: id });
  assert.equal(JSON.stringify([...store.files]), before);
});

test('a store that saved the report but answered with an error keeps the contact details on retry', async () => {
  const id = uuid();
  process.env.VERCEL_BLOB_RETRIES = '1';
  store.state.storeThenFail = 'reports/';
  try { assert.equal((await post({ ...withContact, draft_id: id })).status, 200); } finally { process.env.VERCEL_BLOB_RETRIES = '0'; }
  assert.equal(contact(id).email, 'pat@example.org');
  assert.equal(reports(id).length, 1);
});

test('when the store cannot be read, nothing is written and the person is told to retry', async () => {
  store.state.failReads = true;
  assert.equal((await post({ ...withContact, draft_id: uuid() })).status, 500);
  assert.equal(store.files.size, 0);
});

test('a file the person removed is deleted when the report is filed; the kept one stays', async () => {
  const id = uuid();
  const kept = `attachments/${id}/kept-abc.png`;
  const other = `attachments/${uuid()}/x.png`;
  for (const p of [kept, `attachments/${id}/removed-abc.png`, other]) store.files.set(p, 'x');
  await post({ ...base, draft_id: id, attachments: [{ url: `https://abc.private.blob.vercel-storage.com/${kept}`, pathname: kept, name: 'kept.png' }] });
  assert.deepEqual([...store.files.keys()].filter((p) => p.startsWith('attachments/')).sort(), [kept, other].sort());
});

test('a file the checks turn away is still kept in storage', async () => {
  const id = uuid();
  const odd = `attachments/${id}/x.png`;
  store.files.set(odd, 'x');
  await post({ ...base, draft_id: id, attachments: [{ url: 'https://elsewhere.test/x.png', pathname: odd }] });
  assert.ok(store.files.has(odd));
});

test('a slow store never holds up the answer once the report is saved, or the clean-up when it is not', { timeout: 20000 }, async () => {
  delete process.env.VERCEL_BLOB_RETRIES;
  try {
    const { POST } = await import('../api/report.js?default-retries');
    const id = uuid();
    store.state.failLists = true;
    assert.equal((await post({ ...base, draft_id: id }, POST)).status, 200);
    store.state.failLists = false;
    store.state.failWrites = 'reports/';
    const other = uuid();
    assert.equal((await post({ ...withContact, draft_id: other }, POST)).status, 500);
    assert.equal(contact(other), undefined);
  } finally { process.env.VERCEL_BLOB_RETRIES = '0'; store.state.failLists = false; }
});

test('one failed read does not turn a good report away', async () => {
  const id = uuid();
  store.state.failReads = 1;
  assert.equal((await post({ ...withContact, draft_id: id })).status, 200);
  assert.equal(reports(id).length, 1);
});

test('a report the store saved while answering with an error keeps its contact details', async () => {
  const id = uuid();
  store.state.storeThenFail = 'reports/';
  assert.equal((await post({ ...withContact, draft_id: id })).status, 200);
  assert.equal(contact(id).email, 'pat@example.org');
});

test('a newer version that could not be saved is not reported as saved', async () => {
  const id = uuid();
  await post({ ...withContact, draft_id: id });
  store.state.failWrites = 'reports/';
  assert.equal((await post({ ...withContact, draft_id: id, prompt: 'edited' })).status, 500);
  assert.equal(contact(id).email, 'pat@example.org');
});

test('with no secret salt set, no address fingerprint is stored', async () => {
  delete process.env.REPORTER_HASH_SALT;
  const id = uuid();
  await post({ ...base, draft_id: id });
  assert.equal(reports(id)[0].reporter_hash, null);
});

test('the minimum fill time needs a real number', async () => {
  for (const elapsed_ms of [undefined, null, '9999', -5, 3000]) await post({ ...base, elapsed_ms, draft_id: uuid() });
  assert.equal(store.files.size, 0);
});

test('a body that is not a form is refused, not crashed on', async () => {
  for (const bad of [null, 'x', 5, []]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
});

test('the upload function keeps internal errors to itself', async () => {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  try {
    const { status, body } = await post({ type: 'blob.generate-client-token', payload: { pathname: `attachments/${uuid()}/a.png`, clientPayload: null, multipart: false } }, upload);
    assert.equal(status, 400);
    assert.ok(!/token|BLOB_/i.test(body.error), body.error);
  } finally { process.env.BLOB_READ_WRITE_TOKEN = token; }
});

test('the upload function only issues tokens for attachment paths', async () => {
  const ask = (pathname) => post({ type: 'blob.generate-client-token', payload: { pathname, clientPayload: null, multipart: false } }, upload);
  assert.equal((await ask(`attachments/${uuid()}/a.png`)).status, 200);
  assert.equal((await ask('contacts/a.json')).status, 400);
});

test('a resend that fails while the store is in trouble keeps the contact details already on file', async () => {
  const id = uuid();
  assert.equal((await post({ ...withContact, draft_id: id })).status, 200);
  // The report cannot be written, and the store stops answering reads once the resend is under way.
  store.state.failWrites = 'reports/';
  store.files.set = function set(k, v) { if (k.startsWith('contacts/')) store.state.failReads = true; return Map.prototype.set.call(this, k, v); };
  try {
    assert.equal((await post({ ...withContact, draft_id: id })).status, 500);
  } finally { delete store.files.set; }
  assert.equal(reports(id)[0].has_contact, true);
  assert.equal(contact(id)?.email, 'pat@example.org', 'the filed report says it has a contact, and the contact file is gone');
});

test('the upload function issues no token for a path that is not text', async () => {
  const ask = (pathname) => post({ type: 'blob.generate-client-token', payload: { pathname, clientPayload: null, multipart: false } }, upload);
  const path = `attachments/${uuid()}/a.png`;
  assert.equal((await ask([path])).status, 400);
  assert.equal((await ask([[path]])).status, 400);
  assert.equal((await ask(path)).status, 200);
});

const askUpload = async (ip = '203.0.113.7', path = `attachments/${uuid()}/file-${uuid()}.png`) => {
  const res = await upload(new Request('https://form.test/api', {
    method: 'POST', headers: { 'x-forwarded-for': ip },
    body: JSON.stringify({ type: 'blob.generate-client-token', payload: { pathname: path, clientPayload: null, multipart: false } }),
  }));
  return { status: res.status, body: await res.json() };
};
const counts = () => [...store.files.keys()].filter((p) => p.startsWith('limits/'));

test('one connection can upload 200 files a day, and no more; others are not affected', { timeout: 60000 }, async () => {
  for (let i = 0; i < 200; i += 1) assert.equal((await askUpload()).status, 200, `file ${i + 1}`);
  assert.equal((await askUpload()).status, 429);
  assert.equal(counts().length, 200, 'a refused upload stores nothing');
  assert.equal((await askUpload('198.51.100.9')).status, 200);
  assert.equal((await post({ ...base, draft_id: uuid() })).status, 200, 'reports still go through');
});

test('many uploads asked for at once cannot pass the limit together', { timeout: 60000 }, async () => {
  for (let i = 0; i < 190; i += 1) await askUpload();
  const all = await Promise.all(Array.from({ length: 40 }, () => askUpload()));
  assert.ok(all.filter((r) => r.status === 200).length <= 10);
});

test('the upload count keeps no address, cannot be matched to a report, and is cleared the next day', async () => {
  store.files.set('limits/2026-10-01/abc/x', '1');
  await askUpload();
  assert.equal(counts().length, 1);
  assert.ok(!counts()[0].startsWith('limits/2026-10-01/'));
  assert.ok(!counts()[0].includes('203.0.113.7'));
  const id = uuid();
  await post({ ...base, draft_id: id });
  assert.ok(!counts()[0].includes(reports(id)[0].reporter_hash));
});

test('with no salt set, the upload count is still kept and still holds no address', async () => {
  delete process.env.REPORTER_HASH_SALT;
  await askUpload('203.0.113.7');
  assert.equal(counts().length, 1);
  assert.ok(!counts()[0].includes('203.0.113.7'));
});

test('one upload permission is good for one file', async () => {
  const { body } = await askUpload();
  const signed = Buffer.from(body.clientToken.split('_')[4], 'base64').toString().split('.')[1];
  const granted = JSON.parse(Buffer.from(signed, 'base64').toString());
  assert.equal(granted.addRandomSuffix, false);
  assert.equal(granted.allowOverwrite, false);
});
