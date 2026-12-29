// The spreadsheet half of `npm run export`: which columns go out and how each cell is written.
// Kept apart from the storage reads so it can be tested without the store.

export const COLUMNS = [
  'id', 'received_at', 'occurred_on', 'occurred_time', 'issue_types', 'issue_other', 'product', 'product_other',
  'model_shown', 'paid_plan', 'surface', 'surface_detail', 'device', 'web_search_on', 'language',
  'election_state', 'election_locality', 'election_about', 'reporter_state', 'reporter_zip',
  'net_country', 'net_region', 'net_city', 'reproduced', 'acted_on_it', 'prompt', 'response',
  'sources_cited', 'what_was_wrong', 'correct_info', 'share_link', 'attachment_count',
  'evidence_level', 'reporting_mode', 'has_contact', 'ok_to_follow_up', 'ok_to_publish', 'reporter_hash',
  // Reports passed on by a hotline or election office (schema 3). For these, the network location is the
  // group's connection, not the voter's.
  'source', 'passed_on_by', 'passed_on_org', 'voter_consented', 'affirm_passed_on',
];

// Anyone can type into the form, so a cell that starts with =, +, - or @ (or a tab or return, which some
// spreadsheets skip before reading a formula) gets a leading apostrophe and opens as plain text. A NUL
// is taken out first: LibreOffice drops it on opening, so a formula behind one would start the cell.
// A cell holding a semicolon or a tab is quoted like one holding a comma, because a spreadsheet's import
// offers all three as separators and would split the cell, moving every later column along.
export const csvCell = (v) => {
  let s = (v == null ? '' : Array.isArray(v) ? v.join('; ') : String(v)).replace(/\0/g, '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",;\t\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// The form's first day kept these inside the report itself. They never go out with the reports.
export const CONTACT_KEYS = ['contact_name', 'contact_email', 'contact_phone', 'name', 'email', 'phone'];

export const toCsv = (rows) => [COLUMNS.join(',')].concat(rows.map((r) => COLUMNS.map((c) => csvCell(
  c === 'net_country' ? r.network_location?.country
    : c === 'net_region' ? r.network_location?.region
    : c === 'net_city' ? r.network_location?.city
    : c === 'attachment_count' ? (r.attachments || []).length
    : c === 'source' ? (r.source || 'first_hand') // reports before schema 3 were all first-hand
    : r[c],
)).join(','))).join('\n') + '\n';
