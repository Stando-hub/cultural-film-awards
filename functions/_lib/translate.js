// Translates jury nomination reasons into Japanese, English, Traditional and Simplified Chinese (whatever language they were written in) with Workers AI (binding "AI"),
// one reason per call, saved in D1 so a reason is never translated twice. Hand-checked translations (js/reason-i18n.js) win.
const MODEL = '@cf/openai/gpt-oss-120b';
const SYS = 'You translate nomination reasons for a film award. The reason may be in Japanese, Chinese or English. ' +
  'Return only JSON: {"ja":"...","en":"...","zh-Hant":"...","zh-Hans":"..."}. ja: natural Japanese (if the original is Japanese, copy it). en: natural, formal English. zh-Hant: Traditional Chinese as used in Taiwan. ' +
  'zh-Hans: Simplified Chinese. Keep the exact meaning and keep it to the same length (usually one sentence), in the tone of an awards citation. ' +
  'If the original ends with 作品である, end the Chinese with 的作品。 and do not also begin it with 本作品. Keep film titles and names as they are. ' +
  'If a field is already in the original language, copy the original. No notes, no markdown.';

export async function ensureTrTable(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS reason_tr (ja TEXT PRIMARY KEY, json TEXT, ok INTEGER NOT NULL DEFAULT 0, checked_at TEXT NOT NULL)').run();
}

export async function trMap(env) {
  await ensureTrTable(env);
  const rows = (await env.DB.prepare('SELECT ja, json, ok, checked_at FROM reason_tr').all()).results || [];
  return new Map(rows.map(r => [r.ja, r]));
}

const KANA = /[\u3040-\u30ff]/;
const lacksJa = (text, r) => { if (KANA.test(text)) return false; try { return !JSON.parse(r.json || '{}').ja; } catch (e) { return true; } };
// a reason that still needs translating (never tried, failed more than 15 minutes ago, or written in another language and still without Japanese)
export function nextUntranslated(items, map) {
  const now = Date.now();
  for (const i of items) for (const x of i.reasons || []) {
    const r = map.get(x.r);
    if (!r || (!r.ok && now - Date.parse(r.checked_at) > 15 * 60e3) || (r.ok && lacksJa(x.r, r) && now - Date.parse(r.checked_at) > 60e3)) return x.r;
  }
  return null;
}

export async function translateOne(env, text) {
  const now = new Date().toISOString();
  await env.DB.prepare('INSERT INTO reason_tr (ja, json, ok, checked_at) VALUES (?, NULL, 0, ?) ON CONFLICT(ja) DO UPDATE SET checked_at = excluded.checked_at').bind(text, now).run();
  if (!env.AI) return null;
  // (an older translation without Japanese stays in place until the new one succeeds)
  try {
    const res = await env.AI.run(MODEL, { instructions: SYS, input: text, reasoning: { effort: 'low' } });
    const msg = (res.output || []).find(o => o.type === 'message');
    let raw = msg ? msg.content.map(c => c.text || '').join('') : (res.response || '');
    raw = raw.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
    const j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    const out = {};
    for (const k of ['ja', 'en', 'zh-Hant', 'zh-Hans']) if (typeof j[k] === 'string' && j[k].trim()) out[k] = j[k].trim().slice(0, 2000);
    if (KANA.test(text)) out.ja = text;                      // written in Japanese: keep the original
    if (!out.ja || !out.en || !out['zh-Hant'] || !out['zh-Hans']) throw new Error('incomplete');
    await env.DB.prepare('UPDATE reason_tr SET json = ?, ok = 1 WHERE ja = ?').bind(JSON.stringify(out), text).run();
    return out;
  } catch (e) { return null; }
}

// copy the hand-checked translations (js/reason-i18n.js on this site) into the table, so they are never machine-translated
export async function seedHand(env, origin, items, map) {
  const need = [];
  for (const i of items) for (const x of i.reasons || []) if (!map.has(x.r) || !map.get(x.r).ok) need.push(x.r);
  if (!need.length) return 0;
  let hand = {};
  try {
    const txt = await (await fetch(origin + '/js/reason-i18n.js', { cf: { cacheTtl: 60 } })).text();
    hand = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
  } catch (e) { return 0; }
  const now = new Date().toISOString(); let n = 0;
  for (const ja of need) {
    const h = hand[ja]; if (!h) continue;
    await env.DB.prepare('INSERT INTO reason_tr (ja, json, ok, checked_at) VALUES (?, ?, 1, ?) ON CONFLICT(ja) DO UPDATE SET json = excluded.json, ok = 1, checked_at = excluded.checked_at')
      .bind(ja, JSON.stringify(h), now).run();
    map.set(ja, { ja, json: JSON.stringify(h), ok: 1, checked_at: now }); n++;
  }
  return n;
}
