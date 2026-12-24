# AI Election Errors

Public report form: people report AI tools giving wrong election information in everyday use
(stale training data, bot-farm or forum sources, made-up facts). Started 2026-09-24 to catalogue
real-world, in-the-wild instances for regulators, press and researchers.

- **Live:** https://hoplight.ai/ai-election-errors (served by hoplight.ai from this project; the project's own address, https://ai-election-errors.vercel.app, still answers)
- **Stack:** one static page (`report-ai-election-error.html`, served at `/` by a rewrite in
  `vercel.json`), `report-form.js`, and two Vercel functions in `api/`. No framework. The only
  build step is the vendored upload helper (`npm run build:client`, output committed; CI checks it
  is current).
- **Storage:** a private Vercel Blob store connected to the project. Nothing in it is publicly
  readable. Each report is `reports/<yyyy>/<mm>/<id>.json`; attachments are
  `attachments/<report id>/<file>`. `npm run export` pulls every report into `exports/` as JSONL
  and CSV for loading into a database or spreadsheet. Each report carries `source`: `first_hand`, or
  `passed_on` when a hotline, election office or voter-protection group sends what a voter told them
  (with `passed_on_by`, `passed_on_org`, `voter_consented` and `affirm_passed_on`). On a passed-on
  report the location columns (`net_country`, `net_region`, `net_city`) describe the group's
  connection, not the voter's. CSV cells that start with `=`, `+`, `-` or `@` get a leading
  apostrophe so a spreadsheet opens them as text; load the JSONL, not the CSV, into a database.
- **One list of fields:** `lib/schema.js` feeds both the form's choices and the server's checks.
  Change a field there and bump `schema_version` in `api/report.js`.
- **Privacy:** reporters choose anonymous (the default) or contact. Anonymous keeps no contact
  details, ZIP, city or browser string, and its spam fingerprint (salted IP hash,
  `REPORTER_HASH_SALT`; none is stored if that is unset) rotates daily so reports cannot be linked
  across days. Contact details are
  filed apart from the report under `contacts/<id>.json` and only leave storage with
  `npm run export -- --with-contacts`. The raw IP is never stored. Images are redrawn in the
  browser before upload, which strips GPS and camera data; an image the browser cannot redraw is
  refused rather than uploaded raw. PDFs and videos are uploaded as they are, hidden data included. A
  file's own name is never stored. When a report is filed, files the person removed from it are deleted.
  A resend within the hour replaces the first copy; after that a filed report is never changed.
- **Evidence level** (`lib/schema.js`, `evidenceLevel`): A share link, B screenshot plus a
  reachable reporter, C anonymous screenshot, D pasted text only.
- **Spam:** a hidden honeypot field, a minimum fill time, and a daily limit on files per connection
  (`DAILY_FILES` in `api/upload.js`; counted under `limits/` in storage, by a one-way mark that changes
  daily). Reports themselves are not limited.
- **Checks:** `npm test`; CI in `.github/workflows/ci.yml`. `npm run icons` re-renders the icons
  and preview card.
