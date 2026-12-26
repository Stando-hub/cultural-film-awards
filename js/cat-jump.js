/* Category jump bar for the nominations page: once the big 01–08 ledger scrolls out of view, a slim copy sticks
   under the site menu so any category is one tap away, and the category being read is highlighted.
   Plus a small "back to top" button. Works on phones and desktop. */
(function () {
  const css = `
  .cj { position: fixed; left: 0; right: 0; z-index: 900; background: rgba(250,248,243,.96); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
        border-bottom: 1.5px solid var(--ink, #111); transform: translateY(-110%); opacity: 0; transition: transform .25s ease, opacity .25s ease; pointer-events: none; }
  .cj.show { transform: none; opacity: 1; pointer-events: auto; }
  .cj-in { max-width: 1040px; margin: 0 auto; display: grid; grid-template-columns: repeat(8, 1fr); }
  .cj a { display: flex; align-items: center; justify-content: center; gap: 7px; padding: 9px 4px; min-height: 40px; text-decoration: none; color: #6a665e;
          border-right: 1px dotted #d4cdbf; font-size: 12px; line-height: 1.2; white-space: nowrap; overflow: hidden; transition: background .15s, color .15s; }
  .cj a:last-child { border-right: 0; }
  .cj a b { font-family: "Courier New", ui-monospace, monospace; font-size: 13px; color: var(--ink, #111); }
  .cj a span { overflow: hidden; text-overflow: ellipsis; }
  .cj a.off { opacity: .45; }
  .cj a:hover { background: #f1ede4; }
  .cj a.cur { background: var(--ink, #111); color: #fff; }
  .cj a.cur b { color: #fff; }
  @media (max-width: 1000px) { .cj a span { display: none; } .cj a { font-size: 13px; } }
  .cj-top { position: fixed; right: 16px; bottom: 18px; z-index: 900; width: 44px; height: 44px; border-radius: 50%; border: 1.5px solid var(--ink, #111);
            background: rgba(255,255,255,.88); color: var(--ink, #111); font-size: 18px; cursor: pointer; display: flex; align-items: center; justify-content: center;
            box-shadow: 3px 3px 0 rgba(17,17,17,.85); opacity: 0; transform: translateY(12px); pointer-events: none; transition: opacity .25s, transform .25s; }
  .cj-top.show { opacity: .92; transform: none; pointer-events: auto; }
  .cj-top:hover { opacity: 1; }
  @media (max-width: 768px) { .cj-top { right: 12px; bottom: 14px; width: 42px; height: 42px; } }
  @media (prefers-reduced-motion: reduce) { .cj, .cj-top { transition: none; } }`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  const bar = document.createElement('nav'); bar.className = 'cj'; bar.setAttribute('aria-label', 'Categories');
  bar.innerHTML = '<div class="cj-in"></div>'; document.body.appendChild(bar);
  const top = document.createElement('button'); top.className = 'cj-top'; top.type = 'button'; top.innerHTML = '&#8593;';
  top.setAttribute('aria-label', 'Back to top'); document.body.appendChild(top);
  top.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

  const navH = () => { const n = document.querySelector('.site-nav'); return n ? n.getBoundingClientRect().height : 0; };
  let links = [], secs = [];

  // copy the ledger's 01–08 links (they carry each award's name in their title)
  function build() {
    // the nominations page has #ledger .lc; the nominees page has #jump .n-sq a
    const src = [...document.querySelectorAll('#ledger .lc, #jump .n-sq a')];
    if (!src.length) return;
    bar.querySelector('.cj-in').innerHTML = src.map(a => {
      const id = (a.getAttribute('href') || '').slice(1), num = a.querySelector('span') ? a.querySelector('span').textContent : '';
      const l = document.documentElement.getAttribute('data-lang') || 'ja';
      const name = a.getAttribute('data-name-' + l) || a.getAttribute('title') || '';
      return `<a href="#${id}" data-id="${id}" class="${a.classList.contains('off') ? 'off' : ''}" title="${name.replace(/"/g, '&quot;')}"><b>${num}</b><span>${name}</span></a>`;
    }).join('');
    links = [...bar.querySelectorAll('a')];
    secs = links.map(a => document.getElementById(a.dataset.id));
    update();
  }

  // jump with room for the menu and this bar
  bar.addEventListener('click', e => {
    const a = e.target.closest('a'); if (!a) return;
    const s = document.getElementById(a.dataset.id); if (!s) return;
    e.preventDefault();
    const y = s.getBoundingClientRect().top + window.scrollY - navH() - bar.offsetHeight + 40; // section has 58px of top padding
    window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    history.replaceState(null, '', '#' + a.dataset.id);
  });

  let ticking = false;
  function update() {
    ticking = false;
    const h = navH(); bar.style.top = h + 'px';
    const led = document.getElementById('ledger') || document.getElementById('jump');
    const past = led ? led.getBoundingClientRect().bottom < h : window.scrollY > 400;
    bar.classList.toggle('show', past);
    top.classList.toggle('show', window.scrollY > 700);
    // highlight the category currently under the bar
    const line = h + bar.offsetHeight + 24;
    let cur = -1;
    secs.forEach((s, i) => { if (s && s.getBoundingClientRect().top <= line) cur = i; });
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
      for (let i = secs.length - 1; i >= 0; i--) if (secs[i] && secs[i].getBoundingClientRect().top < window.innerHeight) { cur = Math.max(cur, i); break; }
    }
    links.forEach((a, i) => a.classList.toggle('cur', i === cur && past));
  }
  const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);

  // the page re-renders on language change and when jury nominations arrive: rebuild then
  const board = document.getElementById('board');
  let t = null;
  const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(build, 50); });
  if (board) mo.observe(board, { childList: true });
  const ledger = document.getElementById('ledger') || document.getElementById('jump');
  if (ledger) mo.observe(ledger, { childList: true });
  // names follow the site language
  new MutationObserver(build).observe(document.documentElement, { attributes: true, attributeFilter: ['data-lang'] });
  build();
})();
