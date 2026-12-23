// Pure helpers of the TinyMaker Community worker: no bindings, no fetch, so
// `node --test test/lib.test.mjs` covers them on the PC.

// The numbers a resin profile carries, with the printer's own limits
// (handleApiResinProfileSave in src/Network.ino). The printer clamps anyway;
// the server refuses instead, so a shared profile never says something the
// printer would quietly change on install.
export const FIELDS = {
  layer_height:       { min: 0.05, max: 0.10, step: 0.05 },
  base_exposure:      { min: 5,    max: 60,   int: true },
  regular_exposure:   { min: 1,    max: 30 },
  base_layers:        { min: 1,    max: 8,    int: true },
  transition_layers:  { min: 0,    max: 10,   int: true },
  slow_lift_distance: { min: 1,    max: 3,    int: true },
  fast_lift_distance: { min: 1,    max: 3,    int: true },
  slow_lift_feedrate: { min: 20,   max: 50,   int: true },
  fast_lift_feedrate: { min: 20,   max: 50,   int: true },
  drop_back_feedrate: { min: 20,   max: 50,   int: true },
  grey_threshold:     { min: 0,    max: 255,  int: true, optional: true },
  pre_exposure_wait:  { min: 0,    max: 10,   optional: true },
  density:            { min: 0.8,  max: 2,    optional: true },
  cal_factor:         { min: 0.5,  max: 2,    optional: true },
  cal_fixed_ml:       { min: 0,    max: 10,   optional: true },
};

export function cleanValues(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'values missing' };
  const out = {};
  for (const [k, f] of Object.entries(FIELDS)) {
    const v = raw[k];
    if (v === undefined || v === null || v === '') {
      if (f.optional) continue;
      return { error: k + ' missing' };
    }
    let n = Number(v);
    if (!Number.isFinite(n)) return { error: k + ' is not a number' };
    if (f.int) n = Math.round(n);
    if (f.step) n = Math.round(n / f.step) * f.step;
    n = Math.round(n * 1000) / 1000;
    if (n < f.min || n > f.max) return { error: `${k} must be ${f.min}-${f.max}` };
    out[k] = n;
  }
  return { vals: out };
}

// One line of text: control characters out, whitespace folded, cut to max.
export function cleanText(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, max);
}
// Our own name, however it is written: nobody else may sign a profile with it.
export const isOurName = s => /tinymakerwifi/.test(s.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, ''));
// Several lines (notes): keeps line breaks, at most 3 empty in a row.
export function cleanNotes(s, max) {
  return String(s == null ? '' : s).replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}

// Resin lab summary, sent by the Lab wizard with a share. Public: the server keeps only these
// fields. Test keys are open (/^[a-z]{2,12}$/), so new Lab tests need no server change.
// Returns { lab: null } when absent, { lab } when good, { error } otherwise.
const LAB_KEY = /^[a-z]{2,12}$/;
export function cleanLab(s) {
  if (s == null || s === '') return { lab: null };
  s = String(s);
  if (new TextEncoder().encode(s).length > LIMITS.labBytes) return { error: 'Resin lab summary too large' };
  let r;
  try { r = JSON.parse(s); } catch (e) { return { error: 'Bad Resin lab summary' }; }
  if (!r || typeof r !== 'object' || Array.isArray(r)) return { error: 'Bad Resin lab summary' };
  const v = String(r.v || '');
  if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v)) return { error: 'Bad Resin lab version' };
  const lines = a => {
    if (a == null) return [];
    if (!Array.isArray(a) || a.length > 8) return null;
    return a.map(x => cleanText(x, 160)).filter(Boolean);
  };
  const good = lines(r.good), limits = lines(r.limits);
  if (!good || !limits) return { error: 'Bad Resin lab verdict' };
  if (!Array.isArray(r.tests) || !r.tests.length || r.tests.length > 20) return { error: 'Bad Resin lab tests' };
  const seen = new Set(), tests = [];
  for (const t of r.tests) {
    const key = t && String(t.key || '');
    if (!LAB_KEY.test(key) || seen.has(key)) return { error: 'Bad Resin lab test key' };
    seen.add(key);
    const name = cleanText(t.name, 40);
    if (!name || typeof t.done !== 'boolean') return { error: 'Bad Resin lab test ' + key };
    const one = { key, name, done: t.done };
    if (t.done) one.result = cleanText(t.result, 160);
    tests.push(one);
  }
  let notes = null;
  if (r.notes != null) {
    if (!Array.isArray(r.notes) || r.notes.length > 10) return { error: 'Bad Resin lab notes' };
    notes = [];
    for (const n of r.notes) {
      const key = n && String(n.key || '');
      if (!LAB_KEY.test(key)) return { error: 'Bad Resin lab note key' };
      const text = cleanNotes(n.text, 300);
      if (text) notes.push({ key, text });
    }
    if (!notes.length) notes = null;
  }
  return { lab: { v, good, limits, tests, finishedEarly: tests.some(t => !t.done), notes } };
}

export const LICENSES = ['CC-BY-4.0', 'CC0-1.0'];

// The reasons offered on Reject: the dashboard shows the text to the sender.
// From which states an action is taken. A second press, or a page left open in another window,
// finds the profile in another state and changes nothing.
export const ACTS_FROM = {
  publish: ['pending', 'rejected', 'hidden'],
  reject: ['pending'],
  takedown: ['published'],
  hide: ['pending', 'published'],
  delete: ['pending', 'published', 'rejected', 'hidden', 'withdrawn'],
};

export const REJECT_REASONS = [
  'Photo does not show the printed model',
  'Print in the photo failed',
  'The numbers look wrong, check them',
  'Photo has people, text or other content',
  'Model license unclear',
];

// Our own test models (web/lab/tests.js MODELS, on gh-pages as lab/models/<file>.stl.gz).
export const TM_MODELS = {
  TM_padai:       'Base pads',
  TM_base_testas: 'Wait before exposure',
  TM_laukimas:    'Wait before light',     // Resin lab 0.1.15+; TM_base_testas stays for older shares
  TM_test_S16:    'Exposure cube',
  TM_test_Dmax20: 'Fine exposure cube',
  TM_detales:     'Detail plate',
  TM_sieneles:    'Thin walls',
  TM_lenkimas:    'Bending',
  TM_spaustukas:  'Clip',
  TM_tempimas:    'Stretch',
  TM_laipteliai:  'Clear steps',
};

export const LIMITS = {
  photoBytes: 1024 * 1024,
  photos: 3,
  stlBytes: 20 * 1024 * 1024,
  perKeyDay: 10,     // shares from one printer a day
  allDay: 60,        // shares from everyone a day: past this, nobody can flood the inbox
  labBytes: 8192,    // Resin lab summary, JSON
  storeBytes: 8e9,   // all photos and models together: R2 is free up to 10 GB, so it never bills
};

// ---- files ---------------------------------------------------------------------------

export function isJpeg(u8) { return u8.length > 4 && u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff; }
export function isPng(u8) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return u8.length > 8 && sig.every((b, i) => u8[i] === b);
}

// JPEG without metadata: APP1-APP15 (EXIF, GPS, XMP, maker notes) and comments
// go; APP0 (JFIF) and everything the picture needs stay. The dashboard already
// re-encodes through a canvas, which drops them too - this is for a client that
// does not. Returns null for a file that is not a well-formed JPEG.
export function stripJpeg(u8) {
  if (!isJpeg(u8)) return null;
  const keep = [u8.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= u8.length) {
    if (u8[i] !== 0xff) return null;
    const m = u8[i + 1];
    if (m === 0xda) { keep.push(u8.subarray(i)); break; }       // scan data runs to the end
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
    const len = (u8[i + 2] << 8) | u8[i + 3];
    if (len < 2 || i + 2 + len > u8.length) return null;
    const drop = (m >= 0xe1 && m <= 0xef) || m === 0xfe;
    if (!drop) keep.push(u8.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  if (keep.length < 2) return null;
  return concat(keep);
}

// PNG without text and EXIF chunks (tEXt, iTXt, zTXt, eXIf, tIME).
export function stripPng(u8) {
  if (!isPng(u8)) return null;
  const keep = [u8.subarray(0, 8)];
  let i = 8;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  while (i + 12 <= u8.length) {
    const len = dv.getUint32(i);
    const end = i + 12 + len;
    if (end > u8.length) return null;
    const type = String.fromCharCode(u8[i + 4], u8[i + 5], u8[i + 6], u8[i + 7]);
    if (!['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME'].includes(type)) keep.push(u8.subarray(i, end));
    i = end;
    if (type === 'IEND') break;
  }
  return concat(keep);
}

// Binary STL (80-byte header, count, 50 bytes a triangle) or ASCII ("solid").
export function isStl(u8) {
  if (u8.length >= 84) {
    const n = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(80, true);
    if (n > 0 && 84 + n * 50 === u8.length) return true;
  }
  const head = new TextDecoder().decode(u8.subarray(0, Math.min(u8.length, 512))).trimStart();
  return head.startsWith('solid') && /facet\s+normal/.test(head);
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---- ids and keys --------------------------------------------------------------------

const B32 = 'abcdefghijkmnpqrstuvwxyz23456789';
export function newId(prefix) {
  const b = crypto.getRandomValues(new Uint8Array(10));
  return prefix + Array.from(b, x => B32[x & 31]).join('');
}
// The printer key: 32 hex characters made by the dashboard. Stored only hashed.
export const keyOk = k => typeof k === 'string' && /^[0-9a-f]{32}$/.test(k);
export async function sha256hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2, '0')).join('');
}

// Which profiles of a list are one author's: 1, 2, 3... for each printer and name. Good within
// this one answer only, so nothing lasting about a printer is told, and what was shared without
// a name is not tied to a named share of the same printer.
export function whoNumbers(rows) {
  const seen = new Map();
  return rows.map((r) => {
    const k = `${r.owner}|${r.nick || ''}`;
    if (!seen.has(k)) seen.set(k, seen.size + 1);
    return seen.get(k);
  });
}
