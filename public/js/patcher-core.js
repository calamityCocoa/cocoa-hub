// Patcher core: finds Mario Kart World game files inside any archive layout and lays them out for nx2-flow.
// Pure functions (no DOM), so the same file runs in the browser and in Node for tests.
(function (root) {
'use strict';
const TITLE = '0400c3f00006e000';
// top-level folders of the game's RomFS (Mario Kart World 1.8.0)
const TOP = ['AI', 'AS', 'AnimationEvent', 'Bake', 'Banc', 'Byml', 'Cull', 'ELink2', 'Effect', 'Env', 'Foliage', 'Font',
  'GameData', 'Grass', 'Layout', 'Lib', 'Logic', 'Mals', 'Model', 'Movie', 'Phive', 'RSDB', 'Rumble', 'SLink2', 'Shader',
  'Sound', 'StaffGhost', 'System', 'TerrainArc', 'Tex', 'UI'];
const TOP_LC = new Map(TOP.map(t => [t.toLowerCase(), t]));
const STOCK_DRIVERS = 'BabyDaisy BabyDaisyCasual BabyDaisyExplore BabyDaisyMarine BabyDaisyRacing BabyLuigi BabyLuigiFactory BabyLuigiRacing BabyMario BabyMarioFactory BabyMarioRacing BabyMarioSwim BabyPeach BabyPeachCasual BabyPeachExplore BabyPeachMarine BabyPeachRacing BabyRosetta BabyRosettaCasual BabyRosettaExplore BabyRosettaMarine BabyRosettaRacing Basabasa Bull Catherine CatherineLagoonCity CatherineRacing Choropoo Cow Crab DK DKOffroad Daisy DaisyCasual DaisyDesert DaisyLagoonCity DaisyOffroad DaisyRacing DaisySwim FishBone Gabon Gamane Hacchin HammerBros Hanachan Heyho HeyhoRacing HeyhoSnow Jugem JugemAngler JugemRacing Karon KingTeresa KingTeresaMovie KingTeresaPirate KingTeresaRacing Kinopico KinopicoConductor KinopicoExplore KinopicoIce KinopicoRacing Kinopio KinopioDiner KinopioEngineer KinopioExplore KinopioRacing Koopa KoopaHotrod KoopaJr KoopaJrRacing KoopaJrRiders KoopaJrScout KoopaOffroad KoopaRacing KoopaRiders Kuribo Lifton Luigi LuigiCasual LuigiDesert LuigiFarmer LuigiLagoonCity LuigiMechanic LuigiOffroad LuigiOmatsuri LuigiRacing Mario MarioCasual MarioDesert MarioMechanic MarioOffroad MarioOmatsuri MarioPilot MarioRacing MarioSheriff MarioVacance Monte Nokonoko NokonokoFlagman NokonokoOffroad NokonokoRacing NokonokoRunner NokonokoSailor PackunFlower Patatenten Pauline PaulineOffroad Peach PeachCasual PeachFarmer PeachLagoonCity PeachOffroad PeachPilot PeachRacing PeachResort PeachYukata Penguin Poihana Poo Pukupuku Rosetta RosettaAurora RosettaCasual RosettaOffroad RosettaRacing Sambo Snowman Teren Totten Tuccondor Waluigi WaluigiDiner WaluigiHorror WaluigiMariachi WaluigiRacing WaluigiStadium Wario WarioDesert WarioDiner WarioFactory WarioFairy WarioPirate WarioRacing WarioStadium Yoshi YoshiCasual YoshiDelivery YoshiHachimaki YoshiIce YoshiMovie YoshiRacing YoshiStadium YoshiSwim'.split(' ');
const STOCK = new Set(STOCK_DRIVERS);
const NAMES = [['BabyMario', 'Baby Mario'], ['BabyLuigi', 'Baby Luigi'], ['BabyPeach', 'Baby Peach'], ['BabyDaisy', 'Baby Daisy'],
  ['BabyRosetta', 'Baby Rosalina'], ['KoopaJr', 'Bowser Jr.'], ['Koopa', 'Bowser'], ['KingTeresa', 'King Boo'], ['Kinopico', 'Toadette'],
  ['Kinopio', 'Toad'], ['Nokonoko', 'Koopa Troopa'], ['Heyho', 'Shy Guy'], ['Jugem', 'Lakitu'], ['Rosetta', 'Rosalina'], ['DK', 'Donkey Kong'],
  ['Crab', 'Sidestepper'], ['Karon', 'Dry Bones'], ['Kuribo', 'Goomba'], ['PackunFlower', 'Piranha Plant'], ['Pukupuku', 'Cheep Cheep'],
  ['HammerBros', 'Hammer Bro'], ['Hanachan', 'Wiggler'], ['FishBone', 'Fish Bone'], ['Mario', 'Mario'], ['Luigi', 'Luigi'], ['Peach', 'Peach'],
  ['Daisy', 'Daisy'], ['Yoshi', 'Yoshi'], ['Wario', 'Wario'], ['Waluigi', 'Waluigi'], ['Pauline', 'Pauline'], ['Cow', 'Cow'], ['Penguin', 'Penguin'],
  ['Snowman', 'Snowman']];
const JUNK = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)/i;
const RSTB = 'System/Resource/ResourceSizeTable.Product.180.Nin_Ounce_NVN2.rsizetable.zs';

function driverName(id) {
  const base = NAMES.find(([k]) => id.startsWith(k));
  if (!base) return id;
  const rest = id.slice(base[0].length);
  return rest ? `${base[1]} (${rest} costume)` : base[1];
}

// Where does the game path start inside an archive path? Returns {prefix, rel} or null.
function locate(path) {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
  let start = -1;
  for (let i = parts.length - 2; i >= 0; i--) if (parts[i].toLowerCase() === 'romfs') { start = i + 1; break; }
  if (start < 0) {
    for (let i = 0; i < parts.length - 1; i++) if (TOP_LC.has(parts[i].toLowerCase())) { start = i; break; }
  }
  if (start < 0) return null;
  const top = TOP_LC.get((parts[start] || '').toLowerCase());
  if (!top || start >= parts.length - 1) return null;
  const rel = [top, ...parts.slice(start + 1)].join('/');
  return { prefix: parts.slice(0, start).join('/'), rel };
}

function cleanName(s) {
  return (s || 'MyMod').replace(/\.(zip|7z|rar|tar|gz)$/i, '').replace(/[^A-Za-z0-9_-]+/g, '').slice(0, 40) || 'MyMod';
}

// prefix like "Yukata Rosalina Luma/romfs" or "0400C3F00006E000/romfs" or "atmosphere/contents/<tid>/romfs" -> a name
function nameFromPrefix(prefix, fallback) {
  const parts = prefix.split('/').filter(p => p && !/^romfs$/i.test(p) && !/^[0-9a-f]{16}$/i.test(p) &&
    !/^(atmosphere|contents|nx2-flow|modsets|mods)$/i.test(p));
  return cleanName(parts[parts.length - 1] || fallback);
}

function titleIn(prefix) {
  const m = prefix.match(/(?:^|\/)([0-9a-f]{16})(?:\/|$)/i);
  return m ? m[1].toLowerCase() : null;
}

// ---------------------------------------------------------------- zstd helpers
function isZstd(b) { return b.length >= 4 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd; }

// decompressed size from the frame header, or null when the frame doesn't say
function zstdContentSize(b) {
  if (!isZstd(b) || b.length < 6) return null;
  const fhd = b[4], fcsFlag = fhd >> 6, single = (fhd >> 5) & 1, dictFlag = fhd & 3;
  let p = 5 + (single ? 0 : 1) + [0, 1, 2, 4][dictFlag];
  const n = [single ? 1 : 0, 2, 4, 8][fcsFlag];
  if (!n) return null;
  let v = 0;
  for (let i = n - 1; i >= 0; i--) v = v * 256 + b[p + i];
  return n === 2 ? v + 256 : v;
}

// a valid zstd frame made of raw (stored) blocks: any zstd decoder reads it
function zstdStore(data) {
  const MAX = 128 * 1024, nblocks = Math.max(1, Math.ceil(data.length / MAX));
  const out = new Uint8Array(4 + 1 + 8 + nblocks * 3 + data.length);
  out.set([0x28, 0xb5, 0x2f, 0xfd, 0xe0], 0);
  let len = data.length;
  for (let i = 0; i < 8; i++) { out[5 + i] = len % 256; len = Math.floor(len / 256); }
  let p = 13;
  for (let k = 0; k < nblocks; k++) {
    const chunk = data.subarray(k * MAX, Math.min(data.length, (k + 1) * MAX));
    const hdr = (chunk.length << 3) | (k === nblocks - 1 ? 1 : 0);
    out[p] = hdr & 255; out[p + 1] = (hdr >> 8) & 255; out[p + 2] = (hdr >> 16) & 255;
    out.set(chunk, p + 3); p += 3 + chunk.length;
  }
  return out;
}

// ---------------------------------------------------------------- crc32
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(str) {
  const b = new TextEncoder().encode(str);
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------- resource size table
function rstbParse(raw) {
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (new TextDecoder().decode(raw.subarray(0, 6)) !== 'RESTBL') throw new Error('not a size table');
  const ns = dv.getUint32(10, true), count = dv.getUint32(14, true), named = dv.getUint32(18, true);
  const end = 22 + count * 8;
  const sizes = new Map();
  for (let i = 0; i < count; i++) sizes.set(dv.getUint32(22 + i * 8, true), dv.getUint32(26 + i * 8, true));
  const names = new Map();
  for (let i = 0; i < named; i++) {
    const o = end + i * (ns + 4);
    let s = raw.subarray(o, o + ns); const z = s.indexOf(0); if (z >= 0) s = s.subarray(0, z);
    names.set(new TextDecoder().decode(s), { off: o + ns, value: dv.getUint32(o + ns, true) });
  }
  return { raw, ns, sizes, names, end };
}

// sizes needed for a mod file, from its decompressed size. The console reserves memory per file from the
// table; a file bigger than its entry loads as nothing or aborts. Without the stock file to compare with,
// models get 1.5x their size (as the hub's own manager does when it has no stock twin), textures the exact rule.
function neededSize(rel, size) {
  const key = rel.replace(/\.zs$/, '');
  if (key.endsWith('.bntx')) return Math.ceil((size + 8200) / 128) * 128;
  if (key.endsWith('.bfres')) return size + Math.floor(size / 2);
  return null;
}

// with the player's game: the hub manager's rule. Compare with the stock file the mod replaces;
// a model also gets at least 1.5x its size (a mod's model can be far more complex than the one it replaces).
function neededWithStock(rel, size, stockEntry, stockRaw) {
  const key = rel.replace(/\.zs$/, '');
  if (key.endsWith('.bntx')) return Math.ceil((size + 8200) / 128) * 128;
  if (stockEntry != null && stockRaw != null) {
    let need = size + Math.max(stockEntry - stockRaw, 0);
    if (key.endsWith('.bfres')) need = Math.max(need, size + Math.floor(size / 2));
    return need;
  }
  if (key.endsWith('.bfres')) return size + Math.max(Math.floor(size / 4), 0x20000);
  return null;
}

function rstbGet(tbl, key) {
  const named = tbl.names.get(key);
  return named ? named.value : tbl.sizes.get(crc32(key)) ?? null;
}

function rstbRaise(tbl, files) {
  const changed = [];
  for (const f of files) {
    if (f.rel === RSTB || f.rawSize == null) continue;
    const need = f.need !== undefined ? f.need : neededSize(f.rel, f.rawSize);
    if (need == null) continue;
    const key = f.rel.replace(/\.zs$/, '');
    const named = tbl.names.get(key);
    const have = named ? named.value : tbl.sizes.get(crc32(key));
    if (have == null || have < need) {
      if (named) named.value = need; else tbl.sizes.set(crc32(key), need);
      changed.push({ rel: f.rel, from: have ?? null, to: need });
    }
  }
  return changed;
}

function rstbBuild(tbl) {
  const { raw, sizes, end } = tbl;
  const tail = raw.slice(end);
  const tdv = new DataView(tail.buffer);
  for (const v of tbl.names.values()) tdv.setUint32(v.off - end, v.value, true);
  const keys = [...sizes.keys()].sort((a, b) => a - b);
  const out = new Uint8Array(22 + keys.length * 8 + tail.length);
  out.set(raw.subarray(0, 22));
  const dv = new DataView(out.buffer);
  dv.setUint32(14, keys.length, true);
  keys.forEach((k, i) => { dv.setUint32(22 + i * 8, k, true); dv.setUint32(26 + i * 8, sizes.get(k), true); });
  out.set(tail, 22 + keys.length * 8);
  return out;
}

// ---------------------------------------------------------------- analysis
// entries: [{path, data: Uint8Array}] from one archive. Returns groups of game files (one per variant folder).
function analyze(entries, archiveName) {
  const groups = new Map(), other = [];
  for (const e of entries) {
    if (JUNK.test(e.path)) continue;
    const loc = locate(e.path);
    if (!loc) { other.push(e.path); continue; }
    if (!groups.has(loc.prefix)) groups.set(loc.prefix, { prefix: loc.prefix, title: titleIn(loc.prefix), files: [] });
    groups.get(loc.prefix).files.push({ rel: loc.rel, path: e.path, data: e.data, size: e.data.length });
  }
  const list = [...groups.values()].map(g => {
    g.name = nameFromPrefix(g.prefix, archiveName);
    g.label = g.prefix || archiveName;
    return g;
  });
  // variants: groups that replace the same files can't both be used; pick the first by default
  const seen = new Set();
  list.forEach(g => {
    const clash = g.files.some(f => seen.has(f.rel));
    g.use = !clash;
    if (g.use) g.files.forEach(f => seen.add(f.rel));
  });
  return { archive: archiveName, groups: list, other };
}

// what a set of game files covers, file by file
function describe(files) {
  const notes = [], actors = new Map(), langs = new Set();
  const cover = { model: false, textures: false, portraits: false, mapIcon: false, resultsIcon: false, text: false, voice: false,
    slotData: false, sizeTable: false };
  for (const f of files) {
    const r = f.rel;
    let m;
    if ((m = r.match(/^Model\/Driver_([A-Za-z0-9]+)\./))) { cover.model = true; actors.set(m[1], (actors.get(m[1]) || 0) + 1); }
    if ((m = r.match(/^Tex\/(?:CmnTex_)?Driver_([A-Za-z0-9]+)_/))) { cover.textures = true; actors.set(m[1], (actors.get(m[1]) || 0) + 1); }
    if (/^Layout\/CharaSelectIcon_/.test(r)) cover.portraits = true;
    if (/^Layout\/MapIcon_/.test(r)) cover.mapIcon = true;
    if (/^Layout\/CommonCharaIcon_/.test(r)) cover.resultsIcon = true;
    if ((m = r.match(/^Mals\/([A-Za-z]{4})\//))) { cover.text = true; langs.add(m[1]); }
    if (/^Sound\//.test(r)) cover.voice = true;
    if (/^RSDB\//.test(r)) cover.slotData = true;
    if (r === RSTB) cover.sizeTable = true;
    if (/\.zs$/.test(r) && !isZstd(f.data)) notes.push({ level: 'error', text: `${r} is named .zs but isn't zstd-compressed. The game won't read it.` });
    if (!/\.zs$/.test(r) && isZstd(f.data)) notes.push({ level: 'warn', text: `${r} is compressed but its name has no .zs ending.` });
  }
  const drivers = [...actors.keys()].map(id => ({ id, name: driverName(id), stock: STOCK.has(id) }));
  const replaces = drivers.filter(d => d.stock), adds = drivers.filter(d => !d.stock);
  if (replaces.length) notes.push({ level: 'info', text: `Replaces ${replaces.map(d => d.name).join(', ')}.` });
  if (adds.length) notes.push({ level: 'info', text: `Adds ${adds.map(d => d.id).join(', ')} as a new character or costume (extra slot).` });
  if (adds.length && !cover.slotData) notes.push({ level: 'warn', text: 'New character files but no RSDB files: the game won\'t list the new slot without its actor database.' });
  if (cover.slotData) notes.push({ level: 'warn', text: 'Changes the actor database (RSDB). Two mods with their own RSDB files can\'t be used together unless they were built together.' });
  if (cover.text) notes.push({ level: 'warn', text: `Replaces the whole text for ${[...langs].join(', ')}: names from other mods in the same set are lost. The hub's local manager edits names one by one instead.` });
  if (cover.sizeTable) notes.push({ level: 'info', text: 'Brings its own size table. It is used as the base for size changes.' });
  return { cover, drivers, notes };
}

// combine the chosen groups of several archives into one set; later sources win clashes
function merge(sources) {
  const byRel = new Map(), clashes = [];
  for (const s of sources) for (const g of s.groups) {
    if (!g.use) continue;
    for (const f of g.files) {
      if (byRel.has(f.rel)) clashes.push({ rel: f.rel, loser: byRel.get(f.rel).from, winner: g.name });
      byRel.set(f.rel, { ...f, from: g.name });
    }
  }
  return { files: [...byRel.values()].sort((a, b) => a.rel.localeCompare(b.rel)), clashes };
}

function rawSizeOf(f, decompress) {
  if (!/\.zs$/.test(f.rel)) return f.data.length;
  const s = zstdContentSize(f.data);
  if (s != null) return s;
  try { return decompress ? decompress(f.data).length : null; } catch (e) { return null; }
}

// the zip layout: nx2-flow/<title>/modsets/<Name>/<game path>
function outputPaths(setName, files) {
  const base = `nx2-flow/${TITLE}/modsets/${setName}/`;
  return files.map(f => ({ path: base + f.rel, file: f }));
}

function readme(setName, summary) {
  return [
    `${setName}: made with the patcher on Cocoa's Switch 2 Hub`,
    '',
    'Install (nx2-flow game loader):',
    '1. Copy the nx2-flow folder to the root of your SD card, or upload it over FTP. It merges with the one already there.',
    `2. Open nx2-flow/${TITLE}/game.cfg and set:  modset=${setName}`,
    '   The loader reads one mod set. To use more mods together, put them all in the patcher in one go.',
    '3. Start the game. log.txt in the same folder shows how many files were laid over the game ([mods] line).',
    '',
    ...summary,
    ''
  ].join('\r\n');
}

const api = { TITLE, TOP, RSTB, locate, analyze, describe, merge, outputPaths, readme, cleanName, driverName, isZstd,
  zstdContentSize, zstdStore, crc32, rstbParse, rstbRaise, rstbBuild, rstbGet, neededSize, neededWithStock, rawSizeOf };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PatcherCore = api;
})(typeof self !== 'undefined' ? self : this);
