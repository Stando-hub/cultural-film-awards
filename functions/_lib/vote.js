// Shortlist vote (round 1) and final vote (round 2) for the jury page.
// Round 1: for each film a juror marks "nominate" (up to 5 per award), "seen, not this one" or "not seen".
//          A film is shortlisted when at least MIN_SEEN jurors (MIN_SEEN_GUEST once a guest juror has voted) have seen it
//          and more than half of those who saw it want it nominated; if more than 5 qualify, the 5 with most votes.
// Round 2: jurors may mark nominees "not seen" and rank only the films they saw — 3–5 nominees: top 3 (3-2-1 points);
//          2 → 2-1; 1 → agree / disagree / not seen (more than half of those voting must agree). First choice needs a reason.
//          Equal points → most first places.
// Ties (5th place in round 1, first place in round 2) are settled on the day after the vote, never by one person alone:
//   the chair, the Head of the Secretariat or the Acting Head starts a run-off among the tied films (again and again
//   while it stays tied), or records the result of the jury's discussion. If round 1 is still tied when the day ends,
//   all the tied films are shortlisted. Round 2 never ends in a joint award: the run-offs or the discussion must pick one.
import { nk } from './enrich.js';
import { same, jurorList, isObserver, isGuest } from './elig.js';

export const R1 = { start: '2026-12-21T00:00:00+09:00', end: '2026-12-25T23:59:59+09:00', tie: '2026-12-26T23:59:59+09:00',
  slots: [['2026-12-26T06:00:00+09:00', '2026-12-26T23:59:59+09:00']] };   // one run-off, 6:00 to the end of the day
export const R2 = { start: '2026-12-27T00:00:00+09:00', end: '2026-12-29T23:59:59+09:00', tie: '2026-12-30T23:59:59+09:00', runoffEnd: '2026-12-30T20:59:59+09:00',
  slots: [['2026-12-30T06:00:00+09:00', '2026-12-30T14:59:59+09:00'], ['2026-12-30T15:00:00+09:00', '2026-12-30T20:59:59+09:00']] };   // run-off 1: 6:00–15:00, run-off 2: 15:00–21:00   // round-2 run-offs end by 21:00; then the jury meets
export const MAX_PICKS = 5;
export const MIN_SEEN = 2, MIN_SEEN_GUEST = 3;
const CATS = 8;
const MANAGERS = ['president', 'secretariat_head', 'secretariat_acting'];   // may start run-offs / record a discussion
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const nowOf = env => (env.VOTE_NOW ? Date.parse(env.VOTE_NOW) : Date.now());   // VOTE_NOW: tests only
const phase = (env, r) => { const n = nowOf(env); return n < Date.parse(r.start) ? 'before' : n <= Date.parse(r.end) ? 'open' : n <= Date.parse(r.tie) ? 'tie' : 'closed'; };
const rolesOf = j => String((j && j.role) || '').split(',').filter(Boolean);

export async function ensureVote(env) {
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS ballots (round INTEGER NOT NULL, email TEXT NOT NULL, cat_no INTEGER NOT NULL, json TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (round, email, cat_no))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS pledges (email TEXT PRIMARY KEY, name TEXT NOT NULL, signed_name TEXT NOT NULL, at TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS runoffs (round INTEGER NOT NULL, cat_no INTEGER NOT NULL, n INTEGER NOT NULL, films TEXT NOT NULL, slots INTEGER NOT NULL, starts TEXT NOT NULL, ends TEXT NOT NULL, by_email TEXT, by_name TEXT, PRIMARY KEY (round, cat_no, n))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS runoff_votes (round INTEGER NOT NULL, cat_no INTEGER NOT NULL, n INTEGER NOT NULL, email TEXT NOT NULL, json TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (round, cat_no, n, email))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS discussions (round INTEGER NOT NULL, cat_no INTEGER NOT NULL, json TEXT NOT NULL, note TEXT NOT NULL, by_email TEXT, by_name TEXT, at TEXT NOT NULL, PRIMARY KEY (round, cat_no))'),
  ]);
}

// every film nominated for each award (jury page + recommendation letters), minus films ruled not eligible
export async function candidates(env) {
  const rows = [];
  const ents = (await env.DB.prepare('SELECT cat_no, film, film_orig, created_at FROM entries WHERE deleted_at IS NULL ORDER BY created_at').all()).results || [];
  let lets = []; try { lets = (await env.DB.prepare('SELECT cat_no, film_jp, film_orig FROM nominations ORDER BY id').all()).results || []; } catch (e) {}
  for (const l of lets) rows.push({ cat: l.cat_no, title: l.film_jp, orig: l.film_orig || '' });
  for (const e of ents) rows.push({ cat: e.cat_no, title: e.film, orig: e.film_orig || '' });
  let dq = []; try { dq = ((await env.DB.prepare("SELECT k FROM elig WHERE status = 'disqualified'").all()).results || []).map(r => r.k); } catch (e) {}
  const out = {};
  for (let c = 1; c <= CATS; c++) out[c] = [];
  for (const r of rows) {
    if (!r.title || !out[r.cat]) continue;
    const k = nk(r.title);
    if (dq.some(d => same(d, k))) continue;
    const list = out[r.cat], hit = list.find(x => same(x.k, k));
    if (hit) { if (!hit.orig && r.orig) hit.orig = r.orig; continue; }
    list.push({ k, title: r.title, orig: r.orig });
  }
  return out;
}

// films ruled not eligible, by award: shown greyed out on the ballot with the reason. They are never candidates, so they
// cannot be voted for and are not counted. Only what the public list already shows is sent (no names, no internal notes).
export async function ruledOut(env) {
  const out = {};
  try {
    const dq = (await env.DB.prepare("SELECT k, kind, release, note FROM elig WHERE status = 'disqualified'").all()).results || [];
    if (!dq.length) return out;
    const ents = (await env.DB.prepare('SELECT cat_no, film AS title, film_orig AS orig FROM entries WHERE deleted_at IS NULL ORDER BY created_at').all()).results || [];
    let lets = []; try { lets = (await env.DB.prepare('SELECT cat_no, film_jp AS title, film_orig AS orig FROM nominations ORDER BY id').all()).results || []; } catch (e) {}
    for (const r of lets.concat(ents)) {
      const k = nk(r.title), d = r.title && dq.find(x => same(x.k, k)); if (!d) continue;
      const list = out[r.cat_no] = out[r.cat_no] || [], hit = list.find(x => same(x.k, k));
      if (hit) { if (!hit.keys.includes(k)) hit.keys.push(k); continue; }
      list.push({ k, keys: [k], title: r.title, orig: r.orig || '', kind: d.kind, release: d.kind === 'date' ? d.release || '' : '', note: d.kind === 'other' ? d.note || '' : '' });
    }
  } catch (e) {}
  return out;
}

const voters = jurors => jurors.filter(j => !isObserver(j));
async function rows(env, sql, ...args) { return (await env.DB.prepare(sql).bind(...args).all()).results || []; }
async function ballots(env, round) { return (await rows(env, 'SELECT email, cat_no, json, at FROM ballots WHERE round = ?', round)).map(r => ({ ...r, b: JSON.parse(r.json) })); }

// settle a tie: run-offs in order, then the jury's discussion
async function settle(env, round, cat, tied, slots, nameOf) {
  const offs = await rows(env, 'SELECT * FROM runoffs WHERE round = ? AND cat_no = ? ORDER BY n', round, cat);
  const disc = await env.DB.prepare('SELECT * FROM discussions WHERE round = ? AND cat_no = ?').bind(round, cat).first();
  const now = nowOf(env), history = [];
  let pool = tied.map(f => f.k), need = slots, chosen = [], open = null;
  for (const o of offs) {
    const vs = (await rows(env, 'SELECT email, json FROM runoff_votes WHERE round = ? AND cat_no = ? AND n = ?', round, cat, o.n)).map(v => ({ ...v, b: JSON.parse(v.json) }));
    const films = JSON.parse(o.films), done = Date.parse(o.ends) < now;
    const h = { n: o.n, films, slots: o.slots, starts: o.starts, ends: o.ends, by: o.by_name, done, notYet: Date.parse(o.starts) > now, voted: vs.length };
    history.push(h);
    if (!done) { open = h; break; }
    const count = films.map(k => ({ k, votes: vs.filter(v => (v.b.picks || []).includes(k)).length })).sort((a, b) => b.votes - a.votes);
    h.votes = count; h.ballots = vs.map(v => ({ name: nameOf(v.email), picks: v.b.picks || [] }));
    const cut = count[o.slots - 1] ? count[o.slots - 1].votes : 0;
    const above = count.filter(x => x.votes > cut).map(x => x.k), at = count.filter(x => x.votes === cut).map(x => x.k);
    if (above.length + at.length <= o.slots) { h.result = above.concat(at); chosen = chosen.concat(h.result); pool = []; need = 0; break; }
    h.result = above; h.stillTied = at; chosen = chosen.concat(above); need = o.slots - above.length; pool = at;
  }
  const state = { films: tied.map(f => ({ k: f.k, title: f.title, orig: f.orig || '' })), slots, history, open, pending: pool, need,
    discussion: disc ? { pick: JSON.parse(disc.json), note: disc.note, by: disc.by_name, at: disc.at } : null };
  if (disc) return { pick: chosen.concat(JSON.parse(disc.json)), state: { ...state, pending: [], need: 0, final: 'discussion' } };
  if (need === 0 && !open) return { pick: chosen, state: { ...state, final: 'runoff' } };
  return { pick: chosen, state, unresolved: true };
}

// round 1 result for each award
export async function tallyR1(env, cands, jurors, ph, nameOf) {
  const bs = await ballots(env, 1), vs = new Set(voters(jurors).map(j => j.email));
  const guests = new Set(jurors.filter(j => isGuest(j) && !isObserver(j)).map(j => j.email));
  const minSeen = bs.some(b => guests.has(b.email)) ? MIN_SEEN_GUEST : MIN_SEEN;
  const out = {};
  for (let c = 1; c <= CATS; c++) {
    const mine = bs.filter(b => b.cat_no === c && vs.has(b.email)), n = mine.length;
    const films = (cands[c] || []).map(f => {
      const votes = mine.filter(b => (b.b.picks || []).includes(f.k)).length, seen = votes + mine.filter(b => (b.b.seen || []).includes(f.k)).length;
      return { ...f, votes, seen, pass: seen >= minSeen && votes > seen / 2 };
    }).sort((a, b) => b.votes - a.votes || b.seen - a.seen);
    const pass = films.filter(f => f.pass);
    let shortlist = pass, tie = null;
    if (pass.length > MAX_PICKS) {
      const cut = pass[MAX_PICKS - 1].votes, above = pass.filter(f => f.votes > cut), at = pass.filter(f => f.votes === cut);
      if (above.length + at.length > MAX_PICKS) {
        const r = await settle(env, 1, c, at, MAX_PICKS - above.length, nameOf);
        tie = r.state;
        let pick = r.pick;
        if (r.unresolved && ph === 'closed') { pick = pick.concat(tie.pending); tie.final = 'all'; }   // still tied when the day ends: all go through
        tie.unresolved = !!r.unresolved && ph !== 'closed';
        shortlist = above.concat(at.filter(f => pick.includes(f.k)));
      } else shortlist = pass.slice(0, MAX_PICKS);
    }
    out[c] = { voters: n, minSeen, films, shortlist: shortlist.map(f => ({ k: f.k, title: f.title, orig: f.orig || '', votes: f.votes, seen: f.seen })), tie };
  }
  return out;
}

// round 2 result for each award
export async function tallyR2(env, short, jurors, ph, nameOf) {
  const bs = await ballots(env, 2), vs = new Set(voters(jurors).map(j => j.email));
  const guests = new Set(jurors.filter(j => isGuest(j) && !isObserver(j)).map(j => j.email));
  const minPair = bs.some(b => guests.has(b.email)) ? MIN_SEEN_GUEST : MIN_SEEN;   // jurors needed to decide one head-to-head
  const out = {};
  for (let c = 1; c <= CATS; c++) {
    const list = short[c] || [], size = list.length, mine = bs.filter(b => b.cat_no === c && vs.has(b.email));
    if (list.pending) { out[c] = { size: 0, waiting: true }; continue; }
    if (!size) { out[c] = { size, voters: 0, vacant: true }; continue; }
    if (size === 1) {
      const cast = mine.filter(b => b.b.yn === 'yes' || b.b.yn === 'no'), yes = cast.filter(b => b.b.yn === 'yes').length, n = cast.length;
      const ok = n >= minPair && yes > n / 2;
      out[c] = { size, voters: mine.length, yes, no: n - yes, need: Math.floor(n / 2) + 1, minCast: minPair, winner: ok ? list[0] : null, vacant: !ok };
      continue;
    }
    // head-to-head: every pair of nominees is compared using only the jurors who saw both.
    // A juror's ranked films come first in their order; films they saw but did not rank share the place after them.
    const pos = (bb, k) => (bb.unseen || []).includes(k) ? null : ((bb.ranks || []).indexOf(k) >= 0 ? (bb.ranks || []).indexOf(k) : 99);
    const films = list.map(f => ({ ...f, wins: 0, losses: 0, draws: 0, margin: 0, firsts: mine.filter(x => (x.b.ranks || [])[0] === f.k).length, seen: mine.filter(x => pos(x.b, f.k) !== null).length }));
    const matches = [];
    for (let i = 0; i < films.length; i++) for (let j = i + 1; j < films.length; j++) {
      const A = films[i], B = films[j]; let av = 0, bv = 0, n = 0;
      for (const x of mine) { const pa = pos(x.b, A.k), pb = pos(x.b, B.k); if (pa === null || pb === null) continue; n++; if (pa < pb) av++; else if (pb < pa) bv++; }
      const valid = n >= minPair, m = { a: A.k, b: B.k, av, bv, n, valid, win: valid && av !== bv ? (av > bv ? A.k : B.k) : null };
      matches.push(m);
      if (m.win === A.k) { A.wins++; B.losses++; } else if (m.win === B.k) { B.wins++; A.losses++; } else { A.draws++; B.draws++; }
      if (valid) { A.margin += av - bv; B.margin += bv - av; }
    }
    films.sort((x, y) => y.wins - x.wins || y.margin - x.margin);
    const top = films[0], level = films.filter(f => f.wins === top.wins && f.margin === top.margin);
    const anyValid = matches.some(m => m.valid);
    let winner = mine.length && anyValid ? top : null, tie = null;
    if (winner && level.length > 1) {
      const r = await settle(env, 2, c, level, 1, nameOf);
      tie = r.state; tie.unresolved = !!r.unresolved;
      winner = r.unresolved ? null : level.find(f => f.k === r.pick[0]) || null;
    }
    out[c] = { size, voters: mine.length, films, matches, minPair, winner, tie, vacant: !mine.length || !anyValid };
  }
  return out;
}

async function pledges(env) { return rows(env, 'SELECT email, name, signed_name, at FROM pledges ORDER BY at'); }
// shortlists for round 2; an award whose round-1 tie is still open is marked pending
const shortOf = t1 => Object.fromEntries(Object.entries(t1).map(([c, r]) => { const s = r.shortlist.slice(); if (r.tie && r.tie.unresolved) s.pending = true; return [c, s]; }));
const plainShort = short => Object.fromEntries(Object.entries(short).map(([c, s]) => [c, s.pending ? { pending: true, films: [] } : s]));

export async function voteView(env, user, admin) {
  await ensureVote(env);
  const jurors = await jurorList(env), me = jurors.find(j => j.email === user);
  const pl = await pledges(env), myPledge = pl.find(x => x.email === user);
  const p1 = phase(env, R1), p2 = phase(env, R2);
  const nameOf = e => { const j = jurors.find(x => x.email === e); return (j && j.name) || '—'; };
  const cands = await candidates(env);
  const t1 = await tallyR1(env, cands, jurors, p1, nameOf), short = shortOf(t1);
  const mine = async round => Object.fromEntries((await ballots(env, round)).filter(b => b.email === user).map(b => [b.cat_no, b.b]));
  const count = async round => Object.fromEntries((await rows(env, 'SELECT cat_no, COUNT(*) n FROM ballots WHERE round = ? GROUP BY cat_no', round)).map(r => [r.cat_no, r.n]));
  const iManage = !!(me && (user === admin || rolesOf(me).some(r => MANAGERS.includes(r))));
  const myRunoff = async (round, tie, c) => {   // my ballot in the open run-off; no one's choices are shown until it closes
    if (!tie || !tie.open) return;
    const v = await env.DB.prepare('SELECT json FROM runoff_votes WHERE round = ? AND cat_no = ? AND n = ? AND email = ?').bind(round, c, tie.open.n, user).first();
    tie.open.mine = v ? JSON.parse(v.json) : null;
  };
  const res = { r1: { ...R1, phase: p1, cands, dq: await ruledOut(env), mine: await mine(1), counted: await count(1) }, r2: { ...R2, phase: p2, mine: await mine(2), counted: await count(2) },
    maxPicks: MAX_PICKS, minSeen: MIN_SEEN, voterCount: voters(jurors).length, iAmObserver: !!(me && isObserver(me)), iAmVoter: !!(me && !isObserver(me)), iManage,
    myName: (me && me.name) || '', pledge: myPledge ? { signed: true, name: myPledge.signed_name, at: myPledge.at } : { signed: false },
    pledged: pl.filter(x => jurors.some(j => j.email === x.email)).map(x => ({ name: (jurors.find(j => j.email === x.email) || {}).name || x.name, at: x.at })),
    jurorCount: jurors.length, sealed: p2 === 'closed', now: new Date(nowOf(env)).toISOString() };
  if (p1 !== 'before' && p1 !== 'open') {
    for (const [c, r] of Object.entries(t1)) await myRunoff(1, r.tie, +c);
    res.r1.result = t1;
    res.r1.all = (await ballots(env, 1)).map(b => ({ name: nameOf(b.email), cat: b.cat_no, picks: b.b.picks || [], seen: b.b.seen || [] }));
    res.r2.short = plainShort(short);
  }
  if (p2 !== 'before' && p2 !== 'open') {
    const t2 = await tallyR2(env, short, jurors, p2, nameOf);
    for (const [c, r] of Object.entries(t2)) await myRunoff(2, r.tie, +c);
    res.r2.result = t2;
    res.r2.all = (await ballots(env, 2)).map(b => ({ name: nameOf(b.email), cat: b.cat_no, ranks: b.b.ranks || [], unseen: b.b.unseen || [], yn: b.b.yn || null, reason: b.b.reason || '', _own: b.email === user }));
  }
  await hideLanguages(env, res, user === admin);
  return res;
}

// Written reasons (winners vote) and discussion memos are shown to others only as a translation that has been
// checked by hand (table ballot_tr, ok = 1), in the reader's language, so the language a juror wrote in cannot
// hint at who they are. Until it is checked, others see "translation being checked". The writer sees their own
// text; the admin sees the original too, marked as not yet checked.
async function hideLanguages(env, res, isAdmin) {
  try { await env.DB.prepare('CREATE TABLE IF NOT EXISTS ballot_tr (text TEXT PRIMARY KEY, json TEXT, ok INTEGER NOT NULL DEFAULT 0, checked_at TEXT)').run(); } catch (e) {}
  let tm = new Map();
  try { tm = new Map(((await env.DB.prepare('SELECT text, json FROM ballot_tr WHERE ok = 1 AND json IS NOT NULL').all()).results || []).map(r => [r.text, JSON.parse(r.json)])); } catch (e) {}
  const fix = (o, key, own) => {
    const text = o[key]; if (!text) return;
    if (own) return;                                  // the writer's own words, unchanged
    const tr = tm.get(text);
    if (tr) { o[key] = ''; o[key + 'Tr'] = tr; return; }
    if (isAdmin) { o[key + 'Unchecked'] = true; return; }
    o[key] = ''; o[key + 'Pending'] = true;
  };
  for (const b of (res.r2 && res.r2.all) || []) { fix(b, 'reason', b._own); delete b._own; }
  for (const R of [res.r1, res.r2]) for (const r of Object.values((R && R.result) || {})) if (r && r.tie && r.tie.discussion) fix(r.tie.discussion, 'note', false);
}

// { op: 'pledge' } | { op: 'r1', cat, picks, seen } | { op: 'r2', cat, ranks, unseen, yn, reason }
// | { op: 'runoff_start', round, cat, hours } | { op: 'runoff_vote', round, cat, picks } | { op: 'discuss', round, cat, pick, note }
export async function voteAction(env, user, admin, body) {
  await ensureVote(env);
  const jurors = await jurorList(env), me = jurors.find(j => j.email === user);
  if (!me) return { error: 'not_juror' };
  const cat = Number(body.cat), now = new Date(nowOf(env)).toISOString();
  if (body.op !== 'pledge' && !(cat >= 1 && cat <= CATS)) return { error: 'bad_cat' };
  const nameOf = e => { const j = jurors.find(x => x.email === e); return (j && j.name) || '—'; };

  if (body.op === 'pledge') {   // "I have read the rules and will judge fairly" — signed once, cannot be withdrawn
    if (phase(env, R2) === 'closed') return { error: 'closed' };
    const name = clean(body.name, 60);
    if (!body.read || !body.agree) return { error: 'need_agree' };
    if (!name) return { error: 'need_name' };
    await env.DB.prepare('INSERT INTO pledges (email, name, signed_name, at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO NOTHING').bind(user, me.name || user, name, now).run();
    return { ok: true };
  }
  if (body.op === 'r1' || body.op === 'r2' || body.op === 'runoff_vote') {
    if (isObserver(me)) return { error: 'is_observer' };
    if (!(await env.DB.prepare('SELECT 1 FROM pledges WHERE email = ?').bind(user).first())) return { error: 'need_pledge' };
  }
  if (body.op === 'r1') {
    if (phase(env, R1) !== 'open') return { error: 'closed' };
    const cands = (await candidates(env))[cat] || [], ok = k => cands.some(f => f.k === k);
    const picks = [...new Set((Array.isArray(body.picks) ? body.picks : []).map(String))].filter(ok);
    const seen = [...new Set((Array.isArray(body.seen) ? body.seen : []).map(String))].filter(k => ok(k) && !picks.includes(k));
    if (picks.length > MAX_PICKS) return { error: 'too_many' };
    await env.DB.prepare('INSERT INTO ballots (round, email, cat_no, json, at) VALUES (1, ?, ?, ?, ?) ON CONFLICT(round, email, cat_no) DO UPDATE SET json = excluded.json, at = excluded.at')
      .bind(user, cat, JSON.stringify({ picks, seen }), now).run();
    return { ok: true };
  }
  const t1 = await tallyR1(env, await candidates(env), jurors, phase(env, R1), nameOf);
  if (body.op === 'r2') {
    if (phase(env, R2) !== 'open') return { error: 'closed' };
    const list = shortOf(t1)[cat] || [], size = list.length;
    if (list.pending) return { error: 'waiting' };
    if (!size) return { error: 'vacant' };
    const reason = clean(body.reason, 600);
    let b;
    if (size === 1) {
      if (!['yes', 'no', 'unseen'].includes(body.yn)) return { error: 'need_yn' };
      if (body.yn === 'no' && !reason) return { error: 'need_reason' };
      b = { yn: body.yn, reason: body.yn === 'unseen' ? '' : reason };
    } else {
      const unseen = [...new Set((Array.isArray(body.unseen) ? body.unseen : []).map(String))].filter(k => list.some(f => f.k === k));
      // a juror who saw only one nominee takes part in no head-to-head: nothing to rank, and saving abstains
      const seenN = size - unseen.length, need = seenN >= 2 ? Math.min(3, seenN) : 0, ranks = (Array.isArray(body.ranks) ? body.ranks : []).map(String);
      if (ranks.length !== need || new Set(ranks).size !== need || !ranks.every(k => list.some(f => f.k === k) && !unseen.includes(k))) return { error: 'bad_ranks' };
      if (need && !reason) return { error: 'need_reason' };
      b = { ranks, unseen, reason: need ? reason : '' };
    }
    await env.DB.prepare('INSERT INTO ballots (round, email, cat_no, json, at) VALUES (2, ?, ?, ?, ?) ON CONFLICT(round, email, cat_no) DO UPDATE SET json = excluded.json, at = excluded.at')
      .bind(user, cat, JSON.stringify(b), now).run();
    return { ok: true };
  }
  // ---- ties: run-offs and the jury's discussion
  const round = Number(body.round);
  if (round !== 1 && round !== 2) return { error: 'bad_round' };
  const R = round === 1 ? R1 : R2, ph = phase(env, R);
  const tally = round === 1 ? t1 : await tallyR2(env, shortOf(t1), jurors, ph, nameOf);
  const tie = tally[cat] && tally[cat].tie;
  if (!tie) return { error: 'no_tie' };
  if (body.op === 'runoff_vote') {
    if (ph !== 'tie' || !tie.open) return { error: 'closed' };
    if (tie.open.notYet) return { error: 'not_yet' };
    const picks = [...new Set((Array.isArray(body.picks) ? body.picks : []).map(String))].filter(k => tie.open.films.includes(k));
    if (picks.length > tie.open.slots) return { error: 'too_many' };
    await env.DB.prepare('INSERT INTO runoff_votes (round, cat_no, n, email, json, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(round, cat_no, n, email) DO UPDATE SET json = excluded.json, at = excluded.at')
      .bind(round, cat, tie.open.n, user, JSON.stringify({ picks }), now).run();
    return { ok: true };
  }
  if (!(user === admin || rolesOf(me).some(r => MANAGERS.includes(r)))) return { error: 'not_allowed' };
  if (!tie.unresolved) return { error: 'already' };
  if (tie.open) return { error: 'runoff_open' };
  if (body.op === 'runoff_start') {
    if (ph !== 'tie') return { error: 'closed' };
    // run-offs run over fixed hours, whenever they are started (R.slots): the first in the first slot, a second in
    // the next. Started before a slot opens, the run-off opens when it does. No slot left: closed (then the meeting).
    const slot = R.slots.slice(tie.history.length).find(([, b]) => nowOf(env) < Date.parse(b));
    if (!slot) return { error: 'closed' };
    const end = Date.parse(slot[1]);
    const n = (tie.history.length ? tie.history[tie.history.length - 1].n : 1) + 1;   // the first run-off is "vote no. 2"
    await env.DB.prepare('INSERT INTO runoffs (round, cat_no, n, films, slots, starts, ends, by_email, by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(round, cat, n, JSON.stringify(tie.pending), tie.need, new Date(Date.parse(slot[0])).toISOString(), new Date(end).toISOString(), user, me.name || user).run();
    return { ok: true };
  }
  if (body.op === 'discuss') {
    const until = round === 1 ? R1.tie : R2.tie;
    if (ph === 'before' || ph === 'open' || nowOf(env) > Date.parse(until)) return { error: 'closed' };
    const note = clean(body.note, 3000);
    if (!note) return { error: 'need_note' };
    const pick = [...new Set((Array.isArray(body.pick) ? body.pick : []).map(String))].filter(k => tie.pending.includes(k));
    if (pick.length !== tie.need) return { error: 'bad_pick' };
    await env.DB.prepare('INSERT INTO discussions (round, cat_no, json, note, by_email, by_name, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(round, cat, JSON.stringify(pick), note, user, me.name || user, now).run();
    return { ok: true };
  }
  return { error: 'bad_op' };
}

// For the public site: the shortlist per award, announced on 12/27 0:00 (after the tie day). Titles only, sorted by title;
// no votes, no viewers, no names. An award still being settled on the tie day says so (and how many places are left).
export async function publicShortlist(env) {
  await ensureVote(env);
  const p1 = phase(env, R1);
  if (p1 !== 'closed') return { phase: p1, announce: R1.tie };   // published at 12/27 0:00, after the tie day, ties or not
  const jurors = await jurorList(env);
  const t1 = await tallyR1(env, await candidates(env), jurors, p1, () => '');
  const cats = {};
  for (const [c, r] of Object.entries(t1)) {
    const films = r.shortlist.map(f => ({ title: f.title, orig: f.orig || '' })).sort((a, b) => a.title.localeCompare(b.title, 'ja'));
    const pending = !!(r.tie && r.tie.unresolved);
    cats[c] = { films, pending, left: pending ? r.tie.need : 0, vacant: !films.length && !pending };
  }
  // the winners, once the winners vote and its tie day are over (published 12/31 0:00): titles only, never counts or names
  const p2 = phase(env, R2);
  if (p2 === 'closed') {
    const t2 = await tallyR2(env, shortOf(t1), jurors, p2, () => '');
    for (const [c, r] of Object.entries(t2)) if (cats[c]) {
      cats[c].winner = r && r.winner ? r.winner.title : null;
      cats[c].noAward = !(r && r.winner);
    }
    return { phase: p1, results: true, end: R1.end, tieDay: R1.tie, cats };
  }
  return { phase: p1, end: R1.end, tieDay: R1.tie, cats };
}
