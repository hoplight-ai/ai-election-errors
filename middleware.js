// THE CRAWLER COUNT FOR AI ELECTION ERRORS (BOTCOUNT1, 2026-12-14; lib/crawler.mjs).
//
// Whit, 2026-12-14: "let's me be clear i want all sites to get the same treatment." This site had no
// middleware before; this is the smallest one Vercel Routing Middleware allows, and its only job is
// to count a known crawler fetching a page (see lib/crawler.mjs for what is sent and where).
//
// It never changes how any address is answered: it returns nothing, so Vercel serves every request
// exactly as before (the same files, cleanUrls redirects, rewrites (hoplight.ai's /ai-election-errors proxy included), API functions, headers and caching). A person's request is
// classified (method, host, path, user-agent: no network, no await) and left alone. A known crawler's
// page fetch on the public host is posted after the answer with the platform's waitUntil, with a
// 3 second timeout and every error swallowed. hoplight.ai takes at most 150 posts per sending
// address per ten minutes; rows past that are lost, on purpose (no retries, no queue).
//
// The matcher keeps the middleware from running at all for assets, images, scripts, styles, fonts,
// data files, robots.txt, sitemap.xml, /api routes and Vercel's own files: it runs only for a path
// whose last part has no extension or ends .html or .htm. It also stays off everything under
// /ai-election-errors, the prefix hoplight.ai serves this site under: the form sends its reports and
// uploads there, and nothing under it is ever counted here (SKIP_PREFIXES). Gate: npm run test:crawler.
import { crawlerRow, countCrawler } from './lib/crawler.mjs';

// The edge runtime, named, as In My Backyard's gate does: a project made in 2026-12 ran an unnamed
// middleware on Node, where Vercel's loader refused this file's ESM import (ERR_REQUIRE_ESM).
export const config = {
  matcher: ['/((?!_vercel/|api/|\\.well-known/|ai-election-errors(?:/|$))(?!.*\\.(?!html?$)[^/.]*$).*)'],
  runtime: 'edge',
};

export default function middleware(request, context) {
  try {
    const row = crawlerRow(request);
    if (row) countCrawler(row, undefined, context);
  } catch {
    // counting is never allowed to touch the page
  }
  // No return: the request goes on to the site exactly as it did with no middleware.
}
