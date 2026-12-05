function unitBlock(u, { blurred = false, id = '', cap = '', headingsOnly = false } = {}) {
  const un = getUnit(u.id);
  const d = u.createdAt ? new Date(u.createdAt * 1000).toISOString().slice(0, 10) : '';
  const body = u.kind === 'longtext'
    ? (headingsOnly
        ? `<b>这篇长文的小标题（正文已遮住）</b><br>${u.headings.map(h => '· ' + esc(h)).join('<br>') || '（未识别到小标题，仅给导语）'}<br><br>导语：${esc(u.intro).slice(0, 160)}`
        : u.sections.map(s => /^[一二三四五六七八九十]+、|^\d+[\.、]/.test(s) ? `<br><b>${esc(s)}</b><br>` : esc(s)).join('<br>'))
    : esc(u.excerpt);
  const src = u.kind === 'longtext'
    ? `<a href="https://api.zhihu.com${esc(u.apiPath)}" target="_blank" rel="noopener">接口原文 ↗</a>`
    : `<a href="${esc(u.url)}" target="_blank" rel="noopener">原文 ↗</a>`;
  return `<div class="item">
    ${cap ? `<div class="tagline" style="margin-bottom:6px;color:#4fb8a0">${esc(cap)}</div>` : ''}
    <div class="it">${esc(u.title)}</div>
    <div class="meta">
      <span>${esc(u.author)}${u.badge ? ' · ' + esc(u.badge) : ''}</span>
      <span>${u.kind === 'longtext' ? '知识长文（完整正文）' : u.type === 'article' ? '专栏文章' : '问题下的回答'}</span>
      ${u.votes === null ? '' : `<span>赞 ${u.votes}</span><span>评论 ${u.comments}</span><span>检索权威级 ${esc(u.authority)}</span>`}
      ${u.labels && u.labels.length ? `<span>标签 ${esc(u.labels.join('、'))}</span>` : ''}
      ${d ? `<span>${d}</span>` : ''}
      ${src}
    </div>
    <div class="txt ${blurred ? 'blur' : 'reveal'}" ${id ? `id="${id}"` : ''} ${u.kind === 'longtext' && !headingsOnly ? 'style="max-height:300px;overflow:auto"' : ''}>${body}</div>
    <div class="more">${u.kind === 'longtext'
      ? `接口返回正文 ${u.fullLen} 字（该接口单篇上限约 3000 字，可能非全文）· 段落 ${u.sections.length} · 小标题 ${u.headings.length} · work_id ${esc(u.workId)}`
      : u.kind === 'answer'
        ? `同一问题下的回答摘要 ${u.fullLen} 字（接口上限约 200 字${u.truncated ? '，此条已被截断，不是回答全文' : '，此条完整'}）· 答主署名接口未返回，点上方回答链接可看原文与答主`
        : `接口返回 ${u.fullLen} 字，此处展示 ${u.excerpt.length} 字${u.truncated ? '（已回退到句末，原文未截完）' : '（完整）'} · 社区评论 ${u.commentsSample?.length ? '样本：「' + esc(u.commentsSample[0]) + '」' : '无'}${(CROSS[u.id] || []).length > 1 ? `<br><b style="color:#4fb8a0">跨检索词命中</b>：这条内容同时出现在 ${CROSS[u.id].map(esc).join(' / ')}，两个殿堂共享同一份学习状态` : ''}`}</div>
    <div class="mastery"><span>掌握 ${un.mastery}</span><div class="bar"><i style="width:${un.mastery}%"></i></div>
      <span>${un.nextReview ? `下次复习 +${un.interval || 0} 天` : '新'}</span>
      <span>${un.tags.length ? '组块：' + esc(un.tags.join('、')) : ''}</span></div>
  </div>`;
}

// 长文之间的可核查对照：共用同一个学习关键词才算一组，不靠人工指定
const LT_TERMS = ['专注', '目标', '拖延', '复习', '记忆', '习惯', '效率', '计划', '反馈', '知识', '学习'];
function longTextPair(u) {
  const mine = (u.sections || []).join('');
  const terms = LT_TERMS.filter(t => mine.includes(t));
  const peers = UNITS.filter(x => x.kind === 'longtext' && x.id !== u.id
    && terms.some(t => (x.sections || []).join('').includes(t)));
  return { terms, peers };
}

function renderBody() {
  const b = curBuilding, u = byId[curUnit] || b.items[0];
  curUnit = u.id;
  const others = b.items.filter(x => x.id !== u.id);
  const H = {
    recall: () => `
      <div class="q">第一步｜${u.kind === 'longtext' ? '<b>只看导语与小标题</b>，写出这篇长文给的方法和先后顺序' : '<b>遮住原文</b>，只看标题与答主，写出你自己的版本'}：</div>
      ${u.kind === 'longtext' ? unitBlock(u, { headingsOnly: true }) : ''}
      <textarea id="ta" rows="3" placeholder="先别偷看，凭记忆写…"></textarea>
      <div class="row"><button class="btn pri" id="reveal">揭示原文对照</button></div>
      <div id="after" style="margin-top:14px"></div>`,
    contrast: () => {
      const lt = u.kind === 'longtext';
      const { terms, peers } = lt ? longTextPair(u) : { terms: [], peers: [] };
      const sameQ = u.questionUrl ? UNITS.filter(x => x.questionUrl === u.questionUrl && x.id !== u.id) : [];
      const pool = lt ? [u, ...peers.slice(0, 2)] : sameQ.length ? [u, ...sameQ.slice(0, 3)] : [u, ...others];
      const cap = lt
        ? (peers.length ? `★ 关键词命中：与 ${peers.length} 篇长文共用「${terms.slice(0, 3).join('、')}」，对照它们给的做法是否互相矛盾` : '未找到共用关键词的长文，退化为同殿堂对照')
        : sameQ.length ? `★ 命中同一问题：共 ${sameQ.length + 1} 条真实回答挂在同一个问题下，此处展开 ${pool.length} 条` : '同主题多条观点（本条未命中同一问题，退化为跨主题对照）';
      return `
      <div class="q">对照的难点不是找不同，是<b>说清分歧在哪</b>。写出他们的分歧点（或你发现的互补点）：</div>
      ${pool.map((x, i) => unitBlock(x, { headingsOnly: lt, cap: i === 0 ? cap : `对照项 · ${x.author}${x.kind === 'longtext' ? '（知识长文，只列小标题）' : x.kind === 'answer' ? '（同一问题下的另一条回答）' : ` · 赞 ${x.votes}`}` })).join('')}
      <textarea id="ta" rows="2" placeholder="例：A 认为…，B 补充了…，二者在…上不一致；我暂时更信 A，因为…"></textarea>
      <div class="row"><button class="btn pri" id="go">记下这条对照 →</button>
        <span style="font-size:11px;color:#5f7085">不写也能提交，但对照价值≈0，掌握度只 +3</span></div>`;
    },
    feynman: () => `
      <div class="q">用<b>一句大白话</b>把这条观点讲给完全不懂的人听：</div>
      ${unitBlock(u)}
      <textarea id="ta" rows="2" placeholder="一句话版本…"></textarea>
      <div class="q" style="margin-top:12px">讲到哪儿<b>讲不下去</b>了？（写出来 = 找到知识断层）</div>
      <input type="text" id="gap" placeholder="断层在哪里，一句话">
      <div class="row"><button class="btn pri" id="go">保存这次讲解</button></div>
      <div id="explainFeedback" class="note" role="status" hidden></div>`,
    chunk: () => `
      <div class="q">把这条观点<b>归入一个组块</b>（自己起名字）。同组块的观点在世界里会连成一条双链：</div>
      ${unitBlock(u)}
      <input type="text" id="tag" placeholder="组块名，例：记忆科学 / 工具链 / 输出倒逼输入">
      <div class="row"><button class="btn pri" id="go">归档并建链</button>
        ${Object.values(state).filter(s => s.tags?.length).length ? '<button class="btn" id="showAll">看已有组块</button>' : ''}</div>
      <div id="after" style="margin-top:12px"></div>`,
    ablate: () => `
      <div class="q">这条观点成立<b>依赖的一个前提</b>是什么？写下来，然后把它抽掉：</div>
      ${unitBlock(u)}
      <input type="text" id="pre" placeholder="例：它假设你有整块时间 / 假设内容本身是对的">
      <div class="row"><button class="btn pri" id="go">抽掉前提</button></div>
      <div id="after" style="margin-top:12px"></div>`,
  }[curMethod]();
  $('#sBody').innerHTML = H + `<div class="note">方法：${METHODS[curMethod].name} —— ${METHODS[curMethod].on}<br>
    本次材料：${u.kind === 'longtext' ? '知乎知识长文接口的完整正文（不是检索摘要）' : '知乎公开内容快照'}。</div>
    <div class="row" style="margin-top:6px">
      <select id="pickUnit" class="btn">${b.id === 'question'
        ? [...new Set(b.items.map(i => i.qid))].map(qid => {
            const first = b.items.find(i => i.qid === qid);
            return `<optgroup label="${esc(first.title).slice(0, 20)}">${b.items.filter(i => i.qid === qid)
              .map(i => `<option value="${i.id}" ${i.id === curUnit ? 'selected' : ''}>第 ${i.rank} 条回答</option>`).join('')}</optgroup>`;
          }).join('')
        : b.items.map(i => `<option value="${i.id}" ${i.id === curUnit ? 'selected' : ''}>${esc(i.title).slice(0, 22)}</option>`).join('')}</select>
      <span style="font-size:11px;color:#5f7085">换一条观点试同一方法</span>
    </div>`;
  $('#pickUnit').onchange = e => { curUnit = e.target.value; renderBody(); };

  if (curMethod === 'recall') $('#reveal').onclick = () => {
    $('#after').innerHTML = unitBlock(u, { id: 'orig' }) + `
      <div class="q" style="margin-top:12px">对照你自己写的，自评这次回忆：</div>
      <div class="scale">${[0, 1, 2, 3, 4, 5].map(n => `<button data-s="${n}">${n}<br><small style="font-size:9.5px;color:#66758a">${['完全没想起来', '只想起方向', '想起一半', '大体能对齐', '比原文更全', '能挑出原文毛病'][n]}</small></button>`).join('')}</div>`;
    document.querySelectorAll('[data-s]').forEach(el => el.onclick = () => {
      const s = +el.dataset.s, before = getUnit(u.id).mastery;
      applyRecall(u, s); emit({ methodId: 'recall', action: 'review', unitId: u.id, conceptIds: [`building:${b.id}`], result: { selfScore: s, selfRating: s, correct: s >= 2, wroteAttempt: ($('#ta').value || '').trim().length > 4 }, metricsBefore: before, quality: s });
      const un = getUnit(u.id);
      toast(s <= 1 ? `自评 ${s}｜记忆清零，明天重来` : `掌握度 ${before} → ${un.mastery}｜${un.interval} 天后复习`);
      $('#sheet').classList.remove('show');
    });
  };
  if (curMethod === 'contrast') $('#go').onclick = () => {
    const wrote = ($('#ta').value || '').trim().length > 6;
    const differenceText = ($('#ta').value || '').trim();
    const lt = u.kind === 'longtext';
    const pair = lt ? longTextPair(u) : null;
    const sq = u.questionUrl ? UNITS.filter(x => x.questionUrl === u.questionUrl) : [];
    const before = getUnit(u.id).mastery; applyContrast(u, wrote);
    emit({ methodId: 'contrast', action: 'diagnose', unitId: u.id,
      conceptIds: lt ? [`building:${b.id}`, ...pair.peers.map(p => p.id)] : [`building:${b.id}`, ...(sq.length > 1 ? sq.map(x => x.id) : others.map(o => o.id))],
      result: lt
        ? { perspectives: pair.peers.length + 1, sharedTerms: pair.terms.slice(0, 4), basis: 'keyword-overlap', wroteContrast: wrote, hasDifference: wrote, differenceText, pairEvidence: pair.peers.map(p => p.id) }
        : { perspectives: sq.length || b.items.length, sameQuestion: sq.length > 1, basis: 'same-question', wroteContrast: wrote, hasDifference: wrote, differenceText, pairEvidence: sq.length > 1 ? sq.map(x => x.id) : others.map(o => o.id) },
      metricsBefore: before, quality: wrote ? 4 : 2 });
    toast(wrote ? (lt ? `对照完成：共用关键词 ${pair.terms.slice(0, 2).join('、') || '无'}` : '已记下你写的分歧点') : '未写分歧点，本次按轻量对照记录'); $('#sheet').classList.remove('show');
  };
  if (curMethod === 'feynman') $('#go').onclick = () => {
    const gap = ($('#gap').value || '').trim();
    const explanation = ($('#ta').value || '').trim();
    const feedback = $('#explainFeedback');
    feedback.hidden = false;
    if (!explanation && !gap) {
      feedback.textContent = '先写一句自己的解释，或者告诉我们你卡在哪里。';
      $('#ta').focus();
      return;
    }
    const hasGap = gap.length > 0;
    const before = getUnit(u.id).mastery; applyFeynman(u, gap);
    emit({ methodId: 'feynman', action: 'plan', unitId: u.id, conceptIds: [`building:${b.id}`], result: { explained: explanation.length > 4, explanation, stuckAt: gap, gap, gaps: hasGap ? [gap] : [], hasGap }, metricsBefore: before, quality: hasGap ? 1 : 4 });
    feedback.textContent = hasGap
      ? `已记录你卡住的地方：“${gap}”。再读一遍原文，找一个能说明它的例子。`
      : `讲解已记录，掌握度 ${before} → ${getUnit(u.id).mastery}。对照原文看看：你的例子能解释这条观点吗？`;
    $('#go').disabled = true;
    $('#ta').readOnly = true;
    $('#gap').readOnly = true;
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'btn';
    done.textContent = '完成练习';
    done.onclick = () => $('#closeSheet').click();
    feedback.after(done);
    done.focus();
  };
  if (curMethod === 'chunk') $('#go').onclick = () => {
    const tag = ($('#tag').value || '').trim();
    const before = getUnit(u.id).mastery; applyChunk(u, tag);
    emit({ methodId: 'chunk', action: 'memory', unitId: u.id, conceptIds: [`building:${b.id}`, ...(tag ? [`chunk:${tag}`] : [])], result: { chunk: tag, chunkName: tag, itemIds: [u.id] }, metricsBefore: before, quality: tag ? 3 : 2 });
    toast(tag ? `「${tag}」组块已建立双链` : '未填组块名，仅记一次归档'); $('#sheet').classList.remove('show');
  };
  if (curMethod === 'ablate') $('#go').onclick = () => {
    $('#after').innerHTML = `<div class="q">前提「<b>${esc($('#pre').value || '未写明')}</b>」抽掉之后，这条观点：</div>
      <div class="row">
        <button class="btn pri" data-v="holds">仍然成立</button>
        <button class="btn" data-v="partial">部分成立，要补条件</button>
        <button class="btn" data-v="breaks">不成立，我原先信早了</button></div>`;
    document.querySelectorAll('[data-v]').forEach(el => el.onclick = () => {
      const v = el.dataset.v, before = getUnit(u.id).mastery; applyAblate(u, v);
      emit({ methodId: 'ablate', action: 'ablate', unitId: u.id, conceptIds: [`building:${b.id}`], result: { premise: ($('#pre').value || '').trim(), verdict: v, stillValid: v === 'holds', correct: v !== 'breaks' }, metricsBefore: before, quality: ({ holds: 4, partial: 2, breaks: 1 })[v] });
      toast(v === 'breaks' ? '有价值的失败：前提被抽掉，记忆清零重排' : '变式完成'); $('#sheet').classList.remove('show');
    });
  };
}
