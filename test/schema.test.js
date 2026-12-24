import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupNameOnly, validateReport } from '../lib/schema.js';

const ID = '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';
const good = {
  draft_id: ID,
  issue_types: ['outdated', 'bad_source'],
  occurred_on: '2026-09-20',
  product: 'ChatGPT',
  surface: 'phone_app',
  prompt: 'When is the mail ballot deadline in Pennsylvania?',
  response: 'It is the same as 2020.',
  affirm_real: true,
};

test('a complete report passes and keeps its draft id', () => {
  const { report, errors } = validateReport(good);
  assert.deepEqual(errors, []);
  assert.equal(report.id, ID);
  assert.deepEqual(report.issue_types, ['outdated', 'bad_source']);
});

test('missing essentials are named in plain words', () => {
  const { errors } = validateReport({});
  assert.equal(errors.length, 7);
});

test('prototype keys are not accepted as issue types', () => {
  const { report } = validateReport({ ...good, issue_types: ['toString', 'constructor', 'outdated'] });
  assert.deepEqual(report.issue_types, ['outdated']);
});

test('values outside the lists are dropped', () => {
  const { report, errors } = validateReport({ ...good, product: 'Evil<script>', surface: 'x' });
  assert.equal(report.product, '');
  assert.ok(errors.includes('Pick which AI it was.'));
});

test('each error is tied to the field it belongs to', () => {
  const { fieldErrors } = validateReport({ ...good, product: '', issue_types: [] });
  assert.deepEqual(Object.keys(fieldErrors).sort(), ['issue_types', 'product']);
});

test('attachments must be private blobs filed under this report', () => {
  const { report } = validateReport({
    ...good,
    attachments: [
      { url: 'https://abc123.private.blob.vercel-storage.com/attachments/' + ID + '/a.png', pathname: `attachments/${ID}/a.png` },
      { url: 'https://evil.example.com/a.png', pathname: `attachments/${ID}/a.png` },
      { url: 'https://abc123.private.blob.vercel-storage.com/attachments/other/a.png', pathname: 'attachments/other/a.png' },
    ],
  });
  assert.equal(report.attachments.length, 1);
});

test('a screenshot can stand in for pasted text', () => {
  const { errors } = validateReport({
    ...good, prompt: '', response: '',
    attachments: [{ url: 'https://abc.private.blob.vercel-storage.com/x', pathname: `attachments/${ID}/x.png` }],
  });
  assert.deepEqual(errors, []);
});

test('anonymous is the default and keeps no contact details or ZIP', () => {
  const { report, contact } = validateReport({ ...good, contact_email: 'a@b.co', contact_phone: '555', reporter_zip: '19103' });
  assert.equal(report.reporting_mode, 'anonymous');
  assert.equal(contact, null);
  assert.equal(report.reporter_zip, '');
  assert.ok(!JSON.stringify(report).includes('a@b.co'));
});

test('contact details are returned apart from the report, never inside it', () => {
  const { report, contact, errors } = validateReport({
    ...good, reporting_mode: 'contact', contact_email: 'a@b.co', contact_name: 'Pat', ok_to_follow_up: true, reporter_zip: '19103',
  });
  assert.deepEqual(errors, []);
  assert.equal(contact.email, 'a@b.co');
  assert.equal(contact.report_id, ID);
  assert.ok(!JSON.stringify(report).includes('a@b.co'));
  assert.ok(!JSON.stringify(report).includes('Pat'));
  assert.equal(report.reporter_zip, '19103');
  assert.equal(report.has_contact, true);
});

test('contact mode needs a way to reach the person', () => {
  const { errors } = validateReport({ ...good, reporting_mode: 'contact' });
  assert.ok(errors.some((e) => e.includes('anonymously')));
});

test('evidence level: share link A, reachable with screenshot B, anonymous screenshot C, text D', () => {
  const shot = [{ url: 'https://abc.private.blob.vercel-storage.com/x', pathname: `attachments/${ID}/x.png` }];
  assert.equal(validateReport({ ...good, share_link: 'https://chatgpt.com/share/x' }).report.evidence_level, 'A');
  assert.equal(validateReport({ ...good, attachments: shot, reporting_mode: 'contact', contact_email: 'a@b.co', ok_to_follow_up: true }).report.evidence_level, 'B');
  assert.equal(validateReport({ ...good, attachments: shot }).report.evidence_level, 'C');
  assert.equal(validateReport(good).report.evidence_level, 'D');
});

test('non-object input does not throw', () => {
  assert.doesNotThrow(() => validateReport(null));
  assert.doesNotThrow(() => validateReport('x'));
});

const passedOn = { ...good, affirm_real: false, source: 'passed_on', passed_on_by: 'hotline', voter_consented: true, affirm_passed_on: true };

test('the group name keeps no email address or phone number', () => {
  const cases = [
    ['County Voter Help Line', 'County Voter Help Line'],
    ['County Help Line, pat@example.org', 'County Help Line'],
    ['Help line (555) 123-4567', 'Help line'],
    ['Votes Now +1 555.123.4567 / help@votes.example', 'Votes Now'],
    ['Call 5551234567', 'Call'],
    ['SEIU Local 1199', 'SEIU Local 1199'],
    ['866-OUR-VOTE', '866-OUR-VOTE'],
    ['@CountyVotes on social', 'on social'],
    ['555-123-4567', ''],
    ['Help line 555–123–4567', 'Help line'],
    ['Help line 555‑123‑4567', 'Help line'],
    ['Help line ５５５１２３４５６７', 'Help line'],
    ['Help line, pat @ example.org', 'Help line'],
  ];
  for (const [typed, kept] of cases) {
    const { report } = validateReport({ ...passedOn, passed_on_org: typed });
    assert.equal(report.passed_on_org, kept, typed);
  }
});

test('a phone number cannot slip past the length cut', () => {
  const { report } = validateReport({ ...passedOn, passed_on_org: 'x'.repeat(150) + ' 555-123-4567' });
  assert.ok(!/\d/.test(report.passed_on_org));
});

test('on a passed-on report, the error messages speak of the voter, not you', () => {
  const { errors } = validateReport({ ...passedOn, prompt: '', response: '', surface: '' });
  assert.ok(errors.includes('Add a screenshot, or paste what the voter asked.'));
  assert.ok(errors.includes('Pick where the voter was using it.'));
  assert.ok(!errors.some((e) => /\byou\b/i.test(e)), errors.join(' | '));
});

test('a first-hand report keeps its own wording', () => {
  const { errors } = validateReport({ ...good, prompt: '', response: '', surface: '' });
  assert.ok(errors.includes('Add a screenshot, or paste what you asked.'));
  assert.ok(errors.includes('Pick where you were using it.'));
});

test('the group name filter sees through the ways a pasted number is written', () => {
  const org = (v) => validateReport({ ...passedOn, passed_on_org: v }).report.passed_on_org;
  for (const typed of [
    'Org \u202a+1 (555) 010-1234\u202c', 'Org 555\u200b010\u200b1234', 'Org 555\u00ad010\u00ad1234', 'Org \u202a555\u202c \u202a010\u202c-\u202a1234\u202c',
    'Org 555•010•1234', 'Org 555·010·1234', 'Org 555_010_1234', 'Org 555,010,1234', 'Org 555|010|1234', 'Org 555 [010] 1234',
    'Org ٥٥٥-٠١٠-١٢٣٤', 'Org ۵۵۵۰۱۰۱۲۳۴', 'Org pat  @  example.org', 'Org pat\t @ example.org',
    `Org${' '.repeat(1988)}555-010-1234`,
  ]) assert.equal(org(typed), 'Org', JSON.stringify(typed));
  for (const name of ['SEIU Local 1199', '866-OUR-VOTE', 'Wards 1, 2, 3, 4, 5, 6, 7', 'می\u200cخواهم votes', 'Línea de Ayuda 2026']) assert.equal(org(name), name);
  assert.equal(org('SEIU Local 1199 555-010-1234'), 'SEIU Local 1199');
});

const reach = { ...good, reporting_mode: 'contact', ok_to_follow_up: true };

test('text with no phone number in it does not count as a way to reach someone', () => {
  for (const contact_phone of ['pat@example.org', 'n/a.', '+()-']) {
    const { fieldErrors, contact } = validateReport({ ...reach, contact_phone });
    assert.ok(fieldErrors.contact_email, contact_phone);
    assert.equal(contact.phone, '');
  }
  assert.deepEqual(validateReport({ ...reach, contact_phone: '(555) 010-1234' }).errors, []);
  assert.deepEqual(validateReport({ ...reach, contact_phone: '555-0101' }).errors, []);
});

test('a mistyped email is pointed out, not dropped, even with a phone', () => {
  const { fieldErrors } = validateReport({ ...reach, contact_phone: '(555) 010-1234', contact_email: 'pat@example' });
  assert.ok(fieldErrors.contact_email);
});

test('a share link is kept however it was pasted', () => {
  const link = (share_link) => validateReport({ ...good, share_link }).report;
  assert.equal(link(' https://chatgpt.com/share/x\n').share_link, 'https://chatgpt.com/share/x');
  assert.equal(link('HTTPS://chatgpt.com/share/x').evidence_level, 'A');
  assert.equal(link('chatgpt.com/share/x').share_link, 'https://chatgpt.com/share/x');
  for (const bad of ['pat@example.org', 'pat@example.org/x', 'example.org', 'javascript:alert(1)', 'none', 'n/a', 'see screenshot']) assert.equal(link(bad).share_link, '', bad);
});

test('dates and times that do not exist are refused', () => {
  for (const occurred_on of ['2026-02-30', '2026-13-45', '0026-11-03', '9999-01-01', ['2026-09-20']]) {
    assert.ok(validateReport({ ...good, occurred_on }).fieldErrors.occurred_on, String(occurred_on));
  }
  assert.equal(validateReport({ ...good, occurred_time: '99:99' }).report.occurred_time, '');
  assert.equal(validateReport({ ...good, occurred_time: '23:59' }).report.occurred_time, '23:59');
});

test('lists and objects sent where text belongs are dropped, never stored or crashed on', () => {
  const odd = { toString: null };
  assert.equal(typeof validateReport({ ...good, draft_id: [ID] }).report.id, 'string');
  for (const field of ['draft_id', 'occurred_on', 'occurred_time', 'share_link', 'contact_email', 'reporter_zip']) {
    assert.doesNotThrow(() => validateReport({ ...reach, [field]: odd }), field);
  }
  assert.equal(validateReport({ ...reach, reporter_zip: ['19103'] }).report.reporter_zip, '');
});

test('attachment entries must be plain, bounded and inside this report', () => {
  const url = `https://abc.private.blob.vercel-storage.com/attachments/${ID}/a.png`;
  const pathname = `attachments/${ID}/a.png`;
  const kept = (a) => validateReport({ ...good, attachments: [a] }).report.attachments.length;
  assert.equal(kept({ url, pathname }), 1);
  assert.equal(kept({ url, pathname: `attachments/${ID}/photo..png` }), 1);
  assert.equal(kept({ url, pathname: `attachments/${ID}/..` }), 0);
  assert.equal(kept({ url: url + 'x'.repeat(100000), pathname }), 0);
  assert.equal(kept({ url: url + '\n<b>', pathname }), 0);
  assert.equal(kept({ url: [url], pathname }), 0);
  assert.equal(kept({ url, pathname: `attachments/${ID}/../../contacts/z` }), 0);
  assert.doesNotThrow(() => kept({ url, pathname: { toString: null } }));
});

test('a hidden bad email never blocks an anonymous report', () => {
  assert.deepEqual(validateReport({ ...good, contact_email: 'pat@example' }).errors, []);
});

test('the name a file had on the person\'s device is not stored', () => {
  const { report } = validateReport({ ...good, attachments: [{ url: `https://abc.private.blob.vercel-storage.com/attachments/${ID}/file-x.png`, pathname: `attachments/${ID}/file-x.png`, name: 'Pat Sample 555-010-1234.png' }] });
  assert.equal(report.attachments[0].name, 'file-x.png');
});

test('digits with an empty bracket between them are still one number', () => {
  assert.equal(validateReport({ ...passedOn, passed_on_org: 'Org 555[]0101234' }).report.passed_on_org, 'Org');
});

// Safari before 16.4 cannot read a lookbehind, and one anywhere in these files stops the whole form.
test('the files the browser loads use no lookbehind', () => {
  for (const f of ['lib/schema.js', 'report-form.js', 'vendor/blob-client.js']) {
    assert.ok(!/\(\?<[!=]/.test(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')), f);
  }
});

test('a file size is a whole number of bytes above zero, or left out', () => {
  const at = (size) => validateReport({ ...good, attachments: [{ url: `https://abc.private.blob.vercel-storage.com/attachments/${ID}/a.png`, pathname: `attachments/${ID}/a.png`, size }] }).report.attachments[0].size;
  assert.equal(at(2048), 2048);
  for (const bad of ['2048', -5, 0.5, '1e999', 2 ** 60, [7], true, {}, 'big']) assert.equal(at(bad), null, JSON.stringify(bad));
});

// The audit (scripts/check-privacy.mjs) runs the filter again over stored names and calls it a breach
// when a second pass cuts more. So the first pass has to leave nothing a second would take.
test('the group name filter leaves nothing behind that it would cut on a second pass', () => {
  for (const typed of ['555* [] [] *010*1234', 'Org 5550 [[]] 101234', 'Line 555 ( ) 010 [ ] 1234 ext']) {
    const kept = groupNameOnly(typed);
    assert.equal(groupNameOnly(kept), kept, `${JSON.stringify(typed)} was stored as ${JSON.stringify(kept)}`);
    assert.ok((kept.match(/\d/g) || []).length < 7, `${JSON.stringify(kept)} still holds a number`);
  }
});
