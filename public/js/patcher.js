// Patcher page: pick a mod, add its download, point to your game; get the mod with Cocoa's fixes for nx2-flow.
{
'use strict';
const P = window.PatcherCore, G = window.GameCore, $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = String(text); if (cls) e.className = cls; return e; };
const mb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

let mods = [], mode = 'other', sources = [], game = null, gameTable = null, nameTouched = false;
const recipe = () => mods.find(m => m.id === mode)?.recipe || null;

// ---------------------------------------------------------------- reading downloads
let libarchive = null;
async function readArchive(file, buf) {
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const un = fflate.unzipSync(buf);
    return Object.entries(un).filter(([p]) => !p.endsWith('/')).map(([path, data]) => ({ path, data }));
  }
  if (!libarchive) {
    const mod = await import('/vendor/libarchive/libarchive.js');
    mod.Archive.init({ workerUrl: '/vendor/libarchive/worker-bundle.js' });
    libarchive = mod.Archive;
  }
  const a = await libarchive.open(file);
  const tree = await a.extractFiles(), out = [];
  const walk = async (node, pre) => {
    for (const [name, v] of Object.entries(node)) {
      if (v instanceof Blob) out.push({ path: pre + name, data: new Uint8Array(await v.arrayBuffer()) });
      else if (v && typeof v === 'object') await walk(v, pre + name + '/');
    }
  };
  await walk(tree, '');
  return out;
}
async function readEntryTree(entry, pre, out) {
  if (entry.isFile) {
    const f = await new Promise((ok, no) => entry.file(ok, no));
    out.push({ path: pre + entry.name, data: new Uint8Array(await f.arrayBuffer()) });
  } else if (entry.isDirectory) {
    const r = entry.createReader(); let batch;
    do {
      batch = await new Promise((ok, no) => r.readEntries(ok, no));
      for (const e of batch) await readEntryTree(e, pre + entry.name + '/', out);
    } while (batch.length);
  }
}
async function addSource(name, load) {
  const s = { archive: name, groups: [], other: [], busy: true };
  sources.push(s); render();
  try {
    const { entries, sha } = await load();
    Object.assign(s, P.analyze(entries, name), { sha, busy: false });
    if (!s.groups.length) s.error = 'No Mario Kart World game files inside. The patcher looks for folders like Model, Tex, Layout or romfs.';
  } catch (e) {
    Object.assign(s, { busy: false, error: `Couldn't open this file (${e.message || e}). Is it a zip, 7z or rar?` });
  }
  render();
}
function handleFiles(list) {
  [...list].forEach(f => addSource(f.name, async () => {
    const buf = new Uint8Array(await f.arrayBuffer());
    const sha = crypto.subtle ? hex(await crypto.subtle.digest('SHA-256', buf)) : null;
    return { entries: await readArchive(f, buf), sha };
  }));
}

// ---------------------------------------------------------------- the game
async function pickGame(f) {
  const st = $('game-state');
  game = null; gameTable = null;
  st.className = 'small'; st.textContent = 'Reading the game file…';
  try {
    const head = new Uint8Array(await f.slice(0, 8).arrayBuffer());
    if (new TextDecoder().decode(head.subarray(0, 3)) === 'NUP') {
      const g = await G.openNup(async (off, len) => new Uint8Array(await f.slice(off, off + len).arrayBuffer()));
      if (!g.titles.some(t => t.id === P.TITLE)) throw new Error("this package isn't Mario Kart World");
      if (!g.has(P.RSTB)) throw new Error('this game version has no 1.8.0 size table; the recipes are for Mario Kart World 1.8.0');
      game = g;
      st.textContent = `Mario Kart World found: ${g.count.toLocaleString()} game files.`;
    } else {
      const b = new Uint8Array(await f.arrayBuffer());
      gameTable = P.rstbParse(P.isZstd(b) ? fzstd.decompress(b) : b);
      st.textContent = 'Size table loaded. For Cocoa recipes, choose the whole .nup game file instead.';
    }
    st.className = 'small ok';
  } catch (e) {
    st.className = 'small bad';
    st.textContent = `That file didn't work: ${e.message}. Choose Mario Kart World [0400C3F00006E000].nup from your SD card's games folder.`;
  }
  render();
}

// ---------------------------------------------------------------- page
let criteria = [];
// only mods with every Cocoa Check point are offered
const sealed = m => criteria.length > 0 && criteria.every(c => (m.checks || {})[c.key] === true);
function picks() {
  const box = $('picks'); box.replaceChildren();
  const list = mods.filter(m => sealed(m) && (m.recipe || m.recipe_blocked));
  const card = (id, build) => {
    const b = el('button', null, 'pick' + (id === 'other' ? ' other' : ''));
    b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(mode === id));
    build(b);
    b.addEventListener('click', () => { mode = id; nameTouched = false; history.replaceState(null, '', id === 'other' ? '/patcher' : '/patcher?mod=' + id); render(); });
    box.append(b);
  };
  list.forEach(m => card(m.id, b => {
    const i = el('img'); i.src = m.image; i.alt = ''; i.referrerPolicy = 'no-referrer';
    if (m.image.startsWith('/')) i.className = 'portrait';
    const t = el('span', m.name); t.append(el('small', m.recipe ? m.kind : 'Not available yet'));
    b.append(i, t);
  }));
  card('other', b => { b.append(el('b', '+'), el('span', 'Another mod')); });
}

function getList() {
  const box = $('get'); box.replaceChildren();
  const r = recipe(), m = mods.find(x => x.id === mode);
  if (!r) {
    if (mode === 'other') box.append(el('p', 'Any Mario Kart World mod works here. Drop several to merge them into one mod set.', 'mute'));
    return;
  }
  box.append(el('p', r.one_of ? 'Download one of these from GameBanana, then add it below.' : 'Download this from GameBanana, then add it below.', 'mute'));
  const ul = el('ul', null, 'getlist');
  r.sources.forEach(src => {
    const have = sources.find(s => s.sha === src.sha256);
    const li = el('li', null, have ? 'have' : '');
    const a = el('a', src.label); a.href = src.url; a.rel = 'noopener';
    li.append(a, el('span', have ? 'Added: the version Cocoa tested' : src.file, 'state'));
    ul.append(li);
  });
  box.append(ul);
}

function sourceList() {
  const box = $('sources'); box.replaceChildren();
  const r = recipe();
  sources.forEach((s, i) => {
    const d = el('div', null, 'src'), head = el('div', null, 'src-head');
    head.append(el('b', s.archive));
    const rm = el('button', 'Remove'); rm.type = 'button';
    rm.addEventListener('click', () => { sources.splice(i, 1); render(); });
    head.append(rm); d.append(head);
    if (s.busy) d.append(el('p', 'Reading…', 'busy'));
    if (s.error) d.append(el('p', s.error, 'skipped'));
    if (r && !s.busy && !s.error && !r.sources.some(x => x.sha256 === s.sha))
      d.append(el('p', "This isn't the exact file Cocoa tested. It may be a newer version from the author: the fixes are still applied, but check it in game.", 'skipped'));
    s.groups.forEach((g, gi) => {
      const row = el('label', null, 'grp'), cb = el('input');
      cb.type = 'checkbox'; cb.checked = g.use; cb.id = `g-${i}-${gi}`;
      cb.addEventListener('change', () => { g.use = cb.checked; render(); });
      const t = el('span', g.label || '(top level)');
      t.append(el('small', `${g.files.length} game files${!g.use && s.groups.length > 1 ? ', not used: it replaces the same files as another folder' : ''}`));
      row.append(cb, t); d.append(row);
    });
    if (s.other.length) d.append(el('p', `Left out ${s.other.length} file${s.other.length > 1 ? 's' : ''} that aren't game files: ${s.other.slice(0, 4).map(p => p.split('/').pop()).join(', ')}${s.other.length > 4 ? ', …' : ''}`, 'skipped'));
    box.append(d);
  });
}

let ticket = 0, built = null;
async function output() {
  const my = ++ticket, r = recipe(), m = mods.find(x => x.id === mode);
  if (!nameTouched) {
    const g = sources.flatMap(s => s.groups).filter(g => g.use);
    $('setname').value = r ? r.set_name : g.length === 1 ? g[0].name : g.length ? 'MyMods' : 'MyMod';
  }
  const setName = P.cleanName($('setname').value);
  $('out-title').textContent = setName;
  $('cfg-line').textContent = 'modset=' + setName;
  $('download').textContent = `Download ${setName}.zip`;
  $('adj-head').hidden = !r;
  const adj = $('adjust'); adj.replaceChildren();
  (r?.adjustments || []).forEach(a => adj.append(el('li', a)));
  $('blocked').hidden = !m?.recipe_blocked; $('blocked').textContent = m?.recipe_blocked || '';
  $('step-get').hidden = $('step-game').hidden = !!m?.recipe_blocked;

  const ready = sources.filter(s => !s.busy);
  let { files, clashes } = P.merge(ready);
  const notes = [];
  if (r) files = files.filter(f => !r.drop.some(d => f.rel.startsWith(d)));
  const want = r ? r.sources.some(src => sources.some(s => s.sha === src.sha256)) || ready.some(s => s.groups.length) : files.length;
  const needGame = !!r;
  if (m?.recipe_blocked) { show([], [], [], null); return; }

  // names, one entry at a time, on your game's own text
  if (r?.names.length && game && files.length) {
    const bylang = new Map();
    r.names.forEach(([lang, msbt, label, text]) => { if (!bylang.has(lang)) bylang.set(lang, []); bylang.get(lang).push([msbt, label, text]); });
    for (const [lang, edits] of bylang) {
      const rel = `Mals/${lang}/MsgMain.msarc`;
      try {
        const raw = await game.read(rel);
        files.push({ rel, data: G.patchMsarc(raw, edits), from: 'Cocoa names' });
      } catch (e) { notes.push({ level: 'error', text: `Couldn't set the names for ${lang}: ${e.message}.` }); }
    }
    notes.push({ level: 'ok', text: `Names set in ${bylang.size} language${bylang.size > 1 ? 's' : ''}.` });
  }
  if (my !== ticket) return;

  // size table
  let table = null, raised = [];
  const own = files.find(f => f.rel === P.RSTB);
  try {
    if (game && files.length) {
      const stock = P.rstbParse(fzstd.decompress(await game.read(P.RSTB)));
      table = own ? P.rstbParse(fzstd.decompress(own.data)) : P.rstbParse(fzstd.decompress(await game.read(P.RSTB)));
      for (const f of files) {
        if (f.rel === P.RSTB) continue;
        f.rawSize = P.rawSizeOf(f, fzstd.decompress);
        if (f.rawSize == null) continue;
        const key = f.rel.replace(/\.zs$/, '');
        let stockRaw = null;
        if (game.has(f.rel)) stockRaw = /\.zs$/.test(f.rel) ? P.zstdContentSize(await game.head(f.rel, 32)) : game.size(f.rel);
        f.need = P.neededWithStock(f.rel, f.rawSize, P.rstbGet(stock, key), stockRaw);
      }
    } else if (gameTable && files.length) {
      table = own ? P.rstbParse(fzstd.decompress(own.data)) : P.rstbParse(gameTable.raw.slice());
      files.forEach(f => { f.rawSize = P.rawSizeOf(f, fzstd.decompress); delete f.need; });
    }
    if (table) {
      raised = P.rstbRaise(table, files);
      notes.push({ level: 'ok', text: raised.length ? `Size table: raised ${raised.length} entr${raised.length > 1 ? 'ies' : 'y'} so the bigger files load on a console.` : 'Size table: every file already fits.' });
    }
  } catch (e) { notes.push({ level: 'error', text: `The size table couldn't be updated: ${e.message}.` }); table = null; }
  if (my !== ticket) return;

  if (!table && files.some(f => /\.(bfres|bntx)\.zs$/.test(f.rel)))
    notes.push({ level: 'warn', text: needGame ? 'Choose your game in step 3 to finish the fixes.' : "Size table not changed. If the character shows up invisible or the game crashes, choose your game in step 3." });
  if (needGame && r.names.length && !game) notes.push({ level: 'warn', text: 'The names are set once you choose your game in step 3.' });
  clashes.forEach(c => notes.push({ level: 'warn', text: `${c.rel} is in both ${c.loser} and ${c.winner}. ${c.winner} wins.` }));
  show(files, notes, clashes, table, raised, setName, needGame && !game, want);
}

function show(files, notes, clashes, table, raised = [], setName = '', waitGame = false, want = false) {
  const info = P.describe(files.filter(f => !(f.from === 'Cocoa names')));
  const all = [...info.notes.filter(n => !(recipe() && /whole text/.test(n.text))), ...notes];
  const bytes = files.reduce((n, f) => n + f.data.length, 0);
  const extra = raised.length && !files.some(f => f.rel === P.RSTB) ? 1 : 0;
  $('out-sum').textContent = files.length ? `${files.length + extra} files, ${mb(bytes)}` : '';
  const dirs = new Map();
  files.forEach(f => { const d = f.rel.split('/').slice(0, -1).join('/'); dirs.set(d, (dirs.get(d) || 0) + 1); });
  if (raised.length && !files.some(f => f.rel === P.RSTB)) dirs.set('System/Resource', (dirs.get('System/Resource') || 0) + 1);
  const lines = ['nx2-flow/', `  ${P.TITLE}/`, '    modsets/', `      ${setName}/`];
  [...dirs.entries()].sort().forEach(([d, n]) => lines.push(`        ${d}/  ${n} file${n > 1 ? 's' : ''}`));
  $('out-tree').textContent = files.length ? lines.join('\n') : recipe() ? 'Waiting for the download.' : 'Drop a mod to start.';
  const COVER = [['model', 'Model'], ['textures', 'Textures'], ['portraits', 'Select portraits'], ['mapIcon', 'Minimap icon'],
    ['resultsIcon', 'Results icon'], ['text', 'Names'], ['voice', 'Voice and sound'], ['slotData', 'Extra slot data']];
  const textSet = files.some(f => f.from === 'Cocoa names');
  const cv = $('cover'); cv.replaceChildren();
  if (files.length) COVER.forEach(([k, label]) => {
    const on = info.cover[k] || (k === 'text' && textSet);
    const li = el('li', null, on ? 'yes' : 'no'); li.append(el('b', on ? '✓' : '–'), document.createTextNode(label)); cv.append(li);
  });
  const nl = $('notes'); nl.replaceChildren();
  all.forEach(n => nl.append(el('li', n.text, n.level)));
  const bad = all.some(n => n.level === 'error');
  $('download').disabled = !files.length || bad || waitGame || sources.some(s => s.busy);
  built = { setName, files, table: raised.length || files.some(f => f.rel === P.RSTB) ? table : null, raised, notes: all };
  $('step-get').classList.toggle('done', !!files.length);
  $('step-game').classList.toggle('done', !!(game || (gameTable && !recipe())));
}

function render() { picks(); getList(); sourceList(); output(); }

function download() {
  if (!built) return;
  const { setName, files, table, raised, notes } = built, r = recipe();
  const zipIn = {};
  P.outputPaths(setName, files).forEach(o => { if (o.file.rel !== P.RSTB) zipIn[o.path] = [o.file.data, { level: 0 }]; });
  if (table) zipIn[`nx2-flow/${P.TITLE}/modsets/${setName}/${P.RSTB}`] = [P.zstdStore(P.rstbBuild(table)), { level: 0 }];
  const summary = [...(r ? ["Cocoa's fixes:", ...r.adjustments.map(a => '- ' + a), ''] : []), 'What the patcher found:', ...notes.map(n => '- ' + n.text),
    ...(raised.length ? ['', 'Size table entries raised:', ...raised.map(x => `- ${x.rel}: ${x.from ?? 'none'} -> ${x.to}`)] : [])];
  zipIn[`README-${setName}.txt`] = [new TextEncoder().encode(P.readme(setName, summary)), { level: 6 }];
  const url = URL.createObjectURL(new Blob([fflate.zipSync(zipIn)], { type: 'application/zip' }));
  const a = el('a'); a.href = url; a.download = `${setName}.zip`; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------------------------------------------------------------- events
const drop = $('drop');
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('over')));
drop.addEventListener('drop', e => {
  e.preventDefault();
  const entries = [...(e.dataTransfer.items || [])].map(it => it.webkitGetAsEntry?.()).filter(Boolean);
  if (entries.some(en => en.isDirectory)) {
    entries.forEach(en => en.isDirectory
      ? addSource(en.name, async () => { const out = []; await readEntryTree(en, '', out); return { entries: out, sha: null }; })
      : en.file(f => handleFiles([f])));
  } else handleFiles(e.dataTransfer.files);
});
$('pick').addEventListener('change', e => { handleFiles(e.target.files); e.target.value = ''; });
$('pick-dir').addEventListener('change', e => {
  const list = [...e.target.files]; if (!list.length) return;
  const top = (list[0].webkitRelativePath || '').split('/')[0] || 'Folder';
  addSource(top, async () => ({ entries: await Promise.all(list.map(async f => ({ path: f.webkitRelativePath || f.name, data: new Uint8Array(await f.arrayBuffer()) }))), sha: null }));
  e.target.value = '';
});
$('game').addEventListener('change', e => { if (e.target.files[0]) pickGame(e.target.files[0]); });
$('setname').addEventListener('input', () => { nameTouched = true; output(); });
$('download').addEventListener('click', download);

fetch('/data/catalog.json').then(r => r.json()).then(c => {
  mods = c.mods; criteria = c.criteria;
  const want = new URLSearchParams(location.search).get('mod');
  const ok = m => sealed(m) && (m.recipe || m.recipe_blocked);
  mode = mods.some(m => m.id === want && ok(m)) ? want : (mods.find(m => ok(m) && m.recipe)?.id || 'other');
  render();
}).catch(() => { mode = 'other'; render(); });
}
