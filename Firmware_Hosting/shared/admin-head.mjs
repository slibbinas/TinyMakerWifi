// Shared header and admin sign-in of the five TinyOwl admin pages (V 2026-12-23): Fleet, Crash
// telemetry and Feedback inbox (feedback-worker), the public Feedback form (gh-pages, served by
// feedback-worker) and Community (community-worker). Both workers import this one file, so the
// crumb, theme switch, Sign out and menu look and behave the same everywhere.
//
// Sign-in (V 2026-12-23, variant B with conditions):
// - the admin key is typed once on /fleet/login; the browser then holds a signed session token
//   in one cookie for tinymakerwifi.com and its subdomains, never the key itself;
// - the cookie is HttpOnly (page scripts cannot read it), Secure and SameSite=Lax, and the
//   token expires after SESSION_DAYS; changing SESSION_SECRET ends every session at once.
//   Lax, not Strict (V 2026-12-23): Strict was not sent when a page opened from a link on the
//   printer's or engraver's own page, so the key was asked every time; Lax still keeps the
//   cookie off POSTs from other sites;
// - a POST that rides on the cookie must come from an allowed Origin (originOk): the browser
//   counts community.tinymakerwifi.com as the same site, so SameSite alone does not separate them;
// - scripts and the phone widget keep using LIST_KEY in ?key=; the weekly backup keeps BACKUP_KEY.

export const SITE = 'https://tinymakerwifi.com';
export const SESSION_COOKIE = 'tmadm';
export const SESSION_DAYS = 30;
export const LOGIN_PATH = '/fleet/login';
export const LOGOUT_PATH = '/fleet/logout';
export const COMMUNITY_ADMIN = 'https://community.tinymakerwifi.com/admin';

// [path, long label, short label for phones]
export const PAGES = [
  ['/fleet', 'Fleet', 'Fleet'],
  ['/crash/inbox', 'Crash telemetry', 'Crashes'],
  ['/feedback/inbox', 'Feedback inbox', 'Inbox'],
  ['/feedback/', 'Feedback form', 'Form'],
  [COMMUNITY_ADMIN, 'Community', 'Community'],
];

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function hmac(secret, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}

// Same length and every character compared, so the time taken does not tell how much matched.
export function sameText(a, b) {
  a = String(a); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

export async function makeSession(secret, now = Date.now()) {
  const body = 'v1.' + (Math.floor(now / 1000) + SESSION_DAYS * 86400);
  return body + '.' + await hmac(secret, body);
}

export async function sessionValid(request, secret, now = Date.now()) {
  if (!secret) return false;
  const m = (request.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + SESSION_COOKIE + '=([^;]+)'));
  if (!m) return false;
  const [v, exp, sig] = m[1].split('.');
  if (v !== 'v1' || !/^\d{1,12}$/.test(exp || '') || !sig) return false;
  if (Number(exp) * 1000 <= now) return false;
  return sameText(await hmac(secret, 'v1.' + exp), sig);
}

const COOKIE_TAIL = '; Domain=tinymakerwifi.com; Path=/; HttpOnly; Secure; SameSite=Lax';
export const sessionCookie = (token) => `${SESSION_COOKIE}=${token}; Max-Age=${SESSION_DAYS * 86400}${COOKIE_TAIL}`;
export const clearCookie = () => `${SESSION_COOKIE}=; Max-Age=0${COOKIE_TAIL}`;

export function originOk(request, allowed) {
  const o = request.headers.get('Origin');
  return !!o && allowed.includes(o);
}

// Where login and logout may send the browser afterwards: a path on this host or Community admin.
export function safeNext(next) {
  next = String(next || '');
  if (next.startsWith(COMMUNITY_ADMIN)) return next;
  if (next.charAt(0) === '/' && next.charAt(1) !== '/' && next.charAt(1) !== '\\') return next;
  return '/fleet';
}

const ICONS = {
  system: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  light: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M19.1 4.9l-1.8 1.8M6.7 17.3l-1.8 1.8"/>',
  dark: '<path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.6 6.6 0 0 0 9.8 9.8z"/>',
  out: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export const OWL_CRUMB = '<a href="https://tinyowllabs.com/"><img src="https://tinyowllabs.com/favicon.png" alt="" width="13" height="13">TinyOwl</a>';

// Scoped to .hd and .adm, with resets, because the form styles every button as its big Send button.
export const HEAD_CSS = '.hd{display:flex;align-items:center;gap:8px;margin:0 0 10px;min-height:28px}'
  + '.hd .tmcrumb{flex:1;min-width:0;margin:0;font-size:12px;color:var(--muted);opacity:1;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.hd .tmcrumb a{color:var(--accent);text-decoration:none}.hd .tmcrumb img{vertical-align:-2px;margin-right:3px;border-radius:2px}'
  + '.hd .themeSw{position:static;display:inline-flex;gap:1px;align-items:center;flex:none}'
  + '.hd form{margin:0;display:flex}'
  + '.hd button{width:auto;margin:0;background:none;border:0;padding:5px;cursor:pointer;color:var(--muted);line-height:0;border-radius:7px;font-weight:400}'
  + '.hd button:hover{background:none;color:var(--text)}.hd .themeSw button[aria-pressed=true]{color:var(--accent)}'
  + '.hd svg{width:17px;height:17px;display:block;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}'
  + '.hd .out{display:inline-flex;align-items:center;gap:5px;line-height:1;font:600 12.5px system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:5px 7px;border-left:1px solid var(--line);border-radius:0 7px 7px 0;margin-left:4px}'
  + '.adm{display:flex;gap:2px;border-bottom:1px solid var(--line);margin:0 0 16px;flex-wrap:wrap}'
  + '.adm a{padding:8px 14px;color:var(--muted);text-decoration:none;font-weight:600;font-size:13.5px;border-bottom:2px solid transparent;margin-bottom:-1px;white-space:nowrap}'
  + '.adm a:hover{color:var(--text)}.adm a.on{color:var(--accent);border-bottom-color:var(--accent)}.adm .s{display:none}'
  + '.gate{max-width:340px;margin:10px auto 6px;text-align:center}.gate p{color:var(--muted);font-size:13px;margin:0 0 10px}.gate .e{color:#d9534f}'
  + '.gate .row{display:flex;gap:6px}.gate input{flex:1;min-width:0;box-sizing:border-box;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--text);font:inherit}'
  + '.gate button{width:auto;margin:0;background:var(--accent);color:#fff;border:0;border-radius:8px;padding:8px 16px;font:inherit;font-weight:600;cursor:pointer}'
  + '@media(max-width:560px){.hd .out .t{display:none}.adm{flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;scrollbar-width:none}.adm a{padding:8px 7px;font-size:13px}.adm .l{display:none}.adm .s{display:inline}}';

// Theme switch wiring, the theme handed over to the other host's pages (its own localStorage),
// and removal of the admin key that older pages kept in localStorage.
const HEAD_JS = "(function(){try{localStorage.removeItem('tmKey');}catch(_){}"
  + "var sw=document.querySelector('.hd .themeSw');if(sw){var mode=function(){var d=document.documentElement.getAttribute('data-theme');return d==='light'||d==='dark'?d:'system';};"
  + "var mark=function(){var m=mode();sw.querySelectorAll('button').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.m===m));});};"
  + "sw.addEventListener('click',function(e){var b=e.target.closest('button[data-m]');if(!b)return;var m=b.dataset.m;"
  + "if(m==='system'){document.documentElement.removeAttribute('data-theme');try{localStorage.removeItem('tmTheme');}catch(_){}}"
  + "else{document.documentElement.setAttribute('data-theme',m);try{localStorage.setItem('tmTheme',m);}catch(_){}}mark();});mark();}"
  + "var th='';try{th=localStorage.getItem('tmTheme')||'';}catch(_){}if(th==='light'||th==='dark')"
  + "document.querySelectorAll('.adm a[href]').forEach(function(a){var u=new URL(a.href,location.href);if(u.origin!==location.origin){u.searchParams.set('theme',th);a.href=u.href;}});"
  // Device (V 2026-12-23): the printer or engraver the visit started from stays picked across the
  // menu. ?dev= (admin pages) or ?device=tinylaser / ?fw= (the form) set it and are remembered as
  // tmDev; without them the remembered one is used. Menu links on this host carry it.
  + "var q=new URLSearchParams(location.search),fm=/^\\/feedback\\/?$/.test(location.pathname),d=q.get('dev'),dv='';"
  + "if(fm)dv=q.get('device')==='tinylaser'?'l':'p';else if(d==='l'||d==='p')dv=d;"
  + "if(dv&&(!fm||q.has('fw')||q.has('device'))){try{localStorage.setItem('tmDev',dv);}catch(_){}}"
  + "if(!dv){try{dv=(localStorage.getItem('tmDev')||'p').charAt(0);}catch(_){}if(dv!=='l')dv='p';}"
  + "document.querySelectorAll('.adm a[href]').forEach(function(a){var u=new URL(a.href,location.href);if(u.origin!==location.origin)return;"
  + "if(/^\\/feedback\\/?$/.test(u.pathname)){if(dv==='l')u.searchParams.set('device','tinylaser');}else u.searchParams.set('dev',dv);a.href=u.href;});})();";

// here: the page's own entry in PAGES (path or Community URL); crumb: HTML after "TinyOwl ›";
// signedIn: show Sign out and the menu; base: '' for links on this host, SITE from Community.
export function adminHead({ here, crumb, signedIn, base = '' }) {
  const theme = '<div class="themeSw" role="group" aria-label="Theme">'
    + ['system', 'light', 'dark'].map((m) => `<button type="button" data-m="${m}" title="${m.charAt(0).toUpperCase() + m.slice(1)}" aria-label="${m} theme">${svg(m)}</button>`).join('')
    + '</div>';
  const out = signedIn
    ? `<form method="post" action="${base}${LOGOUT_PATH}"><input type="hidden" name="next" value="${escAttr(here)}"><button class="out" title="Sign out: this browser forgets the admin sign-in">${svg('out')}<span class="t">Sign out</span></button></form>`
    : '';
  const nav = signedIn
    ? '<nav class="adm">' + PAGES.map(([p, l, s]) => {
      const lab = `<span class="l">${l}</span><span class="s">${s}</span>`;
      if (p === here) return `<a class="on" aria-current="page">${lab}</a>`;
      return `<a href="${p.charAt(0) === '/' ? base + p : p}">${lab}</a>`;
    }).join('') + '</nav>'
    : '';
  return `<div class="hd"><p class="tmcrumb">${OWL_CRUMB} &rsaquo; ${crumb}</p>${theme}${out}</div>${nav}<script>${HEAD_JS}</script>`;
}

// Key field shown under the header when a page needs the admin sign-in.
export function gateHtml({ next, bad = false, base = '' }) {
  return `<form class="gate" method="post" action="${base}${LOGIN_PATH}"><p>This page needs the admin key.</p>`
    + (bad ? '<p class="e">That key did not work.</p>' : '')
    + `<input type="hidden" name="next" value="${escAttr(next)}">`
    + '<div class="row"><input type="password" name="key" autocomplete="current-password" aria-label="Admin key" autofocus required><button>Open</button></div></form>';
}
