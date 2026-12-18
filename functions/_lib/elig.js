// Eligibility check: a film released in Japan outside the award period can be marked "not eligible".
// One juror proposes it (with a reason); a different juror must confirm. If another juror disagrees,
// the chair (JURY_ADMIN) decides. Every step is kept in elig_log. Decisions apply to the film in every award.
import { nk } from './enrich.js';

export const PERIOD = { from: '2025-12-01', to: '2026-11-30' };

export async function ensureElig(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS elig (k TEXT PRIMARY KEY, title TEXT NOT NULL, status TEXT NOT NULL,
      kind TEXT, release TEXT, note TEXT, proposed_by TEXT, proposed_name TEXT, proposed_at TEXT,
      second_by TEXT, second_name TEXT, second_at TEXT, decided_at TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS elig_log (id INTEGER PRIMARY KEY AUTOINCREMENT, k TEXT NOT NULL, title TEXT,
      action TEXT NOT NULL, who_email TEXT, who_name TEXT, note TEXT, at TEXT NOT NULL)`),
  ]);
}

// films that are finally "not eligible", for the public list (no names)
export async function disqualified(env) {
  try {
    await ensureElig(env);
    const rows = (await env.DB.prepare("SELECT k, title, kind, release, note, decided_at FROM elig WHERE status = 'disqualified'").all()).results || [];
    return rows.map(r => ({ k: r.k, title: r.title, kind: r.kind, release: r.release || '', note: r.kind === 'other' ? (r.note || '') : '', at: (r.decided_at || '').slice(0, 10) }));
  } catch (e) { return []; }
}

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// body: { action: 'elig', op, title, kind?, release?, note? }
export async function eligAction(env, user, isAdmin, body) {
  await ensureElig(env);
  const title = clean(body.title, 200), k = nk(title);
  if (!k) return { error: 'no_title' };
  const me = await env.DB.prepare('SELECT COALESCE(g.name, j.name) AS name FROM jurors j LEFT JOIN judges g ON g.email = j.email WHERE j.email = ?').bind(user).first();
  const myName = (me && me.name) || user;
  const now = new Date().toISOString();
  const row = await env.DB.prepare('SELECT * FROM elig WHERE k = ?').bind(k).first();
  const note = String(body.note ?? '').replace(/\u0000/g, '').trim().slice(0, 1000);
  const log = (action, n) => env.DB.prepare('INSERT INTO elig_log (k, title, action, who_email, who_name, note, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(k, title, action, user, myName, n || null, now);
  const op = body.op;

  if (op === 'propose') {
    if (row && ['proposed', 'disputed', 'disqualified'].includes(row.status)) return { error: 'exists' };
    const kind = body.kind === 'other' ? 'other' : 'date';
    const release = kind === 'date' ? clean(body.release, 10) : '';
    if (kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(release)) return { error: 'need_date' };
    if (kind === 'date' && release >= PERIOD.from && release <= PERIOD.to) return { error: 'date_in_period' };
    if (!note) return { error: 'need_note' };
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO elig (k, title, status, kind, release, note, proposed_by, proposed_name, proposed_at, second_by, second_name, second_at, decided_at)
        VALUES (?, ?, 'proposed', ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL)
        ON CONFLICT(k) DO UPDATE SET title = excluded.title, status = 'proposed', kind = excluded.kind, release = excluded.release, note = excluded.note,
          proposed_by = excluded.proposed_by, proposed_name = excluded.proposed_name, proposed_at = excluded.proposed_at,
          second_by = NULL, second_name = NULL, second_at = NULL, decided_at = NULL`).bind(k, title, kind, release || null, note, user, myName, now),
      log('propose', (release ? release + ' · ' : '') + note),
    ]);
    return { ok: true, changed: false };
  }
  // the checking juror can also mark a flagged film as fine (one person is enough to clear a flag; it is logged)
  if (op === 'ok') {
    if (row && ['proposed', 'disputed', 'disqualified'].includes(row.status)) return { error: 'exists' };
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO elig (k, title, status, note, proposed_by, proposed_name, proposed_at) VALUES (?, ?, 'ok', ?, ?, ?, ?)
        ON CONFLICT(k) DO UPDATE SET status = 'ok', note = excluded.note, proposed_by = excluded.proposed_by, proposed_name = excluded.proposed_name, proposed_at = excluded.proposed_at`)
        .bind(k, title, note || null, user, myName, now),
      log('ok', note),
    ]);
    return { ok: true, changed: false };
  }
  if (!row) return { error: 'not_found' };

  if (op === 'withdraw') {          // the proposer takes the proposal back before anyone decides
    if (row.status !== 'proposed' || row.proposed_by !== user) return { error: 'not_allowed' };
    await env.DB.batch([env.DB.prepare('DELETE FROM elig WHERE k = ?').bind(k), log('withdraw', note)]);
    return { ok: true, changed: false };
  }
  if (op === 'confirm') {           // a second, different juror agrees → not eligible
    const can = (row.status === 'proposed' && row.proposed_by !== user) || (row.status === 'disputed' && isAdmin);
    if (!can) return { error: row.proposed_by === user ? 'same_person' : 'not_allowed' };
    await env.DB.batch([
      env.DB.prepare("UPDATE elig SET status = 'disqualified', second_by = ?, second_name = ?, second_at = ?, decided_at = ? WHERE k = ?").bind(user, myName, now, now, k),
      log(row.status === 'disputed' ? 'chair_disqualify' : 'confirm', note),
    ]);
    return { ok: true, changed: true };
  }
  if (op === 'keep') {              // a different juror disagrees → the chair decides; the chair's "keep" is final
    if (row.status === 'proposed' && row.proposed_by !== user) {
      if (isAdmin) {
        await env.DB.batch([env.DB.prepare("UPDATE elig SET status = 'kept', second_by = ?, second_name = ?, second_at = ?, decided_at = ? WHERE k = ?").bind(user, myName, now, now, k), log('chair_keep', note)]);
      } else {
        if (!note) return { error: 'need_note' };
        await env.DB.batch([env.DB.prepare("UPDATE elig SET status = 'disputed', second_by = ?, second_name = ?, second_at = ? WHERE k = ?").bind(user, myName, now, k), log('dispute', note)]);
      }
      return { ok: true, changed: false };
    }
    if (row.status === 'disputed' && isAdmin) {
      await env.DB.batch([env.DB.prepare("UPDATE elig SET status = 'kept', decided_at = ? WHERE k = ?").bind(now, k), log('chair_keep', note)]);
      return { ok: true, changed: false };
    }
    return { error: row.proposed_by === user ? 'same_person' : 'not_allowed' };
  }
  if (op === 'restore') {           // only the chair can undo a final decision
    if (row.status !== 'disqualified' || !isAdmin) return { error: 'not_allowed' };
    await env.DB.batch([env.DB.prepare("UPDATE elig SET status = 'kept', decided_at = ? WHERE k = ?").bind(now, k), log('restore', note)]);
    return { ok: true, changed: true };
  }
  return { error: 'bad_op' };
}
