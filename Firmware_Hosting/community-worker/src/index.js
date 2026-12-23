// TinyMaker Community - shared resin profiles with their test model and photos.
//
// The dashboard (served by the printer on the LAN) talks to this worker from the
// browser; the printer itself never calls it. No accounts: the dashboard makes a
// random printer key and keeps it; the server stores only its hash.
//
// Public (CORS *):
//   GET  /v1/profiles                    published profiles
//   GET  /v1/profiles/:id                one published profile
//   POST /v1/profiles                    multipart share -> pending, mail to the maintainer
//   POST /v1/mine                        {key} -> this printer's shares with their status
//   POST /v1/profiles/:id/withdraw       {key}
//   POST /v1/profiles/:id/installed      {key}
//   POST /v1/profiles/:id/vote           {key, v: 1 | 0}
//   POST /v1/library/:name/vote          {key, v: 1 | 0}, a TinyMakerWiFi profile (gh-pages/resin)
//   GET  /v1/photo/:id/:n, /v1/model/:id published files (or any, with the admin key)
//   GET  /v1/meta                        test models, licenses, limits for the form
// Maintainer (Authorization: Bearer ADMIN_KEY; wrong or missing -> 404):
//   GET  /admin                          the review page (holds no data itself)
//   GET  /v1/admin/list?status=pending|all
//   (GET /v1/backup, /v1/backup/file?k=, POST /v1/backup/done: BACKUP_KEY)
//   POST /v1/admin/:id/publish | reject {reason} | takedown {reason} | hide | delete
import { whoNumbers,
  cleanValues, cleanText, isOurName, cleanNotes, cleanLab, LICENSES, REJECT_REASONS, ACTS_FROM, TM_MODELS, LIMITS,
  isJpeg, isPng, stripJpeg, stripPng, isStl, newId, keyOk, sha256hex,
} from './lib.mjs';
import { adminHead, gateHtml, HEAD_CSS, sessionValid, originOk, SITE, COMMUNITY_ADMIN } from '../../shared/admin-head.mjs';
import ADMIN_HTML from './admin.html';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};
const json = (obj, status = 200, extra) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS, ...extra },
});
const fail = (status, error) => json({ ok: false, error }, status);
const notFound = () => new Response('Not found', { status: 404, headers: CORS });

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname.replace(/\/+$/, '') || '/';
    const m = request.method;
    if (m === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      if (p === '/admin' && m === 'GET') {
        return new Response(adminPage(await isAdmin(request, env), url.searchParams.has('bad')), { headers: {
          'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex', // strict-origin: with no-referrer or same-origin the sign-in form would carry "Origin: null"
          'Referrer-Policy': 'strict-origin',
          'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data: https://tinyowllabs.com; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' https://slibbinas.github.io; form-action 'self' https://tinymakerwifi.com; frame-ancestors 'none'",
        } });
      }
      if (p === '/v1/meta' && m === 'GET') {
        return json({ ok: true, tm: TM_MODELS, licenses: LICENSES, limits: LIMITS }, 200,
          { 'Cache-Control': 'public, max-age=3600' });
      }
      if (p === '/v1/profiles' && m === 'GET') return listPublished(env);
      if (p === '/v1/profiles' && m === 'POST') return share(request, env, ctx);
      if (p === '/v1/mine' && m === 'POST') return mine(request, env);
      let r;
      if ((r = p.match(/^\/v1\/profiles\/(p[a-z0-9]{10})$/)) && m === 'GET') return onePublished(env, r[1]);
      if ((r = p.match(/^\/v1\/profiles\/(p[a-z0-9]{10})\/(withdraw|installed|vote)$/)) && m === 'POST')
        return act(request, env, r[1], r[2]);
      if ((r = p.match(/^\/v1\/library\/([a-z0-9-]{2,40})\/vote$/)) && m === 'POST') return likeLibrary(request, env, r[1]);
      if ((r = p.match(/^\/v1\/photo\/(p[a-z0-9]{10})\/([0-2])$/)) && m === 'GET') return file(request, env, r[1], +r[2]);
      if ((r = p.match(/^\/v1\/model\/(p[a-z0-9]{10})$/)) && m === 'GET') return file(request, env, r[1], -1);
      if (p.startsWith('/v1/backup')) {
        if (!await hasKey(request, env.BACKUP_KEY)) return notFound();
        if (p === '/v1/backup' && m === 'GET') return backup(env);
        if (p === '/v1/backup/file' && m === 'GET') return backupFile(env, url.searchParams.get('k') || '');
        if (p === '/v1/backup/done' && m === 'POST') {
          await env.DB.prepare(`INSERT OR REPLACE INTO daily (k, n) VALUES ('copied', ?)`).bind(Date.now()).run();
          return json({ ok: true });
        }
      }
      if (p.startsWith('/v1/admin/')) {
        if (!await isAdmin(request, env)) return notFound();
        if (p === '/v1/admin/list' && m === 'GET') return adminList(env, url.searchParams.get('status'));
        if ((r = p.match(/^\/v1\/admin\/(p[a-z0-9]{10})\/(publish|reject|takedown|hide|delete)$/)) && m === 'POST')
          return adminAct(request, env, r[1], r[2]);
      }
      return notFound();
    } catch (e) {
      console.error('community', p, e && e.stack || e);
      return fail(500, 'Server error');
    }
  },
};

// ---- reading ---------------------------------------------------------------------------

const PUBLIC_COLS = `id, nick, display, vals, notes, lab, model_kind, model_ref, model_title, model_checks,
  model_license, photos, created, decided, installs, up`;

function publicRow(r) {
  return {
    id: r.id, nick: r.nick, display: r.display, vals: JSON.parse(r.vals), notes: r.notes,
    model: r.model_kind === 'none' ? null : {
      kind: r.model_kind, ref: r.model_ref, title: r.model_title, checks: r.model_checks, license: r.model_license,
    },
    lab: r.lab ? JSON.parse(r.lab) : null,
    photos: r.photos, created: r.created, published: r.decided,
    installs: r.installs, up: r.up,
  };
}

async function listPublished(env) {
  const { results } = await env.DB.prepare(
    `SELECT ${PUBLIC_COLS}, owner FROM profiles WHERE status = 'published' ORDER BY up DESC, decided DESC LIMIT 500`).all();
  const lib = await env.DB.prepare(
    `SELECT pid, COUNT(*) AS n FROM acts WHERE kind = 'v' AND v = 1 AND pid LIKE 'lib:%' GROUP BY pid`).all();
  return json({ ok: true, profiles: whoNumbers(results).map((who, i) => ({ ...publicRow(results[i]), who })),
    library: Object.fromEntries(lib.results.map(r => [r.pid.slice(4), r.n])) }, 200, { 'Cache-Control': 'public, max-age=60' });
}

async function onePublished(env, id) {
  const r = await env.DB.prepare(`SELECT ${PUBLIC_COLS} FROM profiles WHERE id = ? AND status = 'published'`)
    .bind(id).first();
  return r ? json({ ok: true, profile: publicRow(r) }) : fail(404, 'Not found');
}

// Photos and test models: published ones for everybody, the rest only for the maintainer.
async function file(request, env, id, n) {
  const row = await env.DB.prepare('SELECT status, photos, photo_types, model_kind FROM profiles WHERE id = ?')
    .bind(id).first();
  if (!row) return notFound();
  // A test model stays public while a published profile still points at it, even
  // after its own profile was hidden or withdrawn (dropFiles keeps it for that).
  const inUse = n < 0 && row.status !== 'published' && await env.DB.prepare(
    `SELECT 1 FROM profiles WHERE model_kind = 'community' AND model_ref = ? AND status = 'published' LIMIT 1`)
    .bind(id).first();
  const open = row.status === 'published' || !!inUse;
  if (!open && !await isAdmin(request, env)) return notFound();
  let key, type;
  if (n < 0) {
    if (row.model_kind !== 'own') return notFound();
    key = `md/${id}.stl`; type = 'model/stl';
  } else {
    if (n >= row.photos) return notFound();
    const png = row.photo_types[n] === 'p';
    key = `ph/${id}/${n}.${png ? 'png' : 'jpg'}`; type = png ? 'image/png' : 'image/jpeg';
  }
  const obj = await env.FILES.get(key);
  if (!obj) return notFound();
  return new Response(obj.body, { headers: {
    'Content-Type': type, ...CORS, 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': open ? 'public, max-age=86400' : 'no-store',
    ...(n < 0 ? { 'Content-Disposition': `attachment; filename="${id}.stl"` } : {}),
  } });
}

// ---- sharing ---------------------------------------------------------------------------

async function share(request, env, ctx) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > LIMITS.stlBytes + LIMITS.photos * LIMITS.photoBytes + 256 * 1024) return fail(413, 'Too large');
  let form;
  try { form = await request.formData(); } catch (e) { return fail(400, 'Expected a form'); }
  const key = String(form.get('key') || '');
  if (!keyOk(key)) return fail(400, 'Bad printer key');
  if (form.get('agree') !== '1') return fail(400, 'The terms were not accepted');

  const display = cleanText(form.get('display'), 40);
  if (display.length < 2) return fail(400, 'The profile needs a name');
  const localName = cleanText(form.get('local_name'), 40);
  if (!/^[a-z0-9_-]{1,40}$/.test(localName)) return fail(400, 'Bad profile slug');
  let raw;
  try { raw = JSON.parse(String(form.get('values') || '')); } catch (e) { return fail(400, 'Bad values'); }
  const v = cleanValues(raw);
  if (v.error) return fail(400, v.error);
  const lab = cleanLab(form.get('lab'));
  if (lab.error) return fail(400, lab.error);

  // Test model: none, one of ours, one already shared, or a new STL.
  const kind = String(form.get('model_kind') || 'none');
  let modelRef = '', modelTitle = '', modelChecks = '', modelLicense = '', stl = null;
  if (kind === 'tm') {
    modelRef = String(form.get('model_ref') || '');
    if (!TM_MODELS[modelRef]) return fail(400, 'Unknown test model');
    modelTitle = TM_MODELS[modelRef];
  } else if (kind === 'community') {
    const ref = String(form.get('model_ref') || '');
    const owner = await env.DB.prepare(
      `SELECT id, model_title, model_checks, model_license FROM profiles WHERE id = ? AND status = 'published' AND model_kind = 'own'`)
      .bind(ref).first();
    if (!owner) return fail(400, 'That test model is not published');
    modelRef = owner.id; modelTitle = owner.model_title; modelChecks = owner.model_checks; modelLicense = owner.model_license;
  } else if (kind === 'own') {
    const f = form.get('model');
    if (!f || typeof f === 'string') return fail(400, 'The STL file is missing');
    if (f.size > LIMITS.stlBytes) return fail(413, 'The STL is larger than 20 MB');
    stl = new Uint8Array(await f.arrayBuffer());
    if (!isStl(stl)) return fail(400, 'The model is not an STL file');
    modelTitle = cleanText(form.get('model_title'), 60);
    modelChecks = cleanText(form.get('model_checks'), 120);
    modelLicense = String(form.get('model_license') || '');
    if (modelTitle.length < 2) return fail(400, 'The model needs a name');
    if (modelChecks.length < 3) return fail(400, 'Say what the model checks');
    if (!LICENSES.includes(modelLicense)) return fail(400, 'Pick a license for the model');
  } else if (kind !== 'none') {
    return fail(400, 'Bad model choice');
  }

  const nick = cleanText(form.get('nick'), 30);
  if (isOurName(nick)) return fail(400, 'This name is ours - please sign with your own');

  // Photos: 1-3, JPEG or PNG up to 1 MB, metadata removed here as well.
  const photos = [];
  for (const f of form.getAll('photo')) {
    if (typeof f === 'string') continue;
    if (f.size > LIMITS.photoBytes) return fail(413, 'A photo is larger than 1 MB');
    const u8 = new Uint8Array(await f.arrayBuffer());
    const jpg = isJpeg(u8) ? stripJpeg(u8) : null;
    const png = !jpg && isPng(u8) ? stripPng(u8) : null;
    if (!jpg && !png) return fail(400, 'Photos must be JPEG or PNG');
    photos.push(jpg ? { b: jpg, t: 'j' } : { b: png, t: 'p' });
  }
  if (photos.length < 1) return fail(400, 'Add a photo of the printed model');
  if (photos.length > LIMITS.photos) return fail(400, 'At most 3 photos');

  const owner = await sha256hex(key);
  const day = new Date().toISOString().slice(0, 10);
  if (!await bump(env, `k:${day}:${owner}`, LIMITS.perKeyDay)) return fail(429, `A printer can share ${LIMITS.perKeyDay} profiles a day, and today's are used up. Share this one tomorrow.`);
  if (!await bump(env, `all:${day}`, LIMITS.allDay)) return fail(429, 'Too many profiles were shared today. Share this one tomorrow.');

  const bytes = photos.reduce((a, x) => a + x.b.byteLength, 0) + (stl ? stl.byteLength : 0);
  if (!await reserve(env, bytes)) return fail(507, 'Community storage is full - shares with files are paused for now');

  const id = newId('p');
  for (let i = 0; i < photos.length; i++) {
    await env.FILES.put(`ph/${id}/${i}.${photos[i].t === 'p' ? 'png' : 'jpg'}`, photos[i].b,
      { httpMetadata: { contentType: photos[i].t === 'p' ? 'image/png' : 'image/jpeg' } });
  }
  if (stl) await env.FILES.put(`md/${id}.stl`, stl, { httpMetadata: { contentType: 'model/stl' } });

  const notes = cleanNotes(form.get('notes'), 600);
  await env.DB.prepare(`INSERT INTO profiles (id, owner, local_name, nick, display, vals, notes, lab, model_kind, model_ref,
      model_title, model_checks, model_license, photos, photo_types, status, created)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`)
    .bind(id, owner, localName, nick, display, JSON.stringify(v.vals), notes, lab.lab ? JSON.stringify(lab.lab) : '', kind, modelRef, modelTitle,
      modelChecks, modelLicense, photos.length, photos.map(x => x.t).join(''), Date.now()).run();

  ctx.waitUntil(mailMaintainer(env, { id, display, nick, vals: v.vals, notes, lab: lab.lab, kind, modelTitle, modelChecks, photos: photos.length }));
  return json({ ok: true, id, status: 'pending' });
}

// A daily counter that refuses past its limit. D1 runs one statement at a time,
// so the upsert and the read together are race-free enough for a share form.
async function bump(env, k, limit) {
  const r = await env.DB.prepare(
    'INSERT INTO daily (k, n) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n').bind(k).first();
  return r.n <= limit;
}

// Bytes held in R2, kept in the same table under the key 'stored'. The upsert adds only
// while the total stays within LIMITS.storeBytes, so two shares cannot both slip past it.
async function reserve(env, bytes) {
  const r = await env.DB.prepare(
    `INSERT INTO daily (k, n) VALUES ('stored', ?1) ON CONFLICT(k) DO UPDATE SET n = n + ?1
     WHERE n + ?1 <= ?2 RETURNING n`).bind(bytes, LIMITS.storeBytes).first();
  return !!r && r.n <= LIMITS.storeBytes;
}

async function mailMaintainer(env, s) {
  if (!env.EMAIL || !env.ADMIN_EMAIL) return;
  const vals = Object.entries(s.vals).map(([k, v]) => `  ${k}: ${v}`).join('\n');
  const lab = !s.lab ? 'Resin lab: not used\n' : 'Resin lab ' + s.lab.v + (s.lab.finishedEarly ? ', finished early' : '') + ':\n' +
    s.lab.tests.map(t => `  ${t.name}: ${t.done ? t.result || 'done' : 'not done'}`).join('\n') + '\n';
  const model = s.kind === 'none' ? 'none' : `${s.modelTitle}${s.modelChecks ? ' - ' + s.modelChecks : ''} (${s.kind})`;
  try {
    await env.EMAIL.send({
      from: env.FROM_EMAIL, to: env.ADMIN_EMAIL,
      subject: `New resin profile to review: ${s.display}`,
      text: `${s.nick || 'Somebody'} shared "${s.display}" with ${s.photos} photo(s).\n\n` +
        `Review: ${env.PUBLIC_URL}/admin#${s.id}\n\n${lab}\nTest model: ${model}\n\nValues:\n${vals}\n` +
        (s.notes ? `\nNotes:\n${s.notes}\n` : ''),
    });
  } catch (e) {
    console.error('community mail', e && e.code, e && e.message);
  }
}

// ---- the sender's own shares, installs and votes --------------------------------------

async function bodyKey(request) {
  let b;
  try { b = await request.json(); } catch (e) { return null; }
  return b && keyOk(b.key) ? { who: await sha256hex(b.key), b } : null;
}

async function mine(request, env) {
  const k = await bodyKey(request);
  if (!k) return fail(400, 'Bad printer key');
  const { results } = await env.DB.prepare(
    `SELECT id, local_name, display, status, reason, created FROM profiles
     WHERE owner = ? AND status != 'withdrawn' ORDER BY created DESC LIMIT 100`).bind(k.who).all();
  const acts = await env.DB.prepare('SELECT pid, kind, v FROM acts WHERE who = ?').bind(k.who).all();
  return json({ ok: true, shares: results, acts: acts.results });
}

async function act(request, env, id, what) {
  const k = await bodyKey(request);
  if (!k) return fail(400, 'Bad printer key');
  const row = await env.DB.prepare('SELECT owner, status FROM profiles WHERE id = ?').bind(id).first();
  if (!row) return fail(404, 'Not found');
  const now = Date.now();
  if (what === 'withdraw') {
    if (row.owner !== k.who) return fail(403, 'Not yours');
    await dropFiles(env, id);
    await env.DB.prepare(`UPDATE profiles SET status = 'withdrawn', decided = ? WHERE id = ?`).bind(now, id).run();
    return json({ ok: true });
  }
  if (row.status !== 'published') return fail(404, 'Not found');
  if (what === 'installed') {
    await env.DB.batch([
      env.DB.prepare(`INSERT OR IGNORE INTO acts (pid, who, kind, v, t) VALUES (?, ?, 'i', 0, ?)`).bind(id, k.who, now),
      env.DB.prepare(`UPDATE profiles SET installs = (SELECT COUNT(*) FROM acts WHERE pid = ? AND kind = 'i') WHERE id = ?`).bind(id, id),
    ]);
    return json({ ok: true });
  }
  const v = Number(k.b.v);
  if (v !== 1 && v !== 0) return fail(400, 'Bad vote');
  await env.DB.batch([
    like(env, id, k.who, v, now),
    env.DB.prepare(`UPDATE profiles SET up = (SELECT COUNT(*) FROM acts WHERE pid = ? AND kind = 'v' AND v = 1) WHERE id = ?`).bind(id, id),
  ]);
  return json({ ok: true });
}

const like = (env, pid, who, v, t) => v
  ? env.DB.prepare(`INSERT INTO acts (pid, who, kind, v, t) VALUES (?, ?, 'v', 1, ?)
      ON CONFLICT(pid, who, kind) DO UPDATE SET v = 1, t = excluded.t`).bind(pid, who, t)
  : env.DB.prepare(`DELETE FROM acts WHERE pid = ? AND who = ? AND kind = 'v'`).bind(pid, who);

// Our own profiles are files on gh-pages, not rows here: only their likes are kept.
async function likeLibrary(request, env, name) {
  const k = await bodyKey(request);
  if (!k) return fail(400, 'Bad printer key');
  const v = Number(k.b.v);
  if (v !== 1 && v !== 0) return fail(400, 'Bad vote');
  await like(env, 'lib:' + name, k.who, v, Date.now()).run();
  return json({ ok: true });
}

// A test model another profile points at stays: only its owner's photos go.
async function dropFiles(env, id) {
  const used = await env.DB.prepare(
    `SELECT 1 FROM profiles WHERE model_kind = 'community' AND model_ref = ? AND status IN ('pending', 'published') LIMIT 1`)
    .bind(id).first();
  const keys = ['ph/' + id + '/0.jpg', 'ph/' + id + '/1.jpg', 'ph/' + id + '/2.jpg',
    'ph/' + id + '/0.png', 'ph/' + id + '/1.png', 'ph/' + id + '/2.png'];
  if (!used) keys.push(`md/${id}.stl`);
  const heads = await Promise.all(keys.map(k => env.FILES.head(k)));
  const freed = heads.reduce((a, h) => a + (h ? h.size : 0), 0);
  await env.FILES.delete(keys);
  if (freed) await env.DB.prepare(`UPDATE daily SET n = MAX(0, n - ?) WHERE k = 'stored'`).bind(freed).run();
}

// ---- maintainer ------------------------------------------------------------------------

// The browser comes with the session cookie of the shared admin sign-in, scripts with ADMIN_KEY.
// What changes something must also come from our own page (see originOk).
async function isAdmin(request, env) {
  if (await hasKey(request, env.ADMIN_KEY)) return true;
  return await sessionValid(request, env.SESSION_SECRET)
    && (request.method === 'GET' || originOk(request, [env.PUBLIC_URL]));
}

const adminPage = (signedIn, bad) => ADMIN_HTML
  .replace('/*HEAD_CSS*/', () => HEAD_CSS)
  .replace('<!--HEAD-->', () => adminHead({ here: COMMUNITY_ADMIN, crumb: 'Community &rsaquo; Resins', signedIn, base: SITE })
    + (signedIn ? '' : gateHtml({ next: COMMUNITY_ADMIN, bad, base: SITE })))
  .replace('data-signed=""', () => `data-signed="${signedIn ? 1 : ''}"`);

async function hasKey(request, key) {
  const h = request.headers.get('Authorization') || '';
  const got = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!key || !got) return false;
  const [a, b] = await Promise.all([got, key].map(s =>
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
  return crypto.subtle.timingSafeEqual(a, b);
}

// The weekly copy (private repository TinyMakerCommunityBackup): every row and the names of all
// files. Its key can only read, and note the time of the copy, which the review page shows.
async function backup(env) {
  const all = async (t) => (await env.DB.prepare(`SELECT * FROM ${t}`).all()).results;
  const files = [];
  let cursor;
  do {
    const l = await env.FILES.list({ cursor });
    files.push(...l.objects.map(o => ({ k: o.key, bytes: o.size })));
    cursor = l.truncated ? l.cursor : undefined;
  } while (cursor);
  return json({ ok: true, profiles: await all('profiles'), acts: await all('acts'), daily: await all('daily'), files });
}

async function backupFile(env, k) {
  const o = await env.FILES.get(k);
  return o ? new Response(o.body, { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' } }) : notFound();
}

async function adminList(env, status) {
  const copied = await env.DB.prepare(`SELECT n FROM daily WHERE k = 'copied'`).first();
  const where = status === 'all' ? `status != 'withdrawn'` : `status = 'pending'`;
  const { results } = await env.DB.prepare(
    `SELECT ${PUBLIC_COLS}, status, reason, photo_types FROM profiles WHERE ${where} ORDER BY created DESC LIMIT 300`).all();
  return json({ ok: true, reasons: REJECT_REASONS, copied: copied ? copied.n : 0,
    profiles: results.map(r => ({ ...publicRow(r), status: r.status, reason: r.reason })) });
}

const REPLACED = 'Replaced by a newer version';

async function adminAct(request, env, id, what) {
  const from = ACTS_FROM[what];
  const row = await env.DB.prepare('SELECT status, owner, display FROM profiles WHERE id = ?').bind(id).first();
  if (!row) return fail(404, 'Not found');
  if (!from.includes(row.status)) return fail(409, 'It is ' + row.status + ' already');
  let b = {};
  try { b = await request.json(); } catch (e) { /* publish, hide and delete need no body */ }
  // The state is asked once more in the update itself: of two at the same moment only one counts.
  const set = (status, reason) => env.DB.prepare(`UPDATE profiles SET status = ?, reason = ?, decided = ? WHERE id = ? AND status = ?`)
    .bind(status, reason, Date.now(), id, row.status).run();
  let done = null, replaced = 0;
  if (what === 'publish') {
    done = await set('published', '');
    // One profile of a resin and layer height from each owner: this one takes the place of the one
    // published before. The likes stay with the numbers they were given to.
    if (done.meta.changes) replaced = (await env.DB.prepare(
      `UPDATE profiles SET status = 'hidden', reason = ?1, decided = ?2 WHERE id != ?3 AND owner = ?4 AND status = 'published'
         AND LOWER(TRIM(display)) = LOWER(TRIM(?5))
         AND json_extract(vals, '$.layer_height') = (SELECT json_extract(vals, '$.layer_height') FROM profiles WHERE id = ?3)`)
      .bind(REPLACED, Date.now(), id, row.owner, row.display).run()).meta.changes;
  } else if (what === 'reject' || what === 'takedown') {   // the files stay: Publish can still bring it back whole
    const reason = cleanText(b.reason, 160);
    if (!reason) return fail(400, 'Give a reason');
    done = await set('rejected', reason);
  } else if (what === 'hide') {
    done = await set('hidden', '');
  } else if (what === 'delete') {
    await dropFiles(env, id);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM acts WHERE pid = ?').bind(id),
      env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(id),
    ]);
  }
  if (done && !done.meta.changes) return fail(409, 'It has just been changed');
  return json({ ok: true, replaced });
}
