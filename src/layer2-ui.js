/**
 * 笔墨流心 Inkkeep · 第二层界面适配
 *
 * 只负责把 data-port / path-config 纯逻辑模块接到现有 DOM 与内核状态。
 * 不包含推荐算法、不直接发网络请求；导入写回后复用现有 refreshUI。
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.InkkeepLayer2 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  function esc(value) {
    return String(value ?? '').replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));
  }

  function mountLayer2UI() {
    if (typeof document === 'undefined' || document.getElementById('cy-l2-overlay')) return;
    const top = document.querySelector('.top');
    if (!top) return;

    const button = document.createElement('button');
    button.className = 'btn';
    button.id = 'btnLayer2';
    button.textContent = '学习数据';
    // M-13（清单 #4）：「学习数据」按队长要求收进顶栏「数据与出处」折叠菜单，不再占常驻按钮行；
    // 菜单不存在（旧壳/降级）才回落插入 .top，行为与面板本体不变。
    const menu = document.getElementById('dataMenu');
    if (menu) menu.appendChild(button);
    else {
      const spacer = top.querySelector('.spacer');
      if (spacer) top.insertBefore(button, spacer);
      else top.appendChild(button);
    }

    const overlay = document.createElement('div');
    overlay.id = 'cy-l2-overlay';
    overlay.className = 'cy-l2-overlay';
    overlay.innerHTML = `
      <div class="cy-l2-panel" role="dialog" aria-modal="true" aria-label="学习数据与路径配置">
        <div class="cy-l2-head">
          <div><div class="cy-l2-kicker">LOCAL DATA / PATH CONFIG</div><h3>学习数据与路径配置</h3></div>
          <button class="cy-l2-x" id="cyL2Close" aria-label="关闭">✕</button>
        </div>
        <div class="cy-l2-grid">
          <section class="cy-l2-card">
            <h4>备份与迁移学习记录</h4>
            <p class="cy-l2-note">换设备时，先下载本站的备份，再在新设备选同一个文件。备份包含练习进度、对话和路线设置。导入前会保存当前记录。</p>
            <div class="cy-l2-actions">
              <button class="btn pri" id="cyL2Export">下载学习备份</button>
              <label class="btn cy-l2-file">导入本站备份<input id="cyL2ImportFile" type="file" accept="application/json,.json"></label>
              <button class="btn" id="cyL2Restore">恢复上次备份</button>
            </div>
            <label class="cy-l2-field">导入模式
              <select id="cyL2ImportMode"><option value="merge">合并（保留现有，导入覆盖同 ID）</option><option value="replace">替换（完全以导入文件为准）</option></select>
            </label>
            <div class="cy-l2-status" id="cyL2DataStatus">尚未操作</div>
          </section>
          <section class="cy-l2-card">
            <h4>学习路径配置</h4>
            <p class="cy-l2-note">配置只过滤候选与推荐站数，排序仍由共享 path 模块决定。</p>
            <div class="cy-l2-field-row">
              <label class="cy-l2-field">推荐站数<input id="cyL2Limit" type="number" min="1" max="8" value="5"></label>
              <label class="cy-l2-field">聚焦殿堂<select id="cyL2Focus"></select></label>
            </div>
            <label class="cy-l2-check"><input id="cyL2IncludePracticed" type="checkbox" checked> 包含今天已练的单元</label>
            <div class="cy-l2-field">排除方法</div>
            <div class="cy-l2-methods" id="cyL2Methods"></div>
            <div class="cy-l2-actions">
              <button class="btn pri" id="cyL2SaveConfig">保存配置</button>
              <button class="btn" id="cyL2Preview">生成配置化路线</button>
            </div>
            <div class="cy-l2-status" id="cyL2PathStatus">尚未操作</div>
            <div class="cy-l2-route" id="cyL2Route"></div>
          </section>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const dataPort = root.InkkeepDataPort;
    const pathConfig = root.InkkeepPathConfig;
    const pathModule = root.InkkeepPath;
    if (!dataPort || !pathConfig || !pathModule) {
      document.getElementById('cyL2DataStatus').textContent = '第二层模块未加载';
      return;
    }

    const focus = document.getElementById('cyL2Focus');
    focus.innerHTML = '<option value="all">全殿堂</option>' + DATA.buildings.map(building => `<option value="${esc(building.id)}">${esc(building.label)}</option>`).join('');
    const methodBox = document.getElementById('cyL2Methods');
    methodBox.innerHTML = DATA.methods.map(method => `<label class="cy-l2-check"><input type="checkbox" value="${esc(method.id)}" data-method="${esc(method.id)}"> ${esc(method.name)}</label>`).join('');

    function loadConfigForm() {
      const config = pathConfig.loadConfig(localStorage, DATA);
      document.getElementById('cyL2Limit').value = config.limit;
      focus.value = config.focusBuilding;
      document.getElementById('cyL2IncludePracticed').checked = config.includePracticedToday;
      methodBox.querySelectorAll('[data-method]').forEach(input => { input.checked = config.excludeMethods.includes(input.value); });
    }

    function readConfigForm() {
      return {
        limit: Number(document.getElementById('cyL2Limit').value),
        focusBuilding: focus.value,
        includePracticedToday: document.getElementById('cyL2IncludePracticed').checked,
        excludeMethods: [...methodBox.querySelectorAll('[data-method]:checked')].map(input => input.value),
      };
    }

    function syncKernelState(data) {
      state = data.state;
      signals = data.signals;
      sigSeq = signals.length;
      refreshUI();
    }

    function setStatus(id, text, ok = true) {
      const node = document.getElementById(id);
      node.textContent = text;
      node.classList.toggle('bad', !ok);
    }

    function close() { overlay.classList.remove('show'); }
    button.onclick = () => { loadConfigForm(); overlay.classList.add('show'); };
    document.getElementById('cyL2Close').onclick = close;
    overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });

    document.getElementById('cyL2Export').onclick = () => {
      try {
        const data = dataPort.collectLocalData(localStorage);
        const blob = new Blob([dataPort.serializeExport(data)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `inkkeep-learning-${new Date().toISOString().slice(0, 10)}.json`;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setStatus('cyL2DataStatus', `已导出 ${Object.keys(data.state).length} 个单元 / ${data.signals.length} 条信号`);
      } catch (error) {
        setStatus('cyL2DataStatus', `导出失败：${error.message}`, false);
      }
    };

    document.getElementById('cyL2ImportFile').addEventListener('change', async event => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const incoming = dataPort.parseImport(text);
        const current = dataPort.collectLocalData(localStorage);
        const mode = document.getElementById('cyL2ImportMode').value;
        const planned = dataPort.planImport(current, incoming, mode);
        dataPort.backupLocalData(localStorage);
        const written = dataPort.writeLocalData(localStorage, planned.data);
        syncKernelState(written);
        setStatus('cyL2DataStatus', `导入成功：${planned.summary.stateUnits} 个单元 / ${planned.summary.signals} 条信号 / ${planned.summary.history} 条历史`);
      } catch (error) {
        setStatus('cyL2DataStatus', `导入失败：${error.message}`, false);
      } finally {
        event.target.value = '';
      }
    });

    document.getElementById('cyL2Restore').onclick = () => {
      try {
        const restored = dataPort.restoreBackup(localStorage);
        syncKernelState(restored);
        setStatus('cyL2DataStatus', `已恢复备份：${Object.keys(restored.state).length} 个单元 / ${restored.signals.length} 条信号`);
      } catch (error) {
        setStatus('cyL2DataStatus', `恢复失败：${error.message}`, false);
      }
    };

    document.getElementById('cyL2SaveConfig').onclick = () => {
      try {
        const config = pathConfig.saveConfig(localStorage, readConfigForm(), DATA);
        setStatus('cyL2PathStatus', `已保存：${pathConfig.describeConfig(config, DATA)}`);
      } catch (error) {
        setStatus('cyL2PathStatus', `保存失败：${error.message}`, false);
      }
    };

    document.getElementById('cyL2Preview').onclick = () => {
      try {
        const config = pathConfig.normalizeConfig(readConfigForm(), DATA);
        const result = pathConfig.recommendWithConfig({
          currentUnitId: typeof curUnit !== 'undefined' ? curUnit : null,
          state,
          signals,
          links: DATA.links,
          data: DATA,
          units: UNITS,
          config,
          path: pathModule,
        });
        const route = document.getElementById('cyL2Route');
        route.innerHTML = result.chain.length
          ? `<div class="cy-l2-route-title">${esc(pathConfig.describeConfig(config, DATA))}</div>` + result.chain.map((unitId, index) => {
              const unit = byId[unitId];
              return `<button class="cy-l2-route-item" data-unit="${esc(unitId)}"><span>${index + 1}</span>${esc(unit?.title || unitId)}</button>`;
            }).join('')
          : '<div class="cy-l2-route-title">当前配置下暂无可推荐单元</div>';
        route.querySelectorAll('[data-unit]').forEach(item => {
          item.onclick = () => {
            const unit = byId[item.dataset.unit];
            if (unit) openBuilding(unit.buildingId, unit.id, unit.method);
            close();
          };
        });
        setStatus('cyL2PathStatus', `候选 ${result.filteredCount}/${result.totalCount}，推荐 ${result.chain.length} 站`);
      } catch (error) {
        setStatus('cyL2PathStatus', `生成失败：${error.message}`, false);
      }
    };

    loadConfigForm();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountLayer2UI);
    else mountLayer2UI();
  }

  return Object.freeze({ mountLayer2UI });
});
