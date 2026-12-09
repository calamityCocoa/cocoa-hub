// Patcher page: reads archives in the browser, shows what's inside, writes an nx2-flow mod set zip.
{
'use strict';
const P = window.PatcherCore, $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = String(text); if (cls) e.className = cls; return e; };
const mb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const ZS = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd]);

let sources = [], userTable = null, example = true, nameTouched = false;

// ---------------------------------------------------------------- reading
let libarchive = null;
async function readArchive(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf[0] === 0x50 && buf[1] === 0x4b) {   // zip: fflate, no worker needed
    const un = fflate.unzipSync(buf);
    return Object.entries(un).filter(([p]) => !p.endsWith('/')).map(([path, data]) => ({ path, data }));
  }
  if (!libarchive) {
    const mod = await import('/vendor/libarchive/libarchive.js');
    mod.Archive.init({ workerUrl: '/vendor/libarchive/worker-bundle.js' });
    libarchive = mod.Archive;
  }
  const a = await libarchive.open(file);
  const tree = await a.extractFiles();
  const out = [];
  const walk = async (node, pre) => {
    for (const [name, v] of Object.entries(node)) {
      if (v instanceof File || v instanceof Blob) out.push({ path: pre + name, data: new Uint8Array(await v.arrayBuffer()) });
      else if (v && typeof v === 'object') await walk(v, pre + name + '/');
    }
  };
  await walk(tree, '');
  try { await a.close?.(); } catch (e) {}
  return out;
}
async function readEntryTree(entry, pre, out) {
  if (entry.isFile) {
    const f = await new Promise((ok, no) => entry.file(ok, no));
    out.push({ path: pre + entry.name, data: new Uint8Array(await f.arrayBuffer()) });
  } else if (entry.isDirectory) {
    const r = entry.createReader();
    let batch;
    do {
      batch = await new Promise((ok, no) => r.readEntries(ok, no));
      for (const e of batch) await readEntryTree(e, pre + entry.name + '/', out);
    } while (batch.length);
  }
}

async function addSource(name, getEntries) {
  if (example) { sources = []; example = false; }
  const s = { archive: name, groups: [], other: [], busy: true };
  sources.push(s); render();
  try {
    const entries = await getEntries();
    Object.assign(s, P.analyze(entries, name), { busy: false });
    if (!s.groups.length) s.error = "No Mario Kart World game files found inside. The patcher looks for folders like Model, Tex, Layout or romfs.";
  } catch (e) {
    Object.assign(s, { busy: false, error: `Couldn't open this file: ${e.message || e}. Is it a zip, 7z or rar?` });
  }
  if (!nameTouched) {
    const named = sources.filter(x => x.groups.some(g => g.use));
    $('setname').value = named.length === 1 ? named[0].groups.find(g => g.use).name : named.length > 1 ? 'MyMods' : $('setname').value;
  }
  render();
}

function handleFiles(list) {
  [...list].forEach(f => addSource(f.name, () => readArchive(f)));
}

// ---------------------------------------------------------------- rendering
function render() {
  const box = $('sources'); box.replaceChildren();
  sources.forEach((s, i) => {
    const d = el('div', null, 'src');
    const head = el('div', null, 'src-head');
    head.append(el('b', s.archive));
    if (!example) {
      const rm = el('button', 'Remove'); rm.type = 'button';
      rm.addEventListener('click', () => { sources.splice(i, 1); render(); });
      head.append(rm);
    }
    d.append(head);
    if (s.busy) d.append(el('p', 'Reading…', 'busy'));
    if (s.error) d.append(el('p', s.error, 'skipped'));
    s.groups.forEach((g, gi) => {
      const row = el('label', null, 'grp'), cb = el('input');
      cb.type = 'checkbox'; cb.checked = g.use; cb.id = `g-${i}-${gi}`; cb.disabled = example;
      cb.addEventListener('change', () => { g.use = cb.checked; render(); });
      const t = el('span');
      t.append(document.createTextNode(g.label || '(top level)'));
      t.append(el('small', `${g.files.length} game files${s.groups.length > 1 ? (g.use ? '' : ', not used: replaces the same files as another folder') : ''}`));
      row.append(cb, t); d.append(row);
    });
    if (s.other.length) d.append(el('p', `Left out ${s.other.length} file${s.other.length > 1 ? 's' : ''} that aren't game files: ${s.other.slice(0, 4).map(p => p.split('/').pop()).join(', ')}${s.other.length > 4 ? ', …' : ''}`, 'skipped'));
    box.append(d);
  });
  output();
}

let built = null;
function output() {
  const setName = P.cleanName($('setname').value);
  $('example').hidden = !example;
  $('out-title').textContent = setName;
  $('cfg-line').textContent = 'modset=' + setName;
  const { files, clashes } = P.merge(sources.filter(s => !s.busy));
  const bytes = files.reduce((n, f) => n + f.data.length, 0);
  // folder tree, files counted per folder
  const dirs = new Map();
  files.forEach(f => { const d = f.rel.split('/').slice(0, -1).join('/'); dirs.set(d, (dirs.get(d) || 0) + 1); });
  const lines = ['nx2-flow/', `  ${P.TITLE}/`, '    modsets/', `      ${setName}/`];
  [...dirs.entries()].sort().forEach(([d, n]) => lines.push(`        ${d}/  ${n} file${n > 1 ? 's' : ''}`));
  $('out-tree').textContent = files.length ? lines.join('\n') : 'Nothing yet.';
  const info = P.describe(files);
  const notes = [...info.notes];
  clashes.forEach(c => notes.push({ level: 'warn', text: `${c.rel} is in both ${c.loser} and ${c.winner}. ${c.winner} wins.` }));
  // size table
  let table = null, tableFrom = '';
  const own = files.find(f => f.rel === P.RSTB);
  try {
    if (own) { table = P.rstbParse(fzstd.decompress(own.data)); tableFrom = 'the mod\'s own table'; }
    else if (userTable) { table = P.rstbParse(userTable); tableFrom = 'your table'; }
  } catch (e) { notes.push({ level: 'error', text: `The size table couldn't be read: ${e.message}.` }); table = null; }
  let raised = [];
  if (table && !example) {
    files.forEach(f => { if (f.rawSize === undefined) f.rawSize = P.rawSizeOf(f, fzstd.decompress); });
    raised = P.rstbRaise(table, files);
    notes.push({ level: 'ok', text: raised.length ? `Size table: raised ${raised.length} entr${raised.length > 1 ? 'ies' : 'y'} in ${tableFrom} so the bigger files load.` : `Size table: every file already fits ${tableFrom}.` });
  } else if (!example && files.some(f => /\.(bfres|bntx)\.zs$/.test(f.rel))) {
    notes.push({ level: 'warn', text: 'Size table not changed. If the character shows up invisible or the game crashes, add your game\'s size table above.' });
  }
  if (!files.length && !example && sources.length) notes.push({ level: 'error', text: 'No game files selected.' });
  $('out-sum').textContent = files.length ? `${files.length} files, ${mb(bytes)}${clashes.length ? `, ${clashes.length} replaced by a later mod` : ''}` : '';
  const COVER = [['model', 'Model'], ['textures', 'Textures'], ['portraits', 'Select portraits'], ['mapIcon', 'Minimap icon'],
    ['resultsIcon', 'Results icon'], ['text', 'Names (text)'], ['voice', 'Voice and sound'], ['slotData', 'Extra slot data']];
  const cv = $('cover'); cv.replaceChildren();
  if (files.length) COVER.forEach(([k, label]) => {
    const li = el('li', null, info.cover[k] ? 'yes' : 'no'); li.append(el('b', info.cover[k] ? '✓' : '–'), document.createTextNode(label)); cv.append(li);
  });
  const nl = $('notes'); nl.replaceChildren();
  notes.forEach(n => nl.append(el('li', n.text, n.level)));
  const bad = notes.some(n => n.level === 'error');
  $('download').disabled = example || !files.length || bad || sources.some(s => s.busy);
  $('download').textContent = `Download ${setName}.zip`;
  built = { setName, files, table: raised.length || own ? table : null, raised, notes };
}

function download() {
  if (!built) return;
  const { setName, files, table, raised, notes } = built;
  const zipIn = {};
  P.outputPaths(setName, files).forEach(o => { if (o.file.rel !== P.RSTB) zipIn[o.path] = [o.file.data, { level: 0 }]; });
  if (table) zipIn[`nx2-flow/${P.TITLE}/modsets/${setName}/${P.RSTB}`] = [P.zstdStore(P.rstbBuild(table)), { level: 0 }];
  const summary = ['What the patcher found:', ...notes.map(n => '- ' + n.text),
    ...(raised.length ? ['', 'Size table entries raised:', ...raised.map(r => `- ${r.rel}: ${r.from ?? 'none'} -> ${r.to}`)] : [])];
  zipIn[`README-${setName}.txt`] = [new TextEncoder().encode(P.readme(setName, summary)), { level: 6 }];
  const zip = fflate.zipSync(zipIn);
  const url = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
  const a = el('a'); a.href = url; a.download = `${setName}.zip`; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------------------------------------------------------------- example state, events
function showExample() {
  const files = ['1', '2', '4', 'L'].map(s => `Layout/CharaSelectIcon_Driver_Koopa_00_${s}.Nin_Ounce_NVN2.bntx.zs`)
    .concat(['Layout/CommonCharaIcon_Driver_Koopa_00.Nin_Ounce_NVN2.bntx.zs', 'Layout/MapIcon_Driver_Koopa_00.Nin_Ounce_NVN2.bntx.zs',
      'Layout/MapIcon_DriverL_Koopa_00.Nin_Ounce_NVN2.bntx.zs', 'Tex/CmnTex_Driver_Koopa_Eye_Alb.bntx.zs', 'Tex/CmnTex_Driver_Koopa_Face_Alb.bntx.zs',
      'Tex/CmnTex_Driver_Koopa_Shell_Alb.bntx.zs', 'Tex/CmnTex_Driver_Koopa_SkinBody_Alb.bntx.zs', 'Tex/Driver_Koopa_Body_Alb.bntx.zs'])
    .map(rel => ({ path: 'FURY BOWSER/romfs/' + rel, data: ZS }));
  files.push({ path: 'FURY BOWSER/INSTALL.txt', data: new Uint8Array(1) }, { path: 'FURY BOWSER/mod-info.json', data: new Uint8Array(1) });
  sources = [P.analyze(files, 'fury_bowser_b9dd6.zip')];
  render();
}

const drop = $('drop');
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('over')));
drop.addEventListener('drop', e => {
  e.preventDefault();
  const items = [...(e.dataTransfer.items || [])];
  const entries = items.map(it => it.webkitGetAsEntry?.()).filter(Boolean);
  if (entries.some(en => en.isDirectory)) {
    entries.forEach(en => {
      if (en.isDirectory) addSource(en.name, async () => { const out = []; await readEntryTree(en, '', out); return out; });
      else en.file(f => handleFiles([f]));
    });
  } else handleFiles(e.dataTransfer.files);
});
$('pick').addEventListener('change', e => { handleFiles(e.target.files); e.target.value = ''; });
$('pick-dir').addEventListener('change', async e => {
  const list = [...e.target.files];
  if (!list.length) return;
  const top = (list[0].webkitRelativePath || '').split('/')[0] || 'Folder';
  addSource(top, async () => Promise.all(list.map(async f => ({ path: f.webkitRelativePath || f.name, data: new Uint8Array(await f.arrayBuffer()) }))));
  e.target.value = '';
});
$('setname').addEventListener('input', () => { nameTouched = true; output(); });
$('rstb').addEventListener('change', async e => {
  const f = e.target.files[0];
  userTable = null;
  if (f) {
    const b = new Uint8Array(await f.arrayBuffer());
    try { userTable = P.isZstd(b) ? fzstd.decompress(b) : b; P.rstbParse(userTable); }
    catch (err) { userTable = null; alert("That file isn't a size table. Pick ResourceSizeTable.Product.180.Nin_Ounce_NVN2.rsizetable.zs from your game's System/Resource folder."); e.target.value = ''; }
  }
  output();
});
$('download').addEventListener('click', download);
showExample();
}
