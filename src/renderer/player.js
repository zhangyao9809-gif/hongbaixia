// Runs one cartridge in this frame. The parent page drives it through window.player.
import { Nostalgist } from './lib/nostalgist.js';

const KEYS = { up: 'w', down: 's', left: 'a', right: 'd', a: 'k', b: 'j', start: 'enter', select: 'shift' };
const ARROWS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const config = (extra) => ({
  ...Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [`input_player1_${k}`, v])),
  input_player1_x: 'nul', input_player1_y: 'nul', input_player1_l: 'nul', input_player1_r: 'nul',
  input_menu_toggle: 'nul', input_menu_toggle_gamepad_combo: 0,
  savestate_auto_load: true, savestate_thumbnail_enable: false, savestate_file_compression: false,
  video_smooth: false, aspect_ratio_index: 24, video_scale_integer: false, video_font_enable: false, menu_enable_widgets: false,
  audio_latency: 64, fastforward_ratio: 4, fastforward_frameskip: true, ...extra,
});

let emu = null, fast = 1, battery = false;
// Only cartridges with a battery ever write a memory file; asking any other one would wait forever.
const hasBattery = (b) => (b[0] === 0x4e && b[1] === 0x45 && b[2] === 0x53 ? !!(b[6] & 2) : new TextDecoder('latin1').decode(b.subarray(0, 4096)).includes('BATR'));
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(no, ms, new Error('模拟器没有回应')))]);
const mod = () => emu.getEmscriptenModule();

async function start({ core = 'fceumm', region = '', name, bytes, state, sram, volume = 70, size, extraConfig = {}, coreOptions = {} }) {
  const [js, wasm] = await Promise.all([`/core/${core}_libretro.js`, `/core/${core}_libretro.wasm`].map((u) => fetch(u).then((r) => r.blob())));
  battery = hasBattery(bytes);
  emu = await Nostalgist.launch({
    element: document.querySelector('canvas'), size: size || 'auto', respondToGlobalEvents: true,
    core: { name: core, js, wasm }, rom: { fileName: name, fileContent: new Blob([bytes]) },
    ...(state ? { state: new Blob([state]) } : {}), ...(sram ? { sram: new Blob([sram]) } : {}),
    retroarchConfig: config(extraConfig), retroarchCoreConfig: { fceumm_region: region || 'Auto', fceumm_sndquality: 'High', fceumm_nospritelimit: 'disabled', nestopia_favored_system: region ? region.toLowerCase() : 'auto', ...coreOptions },
  });
  setVolume(volume);
  addEventListener('keydown', arrows); addEventListener('keyup', arrows);
}
function arrows(e) { const b = ARROWS[e.code]; if (!b || !e.isTrusted) return; e.preventDefault(); if (e.repeat) return; if (e.type === 'keydown') emu.pressDown(b); else emu.pressUp(b); }
const db = (v) => (v <= 0 ? -80 : 20 * Math.log10(v / 100));
function setVolume(v) { mod()._cmd_set_volume?.(db(v)); }
// The core always fast-forwards at 4x of the clock it sees; slowing that clock gives the speeds in between.
const realNow = performance.now.bind(performance);
let clockRate = 1, realBase = realNow(), seenBase = realBase;
performance.now = () => seenBase + (realNow() - realBase) * clockRate;
function setClock(rate) { seenBase = performance.now(); realBase = realNow(); clockRate = rate; }
function setSpeed(n) {
  if (n === fast) return;
  if ((n > 1) !== (fast > 1)) emu.sendCommand('FAST_FORWARD');
  setClock(n > 1 ? n / 4 : 1);
  fast = n;
}
const buf = async (b) => (b ? new Uint8Array(await b.arrayBuffer()) : null);
const player = {
  start, setVolume, setSpeed,
  pause: () => emu.pause(), resume: () => emu.resume(), restart: () => emu.restart(),
  async save() { const { state } = await within(emu.saveState(), 5000); return buf(state); },
  async load(bytes) { await emu.loadState(new Blob([bytes])); },
  async sram() { if (!battery) return null; try { return await buf(await within(emu.saveSRAM(), 1500)); } catch { return null; } },
  async shot() {
    const im = await createImageBitmap(await within(emu.screenshot(), 2500)), c = new OffscreenCanvas(256, 224), x = c.getContext('2d');
    x.imageSmoothingEnabled = false; x.drawImage(im, 0, 0, 256, 224); return buf(await c.convertToBlob({ type: 'image/png' }));
  },
  resize: (size) => emu.resize(size), get emu() { return emu; },
};
window.player = player;
window.dispatchEvent(new Event('player-ready'));
