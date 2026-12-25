// Shared pieces: data store, small formatters, header.
import { html, render, useState, useEffect, useRef, useMemo } from './lib/preact.js';
export { html, render, useState, useEffect, useRef, useMemo };
export const store = { lib: { games: [], big: [], total: 0, bytes: 0 }, live: null, page: { name: 'home' }, back: [], library: { shelf: 'all', series: '', lang: '', q: '', sort: 'num', show: 120, y: 0 } };
let draw = () => {}; export const bump = () => draw(); export const onBump = (f) => { draw = f; };
export async function call(name, ...a) { const r = await window.hbx[name](...a); if (!r.ok) throw Object.assign(new Error(r.error), { code: r.code }); return r.value; }
// Page changes run as one animated step: the old page fades, the new one rises, and a clicked cover grows into the next page.
// On unless switched off on the 连接 page: Windows' own animation setting is off on many PCs that still want this.
const calm = () => !store.live.cfg.motion, pageEl = () => document.querySelector('.page:not([hidden])');
export function turn(kind, change) {
  const run = async () => { change(); bump(); const el = pageEl(); await Promise.race([Promise.all([...(el ? el.querySelectorAll('.hero img, img.cover') : [])].map((i) => i.decode().catch(() => {}))), new Promise((r) => setTimeout(r, 180))]); };
  if (!document.startViewTransition || calm() || document.hidden) { change(); bump(); return Promise.resolve(); }
  document.documentElement.dataset.turn = kind; const t = document.startViewTransition(run); t.ready.catch(() => {});
  return t.finished.catch(() => {}).then(() => { for (const i of document.querySelectorAll('img.cover')) { i.classList.remove('cover'); } });
}
const keep = () => { const el = pageEl(); if (el) store.page.y = el.scrollTop; }, place1 = (y) => { bump(); const el = pageEl(); if (el) el.scrollTop = y || 0; };
const same = (a, b) => a.name === b.name && a.title === b.title && a.key === b.key;
// from: the clicked card, whose picture becomes the picture of the next page
export const go = (name, args = {}, from) => {
  const next = { name, ...args }, img = from && from.querySelector('img'); if (img && name === 'detail') img.classList.add('cover');
  return turn(name === 'play' ? 'play' : 'page', () => {
    if (img) img.classList.remove('cover'); if (same(store.page, next)) return place1(0); keep(); if (store.page.name === 'library') store.library.y = store.page.y;
    store.back.push(store.page); store.page = next; place1(name === 'library' ? store.library.y : 0);
  });
};
export const back = (name) => {
  const was = store.page; return turn(was.name === 'play' ? 'play' : 'page', () => {
    let p = store.back.pop(); while (p && p.name === 'play') p = store.back.pop(); store.page = p || { name }; place1(store.page.y);
    if (was.title) { const el = pageEl(), card = el && [...el.querySelectorAll('[data-title]')].find((c) => c.dataset.title === was.title); if (card) card.querySelector('img').classList.add('cover'); }
  });
};
export const openSeries = (series) => { store.library = { shelf: 'all', series, lang: '', q: '', sort: 'num', show: 120, y: 0 }; go('library'); };

export const no = (id) => (id ? String(id).padStart(4, '0') + ' 号' : '没有编号');
export const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
export const num = (n) => n.toLocaleString('en-US');
export const team = (v) => (v.teams.length ? v.teams.join('、') : '没有署名');
// What the game itself shows: the title screen of the version in use, else of another version, else the newest save; a drawing only when there is none.
export const art = (g) => {
  const v = current(g), x = v.pic ? v : g.versions.find((o) => o.pic); if (x) return `/titles/${x.pic}`;
  const s = store.live.saves.find((o) => g.versions.some((y) => y.key === o.key)); return s ? `/shot/${encodeURIComponent(s.name)}?${s.hash.slice(0, 8)}` : `/cover/${g.art}.svg`;
};
export const plainTitle = (g) => (g.sub ? `${g.name} ${g.sub}` : g.name);
const two = (n) => String(n).padStart(2, '0');
export function when(t, withClock = true) {
  const d = new Date(t), now = new Date(), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), gap = Math.round((day(now) - day(d)) / 864e5), clock = withClock ? ` ${two(d.getHours())}:${two(d.getMinutes())}` : '';
  if (gap <= 0) return Date.now() - t < 6e4 && withClock ? '刚刚' : '今天' + clock;
  if (gap === 1) return '昨天' + clock; if (gap < 7) return '周' + '日一二三四五六'[d.getDay()] + clock;
  return (d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + ' 年 ') + `${d.getMonth() + 1} 月 ${d.getDate()} 日` + clock;
}
export const place = (s) => (s.deviceId === store.live.deviceId ? '在这台电脑' : `在 ${s.device}`);
export const hours = (sec) => (sec >= 5400 ? `玩过 ${Math.round(sec / 3600)} 小时` : sec >= 60 ? `玩过 ${Math.round(sec / 60)} 分钟` : '');
export const savesOf = (key) => store.live.saves.filter((s) => s.key === key);
export const lastPlayed = (g) => Math.max(0, ...g.versions.map((v) => store.live.played[v.key] || 0));
export const isLocal = (v) => store.live.localFolder || cachedSet().has(v.file);
let cs = null, csFrom = null; const cachedSet = () => { if (csFrom !== store.live.cached) { csFrom = store.live.cached; cs = new Set(csFrom); } return cs; };
export function current(g) { // version in use: chosen by hand, else last played, else the newest that runs
  const ok = g.versions.filter((v) => !v.bad), pool = ok.length ? ok : g.versions, picked = g.versions.find((v) => v.key === store.live.picked[g.title]);
  if (picked && picked.kind !== 'exe') return picked;
  const played = [...pool].sort((a, b) => (store.live.played[b.key] || 0) - (store.live.played[a.key] || 0))[0];
  return store.live.played[played.key] ? played : pool[0];
}
export const slotName = (s) => (s.slot === 'auto' ? '自动存档' : `${s.slot} 号位`);

export const Play = () => html`<svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true"><path d="M1.6 1.4L13 7.8L1.9 14.8Z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"></path></svg>`;
export const Back = () => html`<svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d="M7 1.4L1.6 7L7.2 12.6M2 7.1L16.6 6.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path></svg>`;
export const Tick = ({ label }) => html`<svg width="15" height="15" viewBox="0 0 15 15" role=${label ? 'img' : null} aria-label=${label} aria-hidden=${label ? null : 'true'}><path d="M7.5 .8C11.4 .8 14.2 3.6 14.2 7.4C14.2 11.4 11.4 14.2 7.6 14.2C3.6 14.2 .8 11.4 .8 7.6C.8 3.6 3.6 .8 7.5 .8Z" fill="#788C5D"></path><path d="M4.4 7.8L6.7 10L10.8 5.2" fill="none" stroke="#FAF9F5" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path></svg>`;

const chip = (c) => ({ on: { home: ['在家，已连上 NAS', '#788C5D'], away: ['在外地，已连回家里的 NAS', '#788C5D'], folder: c.nas && c.note ? ['没连上 NAS，先用这台电脑上的游戏', '#D4A27F'] : ['正在用这台电脑上的文件夹', '#788C5D'] }[c.where], dialing: [c.nas ? '正在找家里的 NAS' : '正在找游戏', '#D4A27F'], off: ['没连上 NAS，只能玩本机有的', '#C46686'], unset: ['还没连接 NAS', '#B0AEA5'] }[c.state] || ['', '#B0AEA5']);
export function Header({ on }) {
  const [text, dot] = chip(store.live.conn);
  const tab = (t, page) => html`<button type="button" class="nav plain tab" aria-current=${t === on ? 'page' : null} onClick=${() => go(page)}>${t === on && html`<span class="pill"></span>`}<span style=${`position:relative;view-transition-name:tab-${page}`}>${t}</span></button>`;
  return html`<header class="top">
<button type="button" class="plain" onClick=${() => go('home')} style="display:flex;align-items:center;gap:10px;min-height:44px;cursor:pointer"><svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><path d="M3 5.5Q3 3 5.6 3L24.6 2.7Q27.2 2.8 27.1 5.4L26.8 21.2Q26.7 23.4 24.4 23.3L22.6 23.4L22.4 27.3L7.7 27.1L7.6 23.4L5.4 23.5Q3.2 23.4 3.1 21Z" fill="#D97757"></path><path d="M7.4 7.2L22.8 6.9L22.6 16.4L7.6 16.7Z" fill="#FAF9F5"></path><path d="M10.6 23.6V26M15 23.6V26M19.4 23.6V26" stroke="#141413" stroke-width="1.6" stroke-linecap="round"></path></svg><span class="serif" style="font-weight:600;font-size:22px;line-height:1.2">红白匣</span></button>
<nav aria-label="主导航" style="display:flex;gap:4px">${tab('首页', 'home')}${tab('游戏库', 'library')}${tab('连接', 'connect')}</nav>
<div style="flex:1 1 40px"></div>
<button type="button" class="nav plain" onClick=${() => go('connect')} style="display:flex;align-items:center;gap:10px;min-height:44px;padding:0 14px;border-radius:10px;font-size:15px"><svg width="26" height="18" viewBox="0 0 26 18" aria-hidden="true"><path d="M2 12C5 3 8 16 12 9S20 2 24 7" fill="none" stroke="#141413" stroke-width="2.2" stroke-linecap="round"></path><circle cx="2.8" cy="12" r="2.6" fill="#D97757"></circle><circle cx="23.4" cy="7" r="2.6" fill=${dot}></circle></svg><span aria-live="polite">${text}</span></button>
</header>`;
}
// The hand-cut lower edge where a picture meets the page.
export const Edge = () => html`<svg class="edge" viewBox="0 0 1440 26" preserveAspectRatio="none" aria-hidden="true"><path d="M0 15C70 8 138 19 226 16C330 12 398 5 512 9C622 13 694 21 806 18C918 15 982 6 1092 8C1194 10 1262 19 1342 17C1382 16 1414 12 1440 13V27H0Z" fill="#FAF9F5"></path></svg>`;
