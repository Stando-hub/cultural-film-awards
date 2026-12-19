// Shortlist vote (round 1) and final vote (round 2) for the jury page.
// Round 1: for each film a juror marks "should be nominated" (up to 5 per award), "seen, not for nomination" or "not seen".
//          A film is shortlisted when at least MIN_SEEN jurors have seen it and more than half of those who saw it
//          want it nominated; if more than 5 pass, the 5 with most votes; a tie at 5th is decided by the chair.
// Round 2: jurors may mark nominees "not seen" and rank only the films they saw — 3–5 nominees: top 3 (3-2-1 points);
//          2 → 2-1; 1 → agree / disagree / not seen (more than half of those voting must agree).
//          The first choice needs a short reason (with 1 nominee, a "disagree" needs one).
//          Ties: most first places, then the chair. During voting a juror sees only their own ballot.
// When the chair nominated one of the films in a tie, any advisor who did not nominate them decides.
import { nk } from './enrich.js';
import { same, nominatorsOf, jurorList, isObserver, isAdvisor, isGuest } from './elig.js';

export const R1 = { start: '2026-12-21T00:00:00+09:00', end: '2026-12-26T20:59:59+09:00', decide: '2026-12-26T23:59:59+09:00' };
export const R2 = { start: '2026-12-27T00:00:00+09:00', end: '2026-12-30T23:59:59+09:00', decide: '2026-12-31T23:59:59+09:00' };
export const MAX_PICKS = 5;
export const MIN_SEEN = 2, MIN_SEEN_GUEST = 3;   // 3 once an invited guest juror has voted in round 1
const CATS = 8;
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const nowOf = env => (env.VOTE_NOW ? Date.parse(env.VOTE_NOW) : Date.now());   // VOTE_NOW: tests only
const phase = (env, r) => { const n = nowOf(env); return n < Date.parse(r.start) ? 'before' : n <= Date.parse(r.end) ? 'open' : n <= Date.parse(r.decide) ? 'deciding' : 'closed'; };

export async function ensureVote(env) {
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS ballots (round INTEGER NOT NULL, email TEXT NOT NULL, cat_no INTEGER NOT NULL, json TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (round, email, cat_no))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS pledges (email TEXT PRIMARY KEY, name TEXT NOT NULL, signed_name TEXT NOT NULL, at TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS ballot_ties (round INTEGER NOT NULL, cat_no INTEGER NOT NULL, json TEXT NOT NULL, by_email TEXT, by_name TEXT, note TEXT, at TEXT NOT NULL, PRIMARY KEY (round, cat_no))'),
  ]);
}

// every film nominated for each award (jury page + recommendation letters), minus films ruled not eligible
export async function candidates(env) {
  const rows = [];
  const ents = (await env.DB.prepare('SELECT cat_no, film, film_orig, created_at FROM entries WHERE deleted_at IS NULL ORDER BY created_at').all()).results || [];
  let lets = []; try { lets = (await env.DB.prepare('SELECT cat_no, film_jp, film_orig FROM nominations ORDER BY id').all()).results || []; } catch (e) {}
  for (const l of lets) rows.push({ cat: l.cat_no, title: l.film_jp, orig: l.film_orig || '', letter: true });
  for (const e of ents) rows.push({ cat: e.cat_no, title: e.film, orig: e.film_orig || '', letter: false });
  let dq = []; try { dq = ((await env.DB.prepare("SELECT k FROM elig WHERE status = 'disqualified'").all()).results || []).map(r => r.k); } catch (e) {}
  const out = {};
  for (let c = 1; c <= CATS; c++) out[c] = [];
  for (const r of rows) {
    if (!r.title || !out[r.cat]) continue;
    const k = nk(r.title);
    if (dq.some(d => same(d, k))) continue;
    const list = out[r.cat];
    const hit = list.find(x => same(x.k, k));
    if (hit) { if (!hit.orig && r.orig) hit.orig = r.orig; continue; }
    list.push({ k, title: r.title, orig: r.orig });
  }
  return out;
}

const voters = jurors => jurors.filter(j => !isObserver(j));
async function ballots(env, round) {
  const rows = (await env.DB.prepare('SELECT email, cat_no, json, at FROM ballots WHERE round = ?').bind(round).all()).results || [];
  return rows.map(r => ({ ...r, b: JSON.parse(r.json) }));
}
async function ties(env, round) {
  const rows = (await env.DB.prepare('SELECT * FROM ballot_ties WHERE round = ?').bind(round).all()).results || [];
  return Object.fromEntries(rows.map(r => [r.cat_no, { ...r, pick: JSON.parse(r.json) }]));
}

// who settles a tie: the chair, unless the chair nominated one of the tied films; then any advisor who nominated none of them
async function deciders(env, tied, jurors, admin) {
  const noms = new Set();
  for (const f of tied) for (const n of await nominatorsOf(env, f.k, jurors)) if (n.email) noms.add(n.email);
  if (admin && !noms.has(admin)) return { who: 'chair', emails: [admin] };
  return { who: 'advisor', emails: jurors.filter(j => isAdvisor(j) && j.email !== admin && !noms.has(j.email)).map(j => j.email) };
}

// round 1 result for each award
export async function tallyR1(env, cands, jurors, admin) {
  const bs = await ballots(env, 1), tz = await ties(env, 1), vs = new Set(voters(jurors).map(j => j.email));
  const guests = new Set(jurors.filter(j => isGuest(j) && !isObserver(j)).map(j => j.email));
  const guestVoted = bs.some(b => guests.has(b.email)), minSeen = guestVoted ? MIN_SEEN_GUEST : MIN_SEEN;
  const out = {};
  for (let c = 1; c <= CATS; c++) {
    const mine = bs.filter(b => b.cat_no === c && vs.has(b.email));
    const n = mine.length;
    const films = (cands[c] || []).map(f => {
      const votes = mine.filter(b => (b.b.picks || []).includes(f.k)).length, seen = votes + mine.filter(b => (b.b.seen || []).includes(f.k)).length;
      return { ...f, votes, seen, need: Math.floor(seen / 2) + 1, pass: seen >= minSeen && votes > seen / 2 };
    }).sort((a, b) => b.votes - a.votes || b.seen - a.seen);
    const pass = films.filter(f => f.pass), need = minSeen;
    let shortlist = pass, tie = null;
    if (pass.length > MAX_PICKS) {
      const cut = pass[MAX_PICKS - 1].votes, above = pass.filter(f => f.votes > cut), at = pass.filter(f => f.votes === cut);
      if (above.length + at.length > MAX_PICKS) {
        const slots = MAX_PICKS - above.length, t = tz[c];
        tie = { slots, films: at.map(f => ({ k: f.k, title: f.title, votes: f.votes })), decided: t ? t.pick : null, by: t ? t.by_name : null, note: t ? t.note : null, ...(await deciders(env, at, jurors, admin)) };
        shortlist = t ? above.concat(at.filter(f => t.pick.includes(f.k))) : above;
      } else shortlist = pass.slice(0, MAX_PICKS);
    }
    out[c] = { voters: n, minSeen, guestVoted, films, shortlist: shortlist.map(f => ({ k: f.k, title: f.title, orig: f.orig || '', votes: f.votes, seen: f.seen })), tie };
  }
  return out;
}

// round 2 result for each award
export async function tallyR2(env, short, jurors, admin) {
  const bs = await ballots(env, 2), tz = await ties(env, 2), vs = new Set(voters(jurors).map(j => j.email));
  const out = {};
  for (let c = 1; c <= CATS; c++) {
    const list = (short[c] || []), size = list.length, mine = bs.filter(b => b.cat_no === c && vs.has(b.email));
    if (!size) { out[c] = { size, voters: 0, vacant: true }; continue; }
    if (size === 1) {
      const cast = mine.filter(b => b.b.yn === 'yes' || b.b.yn === 'no'), yes = cast.filter(b => b.b.yn === 'yes').length, n = cast.length;
      out[c] = { size, voters: n, yes, no: n - yes, need: Math.floor(n / 2) + 1, winner: n && yes > n / 2 ? list[0] : null, vacant: !(n && yes > n / 2) };
      continue;
    }
    const pts = size >= 3 ? [3, 2, 1] : [2, 1];
    const films = list.map(f => {
      let score = 0, firsts = 0;
      for (const b of mine) { const i = (b.b.ranks || []).indexOf(f.k); if (i >= 0) { score += pts[i] || 0; if (i === 0) firsts++; } }
      return { ...f, score, firsts, seen: mine.filter(b => !(b.b.unseen || []).includes(f.k)).length };
    }).sort((a, b) => b.score - a.score || b.firsts - a.firsts);
    const top = films[0], level = films.filter(f => f.score === top.score && f.firsts === top.firsts);
    let winner = mine.length && top.score ? top : null, tie = null;
    if (winner && level.length > 1) {
      const t = tz[c];
      tie = { films: level.map(f => ({ k: f.k, title: f.title, score: f.score, firsts: f.firsts })), decided: t ? t.pick[0] : null, by: t ? t.by_name : null, note: t ? t.note : null, ...(await deciders(env, level, jurors, admin)) };
      winner = t ? level.find(f => f.k === t.pick[0]) : null;
    }
    out[c] = { size, voters: mine.length, films, winner, tie, vacant: !mine.length || !films[0].score };
  }
  return out;
}

async function pledges(env) { return (await env.DB.prepare('SELECT email, name, signed_name, at FROM pledges ORDER BY at').all()).results || []; }

export async function voteView(env, user, admin) {
  await ensureVote(env);
  const jurors = await jurorList(env), me = jurors.find(j => j.email === user);
  const pl = await pledges(env), myPledge = pl.find(x => x.email === user);
  const p1 = phase(env, R1), p2 = phase(env, R2);
  const cands = await candidates(env);
  const t1 = await tallyR1(env, cands, jurors, admin);
  const short = Object.fromEntries(Object.entries(t1).map(([c, r]) => [c, r.shortlist]));
  const mine1 = Object.fromEntries((await ballots(env, 1)).filter(b => b.email === user).map(b => [b.cat_no, b.b]));
  const mine2 = Object.fromEntries((await ballots(env, 2)).filter(b => b.email === user).map(b => [b.cat_no, b.b]));
  const nameOf = e => { const j = jurors.find(x => x.email === e); return (j && j.name) || '—'; };
  const count = async round => {   // how many jurors have voted, per award (no contents)
    const rows = (await env.DB.prepare('SELECT cat_no, COUNT(*) n FROM ballots WHERE round = ? GROUP BY cat_no').bind(round).all()).results || [];
    return Object.fromEntries(rows.map(r => [r.cat_no, r.n]));
  };
  const res = { r1: { ...R1, phase: p1, cands, mine: mine1, counted: await count(1) }, r2: { ...R2, phase: p2, mine: mine2, counted: await count(2) },
    maxPicks: MAX_PICKS, minSeen: MIN_SEEN, voterCount: voters(jurors).length, iAmObserver: !!(me && isObserver(me)), iAmVoter: !!(me && !isObserver(me)),
    myName: (me && me.name) || '', pledge: myPledge ? { signed: true, name: myPledge.signed_name, at: myPledge.at } : { signed: false },
    pledged: pl.filter(x => jurors.some(j => j.email === x.email)).map(x => ({ name: (jurors.find(j => j.email === x.email) || {}).name || x.name, at: x.at })),
    jurorCount: jurors.length, sealed: phase(env, R2) === 'closed' };
  // round 1 results (and everyone's ballots) only once round 1 has closed
  if (p1 !== 'before' && p1 !== 'open') {
    res.r1.result = t1;
    res.r1.all = (await ballots(env, 1)).map(b => ({ name: nameOf(b.email), cat: b.cat_no, picks: b.b.picks || [], seen: b.b.seen || [] }));
    for (const r of Object.values(t1)) if (r.tie) { r.tie.iDecide = r.tie.emails.includes(user) && p1 === 'deciding' && !r.tie.decided; r.tie.deciderNames = r.tie.emails.map(nameOf); delete r.tie.emails; }
    res.r2.short = short;
  }
  if (p2 !== 'before' && p2 !== 'open') {
    const t2 = await tallyR2(env, short, jurors, admin);
    for (const r of Object.values(t2)) if (r.tie) { r.tie.iDecide = r.tie.emails.includes(user) && p2 === 'deciding' && !r.tie.decided; r.tie.deciderNames = r.tie.emails.map(nameOf); delete r.tie.emails; }
    res.r2.result = t2;
    res.r2.all = (await ballots(env, 2)).map(b => ({ name: nameOf(b.email), cat: b.cat_no, ranks: b.b.ranks || [], unseen: b.b.unseen || [], yn: b.b.yn || null, reason: b.b.reason || '' }));
  }
  return res;
}

// { op: 'r1', cat, picks:[k…] } | { op: 'r2', cat, ranks:[k…], yn, reason } | { op: 'tie', round, cat, pick:[k…], note }
export async function voteAction(env, user, admin, body) {
  await ensureVote(env);
  const jurors = await jurorList(env), me = jurors.find(j => j.email === user);
  if (!me) return { error: 'not_juror' };
  const cat = Number(body.cat);
  const now = new Date(nowOf(env)).toISOString();
  if (body.op !== 'pledge' && !(cat >= 1 && cat <= CATS)) return { error: 'bad_cat' };
  if (body.op === 'pledge') {   // "I have read the rules and will judge fairly" — signed once, cannot be withdrawn
    if (phase(env, R2) === 'closed') return { error: 'closed' };
    const signed = clean(body.name, 60);
    if (!body.read || !body.agree) return { error: 'need_agree' };
    if (!signed) return { error: 'need_name' };
    await env.DB.prepare('INSERT INTO pledges (email, name, signed_name, at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO NOTHING').bind(user, me.name || user, signed, now).run();
    return { ok: true };
  }
  if (body.op === 'r1' || body.op === 'r2') {
    if (isObserver(me)) return { error: 'is_observer' };
    if (!(await env.DB.prepare('SELECT 1 FROM pledges WHERE email = ?').bind(user).first())) return { error: 'need_pledge' };
    if (body.op === 'r1') {
      if (phase(env, R1) !== 'open') return { error: 'closed' };
      const cands = (await candidates(env))[cat] || [];
      const ok = k => cands.some(f => f.k === k);
      const picks = [...new Set((Array.isArray(body.picks) ? body.picks : []).map(String))].filter(ok);
      const seen = [...new Set((Array.isArray(body.seen) ? body.seen : []).map(String))].filter(k => ok(k) && !picks.includes(k));
      if (picks.length > MAX_PICKS) return { error: 'too_many' };
      await env.DB.prepare('INSERT INTO ballots (round, email, cat_no, json, at) VALUES (1, ?, ?, ?, ?) ON CONFLICT(round, email, cat_no) DO UPDATE SET json = excluded.json, at = excluded.at')
        .bind(user, cat, JSON.stringify({ picks, seen }), now).run();
      return { ok: true };
    }
    if (phase(env, R2) !== 'open') return { error: 'closed' };
    const t1 = await tallyR1(env, await candidates(env), jurors, admin), list = t1[cat].shortlist, size = list.length;
    if (!size) return { error: 'vacant' };
    const reason = clean(body.reason, 600);
    let b;
    if (size === 1) {
      if (!['yes', 'no', 'unseen'].includes(body.yn)) return { error: 'need_yn' };
      if (body.yn === 'no' && !reason) return { error: 'need_reason' };
      b = { yn: body.yn, reason: body.yn === 'unseen' ? '' : reason };
    } else {
      const unseen = [...new Set((Array.isArray(body.unseen) ? body.unseen : []).map(String))].filter(k => list.some(f => f.k === k));
      const need = Math.min(3, size - unseen.length), ranks = (Array.isArray(body.ranks) ? body.ranks : []).map(String);
      if (ranks.length !== need || new Set(ranks).size !== need || !ranks.every(k => list.some(f => f.k === k) && !unseen.includes(k))) return { error: 'bad_ranks' };
      if (need && !reason) return { error: 'need_reason' };
      b = { ranks, unseen, reason: need ? reason : '' };
    }
    await env.DB.prepare('INSERT INTO ballots (round, email, cat_no, json, at) VALUES (2, ?, ?, ?, ?) ON CONFLICT(round, email, cat_no) DO UPDATE SET json = excluded.json, at = excluded.at')
      .bind(user, cat, JSON.stringify(b), now).run();
    return { ok: true };
  }
  if (body.op === 'tie') {
    const round = Number(body.round), note = clean(body.note, 400);
    if (round !== 1 && round !== 2) return { error: 'bad_round' };
    if (phase(env, round === 1 ? R1 : R2) !== 'deciding') return { error: 'closed' };
    if (!note) return { error: 'need_note' };
    const cands = await candidates(env), t1 = await tallyR1(env, cands, jurors, admin);
    const r = round === 1 ? t1[cat] : (await tallyR2(env, Object.fromEntries(Object.entries(t1).map(([c, x]) => [c, x.shortlist])), jurors, admin))[cat];
    if (!r || !r.tie) return { error: 'no_tie' };
    if (r.tie.decided) return { error: 'already' };
    if (!r.tie.emails.includes(user)) return { error: 'not_allowed' };
    const want = round === 1 ? r.tie.slots : 1;
    const pick = [...new Set((Array.isArray(body.pick) ? body.pick : []).map(String))].filter(k => r.tie.films.some(f => f.k === k));
    if (pick.length !== want) return { error: 'bad_pick' };
    await env.DB.prepare('INSERT INTO ballot_ties (round, cat_no, json, by_email, by_name, note, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(round, cat, JSON.stringify(pick), user, me.name || user, note, now).run();
    return { ok: true };
  }
  return { error: 'bad_op' };
}
