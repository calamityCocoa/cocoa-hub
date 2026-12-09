// Cocoa's Switch 2 Hub: home page. Data from servers, players and mod pages goes in as text, never as HTML.
{
'use strict';
const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = String(text); if (cls) e.className = cls; return e; };
const safeHref = u => /^(https?:\/\/|\/)/i.test(u || '') ? u : null;
const link = (text, href, cls) => { const a = el('a', text, cls); const h = safeHref(href); if (h) { a.href = h; if (/^https?:/i.test(h)) a.rel = 'noopener'; } return a; };
function ago(s) {
  if (s == null) return 'unknown';
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' min';
  if (s < 86400) return Math.round(s / 3600) + ' h';
  return Math.round(s / 86400) + ' days';
}
const mb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';

// ------------------------------------------------------------------ live server
function drawGrid(size, racers) {
  const g = $('grid24'); g.replaceChildren();
  for (let i = 0; i < size; i++) {
    const p = racers[i];
    const d = el('div', null, 'place' + (p ? (p.searching ? ' looking' : ' taken') : ''));
    d.setAttribute('role', 'listitem');
    d.append(el('i', i + 1), el('span', p ? (p.name || 'Racer') : 'Open'));
    g.append(d);
  }
}
// copy buttons: address, watermark
let toastTimer;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1800); }
function copyRow(label, value, display) {
  const row = el('div', null, 'copy');
  const code = el('code', display || value);
  const b = el('button', 'Copy', 'copy-btn'); b.type = 'button';
  b.setAttribute('aria-label', 'Copy ' + label);
  b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(value); toast(label + ' copied'); }
    catch (e) { toast('Select the text to copy it'); }
  });
  row.append(code, b);
  return row;
}
function serverCard(s) {
  const st = s.stats || {};
  const c = el('article', null, 'server');
  const head = el('div', null, 'server-head');
  const h = el('h3'); h.append(el('span', null, 'dot ' + (s.ok ? 'up' : 'down')), document.createTextNode(s.name));
  const by = el('p', null, 'mute small');
  by.append(document.createTextNode(`Run by ${s.run_by}. Software: `), link(s.software, s.software_url), document.createTextNode('.'));
  head.append(h, by, el('p', s.ok ? `Up for ${ago(st.uptime)}, ${st.counts?.online ?? 0} online now.` : `Not answering right now.`, 'small'));
  const info = el('div', null, 'server-info');
  info.append(head, el('p', s.note));
  (st.announcements || []).forEach(a => {
    const p = el('p', null, 'announce');
    (a.parts || []).forEach(part => p.append(part.link ? link(part.link, part.link) : document.createTextNode(part.text || '')));
    info.append(p);
  });
  const wrap = el('div', null, 'scroll');
  const t = el('table'); const thead = el('thead'), hr = el('tr');
  [['Game', ''], ['Online', 'n'], ['Looking', 'n'], ['Rooms', 'n'], ['Room size', 'n']].forEach(([x, k]) => hr.append(el('th', x, k)));
  thead.append(hr); const tb = el('tbody');
  (st.games || []).forEach(g => {
    const tr = el('tr');
    tr.append(el('td', g.name + (g.enabled ? '' : ' (closed)')));
    [g.online, g.searching, g.rooms, g.room_size].forEach(v => tr.append(el('td', v ?? 0, 'n')));
    tb.append(tr);
  });
  t.append(thead, tb); wrap.append(t); info.append(wrap);
  info.append(link('Open the server\'s status page', s.site, 'small'));

  // join: console or PC
  const join = el('div', null, 'join');
  join.append(el('h4', 'Join this server'));
  const tabs = el('div', null, 'tabs'); tabs.setAttribute('role', 'tablist');
  const panes = {};
  const addr = st.spout_port ? `${s.host}:${st.spout_port}` : s.host;
  const pc = st.game_port ? `${s.host}:${st.game_port}` : s.host;
  const wm = st.ca_sha256 || '';
  const steps = {
    console: () => {
      const ol = el('ol', null, 'steps');
      ol.append(el('li', 'In nup-loader, highlight Mario Kart World and press R.'));
      const li2 = el('li', 'Choose Dowse and enter this address:'); li2.append(copyRow('Address', addr)); ol.append(li2);
      if (wm) { const li3 = el('li', 'Check that the watermark on screen matches this, then connect:'); li3.append(copyRow('Watermark', wm, wm.match(/.{1,4}/g).join(' '))); ol.append(li3); }
      return ol;
    },
    pc: () => {
      const ol = el('ol', null, 'steps');
      ol.append(el('li', 'In Droplet, open Configure, then System, then Network, and turn online play on.'));
      const li2 = el('li', 'Enter the server:'); li2.append(copyRow('Server', pc)); ol.append(li2);
      const li3 = el('li', 'Pick the server\'s certificate: '); li3.append(link('download ca.der', s.ca_url)); ol.append(li3);
      return ol;
    }
  };
  ['console', 'pc'].forEach((k, i) => {
    const b = el('button', k === 'console' ? 'Switch 2' : 'PC (Droplet)', 'tab'); b.type = 'button';
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(i === 0)); b.id = `tab-${s.id}-${k}`;
    const pane = el('div', null, 'pane'); pane.setAttribute('role', 'tabpanel'); pane.setAttribute('aria-labelledby', b.id);
    pane.append(steps[k]()); pane.hidden = i !== 0; panes[k] = pane;
    b.addEventListener('click', () => {
      tabs.querySelectorAll('.tab').forEach(x => x.setAttribute('aria-selected', String(x === b)));
      Object.entries(panes).forEach(([kk, p]) => { p.hidden = kk !== k; });
    });
    tabs.append(b);
  });
  join.append(tabs, panes.console, panes.pc);
  c.append(info, join);
  return c;
}
let lastServers = "";
async function live() {
  let list;
  try { list = await (await fetch('/api/servers', { cache: 'no-store' })).json(); }
  catch (e) { $('f-status').textContent = "Can't reach the server feed right now. It retries every 15 seconds."; return; }
  const s = list[0];
  if (!s) return;
  const st = s.stats || { counts: {}, players: [], games: [] };
  const mk = (st.games || []).find(g => /mario kart/i.test(g.name)) || { online: 0, searching: 0, room_size: 24 };
  $('f-racing').textContent = mk.online ?? 0;
  $('f-search').textContent = mk.searching ?? 0;
  $('f-all').textContent = st.counts?.online ?? 0;
  $('f-dot').className = 'dot ' + (s.ok ? 'up' : 'down');
  $('f-status').textContent = s.ok
    ? `Raiders is up. Updated ${new Date(s.checked * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
    : `Raiders isn't answering right now.`;
  const racers = (st.players || []).filter(p => /mario kart/i.test(p.game || '') && (p.online || p.searching))
    .sort((a, b) => (a.searching ? 1 : 0) - (b.searching ? 1 : 0));
  const size = mk.room_size || 24;
  drawGrid(size, racers);
  $('grid-caption').textContent = racers.length
    ? `${racers.length} of ${size} places filled by players on Raiders right now.`
    : `A room holds ${size} racers. Nobody's on the grid right now: evenings are busiest.`;
  // rebuild the server cards only when something changed, so a half-typed copy or an open tab isn't reset
  const sig = JSON.stringify(list.map(x => [x.ok, x.stats?.counts, x.stats?.games, x.stats?.announcements, x.stats?.ca_sha256]));
  if (sig !== lastServers) {
    lastServers = sig;
    const box = $('server-list'), keep = box.querySelector('.tab[aria-selected=true]')?.id;
    box.replaceChildren(...list.map(serverCard));
    if (keep) document.getElementById(keep)?.click();
  }
}
async function project() {
  let list;
  try { list = await (await fetch('/api/droplet')).json(); } catch (e) { list = []; }
  const p = list[0], ul = $('commits'); ul.replaceChildren();
  if (!p || p.error || !p.commits) { const li = el('li'); li.append(el('time', ''), el('span', "GitLab didn't answer. The project link below still works.", 'mute')); ul.append(li); return; }
  p.commits.slice(0, 4).forEach(c => {
    const li = el('li');
    const t = el('time', new Date(c.date).toLocaleDateString([], { day: 'numeric', month: 'short' })); t.dateTime = c.date;
    li.append(t, link(c.title, c.url)); ul.append(li);
  });
}

// ------------------------------------------------------------------ character select
let cat = { criteria: [], mods: [] }, chosen = null, canEdit = false;
const verdict = m => {
  const v = cat.criteria.map(c => (m.checks || {})[c.key]);
  return v.every(x => x === true) ? 'passed' : v.some(x => x === false) ? 'failed' : 'testing';
};
const VERDICT = { passed: 'Cocoa Checked', testing: 'Being tested', failed: "Doesn't pass yet" };
const ORDER = { passed: 0, testing: 1, failed: 2 };
function img(m, cls) {
  const i = el('img', null, cls || '');
  i.src = m.image; i.alt = ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer';
  if (m.image.startsWith('/')) i.classList.add('portrait');
  return i;
}
function roster() {
  const r = $('roster'); r.replaceChildren();
  // the public site lists only mods with the seal; on this computer every mod shows, so its points can be ticked
  const mods = [...cat.mods].filter(m => canEdit || verdict(m) === 'passed').sort((a, b) => ORDER[verdict(a)] - ORDER[verdict(b)]);
  if (!mods.some(m => m.id === chosen)) chosen = mods[0]?.id;
  r.hidden = !mods.length;
  if (!mods.length) { $('detail').replaceChildren(el('p', 'No mod has the seal yet. Check back soon.')); return; }
  mods.forEach(m => {
    const v = verdict(m);
    const b = el('button', null, 'tile ' + v);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(m.id === chosen));
    b.setAttribute('aria-label', `${m.name}: ${VERDICT[v]}`);
    b.append(img(m), el('span', m.name, 'nm'));
    if (v === 'passed') { const s = el('img', null, 'seal'); s.src = '/cocoa-check.svg'; s.alt = ''; b.append(s); }
    b.addEventListener('click', () => { chosen = m.id; roster(); detail(); });
    r.append(b);
  });
}
async function setCheck(m, key, value) {
  const r = await fetch('/api/manage/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: m.id, key, value }) });
  if (r.ok) { m.checks = (await r.json()).checks; roster(); detail(); }
}
function detail() {
  const m = cat.mods.find(x => x.id === chosen), d = $('detail');
  d.replaceChildren();
  if (!m) return;
  const v = verdict(m);
  const shot = el('div', null, 'shot'); shot.append(img(m));
  if (v === 'passed') { const s = el('img', null, 'stamp'); s.src = '/cocoa-check.svg'; s.alt = 'Cocoa Check seal'; shot.append(s); }
  const body = el('div');
  body.append(el('span', VERDICT[v], 'verdict ' + v), el('h3', m.name));
  const by = el('p', 'By ', 'by'); by.append(m.author_url ? link(m.author, m.author_url) : document.createTextNode(m.author));
  body.append(by, el('p', m.kind === 'Extra slot' ? `Adds ${m.replaces}.` : `${m.kind} mod, replaces ${m.replaces}.`, 'small'));
  const ul = el('ul', null, 'checks');
  cat.criteria.forEach(c => {
    const val = (m.checks || {})[c.key];
    const li = el('li', null, val === true ? 'yes' : val === false ? 'no' : 'unk'); li.title = c.hint;
    const inner = [el('b', val === true ? '✓' : val === false ? '✗' : '?'), document.createTextNode(c.label)];
    if (canEdit) {
      const btn = el('button'); btn.type = 'button'; btn.append(...inner);
      btn.setAttribute('aria-label', `${c.label}: ${val === true ? 'yes' : val === false ? 'no' : 'not checked'}. Change`);
      btn.addEventListener('click', () => setCheck(m, c.key, val == null ? true : val === true ? false : null));
      li.append(btn);
    } else li.append(...inner);
    ul.append(li);
  });
  body.append(ul);
  const more = el('div');
  more.append(el('p', m.notes, 'notes'));
  if (m.license) {
    const lic = el('p', null, 'license');
    lic.append(document.createTextNode('License: '), link(m.license.name, m.license.url),
      document.createTextNode(m.license.redistribute === 'yes' ? '. Sharing on other sites is allowed.' :
        '. The author asks to be contacted before it is shared on other sites, so downloads come straight from their GameBanana page.'));
    more.append(lic);
  }
  if (m.downloads?.length) {
    const dl = el('ul', null, 'dl');
    m.downloads.forEach(f => {
      const li = el('li'), a = link(null, f.url);
      a.append(el('span', f.note ? `${f.note} (${f.name})` : f.name), el('small', `${mb(f.size)} from GameBanana`));
      li.append(a); dl.append(li);
    });
    more.append(dl);
  }
  if (m.recipe) {
    const p = el('p', null, 'mt'); const a = link("Patch it with Cocoa's fixes", '/patcher?mod=' + m.id, 'btn');
    p.append(a); more.append(p);
    more.append(el('p', "Download it above, then the patcher applies everything Cocoa changed to make it work on a console.", 'small'));
  }
  else if (m.recipe_blocked) more.append(el('p', m.recipe_blocked, 'small mt'));
  if (m.source) { const p = el('p', null, 'small mt'); p.append(link('Mod page and screenshots', m.source)); more.append(p); }
  if (canEdit) more.append(el('p', 'On this computer you can click a point to change it: ✓, then ✗, then not checked.', 'small mt'));
  d.append(shot, body, more);
}
async function mods() {
  try { cat = await (await fetch('/data/catalog.json', { cache: 'no-store' })).json(); } catch (e) { return; }
  try {
    const r = await fetch('/api/manage/state', { cache: 'no-store' });
    if (r.ok) { canEdit = true; $('manager').hidden = false; $('nav-manager').hidden = false; manager(await r.json()); }
  } catch (e) { /* the public site has no manager */ }
  if (canEdit) { try { cat = await (await fetch('/api/manage/catalog', { cache: 'no-store' })).json(); } catch (e) {} }
  roster(); detail();
}

// ------------------------------------------------------------------ manager (local hub only)
let picks = null;
async function refresh() {
  try { const r = await fetch('/api/manage/state', { cache: 'no-store' }); if (r.ok) manager(await r.json()); } catch (e) {}
}
function manager(s) {
  if (!picks) picks = new Set(s.active);
  $('console-state').textContent = `Console ${s.console.host}: FTP ${s.console.up ? 'on' : 'off'}.`;
  const box = $('mgr-list'); box.replaceChildren();
  s.mods.forEach(m => {
    const lab = el('label'), cb = el('input'); cb.type = 'checkbox'; cb.checked = picks.has(m.name); cb.id = 'mod-' + m.name;
    cb.addEventListener('change', () => { cb.checked ? picks.add(m.name) : picks.delete(m.name); });
    const t = el('div'); t.append(el('b', m.name), el('p', `${m.files} files${m.on ? ', on the console now' : ''}`));
    m.slots.forEach(x => t.append(el('p', `Extra slot ${x.actor}, from ${x.donor}`)));
    lab.append(cb, t); box.append(lab);
  });
  const j = s.job;
  $('apply').disabled = j.running || !s.console.up;
  $('apply-state').textContent = j.running ? 'Sending…' : j.ok === true ? 'Sent. Start the game.' : j.ok === false ? 'Sending failed. The log below says why.' : s.console.up ? '' : 'Turn on FTP on the console to send.';
  $('log').hidden = !j.log; $('log').textContent = j.log;
  if (j.running) setTimeout(refresh, 1500);
}
$('apply').addEventListener('click', async () => {
  const r = await fetch('/api/manage/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mods: [...picks] }) });
  if (!r.ok) $('apply-state').textContent = (await r.json()).error;
  setTimeout(refresh, 300);
});

drawGrid(24, []);
live(); project(); mods();
setInterval(() => { if (!document.hidden) live(); }, 15000);
}
