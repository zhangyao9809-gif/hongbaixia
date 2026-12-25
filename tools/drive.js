// electron tools/drive.js <script.js> <out folder> <data folder> : opens the real app hidden and runs a script against it
const path = require('node:path'), fs = require('node:fs'); const [script, out, data] = process.argv.slice(2);
process.env.HBX_DATA = data; process.env.HBX_HIDDEN = '1'; process.env.HBX_FIND ??= 'off'; const { app } = require('electron'); app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); const M = require('../src/main/main.js');
process.on('unhandledRejection', (e) => { console.log('FAILED', e); app.exit(1); }); setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 75000);
app.whenReady().then(async () => {
  while (!M.win) await new Promise((r) => setTimeout(r, 20)); const wc = M.win.webContents; wc.audioMuted = true; if (process.env.SHOW) { M.win.setPosition(-6000, 0); M.win.showInactive(); }
  wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') console.log('  [page]', e.message.slice(0, 300)); });
  if (wc.isLoading()) await new Promise((r) => wc.once('did-finish-load', r));
  const t = { M, wc, wait: (ms) => new Promise((r) => setTimeout(r, ms)), js: (c) => wc.executeJavaScript(`(async()=>{${c}})()`), size: (w, h) => M.win.setContentSize(w, h),
    async shot(n) { await t.wait(350); fs.writeFileSync(path.join(out, n + '.png'), (await wc.capturePage(undefined, process.env.SHOW ? {} : { stayHidden: true })).toPNG()); },
    click: (text, nth = 0) => t.js(`const e=[...document.querySelectorAll('button,label,summary')].filter(b=>b.checkVisibility()&&(b.getAttribute('aria-label')||b.innerText).includes(${JSON.stringify(text)}))[${nth}]; if(!e) throw new Error('no button '+${JSON.stringify(text)}); e.click();`),
    text: () => t.js('return document.body.innerText'), type: (id, v) => t.js(`let e;for(let i=0;i<40&&!(e=document.getElementById('${id}'))?.checkVisibility();i++)await new Promise(r=>setTimeout(r,50));Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}));`),
    async until(f, ms = 15000, what = f) { const end = Date.now() + ms; while (Date.now() < end) { if (typeof f === 'string' ? (await t.text()).includes(f) : await f()) return true; await t.wait(100); } throw new Error('waited for ' + what); },
    key: async (k, ms = 80) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); await t.wait(ms); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); } };
  await require(path.resolve(script))(t); app.exit(0);
});
