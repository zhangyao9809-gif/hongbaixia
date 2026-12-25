// The picture of a game is its own title screen, taken from the cartridge by tools/titles.js and kept in renderer/titles.
// A package without one gets a drawing, recoloured so that no two look the same.
const fs = require('node:fs'), path = require('node:path'), { createHash } = require('node:crypto');
const TITLES = path.join(__dirname, '..', 'renderer', 'titles'), have = new Set(fs.existsSync(TITLES) ? fs.readdirSync(TITLES) : []);
const nameOf = (key) => createHash('sha1').update(key).digest('hex').slice(0, 12) + '.png';
const picture = (key) => { const n = nameOf(key); return have.has(n) ? n : ''; };
const ART = path.join(__dirname, '..', 'renderer', 'art');
// Each row is one colour family; a recolour moves whole families, so light and shade stay in order.
const FAMILY = [
  ['#D97757', '#B8583A', '#8F3F2A', '#C98B7A', '#D9A9A0', '#C46A4C'], ['#6A9BCC', '#3B5876', '#2A4059', '#8FB4D9', '#B4CCE4', '#54799F'], ['#788C5D', '#4F5F3B', '#3E4C2E', '#93A878', '#B9CFA0', '#64774B'],
  ['#C46686', '#9F4A63', '#6E3146', '#D58AA3', '#E3B3C2', '#B2587A'], ['#D4A27F', '#B98458', '#8A5D38', '#DDB592', '#E9D2B0', '#C08A62'],
];
const PALE = ['#E3DACC', '#BCD1CA', '#CBCADB', '#EBCECE', '#EBCFB4'], PALE2 = ['#D9CDB8', '#8FB3AB', '#AFAEC6', '#D9B4B4', '#D9B690'];
const WAYS = 25;
function recolour(svg, n) {
  if (!n) return svg;
  const warm = n % 5, pale = Math.floor(n / 5), map = {};
  FAMILY.forEach((row, i) => row.forEach((c, k) => { map[c] = FAMILY[(i + warm) % 5][k]; }));
  PALE.forEach((c, i) => { map[c] = PALE[(i + pale) % 5]; }); PALE2.forEach((c, i) => { map[c] = PALE2[(i + pale) % 5]; });
  return svg.replace(/#[0-9A-Fa-f]{6}/g, (c) => map[c.toUpperCase()] || c);
}
const files = new Map(), done = new Map();
function cover(name) { // "tank~7.svg"
  const m = /^([a-z][a-z-]*)(?:~(\d{1,2}))?\.svg$/.exec(name || ''); if (!m || Number(m[2] || 0) >= WAYS) return null;
  if (done.has(name)) return done.get(name);
  if (!files.has(m[1])) { try { files.set(m[1], fs.readFileSync(path.join(ART, m[1] + '.svg'), 'utf8')); } catch { return null; } }
  const s = recolour(files.get(m[1]), Number(m[2] || 0)); if (done.size > 400) done.clear(); done.set(name, s); return s;
}

// The covers shown in the approved design keep exactly the drawing they had there.
const FIXED = { '重装机兵': 'tank', '魂斗罗': 'jungle', '超级魂斗罗': 'jungle-b', '空中魂斗罗': 'jungle-c', '洛克人': 'blaster', '洛克人4 - 新的野心！！': 'blaster-b', '洛克人6 - 历史上最大的战争！！': 'blaster-c', '迷宫组曲': 'maze', '最终幻想3': 'crystal', '最终幻想2': 'crystal-b', '鲨鱼！鲨鱼！': 'shark', '坦克大战': 'bricks', '第2次超级机器人大战': 'robot', '蓝气球小胖大冒险': 'balloon', '双截龙2 - 复仇': 'dragon', '双截龙3 - 神秘魔石之谜': 'dragon-b', '三国志 - 中原之霸者': 'spear', '三国志2 - 霸王的大陆': 'spear-b', '甜蜜之家': 'mansion', '热带之星': 'island', '地球冒险': 'planet', '月光水晶': 'moon', '推箱子': 'crates', '热血！街头篮球 - 加油吧！灌篮高手们！': 'hoop', '赤影战士': 'katana', '七宝奇谋': 'key', '超级玛利欧兄弟': 'mushroom', '勇者斗恶龙4': 'sword', '勇者斗恶龙': 'sword-b', '恶魔城': 'castle', '俄罗斯方块': 'blocks', '台湾麻雀': 'tiles' };
const RULES = [
  [/学习|电脑|英语|英汉|词霸|中英文|英文|题库|小状元|教学|认知码|五笔|Windows|视窗|金字塔PEC|金卡|挑战卡|小百科|小博士|教授系统|语文|数学|算术|启智屋|推理|教室|黑客/, 'desk apple'],
  [/音乐|KTV|卡拉OK|跳舞|舞王|节奏|声霸/, 'notes'], [/棋|数独|排雷|地雷/, 'stones'], [/麻将|麻雀|雀士|四川省|上海2|夜明珠/, 'tiles'], [/扑克|赌|锄大D|财神|角子|百万富翁|大富翁|大亨|富甲|豪|宾果/, 'cards'],
  [/撞球|台球|九球|桌球|弹珠|弹射球/, 'billiard'], [/足球|排球|网球|曲棍球|天使之翼|冲刺/, 'ball'], [/篮球|运动会|金牌|躲避球/, 'hoop ball'], [/坦克|装甲|重装/, 'tank bricks'], [/魂斗罗|超级魂/, 'jungle blaster'], [/洛克人/, 'blaster robot'],
  [/机器人|机器子|高达|机甲|变形|超时空要塞|机械|铁甲|战甲|数码战队|机动/, 'robot blaster'], [/玛利欧|玛利兄弟|马利兄弟|马力欧|马里奥|玛丽|玛琍|玛莉|水管|耀西/, 'mushroom key'],
  [/口袋|宠物|神奇宝贝|皮卡丘|数码|怪兽/, 'critter'], [/最终幻想|水晶|太空战士5/, 'crystal'], [/勇者斗恶龙/, 'sword shield dragonlair'], [/龙珠|悟空斗剧|七龙珠/, 'star planet'],
  [/西游|西天|悟空|齐天|猴|孙孙|大话|中华大仙|葫芦|哪吒|封神/, 'staff pagoda'], [/三国|吞食|吕布|曹操|霸王|赤壁|战国|水浒|梁山|楚汉|岳飞|杨家将|隋唐|成吉思汗|刘邦|七国|列国|荆轲|霸者|黄帝|中原|包青天|真田|一揆|源义经/, 'spear shield crown scroll gong'],
  [/忍者龟|神龟|激龟|龟/, 'turtle'], [/忍|影|赤影|花丸|茶茶丸|侍魂|武士|鬼武|月风|剑心/, 'katana mask'], [/剑|侠|武林|屠龙|射雕|天龙|香帅|楚留香|鹿鼎|笑傲|江湖|绝代|情缘|刀|仙|塞外|镜花缘|红楼梦|唐伯虎|隋|大唐|御猫/, 'scroll pagoda katana sword'],
  [/双截龙|拳|功夫|格斗|少林|成龙|踢|斗|霸|霍元甲|黄飞鸿|方世玉|筋肉|快打|街头|热血|国夫|国雄|筋|北斗|硬派|摔角|武者/, 'dragon gong'],
  [/恶魔城|城堡|魔城|古堡|王子|国王|骑士|荣耀/, 'castle crown shield'], [/鬼|妖怪|幽|灵|魔界|恶魔|亡|吸血|德古拉|生化|异形|异域|诛魂|僵|暗黑|黑暗|地狱/, 'ghost mansion mask'],
  [/鲨/, 'shark'], [/赛车|公路|摩托|自动二轮|拉力|F1|机车|飞车|火箭车|碰碰车|迷魂车/, 'road'], [/194\d|战机|雷电|直升机|飞机|空战|空中|射击战|兵蜂|神风|究极虎|帝国风暴|大蜜蜂|小蜜蜂|中途岛|太平洋/, 'plane'],
  [/太空|宇宙|星际|星河|银河|外星|巡航机|沙罗曼蛇|铁板阵|重力|星空|火鸟|惑星|星战|空间|超人|金属风暴|组合/, 'planet ufo'], [/海战|航海|哥伦布|船|泰坦尼克|海拉尔|伊苏/, 'ship island'], [/鲨|海|鱼|水/, 'shark ship'],
  [/列车|火车/, 'train'], [/恐龙|原始人|原人|石器/, 'dino'], [/猫|狐|喵|加菲|凯蒂|狗|鼠/, 'cat'], [/鸭|鸟|企鹅|鹰|鸵鸟|翼人|飞翼|凤凰/, 'bird'], [/兔|松鼠|奇奇|米老鼠|宝宝/, 'rabbit'], [/蛙/, 'frog'], [/蛇|千足虫|蜈蚣|杀虫/, 'snake'],
  [/炸弹|轰炸|炸|排雷/, 'bomb'], [/汉堡|厨师|餐厅|饼干|食物|鸡蛋|蛋仔/, 'burger'], [/淘金|挖|矿|金三角|地底|古墓|寻宝|奇珠/, 'gold'], [/马戏|小丑|魔术/, 'tent'], [/牧场|农场|小猪|花/, 'barn'], [/气球/, 'balloon'],
  [/推箱|仓库|工人|工头|拆屋/, 'crates'], [/方块|拼|打砖|砖|消|泡泡|敲冰|四合一/, 'blocks bricks'], [/迷宫|迷/, 'maze'], [/时空|时代|时|轮/, 'hourglass'], [/冒险|岛|热带|丛林|人猿|历险/, 'island balloon'], [/星|圣斗士|光/, 'star moon'], [/月|梦/, 'moon star'],
  [/圣火|纹章|圣|勇者|传说|传奇|战记|幻|神|英雄|魔/, 'sword crystal shield castle crown'], [/战|军|枪|特种|反恐|行动|任务|盟军|绿色兵团|古巴|怒|前线|二战|荣誉|要塞/, 'jungle tank bomb'],
].map(([re, m]) => [re, m.split(' ').filter((x) => x !== 'dragonlair')]);
const REST = 'maze key balloon island hourglass star crown moon planet tent apple crates blocks'.split(' ');
const hash = (s) => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } h ^= h >>> 15; return h >>> 0; };
// games: [{ title, versions }]. Older numbers choose first, so adding games never changes covers already seen.
function assign(games) {
  const used = new Set(Object.values(FIXED).map((m) => m + '~0'));
  const order = [...games].sort((a, b) => Math.min(...a.versions.map((v) => v.id)) - Math.min(...b.versions.map((v) => v.id)) || a.title.localeCompare(b.title));
  for (const g of order) {
    if (FIXED[g.title]) { g.art = FIXED[g.title]; continue; }
    const h = hash(g.title), rule = RULES.find(([re]) => re.test(g.title)), pool = rule ? rule[1] : REST;
    let pick = '';
    for (let i = 0; i < pool.length * WAYS && !pick; i++) { const m = pool[(h + Math.floor(i / WAYS)) % pool.length], c = `${m}~${((h >>> 8) + (i % WAYS) * 7) % WAYS}`; if (!used.has(c)) pick = c; }
    if (!pick) pick = `${pool[h % pool.length]}~${(h >>> 8) % WAYS}`;
    used.add(pick); g.art = pick.replace(/~0$/, ''); g.plain = !rule;
  }
  return games;
}
module.exports = { cover, assign, recolour, picture, nameOf };
