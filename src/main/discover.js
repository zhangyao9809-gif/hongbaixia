// Finds the games folder on this computer, so the client works without any setup. It only reads folder and file names.
const fs = require('node:fs/promises'), path = require('node:path');
const PACK = /^\d{3,4} - .+\.(zip|nes|unf|unif)$/i, RANGE = /^\d+-\d+$/;
const SKIP = /^[_.$@#~]|^(Windows|Program Files.*|ProgramData|Users|AppData|node_modules|PerfLogs|Recovery|System Volume Information)$/i;

// A drive that does not answer (empty card reader, sleeping network drive) counts as empty.
async function names(dir, ms = 1500) {
  let t; const late = new Promise((r) => { t = setTimeout(r, ms, []); });
  try { return await Promise.race([fs.readdir(dir, { withFileTypes: true }).catch(() => []), late]); } finally { clearTimeout(t); }
}
async function holdsGames(dir, inner = false) {
  const l = await names(dir); if (l.filter((d) => d.isFile() && PACK.test(d.name)).length >= 10) return true;
  const parts = l.filter((d) => d.isDirectory() && RANGE.test(d.name)); return !inner && parts.length >= 2 && holdsGames(path.join(dir, parts[0].name), true);
}
async function first(dirs) {
  for (let i = 0; i < dirs.length; i += 8) { const some = dirs.slice(i, i + 8), ok = await Promise.all(some.map((d) => holdsGames(d))), n = ok.indexOf(true); if (n >= 0) return some[n]; }
  return '';
}
const inside = async (dirs) => (await Promise.all(dirs.map(async (d) => (await names(d)).filter((x) => x.isDirectory() && !SKIP.test(x.name)).map((x) => path.join(d, x.name))))).flat();
// last: where it was the time before. near: where the program itself is. places: desktop, downloads... roots: drives.
async function discover({ last = '', near = [], places = [], roots = [] }) {
  if (last && (await holdsGames(last))) return last;
  const up = []; for (const n of near) { let d = path.resolve(n); for (let i = 0; i < 6 && path.dirname(d) !== d; i++, d = path.dirname(d)) up.push(d); }
  return (await first([...new Set([...up, ...places])])) || (await first(await inside(places))) || (await first(await inside(roots)));
}
module.exports = { discover, holdsGames };
