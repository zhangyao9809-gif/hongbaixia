// Everything the window shows: library, connection, local copies, favourites, history and saves.
const { EventEmitter } = require('node:events');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), { randomBytes } = require('node:crypto');
const { unzipSync } = require('fflate');
const { build, PLAYABLE, BIG } = require('./catalog.js');
const { connect, findLibrary, findSaves } = require('./connection.js');
const { StoreError, FolderStore, walk, isFolder, normalizeUrl } = require('./stores.js');
const { Saves, readJson, writeJson } = require('./saves.js'), { assign, picture } = require('./cover.js');
const ROM = /\.(nes|unf|unif)$/i;

class AppState extends EventEmitter {
  constructor({ dir, vault, known = {}, find = null }) {
    super(); this.dir = dir; this.vault = vault; this.known = known; this.find = find; this.spare = false;
    const f = (n) => path.join(dir, n); this.f = { cfg: f('config.json'), lib: f('library.json'), me: f('me.json'), others: f('others.json'), roms: f('roms') };
    fs.mkdirSync(this.f.roms, { recursive: true });
    this.cfg = { found: '', lan: '', away: '', user: '', secret: '', pins: [], mode: 'played', volume: 70, tv: true, motion: true, ...readJson(this.f.cfg, {}) };
    if (!this.cfg.device) { this.cfg.device = { id: randomBytes(4).toString('hex'), name: os.hostname() }; this.saveCfg(); }
    this.password = vault.open(this.cfg.secret);
    this.me = { fav: {}, played: {}, picked: {}, time: {}, slot: {}, core: {}, ...readJson(this.f.me, {}) }; this.others = readJson(this.f.others, {});
    this.saves = new Saves(f('saves'), this.cfg.device);
    const lib = readJson(this.f.lib, { files: [], kinds: {} }); this.files = lib.files; this.kinds = lib.kinds || {};
    this.conn = { state: 'unset', where: '', note: '', saves: '' }; this.lib = null; this.saveStore = null; this.fill = null;
    this.cached = new Set(fs.readdirSync(this.f.roms).filter((n) => PLAYABLE.test(n))); this.rebuild();
  }
  saveCfg() { writeJson(this.f.cfg, this.cfg); }
  saveMe() { writeJson(this.f.me, this.me); this.changed(); this.pushProfileSoon(); }
  changed() { if (!this.tick) this.tick = setTimeout(() => { this.tick = null; this.emit('live', this.live()); }, this.fill ? 250 : 40); }
  rebuild() { this.games = assign(build(this.files, { ...this.known, ...this.kinds })); for (const g of this.games) for (const v of g.versions) v.pic = picture(v.key); this.byKey = new Map(this.games.flatMap((g) => g.versions.map((v) => [v.key, { g, v }]))); this.emit('library', this.library()); }
  library() { return { games: this.games, big: BIG, total: this.byKey.size, bytes: this.files.reduce((n, f) => n + f.size, 0) }; }
  get localFolder() { return !!(this.lib && this.lib.kind === 'folder' && this.lib.local); }
  live() {
    const all = [this.me, ...Object.values(this.others)], played = {}, time = {}, fav = {};
    for (const m of all) {
      for (const [k, t] of Object.entries(m.played || {})) played[k] = Math.max(played[k] || 0, t);
      for (const [k, t] of Object.entries(m.time || {})) time[k] = (time[k] || 0) + t;
      for (const [k, t] of Object.entries(m.fav || {})) if (!fav[k] || Math.abs(t) > Math.abs(fav[k])) fav[k] = t;
    }
    let have = 0, bytes = 0; for (const f of this.files) if (this.cached.has(f.name)) { have++; bytes += f.size; }
    return {
      conn: this.conn, folder: this.localFolder ? this.lib.root : '', cached: [...this.cached], localFolder: this.localFolder, played, time, picked: this.me.picked, slot: this.me.slot, fav: Object.keys(fav).filter((k) => fav[k] > 0), deviceId: this.cfg.device.id,
      saves: [...this.saves.meta.values()].sort((a, b) => b.time - a.time), have, haveBytes: bytes, filling: !!this.fill, fillNote: this.fillNote || '',
      cfg: { lan: this.cfg.lan, away: this.cfg.away, user: this.cfg.user, hasPassword: !!this.password, mode: this.cfg.mode, volume: this.cfg.volume, tv: this.cfg.tv, motion: this.cfg.motion },
    };
  }
  setConn(c) { this.conn = { ...this.conn, ...c }; this.changed(); }

  // --- connection -------------------------------------------------------
  settings(over = {}) { return { lan: this.cfg.lan, away: this.cfg.away, user: this.cfg.user, password: this.password, pins: this.cfg.pins, ...over }; }
  online() { return this.conn.state === 'on'; }
  goOnline(force) { if (this.going) return this.going; if (this.online() && !force) return Promise.resolve(true); this.going = this.dial().finally(() => { this.going = null; }); return this.going; }
  async dial() {
    const nas = this.hasNas; if (this.conn.state !== 'on') this.setConn({ state: 'dialing', nas });
    try {
      let c = null, why = null; if (nas) try { c = await connect(this.settings()); } catch (e) { why = e; }
      if (!c && this.spare) { this.setConn({ nas, note: why ? why.message : '' }); return true; }
      const own = c ? '' : await this.ownFolder(); if (!c && !own) { if (why) throw why; this.setConn({ state: 'unset', where: '', note: '', nas }); return false; }
      const lib = c ? await findLibrary(c, PLAYABLE) : new FolderStore(own), s = await findSaves(lib);
      if (this.lib) this.lib.close(); this.lib = lib; this.saveStore = s.store; this.spare = !c;
      this.setConn({ state: 'on', where: this.localFolder ? 'folder' : c.where, nas, note: why ? why.message : '', saves: s.store ? 'ok' : s.why });
      await this.scan(); await this.syncSaves(); this.maybeFill(); return true;
    } catch (e) { this.lost(e); return false; }
  }
  get hasNas() { return !!(this.cfg.lan || this.cfg.away); }
  // The games folder on this computer: used when no NAS is set up, and while the NAS does not answer.
  async ownFolder() {
    const d = this.find ? await this.find(this.cfg.found).catch(() => '') : ''; if (d && d !== this.cfg.found) { this.cfg.found = d; this.saveCfg(); }
    return d;
  }
  // Runs every half minute: sends saves, or looks for the NAS again when it was not there.
  keepUp() { if (this.online() && !(this.spare && this.hasNas)) return this.syncSaves(); return this.hasNas ? this.goOnline(true) : false; }
  lost(e) { if (this.lib) this.lib.close(); this.lib = null; this.saveStore = null; this.spare = false; this.setConn({ state: 'off', where: '', note: e.message, code: e.code || '', fingerprint: e.fingerprint || '' }); }
  async scan() {
    const lib = this.lib, files = (await walk(lib, PLAYABLE)).map(({ name, path: p, size, tag }) => ({ name, path: p, size, tag }));
    if (this.lib !== lib) return this.files.length; // moved to another folder meanwhile, and that one is scanned by itself
    const old = new Map(this.files.map((f) => [f.name, f]));
    for (const f of files) { const o = old.get(f.name); if (o && o.tag !== f.tag && o.size !== f.size) this.forget(f.name); }
    if (files.length || !this.files.length) { this.files = files; writeJson(this.f.lib, { files, kinds: this.kinds }); this.rebuild(); }
    return files.length;
  }
  // The 重新扫描 button. Keeps the connection in use, so downloads under way go on; connects again only when there is none.
  rescan() { return this.scanning || (this.scanning = this.look().finally(() => { this.scanning = null; })); }
  async look() {
    const old = new Set(this.files.map((f) => f.name)), was = this.online() ? this.localFolder : null, gone = () => new StoreError('OFFLINE', this.conn.note || '现在没有连上游戏文件夹');
    if (this.going) await this.going;
    if (!this.online() || (this.spare && this.hasNas)) await this.goOnline(true);
    if (!this.online()) throw gone();
    let n; try { n = await this.scan(); } catch (e) {
      if (e.code !== 'OFFLINE' && e.code !== 'MISSING') throw e;
      this.lost(e); if (!(await this.goOnline(true))) throw gone(); n = await this.scan();
    }
    (this.fill || Promise.resolve()).then(() => this.maybeFill());
    const now = new Set(this.files.map((f) => f.name)), added = this.files.filter((f) => !old.has(f.name));
    return { found: n, total: this.byKey.size, moved: was !== null && was !== this.localFolder, folder: this.localFolder, added: added.length, removed: [...old].filter((x) => !now.has(x)).length, titles: [...new Set(added.map((f) => (this.byKey.get(f.name.replace(PLAYABLE, '')) || { g: { title: '' } }).g.title))].filter(Boolean).slice(0, 3) };
  }
  forget(name) { if (this.cached.delete(name)) fs.rmSync(path.join(this.f.roms, name), { force: true }); delete this.kinds[name.replace(PLAYABLE, '')]; }
  // Tries the addresses as typed, without keeping them until they work.
  async test(form, trust) {
    const next = { lan: form.lan.trim(), away: form.away.trim(), user: form.user.trim() }, password = form.password || this.password;
    try {
      const pins = trust ? [...new Set([...this.cfg.pins, trust])] : this.cfg.pins, tried = {}, errors = {};
      for (const k of ['lan', 'away']) {
        if (!next[k]) continue;
        if (k === 'away' && isFolder(next[k])) { errors[k] = new StoreError('ADDRESS', '在外地要用 https:// 开头的地址，文件夹路径只能在家里用。'); continue; }
        if (!isFolder(next[k])) normalizeUrl(next[k]);
        try { const c = await connect({ ...next, [k === 'lan' ? 'away' : 'lan']: '', password, pins }); tried[k] = c; } catch (e) { errors[k] = e; }
      }
      const cert = Object.values(errors).find((e) => e.code === 'CERT'); if (cert) return { ok: false, needTrust: cert.fingerprint, text: '第一次连这台 NAS，要先确认是它。请在家里的网络下确认。' };
      if (!next.lan && !next.away) return { ok: false, text: '先填一个地址。' };
      if (!Object.keys(tried).length) return { ok: false, text: Object.values(errors)[0].message + '。' };
      Object.values(tried).forEach((c) => c.store.close());
      Object.assign(this.cfg, next, { pins, secret: password ? this.vault.seal(password) : '' }); this.password = password; this.saveCfg();
      if (this.going) await this.going; await this.goOnline(true); if (!this.online() || this.spare) return { ok: false, text: this.conn.note };
      const parts = []; if (tried.lan) parts.push(this.localFolder ? '文件夹能打开' : '在家用的地址能连上'); if (tried.away) parts.push('在外地用的地址能连上');
      if (errors.lan) parts.push('在家用的地址现在连不上（人在外面时正常）'); if (errors.away) parts.push('在外地用的地址连不上：' + errors.away.message);
      const save = { ok: '', local: '', missing: `存档只留在这台电脑：请在 NAS 上建一个叫 FC存档 的共享文件夹，和游戏放在同一层。`, denied: '存档只留在这台电脑：这个账号没有 FC存档 的读写权限。', offline: '存档暂时没连上，稍后会自动再试。' }[this.conn.saves];
      return { ok: true, text: `${parts.join('，')}。找到 ${this.byKey.size.toLocaleString('en-US')} 个游戏包。${save || ''}` };
    } catch (e) { return { ok: false, text: e.message }; }
  }

  // --- packages ---------------------------------------------------------
  async bytes(key) {
    const hit = this.byKey.get(key); if (!hit) throw new StoreError('MISSING', '游戏库里没有这个包了');
    const { v } = hit, local = path.join(this.f.roms, path.basename(v.file));
    if (this.cached.has(v.file)) { try { return fs.readFileSync(local); } catch { this.cached.delete(v.file); } }
    if (!this.online() && !(await this.goOnline())) throw new StoreError('OFFLINE', '这一盘还没存到本机，现在又连不上 NAS。连上网再打开一次就行。');
    const at = () => { const now = this.byKey.get(key); if (!now) throw new StoreError('MISSING', '游戏库里没有这个包了'); return now.v.path; }; // the folder may have changed since
    let b; try { b = await this.lib.get(at()); } catch (e) { if (e.code !== 'OFFLINE') throw e; this.lost(e); if (!(await this.goOnline())) throw new StoreError('OFFLINE', '取的时候断网了，现在连不上 NAS。连上网再打开一次就行。'); b = await this.lib.get(at()); }
    if (!this.localFolder) { inspect(v.file, b); fs.writeFileSync(local + '.part', b); fs.renameSync(local + '.part', local); this.cached.add(v.file); this.changed(); }
    return b;
  }
  async rom(key) {
    const { v } = this.byKey.get(key) || {}; const r = inspect(v ? v.file : key + '.zip', await this.bytes(key));
    if (r.kind !== 'rom') { this.kinds[key] = { kind: r.kind, ok: false }; writeJson(this.f.lib, { files: this.files, kinds: this.kinds }); this.rebuild(); throw new StoreError('EXE', r.kind === 'exe' ? '这个包里是电脑程序（.exe），不是卡带，客户端不会运行它。换一个版本玩吧。' : '这个包里没有找到卡带文件。'); }
    return { name: 'game' + r.ext, bytes: r.bytes, core: this.me.core[key] || v.core, region: v.region };
  }
  setMode(mode) { this.cfg.mode = mode; this.saveCfg(); this.changed(); this.maybeFill(); }
  maybeFill() {
    if (this.cfg.mode !== 'all' || this.fill || !this.online() || this.localFolder) return;
    this.fillNote = '';
    this.fill = (async () => {
      const todo = this.files.filter((f) => !this.cached.has(f.name)); let bad = 0;
      await Promise.all(Array.from({ length: 4 }, async () => { while (todo.length && this.cfg.mode === 'all' && this.online()) { const f = todo.shift(); try { await this.bytes(f.name.replace(PLAYABLE, '')); } catch (e) { if (e.code === 'OFFLINE') return; bad++; } } }));
      if (bad) this.fillNote = `${bad} 个包没取下来，下次连上会再试`;
    })().finally(() => { this.fill = null; this.changed(); });
    this.changed();
  }

  // --- saves and history --------------------------------------------------
  async writeSave(key, slot, data) { const m = this.saves.save(key, slot, data); this.me.slot[key] = m.name; this.me.played[key] = m.time; this.saveMe(); return { meta: m, synced: await this.syncSaves() }; }
  async keepSave(name) { await this.saves.keep(name, this.saveStore).catch((e) => { if (e.code !== 'OFFLINE') throw e; }); this.changed(); return this.syncSaves(); }
  syncSaves() {
    if (this.syncing) { this.again = true; return this.syncing; }
    if (!this.saveStore) return Promise.resolve(false);
    this.syncing = (async () => {
      try { do { this.again = false; await this.saves.sync(this.saveStore); await this.syncProfile(); } while (this.again && this.saveStore); this.setConn({ syncedAt: Date.now() }); return true; }
      catch (e) { if (e.code === 'OFFLINE') this.lost(e); else this.setConn({ saves: 'denied', note: e.message }); return false; }
    })().finally(() => { this.syncing = null; this.changed(); });
    return this.syncing;
  }
  // Each computer writes only its own history file, so two computers never overwrite each other.
  async syncProfile() {
    const mine = `me-${this.cfg.device.id}.json`, text = JSON.stringify({ fav: this.me.fav, played: this.me.played, time: this.me.time });
    if (text !== this.pushed) { await this.saveStore.put('/' + mine, Buffer.from(text)); this.pushed = text; }
    for (const f of await this.saveStore.list('')) if (/^me-[\da-f]{8}\.json$/.test(f.name) && f.name !== mine && (this.others[f.name] || {}).tag !== f.tag) { try { this.others[f.name] = { ...JSON.parse((await this.saveStore.get(f.path)).toString('utf8')), tag: f.tag }; } catch (e) { if (e.code) throw e; } }
    writeJson(this.f.others, this.others);
  }
  pushProfileSoon() { clearTimeout(this.pushTimer); this.pushTimer = setTimeout(() => this.syncSaves(), 4000); if (this.pushTimer.unref) this.pushTimer.unref(); }
  setFav(title, on) { this.me.fav[title] = on ? Date.now() : -Date.now(); this.saveMe(); }
  pick(title, key) { this.me.picked[title] = key; this.saveMe(); }
  setCore(key, core) { this.me.core[key] = core; this.saveMe(); }
  start(key) { this.me.played[key] = Date.now(); const h = this.byKey.get(key); if (h) this.me.picked[h.g.title] = key; this.saveMe(); }
  addTime(key, seconds) { this.me.time[key] = (this.me.time[key] || 0) + Math.min(120, Math.max(0, seconds)); writeJson(this.f.me, this.me); }
  prefs(p) { if (Number.isFinite(p.volume)) this.cfg.volume = Math.max(0, Math.min(100, p.volume)); if (typeof p.tv === 'boolean') this.cfg.tv = p.tv; if (typeof p.motion === 'boolean') this.cfg.motion = p.motion; this.saveCfg(); this.changed(); }
}
function inspect(name, buf) {
  const ext = path.extname(name).toLowerCase(); if (ROM.test(ext)) return { kind: 'rom', ext, bytes: new Uint8Array(buf) };
  let names = [], z; try { z = unzipSync(buf, { filter: (f) => { names.push(f.name); return ROM.test(f.name) && f.originalSize < 16e6; } }); } catch { throw new StoreError('BROKEN', '这个包没有传完整，再打开一次会重新取'); }
  const hit = Object.entries(z)[0]; if (hit) return { kind: 'rom', ext: path.extname(hit[0]).toLowerCase(), bytes: hit[1] };
  return { kind: names.some((n) => /\.exe$/i.test(n)) ? 'exe' : 'none' };
}
module.exports = { AppState };
