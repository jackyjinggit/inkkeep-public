'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { METHOD_IDS, VERIFICATION_VALUES, validateWorldData, countVerification } = require('../scripts/release/data-schema.mjs');

function item(verification) {
  return {
    id: 'a1', title: '甲一', excerpt: 'x', fullLen: 1, kind: 'answer', verification,
    url: 'https://example.com/a1',
  };
}

function data(verification) {
  return {
    schemaVersion: 1,
    methods: METHOD_IDS.map(id => ({ id, name: id })),
    buildings: [{ id: 'a', label: '甲殿', tag: 't', defaultMethod: 'recall', pos: [0, 0, 0], color: '#fff', items: [item(verification)] }],
    links: [],
  };
}

const pending = { status: 'pending', checkedAt: null, checkedBy: null, evidence: [], missingFields: [], reason: null };

test('共享 schema 接受 verification 对象并统计四档', () => {
  assert.deepEqual(validateWorldData(data(pending)), []);
  assert.deepEqual(countVerification(data(pending)), { verified: 0, partial: 0, pending: 1, unverified: 0 });
  assert.deepEqual(VERIFICATION_VALUES, ['verified', 'partial', 'pending', 'unverified']);
});

test('共享 schema 拒绝旧字符串、非法状态与 partial 缺证据', () => {
  assert.ok(validateWorldData(data('pending')).some(error => error.type === 'verification'));
  assert.ok(validateWorldData(data({ ...pending, status: 'bad' })).some(error => error.type === 'verification'));
  assert.ok(validateWorldData(data({ ...pending, status: 'partial' })).some(error => error.type === 'verification'));
  assert.ok(validateWorldData(data({ ...pending, status: 'unverified' })).some(error => error.type === 'verification'));
});

test('共享 schema 接受有签字与证据的 verified', () => {
  const verified = {
    status: 'verified', checkedAt: '2026-11-26T08:00:00.000Z', checkedBy: ' reviewer ',
    evidence: ['https://example.com/a1'], missingFields: [], reason: null,
  };
  assert.deepEqual(validateWorldData(data(verified)), []);
  assert.equal(countVerification(data(verified)).verified, 1);
});
