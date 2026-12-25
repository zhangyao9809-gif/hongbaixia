import { html, render, store, bump, onBump, turn, Header } from './ui.js';
import { Home } from './home.js'; import { Library } from './library.js'; import { Detail } from './detail.js'; import { Playing } from './playing.js'; import { Connect } from './connect.js';
const TAB = { home: '首页', library: '游戏库', detail: '游戏库', connect: '连接' };
let shelf = false; // the library stays in place once opened, so coming back to it is instant
function App() {
  const { page } = store; if (!store.live) return null; const on = page.name; if (on === 'library') shelf = true;
  document.documentElement.classList.toggle('still', !store.live.cfg.motion);
  return html`<div class="shell">${on !== 'play' && html`<${Header} on=${TAB[on] || '首页'} />`}
${shelf && html`<div class="page" key="library" hidden=${on !== 'library'}><${Library} /></div>`}
${on === 'detail' && html`<div class="page" key=${'d' + page.title}><${Detail} title=${page.title} /></div>`}
${on === 'connect' && html`<div class="page" key="connect"><${Connect} /></div>`}
${on === 'play' && html`<div class="page" key=${'p' + page.key + page.save + (page.n || '')}><${Playing} keyName=${page.key} save=${page.save} /></div>`}
${on === 'home' && html`<div class="page" key="home"><${Home} /></div>`}</div>`;
}
window.hbx.on('library', (v) => { const first = !store.lib.games.length && v.games.length && store.page.name !== 'play'; if (first) turn('page', () => { store.lib = v; }); else { store.lib = v; bump(); } });
window.hbx.on('live', (v) => { store.live = v; bump(); });
window.hbx.on('fullscreen', (v) => { if (store.onFull) store.onFull(v); });
window.hbx.on('closing', async () => { try { if (store.onClosing) await store.onClosing(); } catch {} window.hbx.closed(); });
const b = await window.hbx.boot(); store.lib = b.value.library; store.live = b.value.live; onBump(() => render(html`<${App} />`, document.getElementById('app'))); bump();
// Pictures of the other pages are fetched ahead, so none of them pops in later.
const ahead = ['/art/hero.svg', '/art/connect.svg', '/art/band-tank.svg'].map((src) => { const i = new Image(); i.src = src; return i; }); store.ahead = ahead;
await Promise.race([Promise.all([document.fonts.ready, ahead[0].decode().catch(() => {})]), new Promise((r) => setTimeout(r, 1500))]); requestAnimationFrame(() => window.hbx.drawn()); setTimeout(() => window.hbx.drawn(), 100);
