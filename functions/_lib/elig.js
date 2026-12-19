// Eligibility check. Two kinds:
//  · 'date'  — released in Japan outside the award period: a fact, so no vote. One juror proposes with the date, any other
//              juror checks it and confirms (or rejects it as a wrong date). Open until LOCK.
//  · 'other' — inside the period but not suited to the award: decided by a jury vote, as below.
// One juror proposes it (with a reason); that proposal counts as one vote for. Every other registered juror may vote,
// except the film's nominators (conflict of interest). More than half of the eligible voters voting "for" disqualifies the
// film; once that can no longer happen, it stays eligible. Voting closes at VOTE_END, before the shortlist vote opens;
// a proposal that has not reached a majority by then fails, and the film stays eligible.
// Everything locks at LOCK. Every step is kept in elig_log. Decisions apply to the film in every award.
import { nk } from './enrich.js';

export const PERIOD = { from: '2025-12-01', to: '2026-11-30' };
export const VOTE_END = '2026-12-20T20:59:59+09:00';   // three hours before the record closes
export const LOCK = '2026-12-20T23:59:59+09:00';     // all settled before the shortlist vote opens (12/21 00:00)

export const same = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a)));
const nameKey = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s・·.\-_]/g, '');
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export async function ensureElig(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS elig (k TEXT PRIMARY KEY, title TEXT NOT NULL, status TEXT NOT NULL,
      kind TEXT, release TEXT, note TEXT, proposed_by TEXT, proposed_name TEXT, proposed_at TEXT,
      second_by TEXT, second_name TEXT, second_at TEXT, decided_at TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS elig_log (id INTEGER PRIMARY KEY AUTOINCREMENT, k TEXT NOT NULL, title TEXT,
      action TEXT NOT NULL, who_email TEXT, who_name TEXT, note TEXT, at TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS elig_votes (k TEXT NOT NULL, email TEXT NOT NULL, name TEXT, vote TEXT NOT NULL, note TEXT, at TEXT NOT NULL, PRIMARY KEY (k, email))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS elig_config (key TEXT PRIMARY KEY, value TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS juror_roles (email TEXT PRIMARY KEY, role TEXT, role2 TEXT, updated_at TEXT)`),
  ]);
}

// films finally marked "not eligible", for the public list (no names)
export async function disqualified(env) {
  try {
    await ensureElig(env);
    const rows = (await env.DB.prepare("SELECT k, title, kind, release, note, decided_at FROM elig WHERE status = 'disqualified'").all()).results || [];
    return rows.map(r => ({ k: r.k, title: r.title, kind: r.kind, release: r.release || '', note: r.kind === 'other' ? (r.note || '') : '', at: (r.decided_at || '').slice(0, 10) }));
  } catch (e) { return []; }
}

// everyone who nominated this film (jury form + recommendation letters), with their juror email when they are registered
export async function nominatorsOf(env, k, jurors) {
  const out = [];
  const add = (name, email) => { if (!out.some(o => (email && o.email === email) || (!email && o.name === name))) out.push({ name, email: email || null }); };
  const ents = (await env.DB.prepare('SELECT e.email, COALESCE(NULLIF(e.name, \'\'), j.name, e.email) AS name, e.film FROM entries e LEFT JOIN judges j ON j.email = e.email WHERE e.deleted_at IS NULL').all()).results || [];
  for (const e of ents) if (same(nk(e.film), k)) add(e.name, e.email);
  let lets = [];
  try { lets = (await env.DB.prepare('SELECT n.film_jp, l.nominator FROM nominations n JOIN letters l ON l.id = n.letter_id').all()).results || []; } catch (e) {}
  for (const l of lets) if (same(nk(l.film_jp), k)) {
    const lk = nameKey(l.nominator);
    const j = jurors.find(x => { const jk = nameKey(x.name); return jk && lk && (jk === lk || (jk.length >= 3 && lk.length >= 3 && (jk.includes(lk) || lk.includes(jk)))); });
    add(l.nominator, j ? j.email : null);
  }
  return out;
}

// titles the chair can tick for each juror (several allowed); stored comma-separated in juror_roles.role
// role = duty in this year's jury (temporary; sets what the system allows), role2 = title in the 文化評価委員会 (shown, and counts for advisors)
export const ROLES = ['supreme_advisor', 'president', 'juror', 'guest_juror', 'secretariat_head', 'secretariat_acting', 'observer'];
export const TITLES = ['representative', 'supreme_advisor', 'standing_advisor', 'secretary_general', 'ethics_chair', 'secretariat_head'];
const rolesOf = j => String((j && j.role) || '').split(',').filter(Boolean);
const titlesOf = j => String((j && j.role2) || '').split(',').filter(Boolean);
export const isObserver = j => rolesOf(j).includes('observer');
export const isGuest = j => rolesOf(j).includes('guest_juror');
// the eligibility check is the committee's own business: observers and guest jurors take no part and are not counted
const outOfElig = j => isObserver(j) || isGuest(j);
export async function jurorList(env) {
  return (await env.DB.prepare('SELECT j.email, COALESCE(g.name, j.name) AS name, r.role, r.role2 FROM jurors j LEFT JOIN judges g ON g.email = j.email LEFT JOIN juror_roles r ON r.email = j.email').all()).results || [];
}
// advisors: the jury's 最高顧問, and anyone who is 最高顧問 or 常任顧問 of the committee
export const isAdvisor = j => rolesOf(j).includes('supreme_advisor') || titlesOf(j).some(r => r === 'supreme_advisor' || r === 'standing_advisor');
export async function getAdvisors(env) {
  try { return (await jurorList(env)).filter(isAdvisor).map(j => j.email); } catch (e) { return []; }
}
// the chair sets a juror's titles (several allowed)
export async function setRole(env, user, admin, body) {
  await ensureElig(env);
  if (!admin || user !== admin) return { error: 'not_allowed' };
  const email = String(body.email || '').trim().slice(0, 200);
  const jurors = await jurorList(env);
  if (!jurors.some(j => j.email === email)) return { error: 'not_found' };
  const pick = (list, v) => list.filter(r => (Array.isArray(v) ? v : []).includes(r)).join(',') || null;
  const cur = await env.DB.prepare('SELECT role, role2 FROM juror_roles WHERE email = ?').bind(email).first() || {};
  const role = 'roles' in body ? pick(ROLES, body.roles) : (cur.role || null);
  const role2 = 'titles' in body ? pick(TITLES, body.titles) : (cur.role2 || null);
  await env.DB.prepare('INSERT INTO juror_roles (email, role, role2, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET role = excluded.role, role2 = excluded.role2, updated_at = excluded.updated_at')
    .bind(email, role, role2, new Date().toISOString()).run();
  return { ok: true };
}

// the state of one proposal: votes, who may vote, how many are needed, who decides after voting closes
async function stateOf(env, row, jurors, admin, advisors) {
  const noms = await nominatorsOf(env, row.k, jurors);
  const nomEmails = new Set(noms.map(n => n.email).filter(Boolean));
  const voters = jurors.filter(j => !nomEmails.has(j.email) && !outOfElig(j));
  const votes = ((await env.DB.prepare('SELECT email, name, vote, note, at FROM elig_votes WHERE k = ? ORDER BY at').bind(row.k).all()).results || [])
    .filter(v => !nomEmails.has(v.email) && voters.some(j => j.email === v.email));
  const yes = votes.filter(v => v.vote === 'yes').length, no = votes.filter(v => v.vote === 'no').length;
  const eligible = voters.length, need = Math.floor(eligible / 2) + 1;
  const chairConflict = !!admin && (nomEmails.has(admin) || row.proposed_by === admin);
  const decider = chairConflict ? 'advisor' : 'chair';
  // when the chair has a conflict, any advisor without a conflict of their own may decide
  const deciders = chairConflict ? (advisors || []).filter(e => e !== admin && !nomEmails.has(e) && e !== row.proposed_by) : (admin ? [admin] : []);
  return { noms, nomEmails, votes, yes, no, eligible, need, decider, deciders };
}

// one row for the jury page
export async function eligView(env, user, admin) {
  await ensureElig(env);
  const jurors = await jurorList(env), advisors = jurors.filter(isAdvisor).map(j => j.email);
  const rows = (await env.DB.prepare('SELECT * FROM elig').all()).results || [];
  const now = Date.now(), votingOpen = now <= Date.parse(VOTE_END), locked = now > Date.parse(LOCK);
  if (!votingOpen) for (const r of rows.filter(x => x.status === 'voting')) {   // no majority by the deadline: the film stays eligible
    await env.DB.batch([env.DB.prepare("UPDATE elig SET status = 'kept', decided_at = ? WHERE k = ? AND status = 'voting'").bind(VOTE_END, r.k),
      env.DB.prepare('INSERT INTO elig_log (k, title, action, who_email, who_name, note, at) VALUES (?, ?, ?, NULL, ?, ?, ?)').bind(r.k, r.title, 'deadline_keep', '—', null, new Date().toISOString())]);
    r.status = 'kept'; r.decided_at = VOTE_END;
  }
  const out = [];
  for (const r of rows) {
    const base = { k: r.k, title: r.title, status: r.status, kind: r.kind, release: r.release, note: r.note, proposed_name: r.proposed_name, proposed_at: r.proposed_at,
      second_name: r.second_name, decided_at: r.decided_at, mine: r.proposed_by === user };
    if (r.status === 'confirm') {
      // any registered juror other than the proposer (and not an observer) may confirm
      const can = jurors.filter(j => j.email !== r.proposed_by && !outOfElig(j));
      out.push({ ...base, canConfirm: can.map(j => j.name || j.email), iCanConfirm: can.some(j => j.email === user) && !locked });
      continue;
    }
    if (r.status !== 'voting') { out.push(base); continue; }
    const s = await stateOf(env, r, jurors, admin, advisors);
    const mv = s.votes.find(v => v.email === user);
    const voted = new Set(s.votes.map(v => v.email));
    const waiting = jurors.filter(j => !s.nomEmails.has(j.email) && !outOfElig(j) && !voted.has(j.email));
    const nameOf = e => { const j = jurors.find(x => x.email === e); return (j && j.name) || e; };
    out.push({ ...base, noms: s.noms.map(n => n.name), iAmNominator: s.nomEmails.has(user), myVote: mv ? mv.vote : null,
      votes: s.votes.map(v => ({ name: v.name, vote: v.vote, note: v.note, at: v.at, proposer: v.email === r.proposed_by })),
      yes: s.yes, no: s.no, eligible: s.eligible, need: s.need, decider: s.decider, iDecide: s.deciders.includes(user), noDecider: !s.deciders.length,
      needsDecision: !votingOpen, waiting: waiting.map(j => j.name || j.email), deciderNames: s.deciders.map(nameOf),
      iShouldVote: votingOpen && !locked && waiting.some(j => j.email === user) });
  }
  const advisorNames = jurors.filter(isAdvisor).map(j => j.name || j.email);
  const me = jurors.find(j => j.email === user);
  return { elig: out, voteEnd: VOTE_END, lock: LOCK, votingOpen, locked, advisorNames, iAmObserver: !!(me && outOfElig(me)) };
}

// body: { action: 'elig', op, title, kind?, release?, note?, vote?, email? }
export async function eligAction(env, user, admin, body) {
  await ensureElig(env);
  const isAdmin = !!admin && user === admin;
  const now = new Date().toISOString(), t = Date.now();
  if (t > Date.parse(LOCK)) return { error: 'locked' };
  const op = body.op;
  const jurors = await jurorList(env);
  const me = jurors.find(j => j.email === user);
  const myName = (me && me.name) || user;
  const note = String(body.note ?? '').replace(/\u0000/g, '').trim().slice(0, 1000);

  const title = clean(body.title, 200), k = nk(title);
  if (!k) return { error: 'no_title' };
  const row = await env.DB.prepare('SELECT * FROM elig WHERE k = ?').bind(k).first();
  const log = (action, n) => env.DB.prepare('INSERT INTO elig_log (k, title, action, who_email, who_name, note, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(k, title, action, user, myName, n || null, now);
  const votingOpen = t <= Date.parse(VOTE_END);

  if (['propose', 'vote', 'confirm', 'reject'].includes(op) && me && outOfElig(me)) return { error: 'is_observer' };
  if (op === 'propose') {
    if (row && ['voting', 'confirm', 'disqualified'].includes(row.status)) return { error: 'exists' };
    const kind = body.kind === 'other' ? 'other' : 'date';
    if (kind === 'other') {
      if (!votingOpen) return { error: 'voting_closed' };
      const noms = await nominatorsOf(env, k, jurors);
      if (noms.some(n => n.email === user)) return { error: 'is_nominator' };
    }
    const release = kind === 'date' ? clean(body.release, 10) : '';
    if (kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(release)) return { error: 'need_date' };
    if (kind === 'date' && release >= PERIOD.from && release <= PERIOD.to) return { error: 'date_in_period' };
    if (!note && kind === 'other') return { error: 'need_note' };
    if (kind === 'date') {          // a date outside the period: no vote, another juror checks and confirms
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO elig (k, title, status, kind, release, note, proposed_by, proposed_name, proposed_at, second_by, second_name, second_at, decided_at)
          VALUES (?, ?, 'confirm', 'date', ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL)
          ON CONFLICT(k) DO UPDATE SET title = excluded.title, status = 'confirm', kind = 'date', release = excluded.release, note = excluded.note,
            proposed_by = excluded.proposed_by, proposed_name = excluded.proposed_name, proposed_at = excluded.proposed_at,
            second_by = NULL, second_name = NULL, second_at = NULL, decided_at = NULL`).bind(k, title, release, note || null, user, myName, now),
        env.DB.prepare('DELETE FROM elig_votes WHERE k = ?').bind(k),
        log('propose', release + (note ? ' · ' + note : '')),
      ]);
      return { ok: true, changed: false };
    }
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO elig (k, title, status, kind, release, note, proposed_by, proposed_name, proposed_at, second_by, second_name, second_at, decided_at)
        VALUES (?, ?, 'voting', ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL)
        ON CONFLICT(k) DO UPDATE SET title = excluded.title, status = 'voting', kind = excluded.kind, release = excluded.release, note = excluded.note,
          proposed_by = excluded.proposed_by, proposed_name = excluded.proposed_name, proposed_at = excluded.proposed_at,
          second_by = NULL, second_name = NULL, second_at = NULL, decided_at = NULL`).bind(k, title, kind, release || null, note, user, myName, now),
      env.DB.prepare('DELETE FROM elig_votes WHERE k = ?').bind(k),
      env.DB.prepare('INSERT INTO elig_votes (k, email, name, vote, note, at) VALUES (?, ?, ?, ?, ?, ?)').bind(k, user, myName, 'yes', null, now), // the proposal counts as a vote for
      log('propose', (release ? release + ' · ' : '') + note),
    ]);
    return await settle(env, k, title, jurors, admin);
  }
  // a flagged film checked and found fine (one juror is enough to clear a flag; it is logged)
  if (op === 'ok') {
    if (row && ['voting', 'confirm', 'disqualified'].includes(row.status)) return { error: 'exists' };
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO elig (k, title, status, note, proposed_by, proposed_name, proposed_at) VALUES (?, ?, 'ok', ?, ?, ?, ?)
        ON CONFLICT(k) DO UPDATE SET status = 'ok', note = excluded.note, proposed_by = excluded.proposed_by, proposed_name = excluded.proposed_name, proposed_at = excluded.proposed_at`)
        .bind(k, title, note || null, user, myName, now),
      log('ok', note),
    ]);
    return { ok: true, changed: false };
  }
  if (!row) return { error: 'not_found' };

  if (op === 'withdraw') {          // the proposer takes the proposal back while voting is open
    if (!((row.status === 'voting' && votingOpen) || row.status === 'confirm') || row.proposed_by !== user) return { error: 'not_allowed' };
    await env.DB.batch([env.DB.prepare('DELETE FROM elig WHERE k = ?').bind(k), env.DB.prepare('DELETE FROM elig_votes WHERE k = ?').bind(k), log('withdraw', note)]);
    return { ok: true, changed: false };
  }
  if (op === 'confirm' || op === 'reject') {   // a release date outside the period, checked by a second juror
    if (row.status !== 'confirm') return { error: 'not_allowed' };
    if (row.proposed_by === user) return { error: 'same_person' };
    if (op === 'reject' && !note) return { error: 'need_note' };
    const dq = op === 'confirm';
    await env.DB.batch([
      env.DB.prepare('UPDATE elig SET status = ?, second_by = ?, second_name = ?, second_at = ?, decided_at = ? WHERE k = ?').bind(dq ? 'disqualified' : 'ok', user, myName, now, now, k),
      log(dq ? 'date_confirm' : 'date_reject', note),
    ]);
    return { ok: true, changed: dq };
  }
  if (op === 'vote') {              // for (yes) or against (no); a vote can be changed until voting closes
    if (row.status !== 'voting') return { error: 'not_allowed' };
    if (!votingOpen) return { error: 'voting_closed' };
    if (row.proposed_by === user) return { error: 'is_proposer' };
    const noms = await nominatorsOf(env, k, jurors);
    if (noms.some(n => n.email === user)) return { error: 'is_nominator' };
    const v = body.vote === 'yes' ? 'yes' : body.vote === 'no' ? 'no' : null;
    if (!v) return { error: 'bad_vote' };
    if (v === 'no' && !note) return { error: 'need_note' };
    await env.DB.batch([
      env.DB.prepare('INSERT INTO elig_votes (k, email, name, vote, note, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(k, email) DO UPDATE SET vote = excluded.vote, note = excluded.note, name = excluded.name, at = excluded.at')
        .bind(k, user, myName, v, note || null, now),
      log(v === 'yes' ? 'vote_yes' : 'vote_no', note),
    ]);
    return await settle(env, k, title, jurors, admin);
  }
  if (op === 'decide') {            // no longer used: a proposal without a majority by the deadline simply fails
    return { error: 'closed' };
    if (row.status !== 'voting') return { error: 'not_allowed' };
    if (votingOpen) return { error: 'voting_open' };
    const s = await stateOf(env, row, jurors, admin, await getAdvisors(env));
    if (!s.deciders.length) return { error: 'no_advisor' };
    if (!s.deciders.includes(user)) return { error: 'not_allowed' };
    if (!note) return { error: 'need_note' };
    const dq = body.vote === 'yes';
    await env.DB.batch([
      env.DB.prepare('UPDATE elig SET status = ?, second_by = ?, second_name = ?, second_at = ?, decided_at = ? WHERE k = ?').bind(dq ? 'disqualified' : 'kept', user, myName, now, now, k),
      log((s.decider === 'advisor' ? 'advisor_' : 'chair_') + (dq ? 'disqualify' : 'keep'), note),
    ]);
    return { ok: true, changed: dq };
  }
  return { error: 'bad_op' };
}

// after a proposal or vote: decide as soon as the outcome is certain
async function settle(env, k, title, jurors, admin) {
  const row = await env.DB.prepare('SELECT * FROM elig WHERE k = ?').bind(k).first();
  if (!row || row.status !== 'voting') return { ok: true, changed: false };
  const s = await stateOf(env, row, jurors, admin, []);
  const now = new Date().toISOString();
  const logDecision = (action, n) => env.DB.prepare('INSERT INTO elig_log (k, title, action, who_email, who_name, note, at) VALUES (?, ?, ?, NULL, ?, ?, ?)').bind(k, title, action, '—', n, now);
  const tally = `${s.yes} / ${s.no} (${s.eligible}, ${s.need})`;
  if (s.yes >= s.need) {
    await env.DB.batch([env.DB.prepare("UPDATE elig SET status = 'disqualified', decided_at = ? WHERE k = ?").bind(now, k), logDecision('vote_disqualify', tally)]);
    return { ok: true, changed: true };
  }
  if (s.yes + (s.eligible - s.votes.length) < s.need) {   // even if everyone left voted for, it could not pass
    await env.DB.batch([env.DB.prepare("UPDATE elig SET status = 'kept', decided_at = ? WHERE k = ?").bind(now, k), logDecision('vote_keep', tally)]);
    return { ok: true, changed: false };
  }
  return { ok: true, changed: false };
}
