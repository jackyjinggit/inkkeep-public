/**
 * 路演展示页构建脚本：把仓内真实数据与正式产品快照组装成纯静态发布目录 pitch/site/。
 * 生成物不手工改；本脚本只读 src/、data/、web/、docs/。
 *
 * 来源与授权见 pitch/CREDITS.md。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SRC = path.join(HERE, 'src');
const SITE = path.join(HERE, 'site');

const read = p => fs.readFileSync(p, 'utf8');
const ensure = p => fs.mkdirSync(p, { recursive: true });
const copy = (from, to) => { ensure(path.dirname(to)); fs.copyFileSync(from, to); };

const data = JSON.parse(read(path.join(ROOT, 'data', 'world-data.json')));
const deployDoc = read(path.join(ROOT, 'docs', 'DEPLOY.md'));
const live = deployDoc.match(/https:\/\/[^\s`]+\.tcloudbaseapp\.com\//);
if (!live) throw new Error('docs/DEPLOY.md 中找不到正式产品公网地址，停止构建');

const allUnits = data.buildings.flatMap(b => b.items);
const verification = allUnits.reduce((acc, u) => {
  const s = u.verification?.status || 'unknown';
  acc[s] = (acc[s] || 0) + 1;
  return acc;
}, {});
const missingFieldGroups = [...new Set(allUnits
  .map(u => (u.verification?.missingFields || []).join('、'))
  .filter(Boolean))];

// 一条真实、适合短时间阅读、且在数据里确实连着另一座殿堂的内容
const featureId = 'zh:-2952465690241179122';
const featureBuilding = data.buildings.find(b => b.id === 'recall');
const featureUnit = featureBuilding?.items.find(u => u.id === featureId)
  || data.buildings.flatMap(b => b.items).find(u => u.id === featureId);
if (!featureUnit) throw new Error('演示条目不在真实数据里，停止构建（不伪造内容）');
const recommendedLink = data.links.find(l => l.contentId === featureUnit.id)
  || data.links.find(l => /recall/.test(l.from + l.to));
if (!recommendedLink) throw new Error('找不到真实关系边，停止构建（不伪造推荐）');

const buildings = data.buildings.map((b, i) => ({
  id: b.id, label: b.label, tag: b.tag, query: b.query,
  defaultMethod: b.defaultMethod, pos: b.pos, color: b.color, index: i,
  count: b.items.length,
  sample: b.items[0] ? {
    id: b.items[0].id, title: b.items[0].title, author: b.items[0].author,
    url: b.items[0].url || null, kind: b.items[0].kind,
    excerpt: String(b.items[0].excerpt || '').slice(0, 150),
    status: b.items[0].verification?.status || 'pending',
  } : null,
}));

const payload = {
  meta: {
    schemaVersion: data.schemaVersion,
    generatedAt: new Date().toISOString(),
    stats: data.stats,
    fetchedAt: data.source?.fetchedAt || null,
    channel: data.source?.channel || null,
    honesty: data.source?.honesty || null,
    verification,
    missingFieldGroups,
    liveProductUrl: live[0],
    productSnapshot: 'product/index.html',
    demoStorageKey: 'inkkeep.pitch.demo.v1',
  },
  buildings,
  links: data.links.map(l => ({
    word: l.word, from: l.from, to: l.to, kind: l.kind,
    evidence: l.evidence, strength: l.strength,
  })),
  featured: {
    buildingId: featureBuilding?.id || 'recall',
    buildingLabel: featureBuilding?.label || '提取练习场',
    unit: {
      id: featureUnit.id, title: featureUnit.title, author: featureUnit.author,
      url: featureUnit.url, kind: featureUnit.kind, excerpt: featureUnit.excerpt,
      votes: featureUnit.votes ?? null, status: featureUnit.verification?.status || 'pending',
      missingFields: featureUnit.verification?.missingFields || [],
    },
  },
  recommended: recommendedLink,
};

ensure(SITE);
ensure(path.join(SITE, 'assets'));
ensure(path.join(SITE, 'product'));

const banner = '/* 由 pitch/build.mjs 生成，请勿手改。数据来自 data/world-data.json（知乎公开接口快照），来源与授权见 pitch/CREDITS.md。 */\n';
fs.writeFileSync(path.join(SITE, 'data.js'), banner + 'window.PITCH_DATA = ' + JSON.stringify(payload) + ';\n');

copy(path.join(SRC, 'index.html'), path.join(SITE, 'index.html'));
copy(path.join(SRC, 'deck.css'), path.join(SITE, 'deck.css'));
copy(path.join(SRC, 'deck.js'), path.join(SITE, 'deck.js'));
copy(path.join(SRC, 'assets', 'town.png'), path.join(SITE, 'assets', 'town.png'));
copy(path.join(SRC, 'assets', 'favicon.svg'), path.join(SITE, 'assets', 'favicon.svg'));
copy(path.join(ROOT, 'web', 'index.html'), path.join(SITE, 'product', 'index.html'));
copy(path.join(HERE, 'CREDITS.md'), path.join(SITE, 'CREDITS.md'));

const modelsDir = path.join(ROOT, 'web', 'models');
for (const model of fs.readdirSync(modelsDir).filter(name => name.endsWith('.glb'))) {
  copy(path.join(modelsDir, model), path.join(SITE, 'product', 'models', model));
}
const files = ['index.html', 'deck.css', 'deck.js', 'data.js', 'assets/town.png', 'assets/favicon.svg', 'product/index.html', 'CREDITS.md'];
for (const f of files) {
  const p = path.join(SITE, f);
  if (!fs.existsSync(p)) throw new Error('生成物缺失: ' + f);
}
console.log('路演页构建完成 -> ' + path.relative(ROOT, SITE));
console.log('  真实内容: ' + payload.meta.stats.items + ' 条 / ' + payload.buildings.length + ' 座殿堂 / ' + payload.links.length + ' 条关系边');
console.log('  演示条目: ' + payload.featured.unit.id + ' · ' + payload.featured.unit.title);
console.log('  正式产品: ' + payload.meta.liveProductUrl);
