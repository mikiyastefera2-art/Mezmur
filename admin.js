/* Admin page. index.html loads this file only when an admin opens the Admin tab. */
(() => {
  document.head.appendChild(document.createElement('style')).textContent = `
#adminX{--bar:#4557C4;max-width:900px;margin:0 auto;padding:0}
html[data-theme="night"] #adminX{--bar:#7F90F0}
#adminX h1{font-family:"Noto Serif Ethiopic",serif;font-size:24px}
#adminX h2{font-size:17px;margin:24px 0 8px;line-height:1.5}
#adminX .nav{display:flex;gap:8px;overflow-x:auto;margin:8px -16px 14px;padding:2px 16px;scrollbar-width:none}
#adminX .nav button,.a-btn{flex:none;min-height:44px;padding:0 16px;border-radius:12px;border:1px solid var(--line);background:var(--s2);font-weight:600;font-size:14px}
#adminX .nav button.on,.a-btn.main{background:var(--pri);border-color:var(--pri);color:var(--on)}
.a-btn:disabled{opacity:.5;cursor:default}
.a-card{border:1px solid var(--line);border-radius:14px;background:var(--s1);padding:14px;margin-bottom:12px}
.a-note{color:var(--mu);font-size:14px;line-height:1.6}.a-note+.a-note{margin-top:6px}
.a-warn{border-color:#C98A1B;background:#C98A1B1f}
.a-tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}
.a-tiles .a-card{margin:0}.a-tiles span{display:block;font-size:13px;color:var(--mu)}.a-tiles b{font-size:26px;line-height:1.35;display:block}
.a-in{width:100%;height:46px;padding:0 12px;border-radius:12px;border:1px solid var(--line);background:var(--s2);color:var(--tx);font:inherit;font-size:16px}
.a-f{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}.a-f>.a-in{flex:1 1 130px;width:auto;min-width:0}
.a-f>input[type=number]{flex:1 1 70px}
.a-f label{font-size:14px;color:var(--mu)}
.a-row{display:flex;align-items:center;gap:10px;min-height:56px;border-bottom:1px solid var(--line)}
.a-row .go{flex:1;min-width:0;min-height:56px;text-align:left;padding:6px 0}
.a-row b,.a-row small{display:block;line-height:1.5;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.a-row b{font-weight:600}.a-row small{color:var(--mu);font-size:13px}.a-row .n{font-variant-numeric:tabular-nums;font-weight:600}
.a-row .art{width:44px;height:44px;border-radius:50%}
.a-row input[type=checkbox],.a-chk input{width:22px;height:22px;accent-color:var(--pri);flex:none}
.a-row .tick{display:grid;place-items:center;width:44px;height:44px;margin-left:-10px;flex:none}
.a-chk{display:flex;gap:10px;align-items:center;min-height:44px;font-size:14px}
.a-bulk{position:sticky;top:0;z-index:3;padding:10px 0;background:var(--bg);border-bottom:1px solid var(--line)}
.a-bulk .a-f{margin:6px 0 0}
.a-msg{min-height:22px;font-size:14px;color:var(--acc);line-height:1.6}
.a-prog{height:8px;border-radius:4px;background:var(--track);overflow:hidden;margin:10px 0}.a-prog i{display:block;height:100%;background:var(--bar);transform-origin:left;transform:scaleX(0)}
.a-ch{position:relative;margin-top:8px}.a-ch svg{display:block;width:100%;height:150px;overflow:visible}
.a-ch rect.b{fill:var(--bar)}.a-ch rect.h{fill:transparent}.a-ch rect.h:focus-visible{outline:2px solid var(--acc)}.a-ch g:hover .b,.a-ch g:focus-within .b{opacity:.7}.a-ch line{stroke:var(--line)}.a-ch text{fill:var(--mu);font-size:12px}
.a-tip{position:absolute;top:-6px;pointer-events:none;background:var(--tx);color:var(--bg);font-size:13px;padding:4px 10px;border-radius:8px;white-space:nowrap;transform:translateX(-50%)}
.a-ch+details summary{min-height:44px;display:flex;align-items:center;cursor:pointer;color:var(--mu);font-size:14px}
.a-tbl{width:100%;font-size:14px;border-collapse:collapse}.a-tbl td{padding:6px 0;border-bottom:1px solid var(--line)}.a-tbl td+td{text-align:right}
@media(min-width:700px){.a-tiles{grid-template-columns:repeat(4,1fr)}}`;

  const root = $('adminX');
  const real = a => a && a !== UNK;
  const nf = n => Number(n || 0).toLocaleString('en');
  const store = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; } catch(e) { return false; } };
  const stored = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch(e) { return null; } };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  /* Compares names without punctuation and without letters that sound the same (ሐ/ኀ/ሀ, ሠ/ሰ, ዐ/አ, ፀ/ጸ) */
  const TWIN = { 0x1210: 0x1200, 0x1280: 0x1200, 0x1220: 0x1230, 0x12D0: 0x12A0, 0x1340: 0x1338 };
  const norm = s => String(s || '').toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, '').replace(/[ሐ-ሗኀ-ኇሠ-ሧዐ-ዖፀ-ፆ]/g, c => { const n = c.charCodeAt(0); return String.fromCharCode(TWIN[n & ~7] + (n & 7)); }).replace(/ሀ/g, 'ሃ').replace(/ኣ/g, 'አ');
  /* Titles in front of a singer's name (ሊቀ መዘምራን, ዘማሪት, ዲ/ን ...). They are not part of the name: "ዘማሪ ዲ/ን አቤል መክብብ" and "ዲያቆን አቤል መክብብ" are one singer.
     The same list is in worker.js. */
  const TITLES = /^(?:[^\p{L}]*በ?(?:ዘማሪት|ዘማሪያን|ዘማርያን|ዘማሪ|ዘ\/ት|ዘ\/ዲ\/ን|ዘ\/ዲ|(?:ሊቀ|በኩረ)[\s_\-]*መዘም?ራን|ል\/መ|ሊቀ[\s_\-]*(?:መዘምር|ዲያቆናት|ጉባኤ|ብርሃናት|ካህናት|ልሳናት|ጠበብት)|ጸ[ሐሀ]ፌ[\s_\-]*ት[ዕእ]ዛዝ|መጋቤ[\s_\-]*(?:ምሥጢር|ምስጢር|ሐዲስ|ሃዲስ|ስብሐት|ብሉይ)|መምህርት|መምህር|መሪጌታ|መ[\/.]ር|ዲያቆን|ዲያቆናት|ዲ[\/.]\s*ን|ዲን|ቀሲስ|ቄስ|ቀ\/ስ|ሲስተር|ሲ\/ር|ዶ\/ር|አርቲስት|ወ\/ሮ)(?=[^\p{L}]|$)|[^\p{L}]*በ?ዲ\/(?!ን))+[^\p{L}]*/u;
  const singerKey = (a) => norm(String(a || "").replace(TITLES, "").replace(/\(.*?\)/g, "").replace(/ገ\s*\/\s*/g, "ገብረ").replace(/ወ\s*\/\s*/g, "ወልደ").replace(/ኃ\s*\/\s*/g, "ኃይለ").replace(/ተ\s*\/\s*/g, "ተክለ")).replace(/[\u1200-\u135a]/g, (c) => String.fromCharCode(c.charCodeAt(0) & ~7)).replace(/ተደረሰ/g, "ተወደረሰ");
  let FILES = null;   // file sizes of the songs in songs.json
  const sizes = async () => { if (!FILES) FILES = await fetch('files.json').then(r => r.json()).catch(() => null); };
  const fileKey = s => { const z = s.size || ((FILES && FILES[s.id]) || [])[1]; return z && s.dur ? z + ':' + s.dur : ''; };
  /* Surely the same recording: same title, and the same file or the same singer and length.
     Size and length alone are not enough: parts of a series often have equal files under different titles. */
  const sameSong = (a, b) => norm(a.title) === norm(b.title) && ((fileKey(a) && fileKey(a) === fileKey(b)) ||
    (singerKey(a.artist) && singerKey(a.artist) === singerKey(b.artist) && a.dur && b.dur && Math.abs(a.dur - b.dur) <= 3));
  async function remove(list){
    const ids = new Set(list.map(s => String(s.id)));
    await api('POST', '/api/admin/delete', { ids: [...ids] });
    const now = cur >= 0 ? SONGS[cur] : null; DATA.edits = DATA.edits || {}; DATA.edits.songs = DATA.edits.songs || {};
    ids.forEach(id => { DATA.edits.songs[id] = { hidden: true, deleted: true }; });
    SONGS = SONGS.filter(s => !ids.has(String(s.id))); if (now) { cur = SONGS.indexOf(now); if (cur < 0) { au.pause(); $('mini').style.display = 'none'; } }
    rebuildIndex(); return nf(ids.size) + ' deleted ✓';
  }
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter(k => k !== null && k !== undefined)); return e; };
  const btn = (text, fn, cls) => { const b = h('button', 'a-btn' + (cls ? ' ' + cls : ''), text); b.onclick = fn; return b; };
  const input = (placeholder, value) => { const i = h('input', 'a-in'); i.placeholder = placeholder; i.setAttribute('aria-label', placeholder); i.value = value || ''; return i; };
  const select = (label, opts, value) => { const s = h('select', 'a-in'); s.setAttribute('aria-label', label); opts.forEach(([v, t]) => { const o = h('option', '', t); o.value = v; s.append(o); }); if (value !== undefined) s.value = value; return s; };
  const row = (title, sub, onclick) => { const g = h('button', 'go', h('b', '', title), h('small', '', sub)); g.onclick = onclick; return h('div', 'a-row', g); };
  const catOpts = first => [...first, ...CATS.slice(1, -1).map(c => [c, c])];
  const msg = () => { const m = h('div', 'a-msg'); m.setAttribute('role', 'status'); return m; };
  /* Runs one admin action: blocks double taps and shows the result or the error next to the button */
  async function act(m, button, fn){
    if (button.disabled) return; button.disabled = true; m.textContent = 'Working…';
    try { m.textContent = (await fn()) || 'Done ✓'; } catch(e) { m.textContent = e.message; }
    button.disabled = false;
  }
  /* A button that asks for a second tap before doing something that is hard to undo */
  const sure = (text, again, fn) => { const b = btn(text, () => { if (b.dataset.sure) { delete b.dataset.sure; b.textContent = text; fn(b); } else { b.dataset.sure = 1; b.textContent = again; setTimeout(() => { delete b.dataset.sure; b.textContent = text; }, 4000); } }); return b; };

  let page = 'Overview', body, stats = null, filter = 'all', query = '', picked = new Set(), limit = 40;
  const PAGES = { Overview: overview, Songs: songs, Import: importer, Singers: singers, Categories: categories, Duplicates: duplicates };
  function open(name){
    page = name; root.innerHTML = '';
    const nav = h('nav', 'nav'); nav.setAttribute('aria-label', 'Admin sections');
    Object.keys(PAGES).forEach(k => { const b = h('button', k === name ? 'on' : '', k); if (k === name) b.setAttribute('aria-current', 'page'); b.onclick = () => open(k); nav.append(b); });
    body = h('div'); root.append(h('h1', '', 'አስተዳዳሪ · Admin'), nav, body);
    const on = nav.querySelector('.on'); nav.scrollLeft = on.offsetLeft - 60;
    $('home').scrollTop = 0;
    if (LYR) return PAGES[name]();
    // The pages compare songs by their lyrics, for example to keep the best copy of a duplicate.
    const at = body; at.append(h('p', 'a-note', 'Loading lyrics…'));
    loadLyrics().then(() => { if (at !== body) return; at.innerHTML = ''; if (LYR) PAGES[name](); else at.append(h('p', 'a-note', 'Could not load the lyrics. Check your internet.'), btn('Try again', () => open(name))); });
  }

  /* ---------- Overview ---------- */
  const FILTERS = {
    all: ['All songs', () => true], nocat: ['No category', s => !s.category], nosinger: ['Unknown singer', s => !real(s.artist)],
    nolyr: ['No lyrics', s => !s.lyrics], hidden: ['Hidden', s => s.hidden], imported: ['Imported', s => s.channel]
  };
  const visible = () => SONGS.filter(s => !s.hidden);
  /* Songs that share a title, or share a file under different titles */
  const dupGroups = () => {
    const at = new Map(), all = new Set();
    visible().forEach(s => {
      const keys = ['t' + norm(s.title), 'f' + fileKey(s)].filter(k => k.length > 1), gs = [...new Set(keys.map(k => at.get(k)).filter(Boolean))], g = gs[0] || { keys: [], songs: [] };
      gs.slice(1).forEach(o => { g.songs.push(...o.songs); o.keys.forEach(k => { at.set(k, g); g.keys.push(k); }); all.delete(o); });
      g.songs.push(s); keys.forEach(k => { at.set(k, g); g.keys.push(k); }); all.add(g);
    });
    const ok = new Set(stored('dupOk') || []);
    return [...all].map(g => g.songs).filter(g => g.length > 1 && !ok.has(dupKey(g)));
  };
  const dupKey = g => g.map(s => s.id).sort().join('-');
  async function overview(){
    await sizes(); if (page !== 'Overview') return;
    const at = body, top = h('div'); at.append(top, h('h2', '', 'Needs your attention'));
    const go = f => () => { filter = f; query = ''; limit = 40; picked.clear(); open('Songs'); }, vis = visible();
    [['No category', vis.filter(FILTERS.nocat[1]).length, 'These do not appear under any category', go('nocat')],
     ['Unknown singer', vis.filter(FILTERS.nosinger[1]).length, 'Listeners cannot find them by singer', go('nosinger')],
     ['No lyrics', vis.filter(FILTERS.nolyr[1]).length, 'Tap a song to add its lyrics', go('nolyr')],
     ['Singers without a photo', ARTISTS.filter(a => real(a) && !artistPhoto(a)).length, 'Add photos to make the home page richer', () => open('Singers')],
     ['Possible duplicates', dupGroups().length, 'Check for the same song added twice', () => open('Duplicates')]
    ].filter(x => x[1]).forEach(([t, n, sub, fn]) => { const r = row(t, sub, fn); r.append(h('span', 'n', nf(n))); at.append(r); });
    const topBox = h('div'); at.append(topBox);
    top.append(h('p', 'a-note', 'Loading numbers…'));
    try { stats = await api('GET', '/api/admin/analytics'); }
    catch(e) { top.textContent = ''; top.append(h('p', 'a-note', 'Could not load the numbers: ' + e.message), btn('Try again', () => open('Overview'))); return; }
    if (!at.isConnected) return;
    top.innerHTML = '';
    if (!(stats.version >= 4)) top.append(h('div', 'a-card a-warn', h('b', '', 'Update your Cloudflare worker'), h('p', 'a-note', 'Import, delete, bulk changes and the daily chart need the new worker.js. Copy it from GitHub, paste it into Cloudflare (Workers › mezmur-stream › Edit code) and press Deploy.')));
    const day = n => { const d = new Date(Date.parse(stats.today || new Date().toISOString().slice(0, 10)) - n * 864e5); return d.toISOString().slice(0, 10); };
    const plays = Object.values(stats.plays || {}), daily = stats.daily || {}, tile = (t, n) => h('div', 'a-card', h('span', '', t), h('b', '', nf(n)));
    top.append(h('div', 'a-tiles', tile('Online now', stats.online && stats.online.active3m), tile('Plays today', daily[day(0)]), tile('Plays, last 7 days', plays.reduce((n, p) => n + p.plays7d, 0)), tile('Mezmurs', vis.length)));
    if (stats.daily) top.append(chart(Array.from({ length: 30 }, (_, i) => day(29 - i)).map(d => [d, daily[d] || 0])));
    popular(topBox, 'plays7d');
  }
  function chart(data){
    const W = 600, H = 150, B = 20, L = 34, max = Math.max(4, ...data.map(d => d[1])), pow = 10 ** Math.floor(Math.log10(max)), top = [1, 2, 4, 5, 10].map(x => x * pow).find(x => x >= max);
    const nice = d => new Date(d).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const box = h('div', 'a-ch'), card = h('div', 'a-card', h('b', '', 'Plays per day, last 30 days'), box);
    const y = v => (H - B) - v / top * (H - B - 10), step = (W - L) / data.length;
    let s = '';
    [0, top / 2, top].forEach(v => { s += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${nf(v)}</text>`; });
    data.forEach(([d, v], i) => { const x = L + i * step, t = y(v), hh = H - B - t, w = step - 3, r = Math.min(4, hh);
      s += `<g>${v ? `<path class="b" fill="var(--bar)" d="M${x + 1.5} ${H - B}v${-(hh - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${hh - r}z"/>` : ''}<rect class="h" x="${x}" y="0" width="${step}" height="${H - B}" tabindex="0" data-i="${i}" aria-label="${nice(d)}: ${v} plays"/></g>`; });
    [0, 10, 20, 29].forEach(i => { s += `<text x="${L + (i + .5) * step}" y="${H - 3}" text-anchor="${i === 29 ? 'end' : 'middle'}">${nice(data[i][0])}</text>`; });
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="group" aria-label="Plays per day">${s}</svg>`;
    const tip = h('div', 'a-tip'); tip.hidden = true; box.append(tip);
    const svg = box.querySelector('svg'), fit = () => { const w = svg.clientWidth; if (w) { svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.querySelectorAll('text').forEach(t => { const x = +t.getAttribute('x'); t.setAttribute('transform', `translate(${x} 0) scale(${W / w} 1) translate(${-x} 0)`); }); } };
    requestAnimationFrame(fit); new ResizeObserver(fit).observe(svg);
    const show = e => { const i = e.target.dataset && e.target.dataset.i; if (i === undefined) { tip.hidden = true; return; } const [d, v] = data[i]; tip.textContent = nf(v) + ' plays · ' + nice(d); tip.hidden = false; tip.style.left = Math.min(82, Math.max(18, (L + (+i + .5) * step) / W * 100)) + '%'; };
    svg.addEventListener('pointermove', show); svg.addEventListener('pointerdown', show); svg.addEventListener('focusin', show);
    svg.addEventListener('pointerleave', () => { tip.hidden = true; }); svg.addEventListener('focusout', () => { tip.hidden = true; });
    const tbl = h('table', 'a-tbl'); data.slice().reverse().forEach(([d, v]) => tbl.append(h('tr', '', h('td', '', nice(d)), h('td', '', nf(v)))));
    card.append(h('details', '', h('summary', '', 'Show as a table'), tbl));
    return card;
  }
  function popular(box, by){
    box.innerHTML = '';
    const f = h('div', 'a-f'); [['plays7d', '7 days'], ['plays30d', '30 days'], ['total', 'All time']].forEach(([k, t]) => f.append(btn(t, () => popular(box, k), k === by ? 'main' : '')));
    box.append(h('h2', '', 'Most played'), f);
    const rows = SONGS.map(s => [s, ((stats.plays || {})[s.id] || {})[by] || 0]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (!rows.length) box.append(h('p', 'a-note', 'No plays in this period yet.'));
    rows.forEach(([s, n]) => { const r = row(s.title, s.artist, () => edit(s)); r.append(h('span', 'n', nf(n))); box.append(r); });
  }

  /* ---------- Songs ---------- */
  function edit(s, after){
    $('sheet').classList.remove('page'); $('sheet').hidden = false; $('shMsg').textContent = ''; $('shBody').innerHTML = '';
    $('shBody').append(btn('▶ Listen', () => load(SONGS.indexOf(s), true)), adminForm(s, after));
  }
  function songs(){
    const f = h('div', 'a-f'), q = input('Search title, singer or lyrics', query), bulk = h('div', 'a-bulk'), list = h('div');
    const sel = select('Show', Object.keys(FILTERS).map(k => [k, FILTERS[k][0] + ' (' + nf(SONGS.filter(FILTERS[k][1]).length) + ')']), filter);
    f.append(sel); body.append(q, f, bulk, list);
    q.oninput = () => { query = q.value; limit = 40; draw(); }; sel.onchange = () => { filter = sel.value; limit = 40; picked.clear(); draw(); };
    let found = [];
    const m = msg();
    const change = (b, fields) => act(m, b, async () => {
      const ids = [...picked]; await api('POST', '/api/admin/bulk', { ids, fields });
      SONGS.forEach(s => { if (picked.has(String(s.id))) Object.assign(s, fields); }); rebuildIndex(); picked.clear();
      setTimeout(() => { if (sel.isConnected) { Object.keys(FILTERS).forEach((k, i) => { sel.options[i].textContent = FILTERS[k][0] + ' (' + nf(SONGS.filter(FILTERS[k][1]).length) + ')'; }); draw(); } });
      return ids.length + ' changed ✓';
    });
    function drawBulk(){
      bulk.innerHTML = '';
      const all = btn(picked.size ? 'Clear' : 'Select all ' + nf(found.length), () => { if (picked.size) picked.clear(); else found.forEach(s => picked.add(String(s.id))); draw(); });
      all.disabled = !found.length;
      bulk.append(h('div', 'a-f', h('b', '', picked.size ? nf(picked.size) + ' selected' : nf(found.length) + ' songs'), all));
      if (picked.size) {
        const c = select('Category', catOpts([['?', 'Set category…'], ['', '— none —']])), a = input('Set singer…'); a.setAttribute('list', 'aNames');
        const go = btn('Apply', () => { const x = {}; if (c.value !== '?') x.category = c.value; if (a.value.trim()) x.artist = a.value.trim(); if (!Object.keys(x).length) { m.textContent = 'Choose a category or type a singer first.'; return; } change(go, x); }, 'main');
        const hide = btn('Hide', () => change(hide, { hidden: true })), show = btn('Show', () => change(show, { hidden: false }));
        bulk.append(h('div', 'a-f', c, a), h('div', 'a-f', go, hide, show, sure('Delete', 'Tap again to delete ' + nf(picked.size), b => act(m, b, async () => { const t = await remove(SONGS.filter(s => picked.has(String(s.id)))); picked.clear(); setTimeout(() => { if (sel.isConnected) draw(); }); return t; }))), names());
      }
      bulk.append(m);
    }
    function draw(){
      const k = query.trim().toLowerCase(); found = SONGS.filter(s => FILTERS[filter][1](s) && (!k || s._h.includes(k)));
      drawBulk(); list.innerHTML = '';
      if (!found.length) list.append(h('p', 'empty', 'Nothing here.'));
      found.slice(0, limit).forEach(s => {
        const r = row(s.title, [s.artist, s.category || 'no category', s.hidden ? 'hidden' : '', s.lyrics ? '' : 'no lyrics'].filter(Boolean).join(' · '), () => edit(s, draw)), c = h('input'); c.type = 'checkbox'; c.checked = picked.has(String(s.id)); c.setAttribute('aria-label', 'Select ' + s.title);
        c.onchange = () => { c.checked ? picked.add(String(s.id)) : picked.delete(String(s.id)); drawBulk(); };
        r.prepend(h('label', 'tick', c)); list.append(r);
      });
      if (found.length > limit) list.append(btn('Show more', () => { limit += 80; draw(); }));
    }
    draw();
  }
  const names = () => { const d = h('datalist'); d.id = 'aNames'; ARTISTS.filter(real).forEach(a => { const o = h('option'); o.value = a; d.append(o); }); return d; };

  /* ---------- Singers ---------- */
  function singers(){
    let only = false, k = '', max = 40;
    const q = input('Search singers'), c = h('input'), list = h('div'); c.type = 'checkbox';
    q.oninput = () => { k = q.value.trim().toLowerCase(); max = 40; draw(); }; c.onchange = () => { only = c.checked; draw(); };
    body.append(q, h('label', 'a-chk', c, 'Only singers without a photo'), list, renamed(draw));
    function draw(){
      list.innerHTML = '';
      const all = ARTISTS.filter(a => real(a) && (!only || !artistPhoto(a)) && a.toLowerCase().includes(k));
      if (!all.length) list.append(h('p', 'empty', 'No singers here.'));
      all.slice(0, max).forEach(a => {
        const r = row(a, nf(ACOUNT[a]) + ' songs' + (artistPhoto(a) ? '' : ' · no photo'), () => singer(a, draw)), p = h('div', 'art'); avatar(p, artistPhoto(a), () => paint(p, 0)); r.prepend(p); list.append(r);
      });
      if (all.length > max) list.append(btn('Show more', () => { max += 80; draw(); }));
    }
    draw();
  }
  /* Every "rename everywhere" that is in use, with a way back */
  function renamed(after){
    const box = h('div'), m = msg(), map = () => (DATA.edits && DATA.edits.artists) || {}, moved = f => SONGS.filter(x => x._from === f && !((DATA.edits.songs || {})[x.id] || {}).artist);
    const show = () => {
      box.innerHTML = ''; const names = Object.keys(map()); if (!names.length) return;
      box.append(h('h2', '', 'Changed names'), h('p', 'a-note', 'Undo gives these songs their old singer back. Songs you edited one by one keep the name you gave them.'), m);
      names.forEach(f => { const r = h('div', 'a-row', h('div', 'go', h('b', '', f), h('small', '', '→ ' + map()[f] + ' · ' + nf(moved(f).length) + ' songs')));
        r.append(sure('Undo', 'Sure?', b => act(m, b, async () => {
          const songs = moved(f), d = await api('POST', '/api/admin/artists/rename', { from: f, undo: true });
          songs.forEach(x => { x.artist = f; delete x._from; }); DATA.edits.artists = d.artists; rebuildIndex(); after(); show(); return nf(songs.length) + ' songs are back with ' + f + ' ✓'; }))); box.append(r); });
    };
    show(); return box;
  }
  function singer(a, after){
    $('sheet').classList.remove('page'); $('sheet').hidden = false; $('shMsg').textContent = ''; const s = $('shBody'); s.innerHTML = '';
    const n = input('Singer name', a), m = msg(), file = h('input'); file.type = 'file'; file.accept = 'image/*'; file.hidden = true; n.setAttribute('list', 'aNames');
    let joined = '';
    const save = btn('Save name', () => act(m, save, async () => {
      const to = n.value.trim();
      if (to !== a && ACOUNT[to] && joined !== to) { joined = to; return to + ' already has ' + nf(ACOUNT[to]) + ' songs. Join them only if this is the same person. Tap Save name again to join.'; }
      const d = await api('POST', '/api/admin/artists/rename', { from: a, to }); if (d.artists) (DATA.edits = DATA.edits || {}).artists = d.artists;
      SONGS.forEach(x => { if (x.artist === a) { x._from = x._from || a; x.artist = to; } });
      if (SINGER_PHOTOS[a] && !SINGER_PHOTOS[to]) { SINGER_PHOTOS[to] = SINGER_PHOTOS[a]; delete SINGER_PHOTOS[a]; }
      a = to; rebuildIndex(); after(); return 'Saved ✓';
    }), 'main');
    const photo = btn('📷 Choose photo', () => file.click());
    file.onchange = () => { if (file.files[0]) act(m, photo, async () => { await uploadSinger(a, file.files[0]); after(); return 'Photo saved ✓'; }); };
    s.append(h('b', '', a), h('div', 'a-f', n, save), h('p', 'a-note', 'To join two spellings of the same singer, type the other singer\'s exact name. All songs move to that name.'), h('div', 'a-f', photo, file), m, names());
  }

  /* ---------- Categories ---------- */
  function categories(){
    const list = h('div'), n = input('New category name'), m = msg();
    const set = c => { setCats(c); if (!CATS.includes(cat)) cat = 'All'; rebuildIndex(); draw(); };
    const add = btn('Add', () => act(m, add, async () => { set((await api('POST', '/api/admin/categories', { name: n.value })).categories); n.value = ''; }), 'main');
    body.append(h('div', 'a-f', n, add), m, list);
    function draw(){
      list.innerHTML = '';
      CATS.slice(1, -1).forEach(k => {
        const c = SONGS.filter(s => s.category === k).length, r = row(k, nf(c) + ' songs', () => { filter = 'all'; query = k.toLowerCase(); limit = 40; picked.clear(); open('Songs'); });
        r.append(sure('Delete', c ? nf(c) + ' songs lose it. Sure?' : 'Tap again', b => act(m, b, async () => { set((await api('DELETE', '/api/admin/categories/' + encodeURIComponent(k))).categories); return 'Deleted ✓'; }))); list.append(r);
      });
    }
    draw();
  }

  /* ---------- Duplicates ---------- */
  async function duplicates(show = 'all'){
    await sizes(); if (page !== 'Duplicates') return; body.innerHTML = '';
    const all = dupGroups(), m = msg(), order = (a, b) => !!b.lyrics - !!a.lyrics || real(b.artist) - real(a.artist) || !!a.channel - !!b.channel || byDate(a, b);
    const extra = [];   // surely-the-same copies, beyond the best one of each
    all.forEach(g => { const kept = []; g.sort(order).forEach(s => { kept.some(k => sameSong(k, s)) ? extra.push(s) : kept.push(s); }); });
    const has = { all: () => true, imported: g => g.some(s => s.channel), singer: g => new Set(g.map(s => real(s.artist) ? singerKey(s.artist) : '')).size === 1 };
    const sel = select('Show', [['all', 'All'], ['imported', 'With an imported song'], ['singer', 'Same singer']].map(([k, t]) => [k, t + ' (' + nf(all.filter(has[k]).length) + ')']), show);
    if (extra.length) body.append(h('div', 'a-card', h('b', '', nf(extra.length) + ' sure duplicates'), h('p', 'a-note', 'Same title, and the same file or the same singer and length. The best copy of each stays: the one with lyrics first, then the one you had before.'),
      h('div', 'a-f', sure('Delete all sure duplicates', 'Tap again to delete ' + nf(extra.length), b => act(m, b, async () => { const t = await remove(extra); setTimeout(() => { if (page === 'Duplicates') duplicates(sel.value); }, 1500); return t; })))));
    body.append(m, h('p', 'a-note', all.length ? 'Check the rest by ear: tap a song to listen. Deleting removes it from the app only; the Telegram post stays.' : 'No duplicates left.'));
    if (!all.length) return;
    const list = h('div'); let max = 20; body.append(h('div', 'a-f', sel), list); sel.onchange = () => { max = 20; draw(); };
    const done = g => { all.splice(all.indexOf(g), 1); setTimeout(draw); };
    function draw(){
      list.innerHTML = ''; const now = all.filter(has[sel.value]);
      now.slice(0, max).forEach(g => {
        const card = h('div', 'a-card', h('b', '', g[0].title));
        g.forEach(s => {
          const r = row(norm(s.title) === norm(g[0].title) ? s.artist : s.title + ' · ' + s.artist, [s.dur ? fmt(s.dur) : '', s.date, s.lyrics ? 'lyrics' : 'no lyrics', s.channel ? 'imported from @' + s.channel : ''].filter(Boolean).join(' · '), () => load(SONGS.indexOf(s), true));
          r.firstChild.setAttribute('aria-label', 'Listen to ' + s.title + ', ' + s.artist);
          r.append(sure('Delete', 'Sure?', b => act(m, b, async () => { const t = await remove([s]); g.splice(g.indexOf(s), 1); g.length < 2 ? done(g) : setTimeout(draw); return t; }))); card.append(r);
        });
        card.append(h('div', 'a-f', btn('Keep all, they are different', () => { store('dupOk', [...(stored('dupOk') || []), dupKey(g)]); done(g); }))); list.append(card);
      });
      if (now.length > max) list.append(btn('Show more', () => { max += 20; draw(); }));
    }
    draw();
  }

  /* ---------- Import old posts ---------- */
  let job = null;   // the running or paused import: { ch, title, from, next, to, songs, blocked, auto }
  const keepJob = () => store('importJob', job);
  function importer(){
    job = job || stored('importJob');
    const setup = h('div'), chan = h('div'); body.append(setup, h('h2', '', 'Channels that add new posts by themselves'), chan,
      h('h2', '', 'Private channel, or only a few songs?'), h('p', 'a-note', 'Select the audio posts in Telegram and forward them to your bot. Each one is added and the bot replies. Turn off "hide sender name" so the original date is kept.'));
    if (job && job.running) progress(setup); else if (job) resume(setup); else start(setup);
    channels(chan);
  }
  function resume(box){
    box.innerHTML = '';
    const finished = job.next < job.from;
    box.append(h('div', 'a-card', h('b', '', 'Unfinished import: @' + job.ch), h('p', 'a-note', nf(job.songs.length) + ' songs found so far. ' + (finished ? 'All posts are checked.' : 'Next is post ' + nf(job.next) + '.')),
      h('div', 'a-f', finished ? btn('Review songs', () => review(box), 'main') : btn('Continue', () => progress(box), 'main'), finished || !job.songs.length ? null : btn('Review what was found', () => review(box)), sure('Discard', 'Tap again to discard', () => { job = null; keepJob(); start(box); }))));
  }
  function start(box){
    box.innerHTML = '';
    const ch = input('@channel or a post link'), m = msg(), next = h('div');
    const go = btn('Check channel', () => act(m, go, async () => {
      next.innerHTML = '';
      const p = ch.value.trim().replace(/^https?:\/\//i, '').replace(/^(www\.)?(t|telegram)\.me\/(s\/)?/i, '').replace(/^@/, '').split(/[/?#]/);
      const info = await api('POST', '/api/admin/import/check', { channel: p[0] }).catch(e => { throw new Error(/went wrong/.test(e.message) ? 'The import needs the new worker.js. See Overview for how to update it.' : e.message); });
      let last = parseInt(p[1], 10) || 0, note = '';
      if (!last) { m.textContent = 'Finding the newest post…'; last = await newest(info.channel).catch(() => 0); if (!last) note = 'I could not find the newest post number. In Telegram, copy the link of the newest post; the number at the end goes in "To post".'; }
      options(next, info, last, note); return ' ';
    }), 'main');
    ch.onkeydown = e => { if (e.key === 'Enter') go.click(); };
    box.append(h('div', 'a-card', h('b', '', 'Import old mezmurs from a channel'), h('p', 'a-note', '1. Make your bot an admin of the channel. 2. Type the channel here. 3. Check the songs that were found, then add them.'), h('div', 'a-f', ch, go), m, next));
  }
  /* Post numbers have gaps where posts were deleted, so many numbers are sampled at each step */
  async function newest(ch){
    const seen = async ids => (await api('POST', '/api/admin/import/exists', { channel: ch, ids })).ids;
    const first = []; for (let k = 0; k < 13; k++) for (let j = 0; j < 3; j++) first.push(Math.round(2 ** (k + 5) * (1 + j / 3)));
    let hits = await seen([1, ...first]), best = Math.max(0, ...hits); if (!best) hits = await seen(Array.from({ length: 40 }, (_, i) => i + 1)), best = Math.max(0, ...hits);
    if (!best) return 0;
    let span = Math.max(80, best * 2);
    for (;;) {
      const step = Math.max(1, Math.ceil(span / 40)); hits = await seen(Array.from({ length: 40 }, (_, i) => best + (i + 1) * step));
      const top = Math.max(0, ...hits); if (top) best = top;
      if (step === 1) { if (!top) return best; } else span = Math.min(span / 4, step * 8);
    }
  }
  function options(box, info, last, note){
    const from = input('From post', '1'), to = input('To post', last || ''), m = msg(), auto = h('input'); from.type = to.type = 'number'; from.min = to.min = 1; auto.type = 'checkbox'; auto.checked = true;
    const go = btn('Start', () => {
      const a = Math.max(1, parseInt(from.value, 10) || 1), b = parseInt(to.value, 10) || 0; if (b < a) { m.textContent = 'Enter the newest post number in "To post".'; return; }
      act(m, go, async () => { if (auto.checked && info.channel !== CHANNEL) await api('POST', '/api/admin/channels', { channel: info.channel }); job = { ch: info.channel, title: info.title, from: a, to: b, next: b, songs: [], blocked: 0 }; keepJob(); progress(box.closest('.a-card').parentNode); return ' '; });
    }, 'main');
    box.append(h('p', '', h('b', '', info.title), last ? ' · newest post ' + nf(last) : ''));
    if (note) box.append(h('p', 'a-note', note));
    if (!info.botAdmin) box.append(h('div', 'a-card a-warn', h('b', '', '@' + info.bot + ' is not an admin of this channel'), h('p', 'a-note', 'It may still work for a public channel, but new posts will not be added by themselves. To be safe, add the bot as an admin first.')));
    if (info.locked) box.append(h('div', 'a-card a-warn', h('b', '', 'Saving is restricted in this channel'), h('p', 'a-note', 'Telegram will not let the bot read the posts. In the channel settings, turn off "Restrict saving content", import, then turn it on again.')));
    box.append(h('div', 'a-f', h('label', '', 'From post'), from, h('label', '', 'to'), to), h('label', 'a-chk', auto, 'Also add new posts from this channel from now on'), go, m);
  }
  async function progress(box){
    box.innerHTML = '';
    const bar = h('div', 'a-prog', h('i')), text = msg(), found = h('p', 'a-note'), j = job;
    const pause = btn('Pause', () => { j.stop = true; pause.disabled = true; pause.textContent = 'Pausing…'; });
    box.append(h('div', 'a-card', h('b', '', 'Reading @' + j.ch), bar, text, found, h('p', 'a-note', 'Keep the app open. Copies of posts may flash in your chat with the bot; they are removed at once. If you leave, you can continue later from the same place.'), pause));
    const draw = t => { const all = j.to - j.from + 1, did = j.to - j.next; bar.firstChild.style.transform = 'scaleX(' + did / all + ')'; found.textContent = nf(did) + ' of ' + nf(all) + ' posts checked · ' + nf(j.songs.length) + ' songs found' + (j.blocked ? ' · ' + nf(j.blocked) + ' protected posts skipped' : ''); if (t !== undefined) text.textContent = t; };
    window._impDraw = draw; draw('');
    if (j.running) { pause.onclick = () => { j.stop = true; }; return; }
    j.running = true; j.stop = false; let lock = null, fails = 0, problem = '', full = false;
    try { lock = await navigator.wakeLock.request('screen'); } catch(e){}
    while (j.next >= j.from && !j.stop) {
      const ids = []; for (let i = j.next; i >= j.from && ids.length < 20; i--) ids.push(i);
      let r; try { r = await api('POST', '/api/admin/import/fetch', { channel: j.ch, ids }); fails = 0; }
      catch(e) { if (++fails > 4) { problem = e.message; break; } window._impDraw('Connection problem, trying again…'); await wait(3000 * fails); continue; }
      j.songs.push(...r.songs); j.next -= r.done; j.blocked += r.blocked;
      const { running, stop, ...plain } = j; full = !store('importJob', plain);
      if (r.error) { problem = r.error; break; }
      if (r.retryAfter) for (let s = r.retryAfter + 1; s > 0 && !j.stop; s--) { window._impDraw('Telegram asked for a short break: ' + s + ' s'); await wait(1000); }
      window._impDraw(full ? 'This phone is out of space for progress. Do not close the app before you add the songs.' : '');
    }
    j.running = false; if (lock) lock.release().catch(() => {});
    if (page !== 'Import' || tab !== 'admin') return;
    const at = document.querySelector('.a-prog'), holder = at ? at.closest('.a-card').parentNode : box;
    if (j.next < j.from) return review(holder);
    resume(holder); if (problem) holder.append(h('div', 'a-card a-warn', problem));
  }
  async function review(box){
    box.innerHTML = 'Comparing with your songs…'; await sizes(); box.innerHTML = '';
    const byId = new Set(SONGS.map(s => String(s.id))), titles = new Map(); SONGS.forEach(s => { const k = norm(s.title); titles.has(k) ? titles.get(k).push(s) : titles.set(k, [s]); });
    const gone = (DATA.edits && DATA.edits.songs) || {}, mine = new Set(), fresh = [], old = [], twice = [], maybe = new Set();
    job.songs.forEach(s => { if (mine.has(s.id)) return; mine.add(s.id); const k = norm(s.title), t = titles.get(k) || []; if (byId.has(String(s.id)) || (gone[s.id] && gone[s.id].deleted)) old.push(s); else if (t.some(x => sameSong(s, x))) twice.push(s); else { if (t.length) maybe.add(s.id); fresh.push(s); titles.set(k, [...t, s]); } });
    const off = new Set(), m = msg(), dupes = h('input'); dupes.type = 'checkbox'; dupes.onchange = () => label(); let max = 60;
    const list = h('div'), c = select('Category for songs without one', catOpts([['', 'Leave without category']]));
    const go = btn('', () => act(m, go, async () => {
      const put = [...fresh.filter(s => !off.has(s.id)), ...(dupes.checked ? twice : [])].map(s => ({ ...s, category: s.category || c.value })); if (!put.length) throw new Error('Select at least one song.');
      let expect = 0, added = 0;
      for (let i = 0; i < put.length; i += 300) {
        const part = put.slice(i, i + 300);
        for (let n = 0; ; n++) { try { const r = await api('POST', '/api/admin/import/save', { songs: part, expect }); expect = r.total; added += r.added; break; } catch(e) { if (n > 12 || !/catching up/.test(e.message)) throw e; await wait(6000); } }
        m.textContent = 'Added ' + nf(added) + ' of ' + nf(put.length) + '…'; if (i + 300 < put.length) await wait(1500);
      }
      const ids = new Set(SONGS.map(s => s.id)); put.forEach(({ fid, ...s }) => { if (!ids.has(s.id)) SONGS.push(s); });
      const playing = cur >= 0 ? SONGS[cur] : null; SONGS.sort(byDate); if (playing) cur = SONGS.indexOf(playing); rebuildIndex();
      job = null; keepJob(); box.innerHTML = '';
      const big = put.filter(s => s.size > 20 * 1024 * 1024).length;
      box.append(h('div', 'a-card', h('b', '', nf(put.length) + ' mezmurs added ✓'), h('p', 'a-note', 'Listeners get them within about 2 minutes.' + (big ? ' ' + nf(big) + ' over 20 MB: bots cannot stream files that big, so Telegram opens instead.' : '')), h('div', 'a-f', btn('Find duplicates', () => open('Duplicates'), 'main'), btn('See imported songs', () => { filter = 'imported'; query = ''; open('Songs'); }), btn('Import another channel', () => start(box)))));
      return ' ';
    }), 'main');
    const label = () => { go.textContent = 'Add ' + nf(fresh.length - off.size + (dupes.checked ? twice.length : 0)) + ' songs'; };
    const draw = () => { list.innerHTML = ''; fresh.slice(0, max).forEach(s => {
      const x = h('input'), r = h('label', 'a-row', x, h('span', 'go', h('b', '', s.title), h('small', '', [maybe.has(s.id) ? '⚠ same title as another song' : '', s.artist, s.category || 'no category', s.dur ? fmt(s.dur) : '', s.date].filter(Boolean).join(' · ')))); x.type = 'checkbox'; x.checked = !off.has(s.id);
      x.onchange = () => { x.checked ? off.delete(s.id) : off.add(s.id); label(); }; list.append(r);
    }); if (fresh.length > max) list.append(btn('Show more', () => { max += 100; draw(); })); };
    label(); draw();
    box.append(h('div', 'a-card', h('b', '', nf(fresh.length) + ' new songs from @' + job.ch), h('p', 'a-note', (maybe.size ? nf(maybe.size) + ' have the same title as another song; add them and compare in Duplicates. ' : '') + (old.length ? nf(old.length) + ' were imported or deleted before and are skipped. ' : '') + 'Names can be fixed later in Songs.'),
      twice.length ? h('label', 'a-chk', dupes, 'Also add ' + nf(twice.length) + ' that you surely have already') : null,
      fresh.length || twice.length ? h('div', 'a-f', c, go) : null, fresh.length ? h('div', 'a-f', btn('Tick all', () => { off.clear(); label(); draw(); }), btn('Untick all', () => { fresh.forEach(s => off.add(s.id)); label(); draw(); })) : null, m, list, h('div', 'a-f', sure('Discard', 'Tap again to discard', () => { job = null; keepJob(); start(box); }))));
  }
  async function channels(box){
    box.textContent = 'Loading…'; const m = msg();
    try {
      const d = await api('GET', '/api/admin/channels'); box.textContent = '';
      d.channels.forEach(c => { const r = h('div', 'a-row', h('span', 'go', h('b', '', '@' + c), h('small', '', c === d.primary ? 'Main channel' : 'New audio posts are added while the bot is an admin there'))); if (c !== d.primary) r.append(sure('Remove', 'Tap again', b => act(m, b, async () => { await api('DELETE', '/api/admin/channels/' + encodeURIComponent(c)); channels(box); }))); box.append(r); });
      box.append(m);
    } catch(e) { box.textContent = e.message; }
  }

  window._admin = () => { if (!root.firstChild) open(page); };
  open(page);
})();
