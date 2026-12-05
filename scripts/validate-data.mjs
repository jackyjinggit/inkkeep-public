#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { countVerification, validateWorldData, VERIFICATION_VALUES } from './release/data-schema.mjs';

const input = process.argv[2];
if (!input) {
  console.error('用法：node scripts/validate-data.mjs <world-data.json|fixture.json>');
  process.exit(2);
}

const file = path.resolve(input);
const errors = [];
let raw;
try {
  raw = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (error) {
  console.error(`- 无法读取 JSON：${error.message}`);
  process.exit(1);
}

const isFixture = raw && typeof raw === 'object' && raw.data && raw.state && raw.signals && raw.expect;
const data = isFixture ? raw.data : raw;
const schemaErrors = validateWorldData(data);
errors.push(...schemaErrors.map(error => error.message));

const buildings = Array.isArray(data?.buildings) ? data.buildings : [];
const records = buildings.flatMap(building => Array.isArray(building?.items) ? building.items : []);
const counts = countVerification(data);
const declaredItems = Number(data?.stats?.items);
const countedItems = Object.values(counts).reduce((sum, value) => sum + value, 0);

if (!Number.isInteger(declaredItems) || declaredItems < 0) errors.push('stats.items 必须为非负整数');
if (records.length === 0 && !(isFixture && raw.name === 'empty')) errors.push('校验未读取到任何 buildings[].items[] 记录');
if (records.length !== declaredItems) errors.push(`校验覆盖数 ${records.length} 不等于 stats.items ${declaredItems}`);
if (countedItems !== records.length) errors.push(`四档核对状态合计 ${countedItems} 不等于实际记录数 ${records.length}`);

if (isFixture) {
  if (typeof raw.name !== 'string' || !raw.name) errors.push('fixture.name 缺失');
  if (!Array.isArray(raw.signals)) errors.push('fixture.signals 必须为数组');
  if (!raw.expect || typeof raw.expect !== 'object') errors.push('fixture.expect 缺失');
  if (Number.isInteger(raw.expect?.items) && raw.expect.items !== records.length) errors.push(`fixture.expect.items ${raw.expect.items} 不等于实际记录数 ${records.length}`);
  if (Number.isInteger(raw.expect?.halls) && raw.expect.halls !== buildings.length) errors.push(`fixture.expect.halls ${raw.expect.halls} 不等于建筑数 ${buildings.length}`);
}

console.log(JSON.stringify({
  file,
  shape: isFixture ? 'fixture-wrapper' : 'world-data',
  buildings: buildings.length,
  records: records.length,
  declaredItems,
  counts,
  allowedStatuses: VERIFICATION_VALUES,
}, null, 2));

if (errors.length) {
  console.error(errors.map(error => `- ${error}`).join('\n'));
  process.exit(1);
}
