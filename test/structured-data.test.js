// The page's structured data (the JSON-LD block that tells search engines and AI answer tools what this
// page is and who runs it) says nothing the page does not already say. Added 2026-12-11 by the search
// audit, which found no structured data on the page.
//
// Every string value in the block must appear in what the page serves: its visible text, its title, a
// meta tag's content, or a link's address. Schema vocabulary (@context, @type) is exempt, and inLanguage
// must match <html lang>. A changed title or description with a stale block fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const PAGE = process.env.PAGE || new URL('../report-ai-election-error.html', import.meta.url);
const html = readFileSync(PAGE, 'utf8');

const decode = (s) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&#8217;/g, "'");
const squash = (s) => decode(s).replace(/\s+/g, ' ').trim();

const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);

// What the page serves, with every script, style and the ld+json block itself taken out first.
const body = html
  .replace(/<script[\s\S]*?<\/script>/g, ' ')
  .replace(/<style[\s\S]*?<\/style>/g, ' ');
const text = squash(body.replace(/<[^>]+>/g, ' '));
const title = squash((html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
const metas = [...body.matchAll(/<meta [^>]*content="([^"]*)"/g)].map((m) => squash(m[1]));
const hrefs = [...body.matchAll(/href="([^"]*)"/g)].map((m) => decode(m[1]).replace(/^mailto:/, ''));
const lang = (html.match(/<html lang="([^"]+)"/) || [])[1];

const shown = (v) => text.includes(v) || title === v || metas.includes(v) || hrefs.includes(v);

function strings(node, key, out) {
  if (typeof node === 'string') out.push([key, node]);
  else if (Array.isArray(node)) node.forEach((n) => strings(n, key, out));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) strings(v, k, out);
  return out;
}

test('the page carries exactly one JSON-LD block, and it parses', () => {
  assert.equal(blocks.length, 1, `found ${blocks.length} application/ld+json blocks`);
  JSON.parse(blocks[0]);
});

test('the block names the page, the project and Hoplight', () => {
  const data = JSON.parse(blocks[0] || '{}');
  assert.equal(data['@type'], 'WebPage');
  assert.equal(data.url, (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1]);
  assert.equal(data.name, title);
  assert.equal(data.description, squash((html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || ''));
  assert.equal(data.isAccessibleForFree, true);
  assert.equal(data.about?.['@type'], 'Organization');
  assert.equal(data.about?.parentOrganization?.url, 'https://hoplight.ai');
});

test('every string value in the block is something the page already shows', () => {
  const data = JSON.parse(blocks[0] || '{}');
  const missing = strings(data, '', [])
    .filter(([k]) => k !== '@context' && k !== '@type')
    .filter(([k, v]) => (k === 'inLanguage' ? v !== lang : !shown(v)))
    .map(([k, v]) => `${k}: ${v}`);
  assert.deepEqual(missing, []);
});
