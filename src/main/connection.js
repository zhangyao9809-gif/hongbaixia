// Finds the NAS: the home address first, then the away address, and keeps whichever answers.
const { DavStore, FolderStore, StoreError, normalizeUrl, isFolder } = require('./stores.js');
const SAVES = 'FC存档';

function open(address, cfg, connectTimeout) {
  if (isFolder(address)) return new FolderStore(address);
  const url = normalizeUrl(address); if (!url) return null;
  const s = new DavStore(url, { user: cfg.user, password: cfg.password, pins: cfg.pins || [] }); s.connectTimeout = connectTimeout; return s;
}
async function attempt(where, address, cfg, connectTimeout) {
  const store = open(address, cfg, connectTimeout);
  try { const top = await store.list(''); return { where, store, top }; } catch (e) { store.close(); e.where = where; throw e; }
}
async function connect(cfg, headStart = 1200) {
  const lan = (cfg.lan || '').trim(), away = (cfg.away || '').trim();
  if (!lan && !away) throw new StoreError('UNSET', '还没填 NAS 地址');
  if (!lan) return attempt('away', away, cfg, 9000);
  const home = attempt('home', lan, cfg, 3000);
  if (!away) return home;
  home.catch(() => {});
  let timer; const waited = new Promise((r) => { timer = setTimeout(r, headStart, null); });
  const early = await Promise.race([home.then((v) => ({ v }), (e) => ({ e })), waited]); clearTimeout(timer);
  if (early && early.v) return early.v;
  try { const far = attempt('away', away, cfg, 9000); far.catch(() => {}); return await Promise.any([home, far]); }
  catch (e) { const all = e.errors || [e]; throw all.find((x) => x.code === 'CERT') || all.find((x) => x.code === 'AUTH') || all.find((x) => x.code !== 'OFFLINE') || all[0]; }
}
// When the address stops at the NAS itself, look one level down for the folder that holds the packages.
async function findLibrary(c, match) {
  const has = (l) => l.some((i) => !i.dir && match.test(i.name));
  const plausible = (l) => has(l) || l.filter((i) => i.dir && /^\d+-\d+$/.test(i.name)).length >= 2;
  if (c.store.kind !== 'dav' || plausible(c.top)) return c.store;
  for (const d of c.top.filter((i) => i.dir && !/^[_.@#$]/.test(i.name) && i.name !== SAVES)) {
    const l = await c.store.list(d.path).catch(() => []);
    if (plausible(l)) { const u = new URL(c.store.url); u.pathname = (c.store.base + d.path).split('/').map(encodeURIComponent).join('/'); return c.store.clone(u); }
  }
  return c.store;
}
// Saves live in a folder next to the games. A plain local folder is never written to.
async function findSaves(lib) {
  if (lib.kind === 'folder' && lib.local) return { store: null, why: 'local' };
  const s = lib.sibling(SAVES);
  try { await s.list(''); } catch (e) {
    if (e.code !== 'MISSING') return { store: null, why: e.code === 'DENIED' ? 'denied' : 'offline' };
    try { await s.mkdir(''); await s.list(''); } catch { return { store: null, why: 'missing' }; }
  }
  return { store: s, why: '' };
}
module.exports = { connect, findLibrary, findSaves, SAVES };
