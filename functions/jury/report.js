// The review report for jurors: signed-in jurors from 12/31 0:00 JST; the admin any time (to preview).
// The report is stored encrypted in this public repository; it is decrypted here with the Pages secret REPORT_KEY.
import { verifyAccess } from '../_lib/access.js';
import { REPORT_IV, REPORT_DATA } from '../_lib/report-data.js';
export const REPORT_FROM = '2026-12-31T00:00:00+09:00';

const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function reportHTML(env) {
  const key = await crypto.subtle.importKey('raw', b64(env.REPORT_KEY), 'AES-GCM', false, ['decrypt']);
  const gz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(REPORT_IV) }, key, b64(REPORT_DATA));
  return new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

export async function onRequestGet({ request, env }) {
  const h = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
  let user = null; try { user = await verifyAccess(request, env); } catch (e) {}
  const msg = (t, s) => new Response(`<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="font-family:sans-serif;padding:40px;text-align:center;color:#444">${t}<p><a href="/jury/">← 審査員ページ</a></p>`, { status: s, headers: h });
  if (!user) return msg('ログインが必要です。', 401);
  const admin = !!env.JURY_ADMIN && env.JURY_ADMIN.split(',').map(x => x.trim().toLowerCase()).includes(String(user).toLowerCase());
  let juror = false; try { juror = !!(await env.DB.prepare('SELECT 1 FROM jurors WHERE email = ?').bind(user).first()); } catch (e) {}
  if (!admin && !juror) return msg('審査員専用のページです。', 403);
  if (!admin && Date.now() < Date.parse(REPORT_FROM)) return msg('検討報告は12月31日に公開します。', 403);
  if (!env.REPORT_KEY) return msg('準備中です。', 503);
  try { return new Response(await reportHTML(env), { headers: h }); } catch (e) { return msg('読み込めませんでした。', 500); }
}
