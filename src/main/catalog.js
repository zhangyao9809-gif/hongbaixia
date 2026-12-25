// Turns package file names such as "1011 - 重装机兵 (修正版) (简) [先锋卡通&Vanyogin].zip" into a grouped catalogue.
const LANG = { '简': 's', '繁': 't', '简&繁': 'b', '简&英': 'b', '繁&英': 'b' };
const PLAYABLE = /\.(zip|nes|unf|unif)$/i;
const SERIES = [
  ['机器人大战', /机器人大战/], ['三国', /三国|吞食天地|霸王的大陆|傲视天地/], ['玛利欧', /玛利欧|玛利兄弟|马利兄弟|马力欧|马里奥|玛丽(?!医生)|玛琍|玛莉(?!医生)|水管工/],
  ['洛克人', /洛克人/], ['魂斗罗', /魂斗罗|^超级魂/], ['热血', /热血|国夫|国雄/], ['最终幻想', /最终幻想/], ['坦克', /坦克/], ['勇者斗恶龙', /勇者斗恶龙/],
  ['恶魔城', /恶魔城/], ['口袋怪兽', /口袋|宠物|神奇宝贝|皮卡丘/], ['龙珠', /龙珠/], ['忍者', /忍者|忍传|激龟/], ['麻将', /麻将|麻雀|雀士|四川省/], ['火焰纹章', /圣火|火焰(之)?纹章/], ['双截龙', /双截龙/],
];
const BIG = ['三国', '玛利欧', '洛克人', '魂斗罗', '热血', '最终幻想', '坦克', '勇者斗恶龙', '机器人大战', '恶魔城'];

function parseName(file) {
  const stem = file.replace(PLAYABLE, '');
  const id = /^(\d+)\s*-\s*/.exec(stem);
  let rest = id ? stem.slice(id[0].length) : stem;
  const team = /\s*\[([^\]]*)\]\s*$/.exec(rest);
  if (team) rest = rest.slice(0, team.index);
  const marks = [...rest.matchAll(/\(([^)]*)\)/g)].map((m) => m[1].trim());
  const title = rest.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim() || stem;
  const lang = marks.map((m) => LANG[m]).find(Boolean) || '';
  return { key: stem, id: id ? Number(id[1]) : 0, title, lang, tags: marks.filter((m) => !LANG[m]), teams: team ? team[1].split('&').map((t) => t.trim()).filter(Boolean) : [] };
}
const seriesOf = (title) => (SERIES.find(([, re]) => re.test(title)) || [''])[0];

// files: [{ name, path, size }]  known: { [key]: { kind, ok, core, region } } from the compatibility run
function build(files, known = {}) {
  const seen = new Set(), games = new Map();
  for (const f of files) {
    if (!PLAYABLE.test(f.name)) continue;
    const v = parseName(f.name);
    if (seen.has(v.key)) continue;
    seen.add(v.key);
    const k = known[v.key] || {};
    const ver = { key: v.key, id: v.id, lang: v.lang, tags: v.tags, teams: v.teams, size: f.size, path: f.path, file: f.name, kind: k.kind || '', bad: k.ok === false, glitch: !!k.glitch, core: k.core || 'fceumm', region: k.region || '' };
    if (!games.has(v.title)) games.set(v.title, { title: v.title, series: seriesOf(v.title), versions: [] });
    games.get(v.title).versions.push(ver);
  }
  const list = [...games.values()];
  for (const g of list) {
    g.versions.sort((a, b) => b.id - a.id || a.key.localeCompare(b.key, 'zh'));
    g.top = g.versions[0].id;
    const [name, ...sub] = g.title.split(' - ');
    g.name = name; g.sub = sub.join(' ');
  }
  return list.sort((a, b) => b.top - a.top);
}
module.exports = { parseName, seriesOf, build, PLAYABLE, BIG };
