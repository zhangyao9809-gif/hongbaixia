// electron tools/titles.js <library folder> <out folder> <shard> <shards> [names.json] [mode]
// Boots every cartridge untouched at about twenty times speed and keeps each different screen it shows, so a title screen can be picked.
// Mode "press" also presses Start now and then, for cartridges with a long story before the title; mode "keys" tries the other buttons too, mode "once" presses Start a single time (past a credits page) and then only watches.
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { unzipSync } = require('fflate'), P = require('../src/main/protocol.js'), known = require('../src/main/known.json');
P.register();
const [lib, out, shard, shards, only, mode = ''] = process.argv.slice(2), SECONDS = Number(process.env.SECONDS || 3.5);
app.setPath('userData', path.join(out, 'profile-' + shard)); app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
if (process.env.SOFT) { app.commandLine.appendSwitch('use-angle', 'swiftshader'); app.commandLine.appendSwitch('enable-unsafe-swiftshader'); } // draws without the graphics card: less memory
try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
const cap = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(no, ms, new Error('timeout ' + what)))]);
function list(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.name.startsWith('_') ? [] : d.isDirectory() ? list(path.join(dir, d.name)) : /\.zip$/i.test(d.name) ? [path.join(dir, d.name)] : []); }
// Runs in the page: samples the canvas and groups the samples into scenes.
const WATCH = `window.watch = async (seconds, keys, once) => {
  const cv = document.querySelector('canvas'), W = 256, H = 224, big = new OffscreenCanvas(W, H), b = big.getContext('2d', { willReadFrequently: true }), small = new OffscreenCanvas(64, 56), s = small.getContext('2d', { willReadFrequently: true });
  b.imageSmoothingEnabled = false; s.imageSmoothingQuality = 'medium'; const scenes = [], t0 = performance.now(); let last = null, n = 0, pressed = 0;
  while (performance.now() - t0 < seconds * 1000) {
    await new Promise((r) => setTimeout(r, 12)); n++;
    b.drawImage(cv, 0, 0, W, H); s.drawImage(big, 0, 0, 64, 56); const d = s.getImageData(0, 0, 64, 56).data, fill = content(d), t = performance.now() - t0;
    if (keys.length && t > 300 * (pressed + 1) && !(once && pressed >= 1)) player.emu.press({ button: keys[pressed++ % keys.length], time: 40 });
    let best = null, low = 1e9; for (const c of scenes) { let x = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - c.d[i]) + Math.abs(d[i + 1] - c.d[i + 1]) + Math.abs(d[i + 2] - c.d[i + 2]) > 60) x++; x /= Math.max(110, .35 * Math.max(fill, c.fill)); if (x < low) { low = x; best = c; } }
    const full = b.getImageData(0, 0, W, H).data, px = new Uint32Array(full.buffer), set = new Set(); let edges = 0; for (let i = 1; i < px.length; i += 1) { if (px[i] !== px[i - 1]) edges++; if (!(i & 7)) set.add(px[i]); }
    if (low > .36 && !(low < 1 && fill > 300)) { best = { d, fill, first: t, n: 0, visits: 0, edges: -1, colors: 0 }; scenes.push(best); if (scenes.length > 60) scenes.splice(scenes.reduce((m, c, i) => (c.n < scenes[m].n && c !== last ? i : m), 0), 1); }
    best.n++; if (last !== best) best.visits++; last = best; best.end = t;
    if (edges > best.edges) { best.edges = edges; best.colors = set.size; best.full = full; best.d = d; best.fill = fill; }
  }
  try { player.pause(); } catch {} // pictures are only encoded while the page is idle
  const keep = scenes.filter((c) => c.edges > 250).sort((x, y) => y.n - x.n).slice(0, 12), res = [];
  await Promise.all(keep.map(async (c, i) => { const o = new OffscreenCanvas(W, H); o.getContext('2d').putImageData(new ImageData(c.full, W, H), 0, 0); const png = Array.from(new Uint8Array(await (await o.convertToBlob({ type: 'image/png' })).arrayBuffer())); res[i] = { first: Math.round(c.first), end: Math.round(c.end), n: c.n, visits: c.visits, edges: c.edges, colors: c.colors, png }; }));
  return { samples: n, scenes: res };
};
// how many cells differ from the most common colour
const content = (d) => { const m = new Map(); let top = 0; for (let i = 0; i < d.length; i += 4) { const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4, v = (m.get(k) || 0) + 1; m.set(k, v); if (v > top) top = v; } return d.length / 4 - top; };
const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, o) { return get.call(this, k, /webgl/.test(k) ? { ...o, preserveDrawingBuffer: true } : o); };`;
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  P.handle(session.defaultSession); fs.mkdirSync(path.join(out, 'png'), { recursive: true });
  const log = path.join(out, `t-${shard}.jsonl`), seen = new Set(fs.readdirSync(out).filter((n) => /^t-.*\.jsonl$/.test(n)).flatMap((n) => fs.readFileSync(path.join(out, n), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).key)));
  const pick = only ? new Set(JSON.parse(fs.readFileSync(only, 'utf8'))) : null, key = (f) => path.basename(f).slice(0, -4);
  const files = list(lib).sort().filter((f) => !pick || pick.has(key(f))).filter((f) => !seen.has(key(f))).filter((_, i) => i % shards === +shard);
  let w; const open = () => { w = new BrowserWindow({ show: false, width: 256, height: 224, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } }); w.webContents.audioMuted = true; };
  open();
  let turn = 0;
  for (const f of files) {
    if (++turn % 40 === 0) { w.destroy(); open(); }
    const k = key(f), info = known[k] || {}, r = { key: k };
    try {
      const hit = Object.entries(unzipSync(fs.readFileSync(f), { filter: (x) => /\.(nes|unf|unif)$/i.test(x.name) }))[0];
      if (!hit) r.skip = true; else {
        const ext = path.extname(hit[0]).toLowerCase(), run = (c, ms = 9000) => cap(w.webContents.executeJavaScript(`(async()=>{${c}})()`), ms, c.slice(0, 24));
        await cap(w.loadURL('app://ui/play.html?' + Date.now()), 9000, 'page'); await run(WATCH);
        await run(`const b=Uint8Array.from(atob('${Buffer.from(hit[1]).toString('base64')}'),c=>c.charCodeAt(0));await player.start({name:'game${ext}',bytes:b,size:{width:256,height:224},core:'${info.core || 'fceumm'}',region:'${info.region || ''}',extraConfig:{fastforward_ratio:0,video_vsync:false,audio_enable:false,audio_sync:false}})`);
        const got = await run(`return watch(${SECONDS},${JSON.stringify({ press: ['start'], keys: ['a', 'start', 'b', 'start', 'select'], once: ['start'] }[mode] || [])},${mode === 'once'})`, SECONDS * 1000 + 9000); r.samples = got.samples;
        r.scenes = got.scenes.map(({ png, ...s }, i) => { const n = `${k.replace(/[\\/:*?"<>|]/g, '_')}~${i}.png`; fs.writeFileSync(path.join(out, 'png', n), Buffer.from(png)); return { ...s, png: n }; });
      }
    } catch (e) { r.err = String(e).slice(0, 200); try { w.destroy(); } catch {} open(); }
    fs.appendFileSync(log, JSON.stringify(r) + '\n');
  }
  app.exit(0);
});
