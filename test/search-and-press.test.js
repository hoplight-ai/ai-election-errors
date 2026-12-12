// Whit's rulings of 2026-12-12 on the search audit's decision page (changes B and C):
// - B: a section for reporters, researchers and election officials sits between the form and About.
// - C: the search title and the preview text change; og:title stays as it was, so a link pasted into a
//   text message keeps the preview set in September for Apple.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const PAGE = process.env.PAGE || new URL('../report-ai-election-error.html', import.meta.url);
const html = readFileSync(PAGE, 'utf8');
const squash = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const meta = (attr, name) => (html.match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`)) || [])[1];

const TITLE = 'Report AI Election Misinformation | AI Election Errors';
const DESCRIPTION =
  'Did a chatbot or AI search give you wrong election information? Report it. Your report joins a shared record for reporters, researchers, election officials and rule makers.';
const TEXT_MESSAGE_TITLE = 'Report the Bot to AI Election Errors';

test('the search title and preview text read as Whit approved', () => {
  assert.equal((html.match(/<title>([^<]*)<\/title>/) || [])[1], TITLE);
  assert.equal(meta('name', 'description'), DESCRIPTION);
  assert.equal(meta('property', 'og:description'), DESCRIPTION);
  assert.equal(meta('name', 'twitter:description'), DESCRIPTION);
});

test('the text-message title is unchanged', () => {
  assert.equal(meta('property', 'og:title'), TEXT_MESSAGE_TITLE);
  assert.equal(meta('name', 'twitter:title'), TEXT_MESSAGE_TITLE);
});

test('the section for reporters, researchers and election officials sits between the form and About', () => {
  const m = html.match(/<section class="for-press" id="for-press"[^>]*>([\s\S]*?)<\/section>/);
  assert.ok(m, 'no for-press section');
  const at = html.indexOf(m[0]);
  assert.ok(html.indexOf('</form>') < at, 'section comes before the form ends');
  assert.ok(at < html.indexOf('<section class="about"'), 'section comes before About');
  const inner = m[1];
  assert.equal(squash((inner.match(/<h2[^>]*>([\s\S]*?)<\/h2>/) || [])[1] || ''), 'For reporters, researchers and election officials');
  const body = squash((inner.match(/<p>([\s\S]*?)<\/p>/) || [])[1] || '');
  assert.ok(
    body.startsWith(
      'Most studies test chatbots with questions researchers chose. These are reports from people using AI the ordinary way: which tool, which state, what it said, what was right, and how strong the evidence is.',
    ),
    body,
  );
});

test('no em dash anywhere on the page', () => {
  assert.equal(html.includes('—'), false);
  assert.equal(html.includes('&mdash;'), false);
});
