/* 笔墨流心 Inkkeep · 交互式路演页
   原创逻辑。只读取 window.PITCH_DATA（由 pitch/build.mjs 从真实数据生成）。
   不调用学习内核、不写正式产品记录、无网络请求。来源见 pitch/CREDITS.md。 */
(function () {
  'use strict';

  const D = window.PITCH_DATA;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.prototype.slice.call(document.querySelectorAll(s));
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

  if (!D) {
    document.body.innerHTML = '<p style="padding:40px;color:#d3dbe5">展示数据未载入，请重新构建：node pitch/build.mjs</p>';
    return;
  }

  const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => reduceQuery.matches || document.body.classList.contains('reduce-motion');
  if (reduceQuery.matches) document.body.classList.add('reduce-motion');
  try { reduceQuery.addEventListener('change', e => document.body.classList.toggle('reduce-motion', e.matches)); } catch (_) { /* 旧浏览器 */ }

  const meta = D.meta, featured = D.featured, unit = featured.unit, links = D.links, buildings = D.buildings;
  const sections = $$('.screen');
  const TOTAL = sections.length;
  let active = 1;

  /* ─────────────── 逐屏导航 ─────────────── */
  const rail = $('#railList');
  rail.innerHTML = sections.map((s, i) => {
    const n = i + 1;
    return `<li data-i="${n}"><button type="button" data-go="${n}" aria-label="跳到第 ${n} 屏：${esc(s.dataset.label)}">` +
      `<span>${esc(s.dataset.label)}</span><span class="num">${String(n).padStart(2, '0')}</span><span class="dot"></span></button></li>`;
  }).join('');

  function setActive(n) {
    n = clamp(n, 1, TOTAL);
    active = n;
    document.body.dataset.screen = String(n);
    $('#curNum').textContent = String(n).padStart(2, '0');
    sections.forEach((s, i) => { if (i + 1 <= n) s.classList.add('active'); });
    $$('#railList li').forEach(li => {
      const on = +li.dataset.i === n;
      li.classList.toggle('active', on);
      const b = li.querySelector('button');
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
  }

  // 程序化跳转（键盘 / 页码）期间锁定「按滚动位置推断当前屏」，避免平滑滚动途中
  // 页码来回抖动；滚动一结束（scrollend）立即释放并按真实位置重算，手动滚动同样生效。
  // 不支持 scrollend 的浏览器用一次性定时器兜底，避免指示器永久停在旧页。
  let navLocked = false, navTimer = null;
  function releaseNav() {
    if (!navLocked) return;
    navLocked = false;
    clearTimeout(navTimer);
    onScroll();
  }
  function goTo(n) {
    n = clamp(n, 1, TOTAL);
    navLocked = true;
    clearTimeout(navTimer);
    navTimer = setTimeout(releaseNav, reduced() ? 400 : 1600);
    sections[n - 1].scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
    setActive(n);
    $('#scrollHint').classList.add('hide');
  }

  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      $('#progressBar').style.width = (max > 0 ? clamp(window.scrollY / max * 100, 0, 100) : 0) + '%';
      if (!navLocked) {
        const center = window.innerHeight * 0.45;
        let best = 0, bestDist = Infinity;
        sections.forEach((s, i) => {
          const r = s.getBoundingClientRect();
          const d = Math.abs((r.top + r.bottom) / 2 - center);
          if (d < bestDist) { bestDist = d; best = i; }
        });
        setActive(best + 1);
      }
      ticking = false;
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('scrollend', releaseNav);
  window.addEventListener('resize', onScroll);

  document.addEventListener('click', e => {
    const jump = e.target.closest('[data-jump],[data-go]');
    if (jump) {
      e.preventDefault();
      goTo(+(jump.dataset.jump || jump.dataset.go));
    }
  });

  /* 键盘：方向键 / 空格 / 页码 / 数字直达 / F 全屏。输入框与按钮激活键一律不劫持。 */
  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const k = e.key;
    if (t && (t.tagName === 'BUTTON' || t.tagName === 'A' || t.tagName === 'SUMMARY') && (k === ' ' || k === 'Enter')) return;
    if (k === 'f' || k === 'F') { e.preventDefault(); toggleFullscreen(); return; }
    let target = null;
    if (k === 'ArrowDown' || k === 'ArrowRight' || k === 'PageDown') target = active + 1;
    else if (k === 'ArrowUp' || k === 'ArrowLeft' || k === 'PageUp') target = active - 1;
    else if (k === ' ') target = e.shiftKey ? active - 1 : active + 1;
    else if (k === 'Home') target = 1;
    else if (k === 'End') target = TOTAL;
    else if (/^[1-9]$/.test(k) && +k <= TOTAL) target = +k;
    if (target !== null) { e.preventDefault(); goTo(target); }
  });

  const fullBtn = $('#fullBtn');
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch (_) {
      flash('当前环境不允许全屏，仍可正常逐屏浏览');
    }
  }
  fullBtn.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', () => {
    const on = !!document.fullscreenElement;
    fullBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    fullBtn.textContent = on ? '退出全屏' : '全屏演示';
  });
  let flashTimer = null;
  function flash(msg) {
    const el = $('#scrollHint');
    el.textContent = msg;
    el.classList.remove('hide');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { el.textContent = '滚动 / ↑↓ / 空格 逐屏 · 数字 1–7 直达 · F 全屏'; }, 3200);
  }

  /* ─────────────── 真实数据小工具 ─────────────── */
  const STATUS = { verified: '已核对', partial: '部分核对', pending: '待核对', unverified: '未通过' };
  const pad2 = n => String(n).padStart(2, '0');
  function fmtSnapshot(iso) {
    if (!iso) return '未记录';
    const d = new Date(iso);
    if (isNaN(d)) return String(iso);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UTC`;
  }
  function colorOf(n) { return '#' + (Number(n) >>> 0).toString(16).padStart(6, '0').slice(-6); }
  function mix(a, b, t) {
    const p = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const A = p(a), B = p(b);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }
  const INK = '#0a1220';
  const proj = p => [398 + p[0] * 38 + p[2] * 15, 330 + p[2] * 22 - p[0] * 5];
  const pairKey = (a, b) => [a, b].sort().join('|');
  const bid = s => String(s || '').replace(/^building:/, '');

  /* ─────────────── 小镇示意图（真实坐标 + 真实关系边） ─────────────── */
  function townSVG(opts) {
    const o = opts || {};
    const lit = o.lit || [];
    const focus = o.focus || '';
    const roadKey = o.recommended ? pairKey(bid(o.recommended.from), bid(o.recommended.to)) : '';
    const seenRoads = new Set();
    const roads = links.map(l => {
      const a = bid(l.from), b = bid(l.to);
      const key = pairKey(a, b);
      if (seenRoads.has(key)) return '';
      seenRoads.add(key);
      const B1 = buildings.find(x => x.id === a), B2 = buildings.find(x => x.id === b);
      if (!B1 || !B2) return '';
      const p1 = proj(B1.pos), p2 = proj(B2.pos);
      const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2 - 46;
      const hot = roadKey && key === roadKey;
      return `<path class="road${hot ? ' recommended' : ''}" d="M${p1[0]},${p1[1] - 12} Q${mx},${my} ${p2[0]},${p2[1] - 12}"/>`;
    }).join('');

    const ordered = buildings.slice().sort((x, y) => proj(x.pos)[1] - proj(y.pos)[1]);
    const halls = ordered.map(b => {
      const [x, y] = proj(b.pos);
      const base = colorOf(b.color);
      const left = mix(base, INK, .62), right = mix(base, INK, .38), roof = mix(base, '#131e2e', .55);
      const cls = ['hall'];
      if (lit.indexOf(b.id) >= 0) cls.push('lit');
      else if (o.dim) cls.push('dim');
      if (focus === b.id) cls.push('focus');
      const inter = o.interactive ? ' tabindex="0" role="button"' : '';
      return `<g class="${cls.join(' ')}" data-bid="${esc(b.id)}"${inter} aria-label="${esc(b.label)}，${esc(b.tag)}，${b.count} 条内容">
        <ellipse class="ring" cx="${x}" cy="${y + 9}" rx="46" ry="14"/>
        <polygon class="face-l" points="${x - 34},${y - 64} ${x},${y - 78} ${x},${y + 8} ${x - 34},${y + 22}" fill="${left}"/>
        <polygon class="face-r" points="${x},${y - 78} ${x + 34},${y - 64} ${x + 34},${y + 22} ${x},${y + 8}" fill="${right}"/>
        <polygon class="roof" points="${x - 34},${y - 64} ${x},${y - 78} ${x + 34},${y - 64} ${x},${y - 50}" fill="${roof}"/>
        <circle class="lamp" cx="${x}" cy="${y - 84}" r="3.6"/>
      </g>`;
    }).join('');
    // 名称统一画在最上层并加深色描边，避免被前面的建筑压住
    const labels = ordered.map(b => {
      const [x, y] = proj(b.pos);
      const isLit = lit.indexOf(b.id) >= 0;
      return `<text class="label${isLit ? ' lit' : ''}" x="${x}" y="${y + 40}" text-anchor="middle" pointer-events="none" style="paint-order:stroke;stroke:#070b12;stroke-width:3.5px">${esc(b.label)}</text>` +
        `<text class="tag" x="${x}" y="${y + 56}" text-anchor="middle" pointer-events="none" style="paint-order:stroke;stroke:#070b12;stroke-width:3px">${esc(b.tag)}</text>`;
    }).join('');

    return `<svg viewBox="0 0 760 510" role="img" aria-label="八座知识殿堂与关系道路示意图">${roads}${halls}${labels}</svg>`;
  }

  function renderTown3() {
    const box = $('#townMap3');
    box.innerHTML = townSVG({ interactive: true });
    const pick = el => {
      const b = buildings.find(x => x.id === el.dataset.bid);
      if (!b) return;
      $$('#townMap3 .hall').forEach(h => h.classList.toggle('focus', h === el));
      const s = b.sample;
      $('#hallDetail').innerHTML =
        `<span class="d-tag">${esc(b.tag)} · ${b.count} 条真实内容</span>` +
        `<h3>${esc(b.label)}</h3>` +
        `<p>${b.query ? '检索词：' + esc(b.query) : '按内容类型归集，不绑定检索词'}</p>` +
        (s ? `<p>例：${esc(s.title)}${s.author ? ' · ' + esc(s.author) : ''}</p>` : '') +
        (s && s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">查看这条知乎原文 ↗</a>`
          : `<p class="d-meta">该条目按 work_id + 接口路径标注出处</p>`) +
        `<p class="d-meta">核对状态：${esc(STATUS[s && s.status] || '待核对')} · 内容来自同一份数据快照</p>`;
    };
    box.addEventListener('click', e => { const h = e.target.closest('.hall'); if (h) pick(h); });
    box.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const h = e.target.closest('.hall');
      if (h) { e.preventDefault(); pick(h); }
    });
  }

  /* ─────────────── 第 2 屏：阅读 vs 主动输出 ─────────────── */
  function initContrast() {
    const ex = String(unit.excerpt || '');
    const at = ex.indexOf('假重复：');
    const quote = (at >= 0 ? ex.slice(at, at + 118) : ex.slice(0, 118)).trim() + '…';
    $('#contrastQuote').textContent = '「' + quote + '」';
    const src = $('#contrastSource');
    if (unit.url) src.href = unit.url; else { src.removeAttribute('href'); src.textContent = '按 work_id + 接口路径标注'; }
    const toggle = $('#contrastToggle'), page = $('#contrastPage'), veil = $('#contrastVeil');
    const out = $('#contrastOut'), input = $('#contrastInput'), reply = $('#contrastReply');
    let covered = false;
    toggle.addEventListener('click', () => {
      covered = !covered;
      page.classList.toggle('covered', covered);
      veil.hidden = !covered;
      out.hidden = !covered;
      toggle.textContent = covered ? '再看原文' : '合上原文';
      $('#contrastState').textContent = covered ? '回忆中 · 原文已遮住' : '阅读中 · 原文可见';
      if (covered) input.focus();
    });
    input.addEventListener('input', () => { reply.hidden = input.value.trim().length < 4; });
  }

  /* ─────────────── 第 4 屏：遮挡回忆小体验 ─────────────── */
  const SCORE_LABELS = ['完全没想起来', '只想起方向', '想起一半', '大体能对齐', '比原文更全', '能挑出原文毛病'];
  const STEPS = ['阅读', '遮挡', '写下', '对照', '自评'];
  const KEY = meta.demoStorageKey;
  const demoEl = $('#demo');
  let demoRecord = null;
  let ds = { step: 0, attempt: '' };

  function loadDemo() {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (!raw) return null;
      const r = JSON.parse(raw);
      return (r && r.unitId === unit.id && typeof r.score === 'number') ? r : null;
    } catch (_) { return null; }
  }
  function saveDemo(score) {
    const rec = { unitId: unit.id, buildingId: featured.buildingId, score: score, wrote: ds.attempt.trim().length, at: new Date().toISOString(), demo: true };
    try { sessionStorage.setItem(KEY, JSON.stringify(rec)); } catch (_) { /* 存储被禁用时仍允许本次浏览内继续 */ }
    demoRecord = rec;
    renderFeedback();
    renderTown5();
  }
  function resetDemo() {
    try { sessionStorage.removeItem(KEY); } catch (_) { /* ignore */ }
    demoRecord = null;
    ds = { step: 0, attempt: '' };
    renderDemo(); renderFeedback(); renderTown5();
  }

  function renderDemo() {
    const done = ds.step === 3 ? STEPS.length - 1 : ds.step;
    $('#demoSteps').innerHTML = STEPS.map((s, i) => `<li class="${i <= done ? 'on' : ''}">${esc(s)}</li>`).join('');
    const body = $('#demoBody');
    const head = `<p class="demo-title">${esc(unit.title)}</p>
      <p class="demo-meta">${esc(unit.author || '答主署名接口未返回')} · 知乎公开检索快照 · ${STATUS[unit.status] || '待核对'}` +
      (unit.url ? ` · <a href="${esc(unit.url)}" target="_blank" rel="noopener">查看原文 ↗</a>` : '') + `</p>`;
    if (ds.step === 0) {
      body.innerHTML = head +
        `<div class="demo-excerpt">${esc(unit.excerpt)}</div>
         <div class="demo-row"><button class="btn primary" type="button" data-act="cover">我已读完，遮住原文 →</button></div>
         <p class="demo-note">上面是数据快照里的原文节选，未做改写。正式产品的遮挡回忆方法卡也是从这一步开始。</p>`;
    } else if (ds.step === 1) {
      body.innerHTML = head +
        `<div class="demo-excerpt covered">${esc(unit.excerpt)}</div>
         <p class="demo-note">原文已遮住。凭记忆，用一句话写下你的解释：</p>
         <textarea id="demoAttempt" rows="3" placeholder="先别偷看，凭记忆写…">${esc(ds.attempt)}</textarea>
         <div class="demo-row"><button class="btn primary" type="button" data-act="reveal">揭示原文对照 →</button></div>
         <p class="demo-note">没写也能对照 —— 这一步不评分、不计算掌握度，也不写正式记录。</p>`;
    } else if (ds.step === 2) {
      body.innerHTML = head +
        `<div class="compare">
           <div><b>原文</b><p>${esc(unit.excerpt)}</p></div>
           <div><b>你写的</b><p>${esc(ds.attempt.trim() || '（没有写）')}</p></div>
         </div>
         <p class="demo-note">对照你自己写的，自评这次回忆（口径沿用正式产品的 0–5 档）：</p>
         <div class="scale">${SCORE_LABELS.map((l, n) => `<button type="button" data-score="${n}" aria-label="自评 ${n} 分：${esc(l)}">${n}<small>${esc(l)}</small></button>`).join('')}</div>`;
    } else {
      const score = demoRecord ? demoRecord.score : 0;
      body.innerHTML = head +
        `<div class="demo-done"><b>演示记录已记下 · 自评 ${score} / 5</b>
          <p>${esc(SCORE_LABELS[score] || '')}。这条记录只存在本次浏览里，用于下一屏的视觉反馈；正式产品的学习记录没有被改动。</p></div>
         <div class="demo-row">
           <a class="btn primary" href="#s5" data-jump="5">去看反馈 ↓</a>
           <button class="btn" type="button" data-act="reset">重做一次</button>
           <a class="btn" href="${esc(meta.productSnapshot)}" target="_blank" rel="noopener">在正式产品里练这条 ↗</a>
         </div>`;
    }
  }

  demoEl.addEventListener('click', e => {
    const scoreBtn = e.target.closest('[data-score]');
    if (scoreBtn) { ds.step = 3; saveDemo(+scoreBtn.dataset.score); renderDemo(); return; }
    const act = e.target.closest('[data-act]');
    if (!act) return;
    const a = act.dataset.act;
    if (a === 'cover') { ds.step = 1; renderDemo(); const t = $('#demoAttempt'); if (t) t.focus(); }
    else if (a === 'reveal') { ds.step = 2; renderDemo(); }
    else if (a === 'reset') resetDemo();
  });
  demoEl.addEventListener('input', e => { if (e.target.id === 'demoAttempt') ds.attempt = e.target.value; });

  /* ─────────────── 第 5 屏：真实反馈 / 不伪造成功 ─────────────── */
  function renderTown5() {
    const box = $('#townMap5');
    box.classList.toggle('static', !demoRecord);
    if (demoRecord) {
      box.innerHTML = townSVG({ interactive: false, lit: [featured.buildingId], focus: featured.buildingId, dim: true, recommended: D.recommended });
      $('#feedbackCaption').textContent = '示意图 · 由本次演示自评点亮 1 座殿堂；暖金虚线是数据里真实存在的一条关系边，不是算法推荐结果';
    } else {
      box.innerHTML = townSVG({ interactive: false, dim: true });
      $('#feedbackCaption').textContent = '示意图 · 尚未完成练习，所有殿堂保持未点亮状态';
    }
  }

  function renderFeedback() {
    const el = $('#feedbackText');
    if (!demoRecord) {
      el.innerHTML = `<div class="feedback-empty">
        <p>你还没有完成第 4 屏的练习，这里<strong>不会</strong>显示完成反馈，也不会预先点亮任何殿堂。先做一次，再回来看。</p>
        <a class="btn" href="#s4" data-jump="4">回到第 4 屏做一次 ↓</a>
      </div>`;
      return;
    }
    const link = D.recommended;
    const from = buildings.find(b => b.id === bid(link.from));
    const to = buildings.find(b => b.id === bid(link.to));
    el.innerHTML = `<p class="lede" style="margin-top:24px">下面每一句都对应你刚才真实做过的一步，不是预置文案。</p>
      <div class="feedback-block">
        <div class="fb-row"><b>发生了什么</b><span>你给「${esc(unit.title.slice(0, 22))}…」自评 <strong>${demoRecord.score} / 5</strong>（${esc(SCORE_LABELS[demoRecord.score] || '')}）。演示记录只保存在本次浏览。</span></div>
        <div class="fb-row"><b>为什么</b><span>正式产品里，这类自评会写回本机状态，驱动殿堂亮度与下次复习提示。<strong>亮度是自评驱动的复习提示，不是考试成绩</strong>；本页的示意图按这次演示点亮，不改动正式记录。</span></div>
        <div class="fb-row"><b>下一步</b><span>数据里「${esc(from ? from.label : link.from)}」与「${esc(to ? to.label : link.to)}」之间已有一条真实关系边：${esc(link.evidence)}。可以顺着这条路继续看。</span></div>
      </div>
      <div class="actions" style="margin-top:22px">
        <a class="btn primary" href="${esc(meta.productSnapshot)}" target="_blank" rel="noopener">在正式产品里继续 ↗</a>
        <a class="btn" href="#s3" data-jump="3">再看一遍殿堂</a>
      </div>`;
  }

  /* ─────────────── 第 6 屏：已实现 / 待验证 / 后续计划 ─────────────── */
  const BOUNDARY = {
    done: [
      '网页独立可用：无后端、无登录、断网也能打开；学习状态只写访问者自己的浏览器。',
      `${meta.stats.buildings} 座殿堂 / ${meta.stats.items} 条真实知乎内容 / ${meta.stats.links} 条数据边，都来自同一份已标注来源的快照。`,
      '「阅读—遮挡—写下解释—对照—自评」的真实学习动作；动作会写回本机状态并刷新世界亮度。',
      '今日路线、数据与出处面板、拍照导出，以及网页内的首次使用引导。',
    ],
    pending: [
      `${meta.stats.items} 条出处的核对状态目前全部是「待核对」；人工核对表还没完成，页面不冒充已核对。`,
      '算法有效性与复习效果没有经过实验验证，页面不承诺任何学习效果或提分数字。',
      '网页与 Obsidian 插件的双端重放一致性未收口，尚未验证一致。',
    ],
    next: [
      'Obsidian 插件是扩展形态：插件侧对接与双端重放由团队继续推进，不是本页的前提。',
      '人工核对完成后，逐条把状态从「待核对」推进到「已核对 / 部分核对」，并补齐缺失字段。',
      '正式部署形态与自定义域名待部署侧确认；本次只验证发布检查，不宣称已正式上线。',
    ],
  };
  function renderBoundary(which) {
    $('#boundaryList').innerHTML = BOUNDARY[which].map(x => `<li>${esc(x)}</li>`).join('');
    $$('#boundaryTabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === which)));
  }
  $('#boundaryTabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]');
    if (b) renderBoundary(b.dataset.tab);
  });

  function initSource() {
    const src = $('#sourceLink');
    if (unit.url) src.href = unit.url; else { src.removeAttribute('href'); src.textContent = '按 work_id + 接口路径标注'; }
    $('#snapshotTime').textContent = fmtSnapshot(meta.fetchedAt);
    const v = meta.verification || {};
    const total = meta.stats.items;
    const pending = v.pending || 0;
    $('#verifySummary').textContent = pending === total ? `${total} 条全部「待核对」` : `共 ${total} 条，逐条状态见下`;
    const rows = [['verified', '已核对'], ['partial', '部分核对'], ['pending', '待核对'], ['unverified', '未通过']];
    $('#verifyScale').innerHTML = rows.map(([k, label]) =>
      `<div class="${k === 'pending' && pending ? 'hot' : ''}"><b>${v[k] || 0}</b><span>${label}</span></div>`).join('');
    const groups = (meta.missingFieldGroups || []).filter(Boolean);
    $('#missingNote').textContent = groups.length
      ? `长文与回答摘要两类已预填接口未返回的字段：${groups.slice(0, 2).map(g => '「' + g + '」').join('、')}`
      : '当前条目无预填缺失字段；来源仍为待核对';
    $('#sourceHonesty').textContent = meta.honesty || '';
  }

  /* ─────────────── 启动 ─────────────── */
  $('#liveProduct').href = meta.liveProductUrl;
  renderTown3();
  initContrast();
  demoRecord = loadDemo();
  if (demoRecord) ds = { step: 3, attempt: '' };
  renderDemo();
  renderFeedback();
  renderTown5();
  renderBoundary('done');
  initSource();
  setActive(1);
  onScroll();
})();
