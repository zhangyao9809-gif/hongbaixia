// Every save is one small zip (state, battery memory, picture, details), so a sync either has all of it or none of it.
const fs = require('node:fs'), path = require('node:path'), { createHash } = require('node:crypto');
const { zipSync, unzipSync, strToU8, strFromU8 } = require('fflate');
const sha = (b) => createHash('sha1').update(b).digest('hex');
const NAME = /^(.+)\.(auto|[1-4])(?:~([\w-]+))?\.sav$/;

class Saves {
  constructor(dir, device) { this.dir = dir; this.device = device; this.trash = path.join(dir, 'trash'); fs.mkdirSync(this.trash, { recursive: true }); this.indexFile = path.join(dir, 'sync.json'); this.index = readJson(this.indexFile, {}); this.meta = new Map(); for (const f of fs.readdirSync(dir)) if (NAME.test(f)) this.inspect(f); }
  file(name) { if (!NAME.test(name) || path.basename(name) !== name) throw new Error('bad save name'); return path.join(this.dir, name); }
  inspect(name) { try { const b = fs.readFileSync(this.file(name)), m = parse(b).meta; const [, key, slot, copy] = NAME.exec(name); this.meta.set(name, { name, key, slot, copy: copy || '', time: m.time, device: m.device, deviceId: m.deviceId, hash: sha(b) }); } catch { this.meta.delete(name); } }
  writeRaw(name, buf) { const f = this.file(name); fs.writeFileSync(f + '.part', buf); fs.renameSync(f + '.part', f); this.inspect(name); }
  save(key, slot, { state, sram, shot, core }) {
    const meta = { v: 1, key, slot: String(slot), time: Date.now(), device: this.device.name, deviceId: this.device.id, core: core || 'fceumm' };
    const z = { 'meta.json': strToU8(JSON.stringify(meta)), 'state.bin': state }; if (sram) z['battery.sav'] = sram; if (shot) z['shot.png'] = [shot, { level: 0 }];
    const name = `${key}.${slot}.sav`; this.writeRaw(name, Buffer.from(zipSync(z))); return this.meta.get(name);
  }
  read(name) { return parse(fs.readFileSync(this.file(name))); }
  list(keys) { const s = new Set(keys); return [...this.meta.values()].filter((m) => s.has(m.key)).sort((a, b) => b.time - a.time); }
  discard(name) { const f = this.file(name); if (fs.existsSync(f)) fs.renameSync(f, path.join(this.trash, `${Date.now()} ${name}`)); this.meta.delete(name); }
  persist() { writeJson(this.indexFile, this.index); }

  // Keeps this pair of copies' winner in the slot. The other one goes to the local trash folder and leaves the NAS.
  async keep(name, store) {
    const m = this.meta.get(name); if (!m) return;
    const main = `${m.key}.${m.slot}.sav`, group = [...this.meta.values()].filter((x) => x.key === m.key && x.slot === m.slot);
    const bytes = fs.readFileSync(this.file(name));
    for (const g of group) this.discard(g.name);
    this.writeRaw(main, bytes);
    for (const g of group) if (g.name !== main) { if (store) await store.remove('/' + g.name); this.index[g.name] = { ...(this.index[g.name] || {}), gone: true }; }
    this.persist();
  }
  async sync(store) {
    const remote = new Map((await store.list('')).filter((r) => !r.dir && NAME.test(r.name)).map((r) => [r.name, r]));
    const r = { up: 0, down: 0, conflicts: 0 };
    const upload = async (name, bytes, before) => {
      const now = (await store.list('')).find((x) => x.name === name);
      if ((now ? now.tag : '') !== (before ? before.tag : '')) return false; // someone else saved meanwhile: decide again next round
      await store.put('/' + name, bytes); const after = (await store.list('')).find((x) => x.name === name);
      this.index[name] = { tag: after ? after.tag : '', hash: sha(bytes) }; r.up++; return true;
    };
    for (const name of new Set([...this.meta.keys(), ...remote.keys()])) {
      const mine = this.meta.get(name), theirs = remote.get(name), base = this.index[name] || {};
      if (!theirs) {
        if (mine && base.tag && base.hash === mine.hash && NAME.exec(name)[3]) { this.discard(name); delete this.index[name]; continue; } // a spare copy settled on another computer
        if (mine) await upload(name, fs.readFileSync(this.file(name)), null);
        continue;
      }
      const theirsNew = theirs.tag !== base.tag, mineNew = mine && mine.hash !== base.hash;
      if (!theirsNew) { if (mineNew) await upload(name, fs.readFileSync(this.file(name)), theirs); else if (!mine && !base.gone) await fetchIn(this, name); continue; }
      const bytes = await store.get('/' + name); let good = true; try { parse(bytes); } catch { good = false; }
      if (!good) { if (mine) await upload(name, fs.readFileSync(this.file(name)), theirs); continue; }
      const h = sha(bytes);
      if (mine && mineNew && mine.hash !== h) {
        const copy = name.replace(/(?:~[\w-]+)?\.sav$/, `~${this.device.id}-${mine.hash.slice(0, 6)}.sav`), local = fs.readFileSync(this.file(name));
        if (copy !== name) { this.writeRaw(copy, local); await upload(copy, local, remote.get(copy) || null); r.conflicts++; }
      }
      if (!mine || mine.hash !== h) { this.writeRaw(name, bytes); r.down++; }
      this.index[name] = { tag: theirs.tag, hash: h };
    }
    async function fetchIn(self, name) { const b = await store.get('/' + name); parse(b); self.writeRaw(name, b); self.index[name] = { tag: remote.get(name).tag, hash: sha(b) }; r.down++; }
    this.persist(); return r;
  }
}
function parse(buf) { const z = unzipSync(buf, { filter: (f) => f.originalSize < 8e6 }); if (!z['meta.json'] || !z['state.bin']) throw new Error('not a save'); return { meta: JSON.parse(strFromU8(z['meta.json'])), state: z['state.bin'], sram: z['battery.sav'] || null, shot: z['shot.png'] || null }; }
function readJson(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }
function writeJson(f, v) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.part', JSON.stringify(v)); fs.renameSync(f + '.part', f); }
module.exports = { Saves, readJson, writeJson };
