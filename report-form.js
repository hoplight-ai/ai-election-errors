// Runs the report form: one step at a time, checks each step before moving on, keeps a draft
// if the tab reloads, cleans and uploads attachments straight to private storage, and sends.
import {
  ISSUE_TYPES, ISSUE_HINTS, PRODUCTS, SURFACES, DEVICES, US_STATES, STATE_NAMES, PASSED_ON_BY, validateReport,
} from '/ai-election-errors/lib/schema.js';
import { upload } from '/ai-election-errors/vendor/blob-client.js';

const $ = (id) => document.getElementById(id);
const form = $('report');
const steps = [...form.querySelectorAll('fieldset.step')];
const DRAFT_KEY = 'aee-draft-v1';
const MAX_FILES = 10;
const MAX_BYTES = 50 * 1024 * 1024;
let step = 0;
let submitted = false;

// ---------- Choices ----------
$('issue-types').innerHTML = Object.entries(ISSUE_TYPES).map(([k, v]) =>
  `<label class="chip"><input type="checkbox" name="issue_types" value="${k}"><span><span class="l">${v}</span>${
    ISSUE_HINTS[k] ? `<span class="h">${ISSUE_HINTS[k]}</span>` : ''}</span></label>`).join('');
const fill = (sel, items) => { for (const [v, t] of items) sel.add(new Option(t, v)); };
fill($('product'), PRODUCTS.map((p) => [p, p]));
fill($('surface'), Object.entries(SURFACES));
fill($('device'), DEVICES.map((d) => [d, d]));
fill($('passed_on_by'), Object.entries(PASSED_ON_BY));
for (const id of ['election_state', 'reporter_state']) fill($(id), US_STATES.map((s) => [s, STATE_NAMES[s] || s]));
for (const seg of document.querySelectorAll('.seg')) {
  const n = seg.dataset.name;
  seg.innerHTML = [['yes', 'Yes'], ['no', 'No'], ['unsure', 'Not sure']]
    .map(([v, t]) => `<label class="pill"><input type="radio" name="${n}" value="${v}">${t}</label>`).join('');
}
const now = new Date(); // the person's own date, not UTC's
$('occurred_on').max = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
$('product').addEventListener('change', () => { $('product-other-wrap').hidden = $('product').value !== 'Other'; });
const mode = () => form.querySelector('input[name="reporting_mode"]:checked')?.value || 'anonymous';
const syncMode = () => { $('contact-fields').hidden = mode() !== 'contact'; };
for (const r of form.querySelectorAll('input[name="reporting_mode"]')) r.addEventListener('change', syncMode);
// First-hand or passed on: the page swaps its "you" lines for "the voter" lines and its closing tick.
const source = () => form.querySelector('input[name="source"]:checked')?.value || 'first_hand';
const syncSource = () => {
  form.dataset.source = source();
  for (const f of ['passed_on_by', 'affirm_real', 'voter_consented', 'affirm_passed_on']) clearError(f);
};
for (const r of form.querySelectorAll('input[name="source"]')) r.addEventListener('change', syncSource);
$('pass-on-link').addEventListener('click', (e) => {
  e.preventDefault();
  const passedOn = form.querySelector('input[name="source"][value="passed_on"]');
  passedOn.checked = true;
  syncSource();
  if (!form.hidden) show(0);
  $('source-choice').scrollIntoView({ block: 'start', behavior: 'smooth' });
  passedOn.focus({ preventScroll: true });
});

// ---------- Draft: survives a reload or an app switch ----------
let draft = {};
try { draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || '{}'); } catch { draft = {}; }
const draftId = draft.id || crypto.randomUUID();
// Time on the form carries over a reload, and does not move when the device's clock is changed.
const elapsed = () => Math.round((Number.isFinite(draft.elapsed) ? draft.elapsed : 0) + performance.now());
const attachments = new Map(); // key -> { name, status, blob, preview, original }
for (const a of draft.attachments || []) attachments.set(crypto.randomUUID(), { name: a.name, type: a.type, size: a.size, status: 'done', blob: a.blob });

function restore() {
  for (const [name, val] of Object.entries(draft.fields || {})) {
    const els = form.querySelectorAll(`[name="${CSS.escape(name)}"], #${CSS.escape(name)}`);
    for (const el of els) {
      if (el.type === 'checkbox') el.checked = Array.isArray(val) ? val.includes(el.value) : !!val;
      else if (el.type === 'radio') el.checked = el.value === val;
      else el.value = val;
    }
  }
  syncMode();
  syncSource();
  $('product-other-wrap').hidden = $('product').value !== 'Other';
}

function collect() {
  const fd = new FormData(form);
  const radio = (n) => form.querySelector(`input[name="${n}"]:checked`)?.value || '';
  const fields = {};
  for (const el of form.querySelectorAll('input[type=text],input[type=email],input[type=url],input[type=date],input[type=time],select,textarea')) {
    if (el.name && el.name !== 'website') fields[el.name] = el.value;
  }
  fields.issue_types = fd.getAll('issue_types');
  for (const n of ['web_search_on', 'paid_plan', 'reproduced', 'acted_on_it', 'reporting_mode', 'source']) fields[n] = radio(n);
  for (const id of ['ok_to_follow_up', 'ok_to_refer', 'ok_to_publish', 'affirm_real', 'voter_consented', 'affirm_passed_on']) fields[id] = $(id).checked;
  return fields;
}

function uploaded() {
  return [...attachments.values()].filter((a) => a.status === 'done').map((a) => ({
    url: a.blob.url, pathname: a.blob.pathname, type: a.type, size: a.size,
  }));
}

function save() {
  if (submitted) return;
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({
      id: draftId, step, elapsed: elapsed(), fields: collect(),
      attachments: [...attachments.values()].filter((a) => a.status === 'done')
        .map((a) => ({ name: a.name, type: a.type, size: a.size, blob: { url: a.blob.url, pathname: a.blob.pathname } })),
    }));
  } catch { /* storage unavailable: the form still works, it just won't survive a reload */ }
}
form.addEventListener('input', save);
form.addEventListener('change', save);
window.addEventListener('beforeunload', (e) => {
  if (!submitted && (attachments.size || $('prompt').value || $('response').value)) e.preventDefault();
});

// ---------- Attachments ----------
const drop = $('drop');
const list = $('file-list');
$('files').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); });
document.addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])];
  // The file list shows on the first step only: a picture pasted later would go out unseen.
  if (!files.length || submitted || step !== 0) return;
  // Text copied from a spreadsheet or document can carry a picture of itself: keep the text.
  // (A copied file brings only its own name as text, and is added.)
  const text = e.clipboardData.getData('text/plain').trim();
  if (text && !files.some((f) => text.includes(f.name)) && e.target.closest?.('input, textarea')) return;
  e.preventDefault();
  addFiles(files);
});

// The stored name says only what kind of file it is: the file's own name can carry a person's name.
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'text/plain': 'txt' };

// Redraws an image on a blank canvas, which drops everything hidden in the file: GPS location,
// camera, time stamps, editing history. Returns null if this browser cannot read the image.
async function cleanImage(file) {
  try {
    const bmp = await createImageBitmap(file);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close?.();
    const jpeg = /jpe?g|heic|heif/i.test(file.type) || /\.(jpe?g|heic|heif)$/i.test(file.name);
    const type = jpeg ? 'image/jpeg' : 'image/png';
    const out = await new Promise((res) => c.toBlob(res, type, 0.92));
    if (!out) return null;
    return new File([out], file.name.replace(/\.[^.]+$/, '') + (jpeg ? '.jpg' : '.png'), { type });
  } catch {
    return null;
  }
}
// Some photos arrive with no type or a wrong one, so anything not named as a PDF, video or text file is
// treated as an image: redrawn, or refused if it cannot be.
const OTHER_FILE = { 'application/pdf': /\.pdf$/i, 'video/mp4': /\.(mp4|m4v)$/i, 'video/quicktime': /\.(mov|qt)$/i, 'video/webm': /\.webm$/i, 'text/plain': /\.(txt|text|log|md)$/i };
const otherType = (f) => (OTHER_FILE[f.type] ? f.type : f.type.startsWith('image/') ? '' : Object.keys(OTHER_FILE).find((t) => OTHER_FILE[t].test(f.name)) || '');

function addFiles(files) {
  for (const original of files) {
    if (attachments.size >= MAX_FILES) { setFormError('You can add up to 10 files.'); break; }
    const key = crypto.randomUUID();
    const entry = { name: original.name, type: original.type, size: original.size, status: 'uploading', original, stop: new AbortController() };
    attachments.set(key, entry);
    if (original.size > MAX_BYTES) { entry.status = 'too-big'; render(); continue; }
    send(entry);
  }
  clearError('prompt'); clearError('response');
}

async function send(entry) {
  entry.status = 'uploading';
  render();
  try {
    const type = otherType(entry.original);
    const file = type ? entry.original : await cleanImage(entry.original);
    if (entry.stop.signal.aborted) return;
    if (!file) { entry.status = 'unreadable'; return; }
    if (file.type.startsWith('image/')) entry.preview = URL.createObjectURL(file);
    entry.name = file.name; entry.type = type || file.type; entry.size = file.size;
    entry.blob = await upload(`attachments/${draftId}/file-${crypto.randomUUID()}.${EXT[entry.type]}`, file, {
      access: 'private', handleUploadUrl: '/ai-election-errors/api/upload', contentType: entry.type, abortSignal: entry.stop.signal,
    });
    entry.status = 'done';
  } catch (err) {
    if (entry.stop.signal.aborted) return;
    console.error(err);
    entry.status = 'failed';
  } finally {
    render();
    save();
  }
}

const STATUS = {
  uploading: ['Uploading…', ''],
  done: ['Added', 'ok'],
  failed: ['Didn’t upload', 'err'],
  'too-big': ['Too big (50 MB max)', 'err'],
  unreadable: ['Couldn’t clean this image. Send a screenshot of it instead.', 'err'],
};

function render() {
  list.innerHTML = '';
  for (const [key, a] of attachments) {
    const li = document.createElement('li');
    const [label, cls] = STATUS[a.status];
    li.innerHTML = `${a.preview ? '<img alt="">' : '<span class="ph" aria-hidden="true"></span>'}<span class="nm"></span><span class="st ${cls}">${label}</span>`;
    if (a.preview) li.querySelector('img').src = a.preview;
    li.querySelector('.nm').textContent = a.name;
    if (a.status === 'failed') {
      const retry = document.createElement('button');
      retry.type = 'button'; retry.textContent = 'Retry';
      retry.setAttribute('aria-label', `Retry ${a.name}`);
      retry.onclick = () => send(a);
      li.appendChild(retry);
    }
    const rm = document.createElement('button');
    rm.type = 'button'; rm.textContent = 'Remove';
    rm.setAttribute('aria-label', `Remove ${a.name}`);
    rm.onclick = () => { a.stop?.abort(); attachments.delete(key); render(); save(); };
    li.appendChild(rm);
    list.appendChild(li);
  }
}

// ---------- Steps and checks ----------
const STEP_FIELDS = [
  ['passed_on_by', 'prompt', 'response'],
  ['issue_types'],
  ['product', 'occurred_on', 'surface'],
  ['contact_email', 'affirm_real', 'voter_consented', 'affirm_passed_on'],
];

function payload() {
  const fields = collect();
  // Typed, then switched to anonymous: these stay in the browser.
  if (mode() !== 'contact') for (const n of ['contact_email', 'contact_phone', 'contact_name', 'reporter_zip', 'ok_to_follow_up', 'ok_to_refer']) delete fields[n];
  if (source() !== 'passed_on') for (const n of ['passed_on_by', 'passed_on_org', 'voter_consented', 'affirm_passed_on']) delete fields[n];
  if (fields.product !== 'Other') delete fields.product_other;
  return {
    ...fields,
    draft_id: draftId,
    elapsed_ms: elapsed(),
    website: $('website').value,
    attachments: uploaded(),
  };
}

function setError(field, msg) {
  const box = $(`err-${field}`);
  if (box) box.textContent = msg;
  const el = field === 'issue_types' ? $('issue-types') : $(field);
  if (el) el.setAttribute('aria-invalid', 'true');
}
function clearError(field) {
  const box = $(`err-${field}`);
  if (box) box.textContent = '';
  const el = field === 'issue_types' ? $('issue-types') : $(field);
  if (el) el.removeAttribute('aria-invalid');
}
function setFormError(msg) { $('form-error').textContent = msg; }
form.addEventListener('input', (e) => clearError(e.target.name === 'issue_types' ? 'issue_types' : e.target.id));
form.addEventListener('change', (e) => clearError(e.target.name === 'issue_types' ? 'issue_types' : e.target.id));

function checkStep(i) {
  const { fieldErrors } = validateReport(payload());
  let first = null;
  for (const f of STEP_FIELDS[i]) {
    clearError(f);
    if (fieldErrors[f]) {
      setError(f, fieldErrors[f]);
      first ||= f === 'issue_types' ? form.querySelector('input[name="issue_types"]') : $(f);
    }
  }
  if (first) { first.focus(); first.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  return !first;
}

function show(i) {
  step = i;
  steps.forEach((s, n) => { s.hidden = n !== i; });
  $('source-choice').hidden = i !== 0;
  document.querySelectorAll('.progress span').forEach((s, n) => s.classList.toggle('done', n <= i));
  $('progress-label').textContent = `Step ${i + 1} of ${steps.length}`;
  $('back').hidden = i === 0;
  $('next').textContent = i === steps.length - 1 ? 'Send report' : 'Continue';
  setFormError('');
  save();
}

function focusStep() {
  const legend = steps[step].querySelector('legend');
  legend.setAttribute('tabindex', '-1');
  legend.focus({ preventScroll: true });
  form.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

$('back').addEventListener('click', () => { show(step - 1); focusStep(); });

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  setFormError('');
  if ([...attachments.values()].some((a) => a.status === 'uploading')) {
    setFormError('Your files are still uploading. Give it a moment.');
    return;
  }
  if (!checkStep(step)) return;
  if (step < steps.length - 1) { show(step + 1); focusStep(); return; }

  const btn = $('next');
  btn.disabled = true; btn.textContent = 'Sending…';
  try {
    const res = await fetch('/ai-election-errors/api/report', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload()),
    }).catch(() => { throw new Error('We could not reach the server. Check your connection and try again.'); });
    const out = (await res.json().catch(() => null)) || {};
    // Only the server's own answer carries the report's id. Anything else, whatever its status, is a
    // failure, and nothing on the page changes until that is known.
    if (!res.ok || typeof out.id !== 'string') throw new Error(out.error || 'Something went wrong. Please try again.');
    submitted = true;
    try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* nothing to clear */ }
    form.hidden = true;
    $('hero').hidden = true;
    document.querySelector('.help').hidden = true;
    $('ref').textContent = out.id.slice(0, 8).toUpperCase();
    $('thanks').hidden = false;
    window.scrollTo({ top: 0 });
    $('thanks').focus();
  } catch (err) {
    setFormError(err.message);
  } finally {
    btn.disabled = false; btn.textContent = step === steps.length - 1 ? 'Send report' : 'Continue';
  }
});

$('share').addEventListener('click', async () => {
  const url = 'https://hoplight.ai/ai-election-errors';
  const text = 'Did an AI give you wrong election information? Report it here.';
  try {
    if (navigator.share) { await navigator.share({ title: 'AI Election Errors', text, url }); return; }
    await navigator.clipboard.writeText(url);
    $('share-note').textContent = 'Link copied.';
  } catch { /* the person closed the share sheet */ }
});

restore();
render();
show(Math.min(draft.step || 0, steps.length - 1));
