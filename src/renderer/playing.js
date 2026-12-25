import { html, useState, useEffect, useRef, store, call, turn, back, Back, when, savesOf } from './ui.js';
const reopen = (key, save) => turn('play', () => { store.page = { name: 'play', key, save, n: Date.now() }; });
const narrow = matchMedia('(max-width: 899px)');
const Opts = ({ list, value, pick }) => html`<div class="seg">${list.map(([label, v]) => html`<button type="button" key=${label} aria-pressed=${value === v} onClick=${() => pick(v)}>${label}</button>`)}</div>`;
export function Playing({ keyName, save }) {
  const { live, lib } = store, frame = useRef(), P = useRef(null), st = useRef({ paused: false, busy: false, last: Date.now(), quitting: false });
  const [ready, setReady] = useState(false), [error, setError] = useState(''), [paused, setPaused] = useState(false), [speed, setSpeed] = useState(1), [msg, setMsg] = useState('正在取卡带'), [cur, setCur] = useState((/\.([1-4])(?:~|\.sav$)/.exec(save || '') || [])[1] || ''), [full, setFull] = useState(false);
  const core = useRef('fceumm'), [coreName, setCoreName] = useState(''); const [vol, setVol] = useState(live.cfg.volume), [tv, setTv] = useState(live.cfg.tv), g = lib.games.find((x) => x.versions.some((v) => v.key === keyName));
  const focus = () => { if (frame.current) frame.current.contentWindow.focus(); };
  const pause = (on) => { if (!P.current || st.current.paused === on) return; st.current.paused = on; setPaused(on); if (on) P.current.pause(); else { P.current.resume(); focus(); } tick(); };
  const tick = () => { const now = Date.now(), s = (now - st.current.last) / 1000; st.current.last = now; if (!st.current.wasPaused && P.current) call('addTime', keyName, s).catch(() => {}); st.current.wasPaused = st.current.paused; };
  const where = (synced) => (synced ? '，并同步到 NAS' : live.localFolder ? '' : '，连上 NAS 后再同步');
  async function store1(slot, quiet) {
    if (st.current.busy || !P.current) return null; st.current.busy = true;
    try { const p = P.current, shot = await p.shot().catch(() => null), state = await p.save(), sram = await p.sram(); if (!quiet) setMsg('正在存档'); const r = await call('writeSave', keyName, slot, { state, sram, shot, core: core.current }); return r; } finally { st.current.busy = false; }
  }
  const saveTo = async (n) => { try { const r = await store1(n); if (r) { setCur(n); setMsg(`已存到 ${n} 号位${where(r.synced)}`); } } catch (e) { setMsg('没存上：' + e.message); } focus(); };
  const load = async (s) => { try { const d = await call('readSave', s.name); if ((d.meta.core || 'fceumm') !== core.current) { st.current.quitting = true; reopen(keyName, s.name); return; } await P.current.load(d.state); setCur(s.slot); setMsg(`已读取 ${s.slot} 号位`); pause(false); focus(); } catch (e) { setMsg('没读出来：' + e.message); } };
  const swap = async () => { const next = core.current === 'nestopia' ? 'fceumm' : 'nestopia'; if (st.current.quitting) return; st.current.quitting = true; await store1('auto', true).catch(() => {}); await call('setCore', keyName, next); reopen(keyName, ''); };
  const quit = async () => { if (st.current.quitting) return; st.current.quitting = true; setMsg('正在存档'); if (P.current) { while (st.current.busy) await new Promise((r) => setTimeout(r, 50)); try { await store1('auto', true); } catch (e) { st.current.quitting = false; setMsg('没存上：' + e.message); return; } } call('fullscreen', false); back('detail'); };
  useEffect(() => {
    let dead = false; const f = frame.current;
    const boot = async () => {
      try {
        const w = f.contentWindow; if (!w.player) await new Promise((r) => w.addEventListener('player-ready', r, { once: true }));
        const rom = await call('rom', keyName); let s = null; const latest = savesOf(keyName)[0]; if (save) s = await call('readSave', save); else if (latest) { const l = await call('readSave', latest.name); s = { sram: l.sram }; }
        if (dead) return; setMsg('正在插卡带'); const k = Math.min(8, Math.max(3, Math.ceil((Math.min(screen.height, screen.width / 1.143) * devicePixelRatio) / 224)));
        if (s && s.meta && s.state && s.meta.core) rom.core = s.meta.core; core.current = rom.core; setCoreName(rom.core);
        await w.player.start({ ...rom, state: s && s.state, sram: s && s.sram, volume: vol, size: { width: 256 * k, height: 224 * k } }); if (dead) return;
        P.current = w.player; st.current.last = Date.now(); setReady(true); setMsg(save ? '已接着上次的进度' : '玩吧，退出时会自动存档'); call('start', keyName); w.addEventListener('keydown', keys); focus();
      } catch (e) { if (!dead) setError(e.message || String(e)); }
    };
    const keys = (e) => { if (e.key === 'Escape') { e.preventDefault(); pause(!st.current.paused); } else if (e.key === 'F11') { e.preventDefault(); call('fullscreen'); } };
    addEventListener('keydown', keys); boot();
    const t = setInterval(tick, 30000), a = setInterval(() => { if (!st.current.paused && !st.current.quitting) store1('auto', true).catch(() => {}); }, 180000);
    store.onClosing = () => (P.current ? store1('auto', true) : null); store.onFull = setFull; if (window.__test) window.__test.player = () => P.current;
    return () => { dead = true; tick(); clearInterval(t); clearInterval(a); removeEventListener('keydown', keys); store.onClosing = null; store.onFull = null; P.current = null; };
  }, []);
  useEffect(() => { if (P.current) P.current.setSpeed(speed); }, [speed]);
  useEffect(() => { const fit = () => call('bar', narrow.matches, 44).catch(() => {}); fit(); narrow.addEventListener('change', fit); return () => { narrow.removeEventListener('change', fit); call('bar', false, 67).catch(() => {}); }; }, []);
  const saves = savesOf(keyName), slots = ['1', '2', '3', '4'].map((n) => ({ n, s: saves.find((x) => x.slot === n && !x.copy) }));
  return html`<div class=${`play${full && !paused ? ' full' : ''}`} style="display:flex;flex-wrap:wrap;min-height:100vh;background:#141413;color:#FAF9F5">
<main style="display:flex;flex-direction:column;gap:16px;flex:999 1 560px;min-width:0;box-sizing:border-box;padding:20px clamp(16px,2.6vw,38px) 24px">
<div class="bar" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 20px"><div style="display:flex;align-items:center;gap:14px"><button type="button" class="k" aria-label="存档并回到游戏详情" onClick=${quit} style="display:flex;align-items:center;justify-content:center;width:44px;height:44px;border:0;border-radius:10px;background:transparent;color:#FAF9F5;cursor:pointer"><${Back} /></button><h1 style="font-weight:600;font-size:22px;line-height:1.3">${g ? (g.sub ? `${g.name} ${g.sub}` : g.name) : ''}</h1></div><span aria-live="polite" style="font-size:15px;color:#D1CFC5">${error || !ready ? '' : msg}</span></div>
<div class="screen" style="position:relative;align-self:center;width:min(100%,max(320px,calc((100vh - 108px) * 1.142857)));aspect-ratio:256/224;border-radius:6px;overflow:hidden;background:#000">
<iframe ref=${frame} src="/play.html" title="游戏画面" allow="gamepad; autoplay" style=${`display:block;width:100%;height:100%;border:0;opacity:${ready ? 1 : 0};filter:brightness(${paused ? .62 : 1});transition:opacity .45s ease,filter .2s ease`}></iframe>
${!ready && !error && html`<p class="serif wait">${msg}</p>`}
${tv && ready && html`<div aria-hidden="true" style="position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(0,0,0,.3) 0 1.5px,transparent 1.5px 4px)"></div>`}
${paused && html`<button type="button" aria-label="继续游戏" onClick=${() => pause(false)} style="position:absolute;left:50%;top:50%;width:104px;height:104px;margin:-52px 0 0 -52px;border:0;padding:0;background:transparent;cursor:pointer"><svg width="104" height="104" viewBox="0 0 104 104" aria-hidden="true"><path d="M53 4C80 3 100 23 100 51C101 79 81 100 53 100C25 101 4 81 4 53C3 25 24 5 53 4Z" fill="#D97757"></path><path d="M42 31L74 51.5L42.6 73Z" fill="#141413" stroke="#141413" stroke-width="6" stroke-linejoin="round"></path></svg></button>`}
${error && html`<div role="alert" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:32px;text-align:center;background:#141413"><p class="serif" style="font-weight:600;font-size:26px">这盘没能开始</p><p style="max-width:26em">${error}</p><button type="button" class="btn" onClick=${() => back('detail')} style="min-height:48px;padding:0 24px;background:#FAF9F5;color:#141413;font-size:16px">回去</button></div>`}</div></main>
<aside aria-label="暂停菜单" class="side" style="display:flex;flex-direction:column;gap:26px;flex:1 1 340px;min-width:0;max-width:100%;box-sizing:border-box;background:#FAF9F5;color:#141413">
<div style="display:flex;align-items:center;justify-content:space-between;gap:12px"><h2 style="font-weight:600;font-size:28px;line-height:1.3">${paused ? '暂停中' : '正在玩'}</h2><button type="button" class="btn dark" disabled=${!ready} onClick=${() => pause(!paused)} style="min-height:48px;padding:0 22px;font-size:16px">${paused ? '继续' : '暂停'}</button></div>
<section style="display:flex;flex-direction:column;gap:10px"><h3 style="font-size:16px;font-weight:700">存档</h3>${slots.map(({ n, s }) => html`<div key=${n} style=${`display:flex;align-items:center;gap:8px;min-height:52px;padding:0 6px 0 14px;border-radius:12px;background:${cur === n ? '#E3DACC' : '#F0EEE6'}`}><span style="display:flex;flex-direction:column;flex:1 1 0;min-width:0;line-height:1.4"><span style="font-weight:500">${n} 号位</span><span class="ell" style="font-size:14px;color:#5E5D59">${s ? `${when(s.time)}，${s.deviceId === live.deviceId ? '本机' : s.device}` : '空的'}</span></span><button type="button" class="nav link" disabled=${!ready} onClick=${() => saveTo(n)} style="padding:0 9px;font-size:15px">存到这</button>${s && html`<button type="button" class="nav link" disabled=${!ready} onClick=${() => load(s)} style="padding:0 9px;font-size:15px">读取</button>`}</div>`)}</section>
<section style="display:flex;flex-direction:column;gap:10px"><h3 style="font-size:16px;font-weight:700">画面</h3><${Opts} list=${[['电视机', true], ['清晰像素', false]]} value=${tv} pick=${(v) => { setTv(v); call('prefs', { tv: v }); focus(); }} />${coreName && html`<button type="button" class="link" onClick=${swap} style="align-self:flex-start;padding:0;font-size:15px">画面不对？换个内核重开</button>`}</section>
<section style="display:flex;flex-direction:column;gap:10px"><h3 style="font-size:16px;font-weight:700">速度</h3><${Opts} list=${[['正常', 1], ['2 倍', 2], ['4 倍', 4]]} value=${speed} pick=${(v) => { setSpeed(v); focus(); }} /></section>
<label for="vol" style="display:flex;align-items:center;gap:16px;min-height:44px;font-weight:700">声音<input id="vol" type="range" min="0" max="100" value=${vol} onInput=${(e) => { const v = Number(e.target.value); setVol(v); if (P.current) P.current.setVolume(v); }} onChange=${() => { call('prefs', { volume: vol }); focus(); }} style="flex:1 1 0;min-width:0;height:44px;margin:0;accent-color:#B8583A" /><span style="width:2.4em;text-align:right;font-weight:400">${vol}</span></label>
<div style="flex:1 1 0"></div><button type="button" class="line" onClick=${quit} style="min-height:48px;font-size:16px">存档并退出</button></aside></div>`;
}
