// repo-scan:allow
/**
 * 世界数据与核对状态的唯一 schema 校验。
 * release/check.mjs 与 smoke.mjs 共用，避免“线上数据一套、fixture 一套、发布闸又一套”。
 */
export const METHOD_IDS = Object.freeze(['recall', 'contrast', 'feynman', 'chunk', 'ablate']);
export const VERIFICATION_VALUES = Object.freeze(['verified', 'partial', 'pending', 'unverified']);

const METHOD_SET = new Set(METHOD_IDS);
const VERIFICATION_SET = new Set(VERIFICATION_VALUES);

export function validateWorldData(data) {
  const errors = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return [{ type: 'data-schema', message: 'world-data.json 必须是对象' }];
  }

  const ids = Array.isArray(data.methods) ? data.methods.map(method => method && method.id) : [];
  if (JSON.stringify(ids) !== JSON.stringify(METHOD_IDS)) {
    errors.push({ type: 'method-registry', message: `methods 必须严格为 ${METHOD_IDS.join('/')}` });
  }
  const methodSet = new Set(ids);
  const buildings = Array.isArray(data.buildings) ? data.buildings : [];

  for (const building of buildings) {
    for (const key of ['id', 'label', 'tag', 'defaultMethod', 'pos', 'color']) {
      if (building[key] === undefined) errors.push({ type: 'building-field', message: `${building.id || '?'} 缺 ${key}` });
    }
    if (!methodSet.has(building.defaultMethod)) {
      errors.push({ type: 'default-method', message: `${building.id} defaultMethod 非法` });
    }
    const items = Array.isArray(building.items) ? building.items : [];
    for (const item of items) {
      for (const key of ['id', 'title', 'excerpt', 'fullLen', 'kind', 'verification']) {
        if (item[key] === undefined) errors.push({ type: 'item-field', message: `${item.id || '?'} 缺 ${key}` });
      }
      const verification = item.verification;
      if (!verification || typeof verification !== 'object' || Array.isArray(verification)) {
        errors.push({ type: 'verification', message: `${item.id} verification 必须是对象` });
      } else {
        if (!VERIFICATION_SET.has(verification.status)) {
          errors.push({ type: 'verification', message: `${item.id} verification.status 非法：${verification.status}` });
        }
        if (!Array.isArray(verification.evidence)) {
          errors.push({ type: 'verification', message: `${item.id} verification.evidence 必须是数组` });
        }
        if (verification.status === 'pending' && (verification.checkedBy !== null || (Array.isArray(verification.evidence) && verification.evidence.length > 0))) {
          errors.push({ type: 'verification', message: `${item.id} pending 却带核对人/证据` });
        }
        if (['verified', 'partial'].includes(verification.status)) {
          if (!verification.checkedBy || !Array.isArray(verification.evidence) || verification.evidence.length === 0 || !/^\d{4}-\d{2}-\d{2}/.test(String(verification.checkedAt))) {
            errors.push({ type: 'verification', message: `${item.id} ${verification.status} 缺 checkedBy/evidence/有效 checkedAt` });
          }
        }
        if (verification.status === 'partial' && (!Array.isArray(verification.missingFields) || verification.missingFields.length === 0)) {
          errors.push({ type: 'missing-fields', message: `${item.id} partial 但 missingFields 为空` });
        }
        if (verification.status === 'unverified' && !verification.reason) {
          errors.push({ type: 'verification', message: `${item.id} unverified 未写 reason` });
        }
      }
      if (!item.url && !item.apiPath) {
        errors.push({ type: 'source', message: `${item.id} 无可核查出处` });
      }
    }
  }

  const links = Array.isArray(data.links) ? data.links : [];
  for (const link of links) {
    if (typeof link.strength !== 'number' || !Number.isFinite(link.strength)) {
      errors.push({ type: 'edge-strength', message: `边缺 strength: ${link.word}` });
    }
    if (!link.evidence) errors.push({ type: 'edge-evidence', message: `边缺 evidence: ${link.word}` });
  }
  return errors;
}

export function countVerification(data) {
  const counts = Object.fromEntries(VERIFICATION_VALUES.map(value => [value, 0]));
  for (const building of Array.isArray(data?.buildings) ? data.buildings : []) {
    for (const item of Array.isArray(building.items) ? building.items : []) {
      const status = item?.verification?.status;
      if (VERIFICATION_SET.has(status)) counts[status] += 1;
    }
  }
  return counts;
}
