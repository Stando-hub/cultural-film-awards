/* "Editorial index" layout for the 2026 nominations page (preview).
   No boxes: a catalogue-style list with small posters, hollow hatched category numbers echoing the banner,
   a table of contents instead of the 01–08 squares, and no "details" button. */
(function () {
  if (typeof render !== 'function' || typeof FILMS === 'undefined') return;

  const css = `
  :root { --ink-rgb: 17,17,17; --hatch: repeating-linear-gradient(-32deg, rgba(var(--ink-rgb), .55) 0 1px, transparent 1px 5px); }

  /* ---------- summary bar: total + 01–08 squares, no box, no shadow ---------- */
  .ledger { all: unset; display: flex; align-items: stretch; justify-content: center; max-width: 820px; margin: 30px auto 4px; }
  .ix-total { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 6px 30px 6px 8px; border-right: 1px solid rgba(var(--ink-rgb), .35); }
  .hgw { font-style: normal; display: inline-flex; align-items: baseline; gap: .02em; white-space: nowrap; }
  .hg { font-style: normal; position: relative; display: inline-block; line-height: 1.1; color: transparent; -webkit-text-fill-color: transparent;
    -webkit-text-stroke: 1px rgba(var(--ink-rgb), .85); background: var(--hatch); -webkit-background-clip: text; background-clip: text; font-variant-numeric: lining-nums; font-feature-settings: 'lnum' 1; }
  .hg::after { content: attr(data-g); position: absolute; left: 0; top: 0; transform: translate(4px, 3px); white-space: nowrap;
    -webkit-text-fill-color: transparent; -webkit-text-stroke: .7px rgba(var(--ink-rgb), .2); background: none; pointer-events: none; }
  .ix-total .tot { position: relative; display: grid; place-items: center; min-width: 120px; height: 66px; }
  .ix-total .tot .hgw { grid-area: 1 / 1; font-size: 52px; opacity: 0; transition: opacity .45s ease; }
  .ix-total .tot .hgw.on { opacity: 1; }
  .ix-total span { margin-top: 6px; font-size: 10px; letter-spacing: 2px; color: #6a665e; }
  .ix-sq { flex: 1; display: grid; grid-template-columns: repeat(8, 1fr); }
  .ix-sq .lc { border-right: 0 !important; gap: 4px !important; padding: 4px 2px 8px !important; }
  .ix-sq .lc em { font-size: 46px; height: 52px; display: flex; align-items: center; justify-content: center; transition: transform .25s ease; }
  .ix-sq .lc:hover em { transform: translateY(-2px); }
  .ix-sq .lc.off em { opacity: .35; }
  .ix-sq .lc span { color: #6a665e; font-weight: 400 !important; }
  @media (max-width: 600px) { .ix-total { padding: 4px 10px 4px 0; } .ix-total .tot { min-width: 74px; height: 44px; } .ix-total .tot .hgw { font-size: 30px; } .ix-sq .lc { padding: 2px 0 6px !important; }
    .ix-sq .lc em { font-size: 30px; height: 36px; } .ix-sq .lc .hg::after { transform: translate(2px, 2px); } .ix-sq .lc span { font-size: 9px; } }

  /* ---------- category heading: hollow hatched number like the banner ---------- */
  .cat { padding-top: 64px; }
  .cat-h { position: relative; border-bottom: 0 !important; align-items: flex-end !important; gap: 18px !important; padding-bottom: 14px !important; margin-bottom: 6px !important; }
  .cat-h::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 4px; border-top: 1px solid rgba(var(--ink-rgb), .85); border-bottom: 1px solid rgba(var(--ink-rgb), .2); }
  .cat-no { font-family: 'Cormorant Garamond', serif !important; font-weight: 300 !important; font-size: clamp(64px, 11vw, 104px) !important; line-height: .8; letter-spacing: 0 !important;
    color: transparent; -webkit-text-fill-color: transparent; -webkit-text-stroke: 1.1px rgba(var(--ink-rgb), .9); background: var(--hatch); -webkit-background-clip: text; background-clip: text; position: relative; font-variant-numeric: lining-nums; font-feature-settings: 'lnum' 1; }
  .cat-no { white-space: nowrap; }
  .cat-no::after { content: attr(data-n); position: absolute; left: 6px; top: 5px; color: transparent; -webkit-text-stroke: .8px rgba(var(--ink-rgb), .2); pointer-events: none; }
  .cat-name { font-size: clamp(17px, 2.4vw, 22px) !important; padding-bottom: 6px; align-self: flex-end; }
  .cat-count { padding-bottom: 8px; font-family: "Courier New", monospace; }

  /* ---------- one film = one catalogue row ---------- */
  .film { all: unset; display: grid !important; grid-template-columns: 52px 86px minmax(0, 1fr) minmax(0, 1.25fr) 40px; gap: 0 22px; align-items: start;
    padding: 18px 10px; border-bottom: 1px solid rgba(var(--ink-rgb), .16); position: relative;
    opacity: 0; transform: translateY(12px); transition: opacity .6s ease, transform .6s ease, background-color .25s; }
  .film.in { opacity: 1; transform: none; }
  .film:hover { background: repeating-linear-gradient(-32deg, rgba(var(--ink-rgb), .045) 0 1px, transparent 1px 6px); }
  .film:hover { box-shadow: none !important; }
  /* hover: two pencil strokes (bottom + right) in a darker banner tone, drawn in */
  .film::before, .film::after { content: ""; position: absolute; pointer-events: none; opacity: 0; transition: transform .45s cubic-bezier(.3,.7,.3,1), opacity .2s; }
  .film::before { left: 14px; right: -12px; bottom: -6px; height: 1.6px; transform-origin: left center; transform: scaleX(0) rotate(-.25deg);
    background: linear-gradient(90deg, rgba(122,104,78,.25), rgba(122,104,78,.85) 12%, rgba(122,104,78,.6) 45%, rgba(122,104,78,.9) 78%, rgba(122,104,78,.4)); }
  .film::after { top: 12px; bottom: -14px; right: -6px; width: 1.6px; transform-origin: center top; transform: scaleY(0) rotate(.35deg);
    background: linear-gradient(180deg, rgba(122,104,78,.3), rgba(122,104,78,.9) 15%, rgba(122,104,78,.55) 55%, rgba(122,104,78,.85) 85%, rgba(122,104,78,.35)); }
  @media (hover: hover) { .film:hover::before { opacity: 1; transform: scaleX(1) rotate(-.25deg); } .film:hover::after { opacity: 1; transform: scaleY(1) rotate(.35deg); transition-delay: .12s; } }
  .ix-n { padding-top: 0; text-align: center; }
  .film.is-dq > :not(.ix-dq) { opacity: .38; filter: grayscale(1); }
  .film.is-dq { background: repeating-linear-gradient(-32deg, rgba(var(--ink-rgb), .04) 0 1px, transparent 1px 6px); }
  .ix-dq { grid-column: 1 / -1; order: 99; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; margin: 10px 0 0 74px; font-size: 12.5px; color: #5a4632; }
  .ix-dq b { font-weight: 600; letter-spacing: 2px; padding: 1px 8px; border: 1px solid #8a7458; color: #5a4632; font-size: 11.5px; }
  @media (max-width: 860px) { .ix-dq { margin-left: 0; } }
  .ix-n .hgw { font-size: 30px; }
  .ix-n .hg::after { transform: translate(3px, 2px); }
  .ix-p { width: 86px; aspect-ratio: 2 / 3; overflow: hidden; background: #e9e5dc; position: relative; box-shadow: 0 0 0 1px rgba(var(--ink-rgb), .12); }
  .ix-p img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform .5s ease, filter .5s ease; }
  @media (hover: hover) { .ix-p img { filter: saturate(.82) contrast(1.02); } .film:hover .ix-p img { filter: none; transform: scale(1.06); } }
  .ix-p .tag4k { position: absolute; left: 4px; top: 4px; background: rgb(var(--ink-rgb)); color: #fff; font: 700 9px "Courier New", monospace; padding: 2px 4px; letter-spacing: 1px; }
  .ix-t .f-jp { font-size: 19px; margin: 0; line-height: 1.45; }
  .ix-t .f-orig { font-size: 16px; margin-top: 1px; }
  .ix-meta { margin-top: 10px; font-size: 12px; line-height: 1.7; color: #4a4741; }
  .ix-meta span + span::before { content: " · "; color: #b9b2a4; }
  .ix-meta .ix-tag { display: inline-block; margin-top: 4px; font-family: "Courier New", monospace; font-size: 11px; letter-spacing: 1px; border: 1px solid rgba(var(--ink-rgb), .4); padding: 0 5px; }
  .ix-r p { margin: 0 0 8px; font-size: 13.5px; line-height: 1.85; color: #2e2c28; position: relative; padding-left: 16px; }
  .ix-r p::before { content: "“"; position: absolute; left: -2px; top: -4px; font-family: 'Cormorant Garamond', serif; font-size: 28px; color: #b9b2a4; }
  html[data-lang="en"] .ix-r p { font-family: var(--font-en); font-size: 16.5px; line-height: 1.5; }
  .ix-src2 { font-size: 10px; letter-spacing: 1px; color: #8a8478; margin-top: 2px; }
  .ix-play { width: 38px; height: 38px; display: flex; align-items: center; justify-content: center; border: 1px solid rgba(var(--ink-rgb), .75); color: rgb(var(--ink-rgb));
    text-decoration: none; transition: background .2s, color .2s; position: relative; }
  .ix-play::after { content: ""; position: absolute; inset: 3px -4px -4px 3px; border: 1px solid rgba(var(--ink-rgb), .2); pointer-events: none; }
  .ix-play svg { width: 10px; height: 10px; margin-left: 2px; }
  .ix-play:hover { background: rgb(var(--ink-rgb)); color: #fff; }
  .pending { border: 1px solid rgba(var(--ink-rgb), .3) !important; margin-top: 14px; background: repeating-linear-gradient(-32deg, rgba(var(--ink-rgb), .07) 0 1px, transparent 1px 6px) !important; }

  @media (max-width: 860px) {
    .film { grid-template-columns: 72px minmax(0, 1fr) 38px; gap: 0 14px; padding: 16px 2px; }
    .ix-n { grid-column: 2; grid-row: 1; padding: 0 0 2px; text-align: left; }
    .ix-n .hgw { font-size: 22px; }
    .ix-p { width: 72px; grid-column: 1; grid-row: 1 / span 2; }
    .ix-t { grid-column: 2; grid-row: 2; }
    .ix-play { grid-column: 3; grid-row: 1 / span 2; align-self: start; }
    .ix-r { grid-column: 1 / -1; grid-row: 3; margin-top: 12px; }
    .ix-t .f-jp { font-size: 17px; }
    .ix-t .f-orig { font-size: 14px; }
  }

  /* sticky bar: no black block — the current number is underlined in hatching */
  .cj { background: rgba(250,248,243,.96) !important; border-bottom: 1px solid rgba(var(--ink-rgb), .7) !important; }
  .cj a { border-right: 0 !important; }
  .cj a.cur { background: transparent !important; color: rgb(var(--ink-rgb)) !important; }
  .cj a.cur b { color: rgb(var(--ink-rgb)) !important; }
  .cj a.cur::after { content: ""; position: absolute; left: 18%; right: 18%; bottom: 4px; height: 5px; background: var(--hatch); border-top: 1px solid rgb(var(--ink-rgb)); }
  .cj a { position: relative; }
  .cj-top { box-shadow: none !important; background: rgba(250,248,243,.92) !important; }
  .cj-top::after { content: ""; position: absolute; inset: 3px -4px -4px 3px; border-radius: 50%; border: 1px solid rgba(var(--ink-rgb), .25); pointer-events: none; }
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  // numbers written in eight scripts, in a fixed order (the 01–08 row uses one each; films cycle through them)
  const FONT = { roman: "'Cormorant Garamond', serif", arabic: "'Amiri', serif", chinese: "'Shippori Mincho B1', serif", latin: "'Cormorant Garamond', serif",
    hindi: "'Noto Serif Devanagari', serif", thai: "'Noto Serif Thai', serif", bengali: "'Noto Serif Bengali', serif", korean: "'Noto Serif KR', serif" };
  const ORDER = ['roman', 'arabic', 'chinese', 'latin', 'hindi', 'thai', 'bengali', 'korean'];
  const DIG = { arabic: '٠١٢٣٤٥٦٧٨٩', hindi: '०१२३४५६७८९', thai: '๐๑๒๓๔๕๖๗๘๙', bengali: '০১২৩৪৫৬৭৮৯' };
  const roman = n => { let r = ''; for (const [v, t] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']]) while (n >= v) { r += t; n -= v; } return r; };
  const cjk = (n, d, ten, hund) => { // 1–999 in Chinese / Sino-Korean style
    if (n === 0) return d[0]; let out = ''; const h = Math.floor(n / 100), t = Math.floor(n % 100 / 10), u = n % 10;
    if (h) out += (h > 1 || d === ZH ? d[h] : '') + hund;
    if (t) out += (t > 1 || h ? d[t] : '') + ten; else if (h && u) out += d === ZH ? '零' : '';
    if (u) out += d[u]; return out; };
  const ZH = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'], KO = ['영', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
  const numeral = (n, sc) => sc === 'latin' ? String(n) : sc === 'roman' ? roman(n) : sc === 'chinese' ? cjk(n, ZH, '十', '百')
    : sc === 'korean' ? cjk(n, KO, '십', '백') : String(n).replace(/\d/g, c => DIG[sc][c]);
  const POS = ['latin', 'arabic', 'hindi', 'thai', 'bengali'];          // slim, one-glyph-per-digit scripts
  const digitIn = (d, sc) => sc === 'latin' ? d : DIG[sc][d];
  const span = (t, sc) => `<var class="hg" data-g="${t}" style="font-family:${FONT[sc]}">${t}</var>`; // <var>, so page rules for spans don't apply
  // a number as hatched glyphs: 1–9 → one script from ORDER; 10+ → every digit in a different slim script (seed varies the mix)
  const glyph = (n, cls, fit, seed) => {
    const ds = String(n).split('');
    if (ds.length === 1) { const sc = ORDER[(n - 1 + 8) % 8]; return `<em class="hgw ${cls || ''}"${fit ? ` style="font-size:${fit}px"` : ''}>${span(numeral(n, sc), sc)}</em>`; }
    const base = seed == null ? n : seed;
    const html = ds.map((d, k) => { const sc = POS[(base + k * 2) % POS.length]; return span(digitIn(d, sc), sc); }).join('');
    return `<em class="hgw ${cls || ''}"${fit ? ` style="font-size:${Math.round(fit / (ds.length > 2 ? 1.25 : 1.08))}px"` : ''}>${html}</em>`; };
  const fl = document.createElement('link'); fl.rel = 'stylesheet';
  fl.href = 'https://fonts.googleapis.com/css2?family=Amiri&family=Noto+Serif+Devanagari:wght@300&family=Noto+Serif+Thai:wght@300&family=Noto+Serif+Bengali:wght@300&family=Noto+Serif+KR:wght@300&text='
    + encodeURIComponent(DIG.arabic + DIG.hindi + DIG.thai + DIG.bengali + KO.join('') + '십백') + '&display=swap';
  document.head.appendChild(fl);

  // one catalogue row per film; no "details" button (everything is already shown)
  const DQ = { ja: '対象外', en: 'Not eligible', 'zh-Hant': '不符合資格', 'zh-Hans': '不符合资格' };
  const dqWhy = (x, l) => {
    if (x.kind !== 'date') return esc(x.note || '');
    const r = (x.release || '').replace(/-/g, '.'), P = '2025.12.01 – 2026.11.30';
    return esc({ ja: `日本公開日 ${r} — 対象期間（${P}）外`, en: `Released in Japan on ${r}, outside the eligibility period (${P})`,
      'zh-Hant': `日本上映日 ${r}，不在提名期間（${P}）內`, 'zh-Hans': `日本上映日 ${r}，不在提名期间（${P}）内` }[l]);
  };
  // every juror's reason is shown (no names); a reason that closely repeats one already shown is left out
  const flat = t => String(t || '').normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu, '');
  const grams = t => { const g = new Set(); for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2)); return g; };
  const alike = (a, b) => {
    a = flat(a); b = flat(b); if (!a || !b) return false;
    if (a === b || a.slice(0, 12) === b.slice(0, 12)) return true;          // same opening
    const A = grams(a), B = grams(b); let n = 0; A.forEach(x => { if (B.has(x)) n++; });
    return 2 * n / (A.size + B.size) >= 0.6;                                // mostly the same wording
  };
  const shownRecs = f => {
    const out = [];
    for (const r of [...f.recs.filter(r => !r.web), ...f.recs.filter(r => r.web)])  // letters first, then web
      if (r.r && r.r.ja && !out.some(o => alike(o.r.ja, r.r.ja))) out.push(r);
    return out;
  };
  window.card = card = function (f, l) {
    const meta = [esc(f.dir[l]), f.year, esc(f.country[l])].filter(Boolean).map(x => `<span>${x}</span>`).join('');
    return `<article class="film${f.dq ? ' is-dq' : ''}">${f.dq ? `<div class="ix-dq"><b>${esc(DQ[l])}</b><span>${dqWhy(f.dq, l)}</span></div>` : ''}
      <div class="ix-n">${f._n ? glyph(f._n, '', innerWidth > 860 ? 30 : 22) : ''}</div>
      <div class="ix-p"><img src="${esc(f.img)}" alt="${esc(f.jp)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">${f.tag ? '<span class="tag4k">4K</span>' : ''}</div>
      <div class="ix-t">
        <h4 class="f-jp">${esc(f.jp)}</h4>
        ${f.orig ? `<div class="f-orig">${esc(f.orig)}</div>` : ''}
        <div class="ix-meta">${meta}${f.tag ? `<br><span class="ix-tag">${esc(f.tag[l])}</span>` : ''}</div>
        ${creditHTML(f)}
      </div>
      <div class="ix-r">
        ${shownRecs(f).map(r => `<p>${esc(r.r[l])}</p>`).join('')}
        <div class="ix-src2">${srcLine(f, l)}</div>
      </div>
      <a class="ix-play" href="${esc(f.tr)}" target="_blank" rel="noopener noreferrer" title="${esc(UI.trailer[l])}" aria-label="${esc(UI.trailer[l])}">${PLAY}</a>
    </article>`;
  };

  // table of contents + hollow numbers, after every render
  const baseRender = render;
  window.render = render = function () {
    // running numbers per category (01.01, 01.02 …)
    CATS.forEach(c => FILMS.filter(f => f.cat === c.k).forEach((f, j) => { f._n = j + 1; }));
    baseRender();
    const l = lang();
    const used = new Set(FILMS.map(f => f.cat)), ELIG = FILMS.filter(f => !f.dq);
    document.getElementById('ledger').innerHTML =
      `<div class="ix-total"><div class="tot">${(ELIG.length < 10 ? [null] : [0, 1, 2, 3, 4]).map((sd, k) => glyph(ELIG.length, k ? '' : 'on', 0, sd)).join('')}</div><span>${esc(UI.films[l])}</span></div>
       <div class="ix-sq">${CATS.map((c, i) => `<a class="lc ${used.has(c.k) ? 'on' : 'off'}" href="#cat-${c.k}" title="${esc(c.n[l])}">${glyph(i + 1, '')}<span>${pad(i + 1)}</span></a>`).join('')}</div>`;
    document.querySelectorAll('.cat-no').forEach((e, i) => { const g = numeral(i + 1, ORDER[i]); e.textContent = g; e.setAttribute('data-n', g); e.style.fontFamily = FONT[ORDER[i]]; });
  };
  render();
  if (!window.matchMedia || !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    setInterval(() => {
      const g = [...document.querySelectorAll('.ix-total .tot .hgw')]; if (g.length < 2) return;
      const k = Math.max(0, g.findIndex(e => e.classList.contains('on')));
      g[k].classList.remove('on'); setTimeout(() => g[(k + 1) % g.length].classList.add('on'), 480); // fade out, then in
    }, 2600);
  }
})();
