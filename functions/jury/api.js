import { rebuildNow } from '../_lib/publish.js';
import { voteView, voteAction } from '../_lib/vote.js';
// Jury records API. Runs only on Cloudflare Pages, behind Cloudflare Access (/jury).
// It also verifies the Access token itself, so the data is never served without a valid login.
// The records live in the private D1 database bound as DB — never in this public repository.

function b64urlToBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}

async function verifyAccess(request, env) {
  const cookie = request.headers.get('Cookie') || '';
  const m = cookie.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  const token = request.headers.get('Cf-Access-Jwt-Assertion') || (m && m[1]);
  if (!token) return null;
  const [h, p, s] = token.split('.');
  if (!s) return null;
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(h)));
  const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(p)));
  const certs = await fetch(`https://${env.ACCESS_TEAM}/cdn-cgi/access/certs`, { cf: { cacheTtl: 3600 } }).then(r => r.json());
  const jwk = (certs.keys || []).find(k => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) return null;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.ACCESS_AUD)) return null;
  if (payload.exp && payload.exp * 1000 < Date.now()) return null;
  if (payload.iss && payload.iss !== `https://${env.ACCESS_TEAM}`) return null;
  return payload.email || payload.sub || 'judge';
}

import { ensureElig, eligAction, eligView, setRole, PERIOD } from '../_lib/elig.js';

// Nominations close at this moment (Japan time). After it, new nominations and withdrawals are refused.
const NOMINATION_DEADLINE = '2026-12-20T23:59:59+09:00';
const nominationsOpen = () => Date.now() <= Date.parse(NOMINATION_DEADLINE);

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }
});

const MAX_JOIN_TRIES = 5;
export async function isJuror(env, email) {
  return !!(await env.DB.prepare('SELECT 1 FROM jurors WHERE email = ?').bind(email).first());
}
function safeEqual(a, b) {
  a = String(a || '').trim().toUpperCase(); b = String(b || '').trim().toUpperCase();
  if (!a || !b || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// guest jurors (invited for this edition): they vote, but do not see who nominated what, the letters,
// the eligibility deliberations or submission status, and they cannot nominate
async function isGuestJuror(env, email) {
  try { const r = await env.DB.prepare('SELECT role FROM juror_roles WHERE email = ?').bind(email).first(); return !!(r && String(r.role || '').split(',').includes('guest_juror')); } catch (e) { return false; }
}
// Everyone but the admin: no one else's email address leaves the server. Emails used to tell people apart
// (who nominated what) become short ids; any other email (e.g. a name that fell back to an email) becomes '—'.
function hideEmails(o, user) {
  const ids = new Map(), id = e => { if (!ids.has(e)) ids.set(e, 'u' + (ids.size + 1)); return ids.get(e); };
  const isEm = v => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  const walk = (v, key) => {
    if (Array.isArray(v)) return v.map(x => walk(x, key));
    if (v && typeof v === 'object') { const r = {}; for (const [k, x] of Object.entries(v)) r[k] = walk(x, k); return r; }
    if (isEm(v) && v !== user) return key === 'email' || /^\d+$/.test(key) ? id(v) : '—';
    return v;
  };
  return walk(o, '');
}

function guestView(o) {
  return { ...o, guest: true, letters: [], pending: [], votes: [], letterOnly: [], linkedLetter: {}, draft: null,
    nominations: (o.nominations || []).map(({ nominator, affiliation, letter_id, ...n }) => ({ ...n, nominator: '', letter_id: 0 })),
    entries: (o.entries || []).map(({ email, name, ...e }) => ({ ...e, email: '', name: '' })),
    jurors: (o.jurors || []).map(j => ({ name: j.name, role: j.role, registered_at: j.registered_at })),   // jury duties yes; committee titles (role2) no
    // only which films are not eligible (the page leaves them out of its count) - never who proposed or decided it, or why
    elig: (o.elig || []).filter(r => r.status === 'disqualified').map(r => ({ k: r.k, title: r.title, status: r.status })), eligLog: [] };
}

export async function auth(request, env) {
  try { return await verifyAccess(request, env); } catch (e) { return null; }
}

export async function onRequestGet({ request, env }) {
  const user = await auth(request, env);
  if (!user) return json({ error: 'unauthorized' }, 401);
  if (!(await isJuror(env, user))) {
    const t = await env.DB.prepare('SELECT COUNT(*) AS n FROM join_attempts WHERE email = ? AND ok = 0').bind(user).first();
    return json({ error: 'not_registered', user, tries_left: Math.max(0, MAX_JOIN_TRIES - (t ? t.n : 0)) }, 403);
  }
  const all = sql => env.DB.prepare(sql).all().then(r => r.results);
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS drafts (email TEXT PRIMARY KEY, json TEXT NOT NULL, name TEXT, updated_at TEXT NOT NULL)').run();
  const [letters, nominations, pending, votes, entries, me, draft] = await Promise.all([
    all('SELECT * FROM letters ORDER BY submitted, id'),
    all('SELECT n.*, l.nominator, l.affiliation, l.submitted, l.round FROM nominations n JOIN letters l ON l.id = n.letter_id ORDER BY n.cat_no, n.id'),
    all('SELECT p.*, l.nominator, l.submitted FROM pending p JOIN letters l ON l.id = p.letter_id ORDER BY p.cat_no'),
    all('SELECT * FROM final_votes ORDER BY cat_no, id'),
    all('SELECT e.id, e.email, COALESCE(NULLIF(e.name, \'\'), j.name, e.email) AS name, e.cat_no, e.film, e.film_orig, e.reason, e.created_at FROM entries e LEFT JOIN judges j ON j.email = e.email WHERE e.deleted_at IS NULL ORDER BY e.cat_no, e.id'),
    env.DB.prepare('SELECT COALESCE(g.name, j.name) AS name FROM jurors j LEFT JOIN judges g ON g.email = j.email WHERE j.email = ?').bind(user).first(),
    env.DB.prepare('SELECT json, name, updated_at FROM drafts WHERE email = ?').bind(user).first(),
  ]);
  const isAdmin = user === env.JURY_ADMIN;
  await ensureElig(env);
  const jurors = await all('SELECT j.email, COALESCE(g.name, j.name) AS name, j.registered_at, j.via, r.role, r.role2 FROM jurors j LEFT JOIN judges g ON g.email = j.email LEFT JOIN juror_roles r ON r.email = j.email ORDER BY j.registered_at');
  // Submission status for every juror (web form), plus letter nominators (letters arrived before the jury page existed)
  const [subs, drafts] = await Promise.all([
    all('SELECT email, COUNT(*) AS n, MAX(created_at) AS last FROM entries WHERE deleted_at IS NULL GROUP BY email'),
    all('SELECT email, json FROM drafts'),
  ]);
  const subBy = new Map(subs.map(r => [r.email, r]));
  const draftBy = new Map(drafts.map(r => { let n = 0; try { n = JSON.parse(r.json).length; } catch (e) {} return [r.email, n]; }));
  const key = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s・·.\-_]/g, '');
  const letterBy = new Map();
  for (const l of letters) {
    const k = key(l.nominator); if (!k) continue;
    const g = letterBy.get(k) || { nominator: l.nominator, letters: 0, films: 0, last: '' };
    g.letters++; g.films += nominations.filter(n => n.letter_id === l.id).length; if ((l.submitted || '') > g.last) g.last = l.submitted || '';
    letterBy.set(k, g);
  }
  const matched = new Set();
  const jurorList = jurors.map(j => {
    const s = subBy.get(j.email), k = key(j.name);
    const lk = k ? [...letterBy.keys()].find(x => x === k || (x.length >= 3 && k.length >= 3 && (k.includes(x) || x.includes(k)))) : null;
    const lt = lk ? letterBy.get(lk) : null; if (lt) matched.add(lk);
    const row = { name: j.name || '—', role: j.role || null, role2: j.role2 || null, registered_at: j.registered_at, submitted: s ? s.n : 0, last: s ? s.last : null,
      draft: draftBy.get(j.email) || 0, letter: lt ? { films: lt.films, last: lt.last } : null };
    return isAdmin ? { ...row, email: j.email, via: j.via } : row;
  });
  const linkedLetter = {};  // letter id -> email of the registered juror who wrote it
  for (const j of jurors) { const k = key(j.name); if (!k) continue;
    const lk = [...letterBy.keys()].find(x => x === k || (x.length >= 3 && k.length >= 3 && (k.includes(x) || x.includes(k))));
    if (lk) for (const l of letters) if (key(l.nominator) === lk) linkedLetter[l.id] = j.email; }
  // eligibility check: decisions, their log, and the Japan release dates found in the release list
  await ensureElig(env);
  const [ev, eligLog, pub] = await Promise.all([
    eligView(env, user, env.JURY_ADMIN),
    all('SELECT k, title, action, who_name, note, at FROM elig_log ORDER BY id DESC LIMIT 400'),
    env.DB.prepare('SELECT json, updated_at FROM pub_cache WHERE id = 1').first().catch(() => null),
  ]);
  let check = {}, checkStale = false; try { check = (JSON.parse(pub.json).check) || {}; } catch (e) {}
  // the release-date check is part of the public list; if a nomination came in after it was built, rebuild it first
  try {
    const m = await env.DB.prepare('SELECT MAX(MAX(created_at), COALESCE(MAX(deleted_at), \'\')) AS t FROM entries').first();
    if (m && m.t && (!pub || m.t > (pub.updated_at || ''))) {
      try { const out = await rebuildNow(env, null); check = out.check || check; } catch (e) { checkStale = true; }
    }
  } catch (e) {}
  const letterOnly = [...letterBy.entries()].filter(([k]) => !matched.has(k)).map(([, g]) => ({ name: g.nominator, films: g.films, last: g.last }));
  // machine translations of the reasons (checked ones), so the records can show each reason in the reader's language
  const tr = {};
  try {
    const want = new Set([...nominations, ...entries].map(n => n.reason).filter(Boolean));
    for (const r of await all('SELECT ja, json FROM reason_tr WHERE ok = 1 AND json IS NOT NULL')) if (want.has(r.ja)) { try { tr[r.ja] = JSON.parse(r.json); } catch (e) {} }
  } catch (e) {}
  // the chief advisor gets a certificate of their own (thanks for their advice), though they do not vote
  let advisor = false;
  try { const r = await env.DB.prepare('SELECT role FROM juror_roles WHERE email = ?').bind(user).first(); advisor = !!(r && String(r.role || '').split(',').includes('supreme_advisor')); } catch (e) {}
  const out = { user, admin: isAdmin, advisor, tr, jurors: jurorList, letterOnly, linkedLetter, name: me ? me.name : '', deadline: NOMINATION_DEADLINE, open: nominationsOpen(), now: new Date().toISOString(), letters, nominations, pending, votes, entries,
    draft: draft ? { items: JSON.parse(draft.json), name: draft.name || '', updated_at: draft.updated_at } : null,
    ...ev, eligLog, check, checkStale, period: PERIOD, vote: await voteView(env, user, env.JURY_ADMIN).catch(e => ({ error: String(e && e.message || e) })), generated: new Date().toISOString() };
  // thank-you gifts: each juror sees only the gift assigned to them; the chair sees the list
  const gifts = await giftRows(env);
  const mine = gifts.find(g => g.email === user);
  // the chair can look at the page exactly as a guest juror gets it: /jury/?asguest
  if (isAdmin && new URL(request.url).searchParams.get('as') === 'guest') {
    // a dummy link, so the preview never opens (and uses up) a real guest's gift
    return json({ ...hideEmails(guestView(out), user), admin: false, previewAsGuest: true, myGift: { url: 'https://giftee.com/', opened_at: null } });
  }
  if (isAdmin) return json({ ...out, gifts, voteStatus: await voteStatus(env), myGift: mine ? { url: mine.url, opened_at: mine.opened_at } : null });
  const view = hideEmails((await isGuestJuror(env, user)) ? guestView(out) : out, user);
  return json({ ...view, myGift: mine ? { url: mine.url, opened_at: mine.opened_at } : null });
}

async function giftRows(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS gifts (email TEXT PRIMARY KEY, url TEXT NOT NULL, assigned_at TEXT NOT NULL, opened_at TEXT)').run();
  return (await env.DB.prepare('SELECT email, url, assigned_at, opened_at FROM gifts').all()).results;
}

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
function sameOrigin(request) {
  const o = request.headers.get('Origin');
  return !o || o === new URL(request.url).origin;
}

// Add nominations: { name, items: [{ cat_no, film, film_orig?, reason? }, ...] }
export async function onRequestPost({ request, env, waitUntil }) {
  const user = await auth(request, env);
  if (!user) return json({ error: 'unauthorized' }, 401);
  if (!sameOrigin(request)) return json({ error: 'bad origin' }, 403);
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }

  // Self-registration with the jury passcode
  const guest = body.action !== 'join' && await isGuestJuror(env, user);
  if (guest && !['name', 'vote', 'gift_open'].includes(body.action)) return json({ error: 'guest' }, 403);
  if (body.action === 'join') {
    if (await isJuror(env, user)) return json({ ok: true, already: true });
    if (!clean(body.name, 60)) return json({ error: 'name_required' }, 400);
    const t = await env.DB.prepare('SELECT COUNT(*) AS n FROM join_attempts WHERE email = ? AND ok = 0').bind(user).first();
    const fails = t ? t.n : 0;
    if (fails >= MAX_JOIN_TRIES) return json({ error: 'locked', tries_left: 0 }, 429);
    const now = new Date().toISOString();
    // two codes: the committee's (JURY_PASSCODE) and the one for invited guest jurors (JURY_GUEST_PASSCODE)
    const isGuestCode = !!env.JURY_GUEST_PASSCODE && safeEqual(body.passcode, env.JURY_GUEST_PASSCODE);
    const good = isGuestCode || (!!env.JURY_PASSCODE && safeEqual(body.passcode, env.JURY_PASSCODE));
    await env.DB.prepare('INSERT INTO join_attempts (email, ok, at) VALUES (?, ?, ?)').bind(user, good ? 1 : 0, now).run();
    if (!good) return json({ error: 'wrong_passcode', tries_left: Math.max(0, MAX_JOIN_TRIES - fails - 1) }, 403);
    const name = clean(body.name, 60) || null;
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO jurors (email, name, registered_at, via) VALUES (?, ?, ?, ?)').bind(user, name, now, isGuestCode ? 'guest' : 'passcode'),
      // a guest code makes the juror a guest juror straight away (the chair does not need to tick anything)
      ...(isGuestCode ? [env.DB.prepare('CREATE TABLE IF NOT EXISTS juror_roles (email TEXT PRIMARY KEY, role TEXT, role2 TEXT, updated_at TEXT)'),
        env.DB.prepare("INSERT INTO juror_roles (email, role, role2, updated_at) VALUES (?, 'guest_juror', NULL, ?) ON CONFLICT(email) DO UPDATE SET role = 'guest_juror', updated_at = excluded.updated_at").bind(user, now)] : []),
      ...(name ? [env.DB.prepare('INSERT INTO judges (email, name, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at').bind(user, name, now)] : []),
    ]);
    return json({ ok: true });
  }

  if (!(await isJuror(env, user))) return json({ error: 'not_registered' }, 403);

  // Set or change the juror's display name
  if (body.action === 'name') {
    const name = clean(body.name, 60);
    if (!name) return json({ error: 'name_required' }, 400);
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare('UPDATE jurors SET name = ? WHERE email = ?').bind(name, user),
      env.DB.prepare('INSERT INTO judges (email, name, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at').bind(user, name, now),
    ]);
    return json({ ok: true, name });
  }

  // Save the juror's unfinished list (not yet submitted), so they can continue later on any device
  if (body.action === 'draft') {
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, 300).map(i => ({
      k: clean(i.k, 40), cat: parseInt(i.cat, 10), film: clean(i.film, 200), orig: clean(i.orig, 200),
      reason: String(i.reason ?? '').replace(/\u0000/g, '').slice(0, 3000), id: parseInt(i.id, 10) || null, meta: clean(i.meta, 300),
    })).filter(i => i.cat >= 1 && i.cat <= 8 && i.film);
    const now = new Date().toISOString();
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS drafts (email TEXT PRIMARY KEY, json TEXT NOT NULL, name TEXT, updated_at TEXT NOT NULL)').run();
    await env.DB.prepare('INSERT INTO drafts (email, json, name, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET json = excluded.json, name = excluded.name, updated_at = excluded.updated_at')
      .bind(user, JSON.stringify(items), clean(body.name, 60), now).run();
    return json({ ok: true, saved: items.length, updated_at: now });
  }

  // the chair assigns a gift link to one juror (empty url removes it)
  if (body.action === 'gift') {
    if (user !== env.JURY_ADMIN) return json({ error: 'admin only' }, 403);
    const email = clean(body.email, 200).toLowerCase(), url = clean(body.url, 500);
    if (!email || !(await isJuror(env, email))) return json({ error: 'not_juror' }, 400);
    await giftRows(env);
    if (!url) { await env.DB.prepare('DELETE FROM gifts WHERE email = ?').bind(email).run(); return json({ ok: true, removed: true }); }
    if (!/^https:\/\/[^\s<>"']+$/.test(url)) return json({ error: 'bad_url' }, 400);
    await env.DB.prepare('INSERT INTO gifts (email, url, assigned_at, opened_at) VALUES (?, ?, ?, NULL) ON CONFLICT(email) DO UPDATE SET url = excluded.url, assigned_at = excluded.assigned_at, opened_at = NULL')
      .bind(email, url, new Date().toISOString()).run();
    return json({ ok: true });
  }
  // a juror opened their own gift
  if (body.action === 'gift_open') {
    await giftRows(env);
    await env.DB.prepare('UPDATE gifts SET opened_at = COALESCE(opened_at, ?) WHERE email = ?').bind(new Date().toISOString(), user).run();
    return json({ ok: true });
  }

  // the chair sets a juror's title
  if (body.action === 'role') {
    const r = await setRole(env, user, env.JURY_ADMIN, body);
    return r.error ? json(r, 400) : json(r);
  }

  // eligibility check (open after the nomination deadline too)
  if (body.action === 'vote') {
    const r = await voteAction(env, user, env.JURY_ADMIN, body);
    return json(r, r.error ? 400 : 200);
  }
  if (body.action === 'elig') {
    const r = await eligAction(env, user, env.JURY_ADMIN, body);
    if (r.error) return json(r, 400);
    if (r.changed && waitUntil) waitUntil(rebuildNow(env, new URL(request.url).origin).catch(() => {}));
    return json(r);
  }

  if (!nominationsOpen()) return json({ error: 'closed' }, 403);
  const name = clean(body.name, 60);
  if (name) await env.DB.prepare('UPDATE jurors SET name = ? WHERE email = ?').bind(name, user).run();
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, 200)
    .map(i => ({ cat: parseInt(i.cat_no, 10), film: clean(i.film, 200), orig: clean(i.film_orig, 200), reason: String(i.reason ?? '').replace(/\u0000/g, '').trim().slice(0, 3000) }))
    .filter(i => i.cat >= 1 && i.cat <= 8 && i.film);
  if (!items.length) return json({ error: 'no films' }, 400);
  const now = new Date().toISOString();
  const stmts = [];
  if (name) stmts.push(env.DB.prepare('INSERT INTO judges (email, name, updated_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at').bind(user, name, now));
  for (const i of items) stmts.push(env.DB.prepare('INSERT INTO entries (email, name, cat_no, film, film_orig, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(user, name, i.cat, i.film, i.orig || null, i.reason || null, now));
  await env.DB.batch(stmts);
  if (waitUntil) waitUntil(rebuildNow(env, new URL(request.url).origin).catch(() => {})) /* rebuild in its own request (own CPU budget) */;
  return json({ ok: true, added: items.length });
}

// Withdraw one of your own nominations: DELETE /jury/api?id=123 (kept on record as withdrawn)
export async function onRequestDelete({ request, env, waitUntil }) {
  const user = await auth(request, env);
  if (!user) return json({ error: 'unauthorized' }, 401);
  if (await isGuestJuror(env, user)) return json({ error: 'guest' }, 403);
  if (!sameOrigin(request)) return json({ error: 'bad origin' }, 403);
  if (!(await isJuror(env, user))) return json({ error: 'not_registered' }, 403);
  if (!nominationsOpen()) return json({ error: 'closed' }, 403);
  const id = parseInt(new URL(request.url).searchParams.get('id'), 10);
  if (!id) return json({ error: 'bad id' }, 400);
  const r = await env.DB.prepare('UPDATE entries SET deleted_at = ? WHERE id = ? AND email = ? AND deleted_at IS NULL').bind(new Date().toISOString(), id, user).run();
  if (r.meta.changes === 1 && waitUntil) waitUntil(rebuildNow(env, new URL(request.url).origin).catch(() => {})) /* rebuild in its own request (own CPU budget) */;
  return json({ ok: r.meta.changes === 1 });
}

// who has voted in which award (not what they voted), for the chair only; observers are left out
async function voteStatus(env) {
  const all = async (q) => (await env.DB.prepare(q).all()).results || [];
  const js = await all(`SELECT j.email, COALESCE(p.name, j.name) AS name, r.role FROM jurors j
    LEFT JOIN juror_roles r ON r.email = j.email LEFT JOIN pledges p ON p.email = j.email ORDER BY j.registered_at`);
  const bs = await all('SELECT round, email, cat_no FROM ballots');
  return js.filter(j => !String(j.role || '').split(',').includes('observer')).map(j => ({
    name: j.name || '—', guest: /guest_juror/.test(j.role || ''),
    r1: bs.filter(b => b.round === 1 && b.email === j.email).map(b => b.cat_no).sort((a, b) => a - b),
    r2: bs.filter(b => b.round === 2 && b.email === j.email).map(b => b.cat_no).sort((a, b) => a - b),
  }));
}
