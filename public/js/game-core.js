// Reading the player's own copy of the game, and editing names in its text files.
// The site never hosts game files: recipes take what they need from the game the player picks.
(function (root) {
'use strict';
const td = new TextDecoder();

// ---------------------------------------------------------------- the .nup package (random access: only the parts needed are read)
// header: "NUP\1" ... u32 table offset at 8, u64 table size at 0x10. The table lists titles, folders and files.
async function openNup(read) {          // read(offset, length) -> Promise<Uint8Array>
  const head = await read(0, 0x20);
  if (td.decode(head.subarray(0, 3)) !== 'NUP') throw new Error("not a .nup game package");
  const hv = new DataView(head.buffer, head.byteOffset);
  const tocOff = hv.getUint32(8, true), tocSize = Number(hv.getBigUint64(0x10, true));
  const t = await read(tocOff, tocSize);
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  if (td.decode(t.subarray(0, 4)) !== 'TOC\u0001') throw new Error("the game package's table is missing");
  const nt = v.getUint32(4, true);
  const nd = Number(v.getBigUint64(8, true)), nf = Number(v.getBigUint64(16, true)), pool = Number(v.getBigUint64(24, true));
  const dirs = 0x30 + nt * 0x40, files = dirs + nd * 24, children = files + nf * 80;
  const name = r => { const o = v.getUint32(r, true), l = v.getUint32(r + 4, true); return td.decode(t.subarray(pool + o, pool + o + l)); };
  const index = new Map(), titles = [];
  const walk = (d, prefix) => {
    const first = v.getUint32(dirs + d * 24 + 8, true), count = v.getUint32(dirs + d * 24 + 12, true);
    for (let k = first; k < first + count; k++) {
      const c = v.getUint32(children + k * 4, true);
      if (c < nd) walk(c, prefix + name(dirs + c * 24) + '/');
      else {
        const r = files + (c - nd) * 80;
        index.set(prefix + name(r), { off: Number(v.getBigUint64(r + 16, true)), size: Number(v.getBigUint64(r + 24, true)) });
      }
    }
  };
  for (let i = 0; i < nt; i++) {
    const b = 0x30 + i * 0x40;
    titles.push({ id: v.getBigUint64(b, true).toString(16).padStart(16, '0'), version: v.getUint32(b + 20, true) });
    walk(v.getUint32(b + 16, true), '');
  }
  const get = p => { const e = index.get(p); if (!e) throw new Error('not in the game: ' + p); return e; };
  return { titles, count: index.size, has: p => index.has(p), size: p => index.get(p)?.size ?? null,
    read: p => { const e = get(p); return read(e.off, e.size); },
    head: (p, n) => { const e = get(p); return read(e.off, Math.min(n, e.size)); } };
}

// a dumped RomFS folder works too: map of path -> File
function openFolder(map) {
  const get = p => { const f = map.get(p); if (!f) throw new Error('not in the folder: ' + p); return f; };
  return { titles: [], count: map.size, has: p => map.has(p), size: p => map.get(p)?.size ?? null,
    read: async p => new Uint8Array(await get(p).arrayBuffer()),
    head: async (p, n) => new Uint8Array(await get(p).slice(0, n).arrayBuffer()) };
}

// ---------------------------------------------------------------- SARC + MSBT name edits (same method as the hub's mod manager)
function u16(b, o) { return b[o] | b[o + 1] << 8; }
function u32(b, o) { return (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0; }
function w32(b, o, x) { b[o] = x & 255; b[o + 1] = x >>> 8 & 255; b[o + 2] = x >>> 16 & 255; b[o + 3] = x >>> 24 & 255; }

function sarcRead(b) {
  if (td.decode(b.subarray(0, 4)) !== 'SARC') throw new Error('not a SARC file');
  const hl = u16(b, 4), dataoff = u32(b, 0xc), sh = u16(b, hl + 4), n = u16(b, hl + 6);
  const p = hl + sh, names = p + 16 * n + 8;
  const nodes = [], files = [];
  for (let i = 0; i < n; i++) {
    const nd = [u32(b, p + 16 * i), u32(b, p + 16 * i + 4), u32(b, p + 16 * i + 8), u32(b, p + 16 * i + 12)];
    nodes.push(nd);
    const no = names + (nd[1] & 0xffff) * 4; let e = no; while (b[e]) e++;
    files.push({ name: td.decode(b.subarray(no, e)), data: b.subarray(dataoff + nd[2], dataoff + nd[3]), start: nd[2] });
  }
  return { hl, sh, dataoff, nodes, files };
}

// keep every file at its original offset; when an earlier file grew, shift by a multiple of 0x2000 so alignment holds
function sarcWrite(b, s) {
  const parts = []; let len = 0, shift = 0;
  s.files.forEach((f, k) => {
    let start = f.start + shift;
    if (start < len) { shift += Math.ceil((len - start) / 0x2000) * 0x2000; start = f.start + shift; }
    if (start > len) { parts.push(new Uint8Array(start - len)); len = start; }
    s.nodes[k][2] = start; parts.push(f.data); len += f.data.length; s.nodes[k][3] = len;
  });
  const origEnd = Math.max(...sarcRead(b).nodes.map(nd => nd[3]));
  const trail = b.subarray(s.dataoff + origEnd);
  const out = new Uint8Array(s.dataoff + len + trail.length);
  out.set(b.subarray(0, s.dataoff));
  s.nodes.forEach((nd, k) => nd.forEach((x, j) => w32(out, s.hl + s.sh + 16 * k + 4 * j, x)));
  let p = s.dataoff; parts.forEach(x => { out.set(x, p); p += x.length; });
  out.set(trail, p);
  w32(out, 8, out.length);
  return out;
}

function msbtSet(m, label, text) {
  const nsec = u16(m, 0xe), secs = [];
  let p = 0x20;
  for (let i = 0; i < nsec; i++) {
    const sz = u32(m, p + 4);
    secs.push({ tag: td.decode(m.subarray(p, p + 4)), head: m.slice(p, p + 16), body: m.subarray(p + 16, p + 16 + sz) });
    p = (p + 16 + sz + 15) & ~15;
  }
  const sec = t => secs.find(s => s.tag === t);
  const lb = sec('LBL1').body; let idx = null;
  const groups = u32(lb, 0);
  for (let i = 0; i < groups; i++) {
    let cnt = u32(lb, 4 + 8 * i), q = u32(lb, 8 + 8 * i);
    while (cnt--) {
      const l = lb[q];
      if (td.decode(lb.subarray(q + 1, q + 1 + l)) === label) idx = u32(lb, q + 1 + l);
      q += 5 + l;
    }
  }
  if (idx === null) throw new Error('no text entry ' + label);
  const tx = sec('TXT2'), t = tx.body, n = u32(t, 0);
  const offs = []; for (let i = 0; i < n; i++) offs.push(u32(t, 4 + 4 * i)); offs.push(t.length);
  const strs = []; for (let i = 0; i < n; i++) strs.push(t.subarray(offs[i], offs[i + 1]));
  const enc = new Uint8Array(text.length * 2 + 2);
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); enc[2 * i] = c & 255; enc[2 * i + 1] = c >> 8; }
  strs[idx] = enc;
  const bodyLen = strs.reduce((a, s) => a + s.length, 0);
  const t2 = new Uint8Array(4 + 4 * n + bodyLen);
  w32(t2, 0, n); let q = 4 + 4 * n;
  strs.forEach((s, i) => { w32(t2, 4 + 4 * i, q); t2.set(s, q); q += s.length; });
  w32(tx.head, 4, t2.length); tx.body = t2;
  let total = 0x20; secs.forEach(s => { total += 16 + s.body.length; total = (total + 15) & ~15; });
  const out = new Uint8Array(total).fill(0xab);
  out.set(m.subarray(0, 0x20)); p = 0x20;
  secs.forEach(s => { out.set(s.head, p); out.set(s.body, p + 16); p = (p + 16 + s.body.length + 15) & ~15; });
  w32(out, 0x12, out.length);
  return out;
}

// edits: [[file.msbt, label, text], ...]
function patchMsarc(raw, edits) {
  const s = sarcRead(raw);
  for (const [fname, label, text] of edits) {
    const f = s.files.find(x => x.name === fname);
    if (!f) throw new Error('no ' + fname + ' in the text archive');
    f.data = msbtSet(f.data, label, text);
  }
  return sarcWrite(raw, s);
}

const api = { openNup, openFolder, sarcRead, sarcWrite, msbtSet, patchMsarc };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GameCore = api;
})(typeof self !== 'undefined' ? self : this);
