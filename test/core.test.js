const { test, before, after } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { zipSync, strToU8 } = require('fflate');
const { parseName, build } = require('../src/main/catalog.js'), { normalizeUrl, FolderStore, walk } = require('../src/main/stores.js'), { AppState } = require('../src/main/app-state.js'), { serve, makeCert } = require('./dav-server.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hbx-')), vault = { seal: (t) => Buffer.from(t).toString('base64'), open: (s) => (s ? Buffer.from(s, 'base64').toString() : '') };
const nas = path.join(tmp, 'nas'), zip = (n, b) => Buffer.from(zipSync({ [n]: strToU8(b) }));
const K1 = '1011 - 重装机兵 (修正版) (简) [先锋卡通&Vanyogin]', K2 = '0001 - 测试 100% #1 (繁) [甲]', KX = '1470 - 重装机兵 (简) [李杰]';
let cert, live = [];
const pc = (name, find) => { const s = new AppState({ dir: path.join(tmp, name), vault, find }); live.push(s); return s; };
before(() => { cert = makeCert(tmp); fs.mkdirSync(path.join(nas, 'FC游戏', '1001-1200'), { recursive: true }); fs.mkdirSync(path.join(nas, 'FC游戏', '1-200')); fs.mkdirSync(path.join(nas, 'photos')); fs.writeFileSync(path.join(nas, 'FC游戏', '1001-1200', K1 + '.zip'), zip('a.nes', 'NES-one')); fs.writeFileSync(path.join(nas, 'FC游戏', '1-200', K2 + '.zip'), zip('b.nes', 'NES-two')); fs.writeFileSync(path.join(nas, 'FC游戏', '1-200', KX + '.zip'), zip('c.exe', 'MZ')); });
after(() => { for (const s of live) { clearTimeout(s.pushTimer); clearTimeout(s.tick); if (s.lib) s.lib.close(); if (s.saveStore) s.saveStore.close(); } fs.rmSync(tmp, { recursive: true, force: true }); });

test('file names', () => { const v = parseName('0929 - 龙珠Z2 - 激神弗利萨!! (v2) (海美译名版) (繁) [外星科技&Lirdrepus].zip'); assert.deepEqual([v.id, v.title, v.lang, v.tags, v.teams], [929, '龙珠Z2 - 激神弗利萨!!', 't', ['v2', '海美译名版'], ['外星科技', 'Lirdrepus']]); });
test('addresses', () => { assert.equal(normalizeUrl('192.168.1.10').href, 'https://192.168.1.10:5006/'); assert.equal(normalizeUrl('https://nas.example.com:443/a').port, ''); assert.throws(() => normalizeUrl('http://192.168.1.10:5005'), /没有加密/); });
test('first contact asks for trust and never sends the password before it', async () => {
  const s = await serve(nas, cert), a = pc('trust'), form = { lan: `127.0.0.1:${s.port}`, away: '', user: 'player', password: '测试 pw' };
  const r = await a.test(form); assert.equal(r.ok, false); assert.match(r.needTrust, /^[\dA-F:]{95}$/); assert.equal(s.log.length, 0, 'no request may reach an untrusted machine');
  const bad = await a.test({ ...form, password: 'x' }, r.needTrust); assert.match(bad.text, /账号或密码不对/);
  const ok = await a.test(form, r.needTrust); assert.equal(ok.ok, true, ok.text); assert.match(ok.text, /找到 3 个游戏包/); assert.equal(a.conn.where, 'home'); assert.ok(fs.existsSync(path.join(nas, 'FC存档')));
  assert.ok(!fs.readFileSync(path.join(tmp, 'trust', 'config.json'), 'utf8').includes('测试 pw')); await s.stop();
});
test('play, sync between two computers, conflict keeps both', async () => {
  const s = await serve(nas, { ...cert, readonly: ['/FC游戏'] }), form = { lan: '', away: `127.0.0.1:${s.port}`, user: 'player', password: '测试 pw' };
  const a = pc('pc-a'), b = pc('pc-b'), fp = (await a.test(form)).needTrust; assert.ok((await a.test(form, fp)).ok); assert.ok((await b.test(form, fp)).ok); assert.equal(a.conn.where, 'away');
  assert.equal(Buffer.from((await a.rom(K1)).bytes).toString(), 'NES-one'); assert.equal(Buffer.from((await a.rom(K2)).bytes).toString(), 'NES-two'); await assert.rejects(a.rom(KX), /不会运行它/); assert.equal(a.byKey.get(KX).v.kind, 'exe');
  const put = (pcx, t) => pcx.writeSave(K1, 1, { state: strToU8(t), sram: strToU8('S'), shot: null }), text = (pcx, n = `${K1}.1.sav`) => Buffer.from(pcx.saves.read(n).state).toString();
  assert.equal((await put(a, 'A1')).synced, true); await b.syncSaves(); assert.equal(text(b), 'A1');
  await put(b, 'B2'); await a.syncSaves(); assert.equal(text(a), 'B2'); assert.equal(a.saves.meta.size, 1);
  const hold = a.saveStore; a.saveStore = null; await put(a, 'A3-offline'); await put(b, 'B3'); a.saveStore = hold; await a.syncSaves(); await b.syncSaves();
  for (const x of [a, b]) { const l = x.saves.list([K1]); assert.equal(l.length, 2); assert.deepEqual(new Set(l.map((m) => text(x, m.name))), new Set(['A3-offline', 'B3'])); }
  await b.keepSave(b.saves.list([K1]).find((m) => m.copy).name); await a.syncSaves(); for (const x of [a, b]) { assert.equal(x.saves.list([K1]).length, 1); assert.equal(text(x), 'A3-offline'); }
  assert.equal(fs.readdirSync(path.join(nas, 'FC存档')).filter((n) => /\.(sav|part)$/.test(n)).length, 1);
  a.setFav('重装机兵', true); a.addTime(K1, 60); await a.syncSaves(); await b.syncSaves(); assert.deepEqual(b.live().fav, ['重装机兵']); assert.equal(b.live().time[K1], 60);
  await s.stop(); assert.equal(Buffer.from((await a.rom(K1)).bytes).toString(), 'NES-one', 'cached copy plays offline'); await assert.rejects(b.rom(K2), /连不上 NAS/); assert.equal((await put(a, 'A4')).synced, false); assert.equal(a.conn.state, 'off');
});
test('home address first, away address when home is silent, impostor refused', async () => {
  const s = await serve(nas, cert), other = path.join(tmp, 'other'); fs.mkdirSync(other); const imp = await serve(nas, makeCert(other)), c = pc('switch'), form = { lan: `127.0.0.1:${s.port}`, away: `localhost:${s.port}`, user: 'player', password: '测试 pw' };
  const fp = (await c.test(form)).needTrust; assert.ok((await c.test(form, fp)).ok); assert.equal(c.conn.where, 'home');
  c.cfg.lan = `127.0.0.1:${imp.port}`; await c.goOnline(true); assert.equal(c.conn.where, 'away'); assert.equal(imp.log.length, 0, 'password must not reach the impostor');
  c.cfg.lan = '192.0.2.1'; const t = Date.now(); await c.goOnline(true); assert.equal(c.conn.where, 'away'); assert.ok(Date.now() - t < 3000);
  c.setMode('all'); await c.fill; assert.equal(c.live().have, 3); await s.stop(); await imp.stop();
});
test('a cut-off save on the NAS is ignored and replaced', async () => {
  const s = await serve(nas, cert), d = pc('cut'), form = { lan: `127.0.0.1:${s.port}`, away: '', user: 'player', password: '测试 pw' }, fp = (await d.test(form)).needTrust; await d.test(form, fp);
  await d.writeSave(K2, 2, { state: strToU8('good') }); fs.writeFileSync(path.join(nas, 'FC存档', K2 + '.2.sav'), 'PK broken'); await d.syncSaves();
  assert.equal(Buffer.from(d.saves.read(K2 + '.2.sav').state).toString(), 'good'); await d.syncSaves(); assert.notEqual(fs.readFileSync(path.join(nas, 'FC存档', K2 + '.2.sav'), 'utf8'), 'PK broken'); await s.stop();
});
test('finds the games folder by itself, wherever it is', async () => {
  const { discover } = require('../src/main/discover.js'), root = path.join(tmp, 'pc'), mk = (...d) => { const p = path.join(root, ...d); fs.mkdirSync(p, { recursive: true }); return p; };
  const desk = mk('Desktop'), exe = mk('Apps', '红白匣', 'dist'); mk('Desktop', '照片'); fs.writeFileSync(path.join(desk, '照片', '0001 - 不是游戏.jpg'), ''); assert.equal(await discover({ near: [exe], places: [desk], roots: [root] }), '');
  const games = mk('Desktop', '我的卡带', '1-200'); mk('Desktop', '我的卡带', '201-400'); for (let i = 1; i <= 12; i++) fs.writeFileSync(path.join(games, `${String(i).padStart(4, '0')} - 卡带${i} (简) [甲].zip`), zip('a.nes', 'x'));
  const want = path.dirname(games); assert.equal(await discover({ near: [exe], places: [desk] }), want); assert.equal(await discover({ near: [path.join(want, '_红白匣客户端', 'dist')] }), want); assert.equal(await discover({ last: path.join(root, 'gone'), places: [desk, 'Q:\\nothing'] }), want);
});
test('works with no setup, moves to the NAS when it is set up, and back when it is away', async () => {
  const { discover } = require('../src/main/discover.js'), own = path.join(tmp, 'own'); fs.mkdirSync(own); fs.writeFileSync(path.join(own, K1 + '.zip'), zip('a.nes', 'NES-one')); for (let i = 1; i <= 12; i++) fs.writeFileSync(path.join(own, `03${String(i).padStart(2, '0')} - 本机${i} (简) [甲].zip`), zip('a.nes', 'x'));
  const seen = JSON.stringify(fs.readdirSync(own)), a = pc('noset', (last) => discover({ last, places: [own] })); assert.equal(await a.goOnline(), true); assert.equal(a.byKey.size, 13); assert.equal(a.live().folder, own); assert.equal(a.conn.nas, false);
  await a.writeSave(K1, 1, { state: strToU8('local') }); const s = await serve(nas, { ...cert, readonly: ['/FC游戏'] }), form = { lan: `127.0.0.1:${s.port}`, away: '', user: 'player', password: '测试 pw' }, fp = (await a.test(form)).needTrust, r = await a.test(form, fp); assert.ok(r.ok, r.text);
  assert.equal(a.conn.where, 'home'); assert.equal(a.byKey.size, 3); assert.ok(fs.existsSync(path.join(nas, 'FC存档', K1 + '.1.sav')), 'the save made before is sent to the NAS');
  const port = s.port; await s.stop(); await a.syncSaves(); assert.equal(await a.keepUp(), true); assert.equal(a.conn.where, 'folder'); assert.ok(a.conn.note); assert.equal(a.byKey.size, 13); assert.equal(Buffer.from((await a.rom(K1)).bytes).toString(), 'NES-one');
  const again = await serve(nas, { ...cert, port, readonly: ['/FC游戏'] }); if (again.port === port) { await a.keepUp(); assert.equal(a.conn.where, 'home'); assert.equal(a.byKey.size, 3); } else assert.fail('test server did not reopen its port'); await again.stop();
  assert.equal(JSON.stringify(fs.readdirSync(own)), seen, 'nothing is written into the games folder');
});
test('scan again: finds new packages without a restart, keeps a download going, copes with a lost folder', async () => {
  const lib = path.join(tmp, 'grow', 'FC游戏'), put = (d, n, b = n) => { fs.mkdirSync(path.join(lib, d), { recursive: true }); fs.writeFileSync(path.join(lib, d, n + '.zip'), zip('a.nes', b)); }; for (let i = 1; i <= 12; i++) put('1-200', `${String(i).padStart(4, '0')} - 卡带${i} (简) [甲]`);
  const s = await serve(path.join(tmp, 'grow'), cert), a = pc('rescan'), form = { lan: `127.0.0.1:${s.port}`, away: '', user: 'player', password: '测试 pw' }, fp = (await a.test(form)).needTrust; assert.ok((await a.test(form, fp)).ok);
  const same = await a.rescan(); assert.deepEqual([same.found, same.added, same.removed, same.moved], [12, 0, 0, false]);
  put('1601-1800', '1601 - 新卡带 (简) [乙]'); put('1-200', '1602 - 卡带1 (繁) [乙]'); const link = a.lib, r = await a.rescan(); assert.deepEqual([r.total, r.added, r.removed], [14, 2, 0]); assert.deepEqual([...r.titles].sort(), ['卡带1', '新卡带'].sort()); assert.equal(a.lib, link, 'the connection in use is kept');
  assert.equal(a.byKey.get('1602 - 卡带1 (繁) [乙]').g.versions.length, 2); assert.equal(Buffer.from((await a.rom('1601 - 新卡带 (简) [乙]')).bytes).toString(), '1601 - 新卡带 (简) [乙]');
  a.setMode('all'); put('1601-1800', '1603 - 后到 (简) [丙]'); const [x, y] = await Promise.all([a.rescan(), a.rescan()]); assert.equal(x, y, 'two clicks are one scan'); while (a.fill) { await a.fill; await new Promise((q) => setImmediate(q)); } assert.equal(a.live().have, 15, 'the new one is downloaded too'); assert.equal(a.live().fillNote, '');
  fs.rmSync(path.join(lib, '1601-1800'), { recursive: true }); const l = await a.rescan(); assert.deepEqual([l.total, l.removed], [13, 2]);
  fs.renameSync(lib + '\\1-200', path.join(tmp, 'aside')); const none = await a.rescan(); assert.deepEqual([none.found, none.total], [0, 13], 'an empty answer keeps the list'); fs.renameSync(path.join(tmp, 'aside'), lib + '\\1-200');
  await s.stop(); await assert.rejects(a.rescan(), (e) => e.code === 'OFFLINE' && !!e.message); assert.equal(a.byKey.size, 13); assert.equal(a.conn.state, 'off');
});
test('scan again follows a games folder that was moved on this computer', async () => {
  const { discover } = require('../src/main/discover.js'), one = path.join(tmp, 'mv1'), two = path.join(tmp, 'mv2'); fs.mkdirSync(one); for (let i = 1; i <= 12; i++) fs.writeFileSync(path.join(one, `${String(i).padStart(4, '0')} - 卡带${i} (简) [甲].zip`), zip('a.nes', 'x'));
  const a = pc('moved', (last) => discover({ last, places: [one, two] })); assert.equal((await a.rescan()).total, 12, 'also connects when there was no connection'); fs.renameSync(one, two); const r = await a.rescan(); assert.deepEqual([r.total, r.added, r.removed], [12, 0, 0]); assert.equal(a.live().folder, two);
});
