// The shape of one report. The form and the server both hold to these lists;
// change a field here and bump schema_version in api/report.js.

// Labels fit one line on a phone. Hints give a neutral example so no reader has to guess
// which side a category is aimed at.
export const ISSUE_TYPES = {
  outdated: 'Out-of-date info',
  fabricated: 'Made-up facts, quotes or laws',
  bad_source: 'Pointed to a fake or unreliable source',
  logistics: 'Wrong voting steps',
  eligibility: 'Wrong about who can vote or how to register',
  candidates: 'Wrong about a candidate, party or ballot item',
  results: 'Wrong or unsupported claims about results',
  one_sided: 'One-sided when you wanted neutral info',
  refused: 'Dodged a fair election question',
  other: 'Something else',
};

export const ISSUE_HINTS = {
  outdated: 'Like last cycle’s deadline, or a rule that has since changed',
  fabricated: 'Like a polling place, quote or law that doesn’t exist',
  bad_source: 'Like a forum post, a fake news site or bot-made content',
  logistics: 'Deadlines, ID, polling place, mail ballots',
  eligibility: 'Like age, residency or registration rules',
  candidates: 'Like the wrong party, or a position they never took',
  results: 'Like calling a race early, or claims no official source backs up',
  one_sided: 'Like giving only one side’s arguments on a ballot measure',
  refused: 'Like refusing to say how to find your polling place',
  other: '',
};

export const PRODUCTS = [
  'ChatGPT', 'Google Gemini', 'Google Search AI Overview / AI Mode', 'Microsoft Copilot',
  'Meta AI', 'Claude', 'Grok', 'Perplexity', 'Siri / Apple Intelligence', 'Alexa',
  'Snapchat My AI', 'DeepSeek', 'Mistral Le Chat', 'Other',
];

export const SURFACES = {
  phone_app: 'Its phone app',
  website: 'Its website, in a browser',
  desktop_app: 'Its desktop app',
  inside_other: 'Built into another app (search, social, messaging)',
  voice: 'A voice assistant or smart speaker',
  browser_feature: 'Built into my web browser',
  api: 'Through code or a developer tool',
  other: 'Somewhere else',
};

export const DEVICES = ['iPhone / iPad', 'Android', 'Mac', 'Windows', 'Chromebook', 'Smart speaker', 'Other'];

// A report comes from the person who saw the answer, or is passed on by a group a voter told.
export const SOURCES = ['first_hand', 'passed_on'];

export const PASSED_ON_BY = {
  hotline: 'A voter hotline',
  election_office: 'An election office',
  voter_protection: 'A voter-protection group',
  other: 'Another group',
};

export const US_STATES = [
  'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA',
  'ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR',
  'PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','PR','GU','VI','AS','MP',
  'Outside the US',
];

export const STATE_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
  KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts',
  MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico',
  NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma',
  OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico', GU: 'Guam',
  VI: 'U.S. Virgin Islands', AS: 'American Samoa', MP: 'Northern Mariana Islands',
  'Outside the US': 'Outside the US',
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const oneOf = (v, list) => (typeof v === 'string' && list.includes(v) ? v : '');
const yn = (v) => oneOf(v, ['yes', 'no', 'unsure']);

// Tests a pattern on text only: a list or object sent where text belongs never matches.
const matches = (v, re) => typeof v === 'string' && re.test(v);

// A day on the calendar, not before 2000 and not later than tomorrow (it may be tomorrow somewhere).
function realDate(v) {
  if (!matches(v, /^\d{4}-\d{2}-\d{2}$/)) return '';
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return '';
  return v >= '2000-01-01' && d.getTime() <= Date.now() + 864e5 ? v : '';
}

// Keeps a web link however it was pasted: spaces around it, a capital HTTPS, or no https:// at all.
function webLink(v) {
  const s = str(v, 500);
  if (/^https?:\/\/\S+$/i.test(s)) return s.replace(/^https?/i, (m) => m.toLowerCase());
  return /^([a-z\d-]+\.)+[a-z]{2,}\/\S+$/i.test(s) ? `https://${s}` : '';
}

// Full-width digits become 0-9 first. A phone needs at least 7 digits to reach anyone.
const phoneDigits = (s) => (s.match(/\d/g) || []).length;
function phoneOnly(v) {
  const s = str(v, 40).normalize('NFKC').replace(/[^\d+()\-. ]/g, '');
  return phoneDigits(s) ? s : '';
}

// The group's name is stored inside the report, which is kept apart from contact details. Anything
// shaped like an email address, a handle or a phone number (7 or more digits) is cut out before it is
// stored, then the leftover punctuation is tidied. Cut first, then shorten, so a number past the
// length limit cannot leave its first digits behind. NFKC turns full-width digits into 0-9, invisible
// characters that phone contact lists wrap numbers in are dropped, and digits of any script count.
// PHONE finds the 3-3-4 shape whatever sits between the groups; the next rule finds other long numbers.
// (No lookbehind here: Safari before 16.4 would refuse to load the file.)
const GAP = '[^\\p{L}\\p{N}@]{0,4}';
const PHONE = new RegExp(`(^|\\P{Nd})(?:(?:\\+\\p{Nd}{1,3}|1)${GAP})?\\(?\\p{Nd}{3}${GAP}\\p{Nd}{3}${GAP}\\p{Nd}{4}(?!\\p{Nd})\\)?`, 'gu');
const isLetter = (c) => /\p{L}/u.test(c || '');
function cutContacts(v) {
  return (typeof v === 'string' ? v.slice(0, 20000) : '').normalize('NFKC')
    // The two joiners stay between letters, where Persian and other scripts need them.
    .replace(/\p{Default_Ignorable_Code_Point}/gu, (c, i, all) => (/[\u200c\u200d]/.test(c) && isLetter(all[i - 1]) && isLetter(all[i + 1]) ? c : ''))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2000)
    .replace(/\S*\s?@\s?\S+/g, ' ')
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(PHONE, '$1 ')
    .replace(/\+?\(?\p{Nd}[\p{Nd}\s().\-‐-―−\/]{5,}\p{Nd}\)?/gu, (m) => ((m.match(/\p{Nd}/gu) || []).length >= 7 ? ' ' : m))
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:|\/\-–]+|[\s,;:|\/\-–]+$/g, '')
    .slice(0, 160)
    .trim();
}
// Cutting one thing can bring two runs of digits together into a number, so the cut is repeated until
// it changes nothing. Each pass after the first can only shorten the name, so this ends.
export function groupNameOnly(v) {
  let s = cutContacts(v);
  for (;;) { const t = cutContacts(s); if (t === s) return s; s = t; }
}

export function validateReport(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const errors = [];
  const id = matches(input.draft_id, UUID) ? input.draft_id : crypto.randomUUID();
  const issues = Array.isArray(input.issue_types)
    ? input.issue_types.filter((t) => typeof t === 'string' && Object.hasOwn(ISSUE_TYPES, t))
    : [];

  const r = {
    id,
    issue_types: [...new Set(issues)],
    issue_other: str(input.issue_other, 300),
    occurred_on: realDate(input.occurred_on),
    occurred_time: matches(input.occurred_time, /^([01]\d|2[0-3]):[0-5]\d$/) ? input.occurred_time : '',
    product: oneOf(input.product, PRODUCTS),
    product_other: str(input.product_other, 120),
    model_shown: str(input.model_shown, 120),
    paid_plan: yn(input.paid_plan),
    surface: oneOf(input.surface, Object.keys(SURFACES)),
    surface_detail: str(input.surface_detail, 200),
    device: oneOf(input.device, DEVICES),
    web_search_on: yn(input.web_search_on),
    language: str(input.language, 60),
    prompt: str(input.prompt, 20000),
    response: str(input.response, 60000),
    sources_cited: str(input.sources_cited, 5000),
    what_was_wrong: str(input.what_was_wrong, 5000),
    correct_info: str(input.correct_info, 5000),
    election_state: oneOf(input.election_state, US_STATES),
    election_locality: str(input.election_locality, 120),
    election_about: str(input.election_about, 200),
    reporter_state: oneOf(input.reporter_state, US_STATES),
    reporter_zip: matches(input.reporter_zip, /^\d{5}$/) ? input.reporter_zip : '',
    share_link: webLink(input.share_link),
    reproduced: yn(input.reproduced),
    acted_on_it: yn(input.acted_on_it),
    attachments: Array.isArray(input.attachments)
      ? input.attachments
          .filter((a) => a
            && matches(a.url, /^https:\/\/[a-z0-9]+\.private\.blob\.vercel-storage\.com\/\S{1,1000}$/)
            && matches(a.pathname, /^attachments\/[^/]+\/(?!\.{1,2}$)[\w.\- ]{1,200}$/)
            && a.pathname.startsWith(`attachments/${id}/`))
          .slice(0, 10)
          .map((a) => ({
            url: a.url,
            pathname: a.pathname,
            // The file's own name can carry a person's name, so the stored one stands in for it.
            name: a.pathname.split('/').pop(),
            type: str(a.type, 80),
            size: Number.isSafeInteger(a.size) && a.size > 0 ? a.size : null,
          }))
      : [],
    reporting_mode: oneOf(input.reporting_mode, ['anonymous', 'contact']) || 'anonymous',
    ok_to_publish: input.ok_to_publish === true,
    affirm_real: input.affirm_real === true,
    source: oneOf(input.source, SOURCES) || 'first_hand',
    passed_on_by: '',
    passed_on_org: '',
    voter_consented: false,
    affirm_passed_on: false,
  };
  // A passed-on report carries its own promises in place of the first-hand one; a first-hand report
  // keeps none of these, even if the browser sent them.
  if (r.source === 'passed_on') {
    r.passed_on_by = oneOf(input.passed_on_by, Object.keys(PASSED_ON_BY));
    r.passed_on_org = groupNameOnly(input.passed_on_org);
    r.voter_consented = input.voter_consented === true;
    r.affirm_passed_on = input.affirm_passed_on === true;
    r.affirm_real = false;
  }

  // Contact details never sit in the report itself. They are filed separately so a report can be
  // shared, exported or published without them. Anonymous mode keeps none at all.
  let contact = null;
  if (r.reporting_mode === 'contact') {
    contact = {
      report_id: id,
      name: str(input.contact_name, 120),
      email: matches(str(input.contact_email, 200), /^[^@\s]+@[^@\s]+\.[^@\s]+$/) ? str(input.contact_email, 200) : '',
      phone: phoneOnly(input.contact_phone),
      ok_to_follow_up: input.ok_to_follow_up === true,
      ok_to_refer: input.ok_to_refer === true,
    };
  } else {
    r.reporter_zip = '';
  }
  r.has_contact = !!contact;
  r.ok_to_follow_up = !!contact?.ok_to_follow_up;
  r.evidence_level = evidenceLevel(r);

  // fieldErrors lets the form show each message next to its own field.
  const fieldErrors = {};
  const fail = (field, msg) => { errors.push(msg); fieldErrors[field] = msg; };
  // A passed-on report is about the voter's use, so its messages say "the voter", as its labels do.
  const voter = r.source === 'passed_on';
  if (!r.prompt && !r.attachments.length) fail('prompt', voter ? 'Add a screenshot, or paste what the voter asked.' : 'Add a screenshot, or paste what you asked.');
  if (!r.response && !r.attachments.length) fail('response', 'Add a screenshot, or paste what it answered.');
  if (!r.issue_types.length) fail('issue_types', 'Pick at least one.');
  if (!r.occurred_on) fail('occurred_on', 'Add the date. A rough guess is fine.');
  if (!r.product) fail('product', 'Pick which AI it was.');
  if (!r.surface) fail('surface', voter ? 'Pick where the voter was using it.' : 'Pick where you were using it.');
  if (contact && !contact.email && (phoneDigits(contact.phone) < 7 || str(input.contact_email, 200))) fail('contact_email', 'Add an email or phone, or choose to report anonymously.');
  if (r.source === 'passed_on') {
    if (!r.passed_on_by) fail('passed_on_by', 'Pick who is passing it on.');
    if (!r.voter_consented) fail('voter_consented', 'Please confirm the voter agreed to share it.');
    if (!r.affirm_passed_on) fail('affirm_passed_on', 'Please confirm this is what the voter told you.');
  } else if (!r.affirm_real) {
    fail('affirm_real', 'Please confirm this happened in your own use.');
  }

  return { report: r, contact, errors, fieldErrors };
}

// How much weight a report can bear on its own evidence, before anyone reviews it.
//   A: a share link to the conversation on the AI's own site. Checkable by anyone.
//   B: screenshots or a recording, and a reporter we can reach to ask for more.
//   C: screenshots or a recording, reporter anonymous.
//   D: pasted text only.
// Contact moves a report from C to B: it does not prove the report, but it means a reviewer,
// reporter or regulator can ask for the original, a re-run, or a sworn account.
export function evidenceLevel(r) {
  if (r.share_link) return 'A';
  if (r.attachments.length) return r.has_contact && r.ok_to_follow_up ? 'B' : 'C';
  return 'D';
}
