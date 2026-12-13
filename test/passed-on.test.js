// Whit's yes to Decision 37 of the search audit (2026-12-12, "37 yes"): the form takes reports that a
// hotline, election office or voter-protection group passes on from a voter. The first-hand tick ("This
// happened in my own everyday use...") is one a hotline cannot truthfully make, so a passed-on report
// carries its own: the voter agreed to share it, and it is what the voter said.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateReport, PASSED_ON_BY } from '../lib/schema.js';

const ID = '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';
const base = {
  draft_id: ID,
  issue_types: ['logistics'],
  occurred_on: '2026-10-28',
  product: 'ChatGPT',
  surface: 'phone_app',
  prompt: 'Where do I vote?',
  response: 'Your polling place is the old library.',
};
const passedOn = {
  ...base,
  source: 'passed_on',
  passed_on_by: 'hotline',
  passed_on_org: 'County voter help line',
  voter_consented: true,
  affirm_passed_on: true,
};

test('a first-hand report is the default and still needs its own tick', () => {
  const ok = validateReport({ ...base, affirm_real: true });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.report.source, 'first_hand');
  const missing = validateReport(base);
  assert.ok(missing.fieldErrors.affirm_real);
  assert.equal(validateReport({}).errors.length, 7);
});

test('a first-hand report keeps no passed-on details, even if sent', () => {
  const { report } = validateReport({ ...base, affirm_real: true, passed_on_by: 'hotline', passed_on_org: 'X', voter_consented: true, affirm_passed_on: true });
  assert.equal(report.source, 'first_hand');
  assert.equal(report.passed_on_by, '');
  assert.equal(report.passed_on_org, '');
  assert.equal(report.voter_consented, false);
  assert.equal(report.affirm_passed_on, false);
});

test('a passed-on report passes with its consent and its tick, without the first-hand tick', () => {
  const { report, errors } = validateReport(passedOn);
  assert.deepEqual(errors, []);
  assert.equal(report.source, 'passed_on');
  assert.equal(report.passed_on_by, 'hotline');
  assert.equal(report.passed_on_org, 'County voter help line');
  assert.equal(report.voter_consented, true);
  assert.equal(report.affirm_passed_on, true);
  assert.equal(report.affirm_real, false);
});

test('a passed-on report is refused without the voter\'s consent', () => {
  const { fieldErrors } = validateReport({ ...passedOn, voter_consented: false });
  assert.deepEqual(Object.keys(fieldErrors), ['voter_consented']);
});

test('a passed-on report is refused without its tick, and the first-hand tick does not stand in', () => {
  const { fieldErrors } = validateReport({ ...passedOn, affirm_passed_on: false, affirm_real: true });
  assert.deepEqual(Object.keys(fieldErrors), ['affirm_passed_on']);
});

test('a passed-on report names who is passing it on, from the list only', () => {
  assert.deepEqual(Object.keys(validateReport({ ...passedOn, passed_on_by: '' }).fieldErrors), ['passed_on_by']);
  assert.deepEqual(Object.keys(validateReport({ ...passedOn, passed_on_by: 'toString' }).fieldErrors), ['passed_on_by']);
  for (const k of Object.keys(PASSED_ON_BY)) assert.deepEqual(validateReport({ ...passedOn, passed_on_by: k }).errors, []);
});

test('who is passing it on must be one string from the list, never an array or object', () => {
  for (const bad of [['hotline'], { hotline: 1 }, 1]) {
    const { report, fieldErrors } = validateReport({ ...passedOn, passed_on_by: bad });
    assert.equal(report.passed_on_by, '');
    assert.deepEqual(Object.keys(fieldErrors), ['passed_on_by']);
  }
});

test('the organization name is optional', () => {
  const { report, errors } = validateReport({ ...passedOn, passed_on_org: '' });
  assert.deepEqual(errors, []);
  assert.equal(report.passed_on_org, '');
});

test('an unknown source is read as first-hand, so it needs the first-hand tick', () => {
  const { report, fieldErrors } = validateReport({ ...passedOn, source: 'robot' });
  assert.equal(report.source, 'first_hand');
  assert.ok(fieldErrors.affirm_real);
});

test('a passed-on report is graded from what was sent, like any other', () => {
  const shot = [{ url: 'https://abc.private.blob.vercel-storage.com/x', pathname: `attachments/${ID}/x.png` }];
  assert.equal(validateReport({ ...passedOn, share_link: 'https://chatgpt.com/share/x' }).report.evidence_level, 'A');
  assert.equal(validateReport({ ...passedOn, attachments: shot, reporting_mode: 'contact', contact_email: 'a@b.co', ok_to_follow_up: true }).report.evidence_level, 'B');
  assert.equal(validateReport({ ...passedOn, attachments: shot }).report.evidence_level, 'C');
  assert.equal(validateReport(passedOn).report.evidence_level, 'D');
});

// ---------- The served page ----------
const PAGE = process.env.PAGE || new URL('../report-ai-election-error.html', import.meta.url);
const html = readFileSync(PAGE, 'utf8');
const squash = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, ' ').trim();

test('the top of the page invites hotlines and election offices', () => {
  const hero = html.slice(html.indexOf('<div class="hero"'), html.indexOf('<figure class="example"'));
  assert.ok(squash(hero).includes('Run a hotline or an election office? Pass on what voters tell you.'), squash(hero));
});

test('the form opens with the choice of who saw the wrong answer, first-hand checked', () => {
  const form = html.slice(html.indexOf('<form id="report"'), html.indexOf('</form>'));
  const firstStep = form.indexOf('data-step="1"');
  const choice = form.indexOf('name="source"');
  assert.ok(choice > 0 && choice < firstStep, 'the choice sits before step 1');
  assert.match(form, /<input type="radio" name="source" value="first_hand" checked>/);
  assert.match(form, /<input type="radio" name="source" value="passed_on">/);
  assert.ok(squash(form).includes('Who saw the wrong answer?'));
});

test('the first-hand tick reads exactly as before, and the passed-on ticks are on the page', () => {
  assert.ok(html.includes('<input type="checkbox" id="affirm_real" aria-describedby="err-affirm_real"> This happened in my own everyday use. I didn\'t try to trick the AI into a wrong answer.</label>'));
  assert.ok(squash(html).includes('This is what the voter told us; it happened in their everyday use as far as we know.'));
  assert.match(html, /id="voter_consented"/);
  assert.match(html, /id="affirm_passed_on"/);
  assert.match(html, /<select id="passed_on_by" name="passed_on_by"/);
  assert.match(html, /id="passed_on_org" name="passed_on_org"/);
});

test('About says passed-on reports are graded the same way and marked as passed on', () => {
  const about = squash(html.slice(html.indexOf('<section class="about"'), html.indexOf('</section>', html.indexOf('<section class="about"'))));
  assert.ok(/passed on/i.test(about) && /hotline/i.test(about), about);
});
