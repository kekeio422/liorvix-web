import { K_ATS, K_MOCK, K_SAVED, QPER, findJob, hooks, lookupCompanyLogo, lsSet, rememberCompanyLogo, state } from './state.js';
import { $, esc, IC, jobMetaLine, tileLogoHTML, toast, wireTileLogos } from './ui.js';

export const dOpen = { ats: true, mock: true };
export const dAll = { ats: false, mock: false };
export const oOpen = { ats: true, mock: true };
export const qTab = { ats: 'wait', mock: 'wait' };
export const qPage = { ats: { wait: 1, done: 1, off: 1, all: 1 }, mock: { wait: 1, done: 1, off: 1, all: 1 } };

let fitT = null;

window.addEventListener('resize', () => {
  clearTimeout(fitT);
  fitT = setTimeout(() => { fitQueueHeight('ats'); fitQueueHeight('mock'); }, 120);
});

export function paintBadges() {
  const QUE = state.que, offJobs = state.offJobs;
  const aTot = QUE.ats.length, mTot = QUE.mock.length;
  const a = QUE.ats.filter((x) => x.s !== 'done' && !offJobs.has(x.k)).length;
  const m = QUE.mock.filter((x) => x.s !== 'done' && !offJobs.has(x.k)).length;
  const set = (id, n) => { const el = $('#' + id); if (!el) return; el.textContent = n; el.classList.toggle('on', n > 0); };
  set('nbAts', a);
  set('nbMock', m);
  const ac = $('#atsCnt'); if (ac) ac.textContent = aTot;
  const mc = $('#mockCnt'); if (mc) mc.textContent = mTot;
  const acClr = $('#atsClear'); if (acClr) acClr.hidden = aTot === 0;
  const mcClr = $('#mockClear'); if (mcClr) mcClr.hidden = mTot === 0;
}

/* 队列条目的 key 比对：先精确比，再按「去掉空白 + 小写」归一化比，
   避免岗位改过名/带多余空格时，旧条目和新爱心对不上而漏删 */
export function sameFavJob(a, b) {
  if (a === b) return true;
  const na = String(a == null ? '' : a).replace(/\s+/g, '').toLowerCase();
  const nb = String(b == null ? '' : b).replace(/\s+/g, '').toLowerCase();
  return na !== '' && na === nb;
}

export function inQueue(type, k) {
  return state.que[type].some((x) => sameFavJob(x.k, k));
}

function queueMetaOf(k) {
  const j = findJob(k);
  if (!j) return null;
  const id = j.id ? String(j.id) : ((window.LXR && window.LXR.idByKey && window.LXR.idByKey.get(k)) ? String(window.LXR.idByKey.get(k)) : '');
  const cachedLogo = (!j.logo && !j.logoFallback && j.c) ? lookupCompanyLogo(j.c) : { src: '', fb: '' };
  return {
    id,
    c: j.c || '',
    i: j.i || (j.c ? String(j.c).charAt(0).toUpperCase() : '?'),
    title: j.title || '',
    city: j.city || '',
    level: j.level || '',
    ind: j.ind || '',
    payText: j.payText || '',
    logo: String(j.logo || cachedLogo.src || ''),
    logoFallback: String(j.logoFallback || cachedLogo.fb || ''),
  };
}

export function addQueue(type, k, status, src) {
  const meta = queueMetaOf(k);
  const ex = state.que[type].filter((x) => sameFavJob(x.k, k))[0];
  if (ex) {
    ex.k = k;
    if (meta && (!ex.meta || (!ex.meta.id && meta.id) || (!ex.meta.logo && meta.logo))) {
      ex.meta = ex.meta ? Object.assign({}, ex.meta, meta) : meta;
    }
    if (meta && meta.id && !ex.jobId) ex.jobId = meta.id;
    if (status === 'run') ex.s = 'run';
    if (src === 'fav') ex.src = 'fav';
    persist(type);
    return;
  }
  const entry = { k, s: status, t: Date.now(), src: src || 'manual' };
  if (meta) {
    entry.meta = meta;
    if (meta.id) entry.jobId = meta.id;
  }
  state.que[type].push(entry);
  persist(type);
}

export function isSaved(k) {
  if (window.LXR && window.LXR.savedKeys && window.LXR.savedKeys.has(k)) return true;
  if (state.saved.has(k)) return true;
  let hit = false;
  state.saved.forEach((s) => { if (!hit && sameFavJob(s, k)) hit = true; });
  return hit;
}

export function isOpt(k) {
  if (state.opt.has(k)) return true;
  let hit = false;
  state.opt.forEach((s) => { if (!hit && sameFavJob(s, k)) hit = true; });
  return hit;
}

/* 取消收藏时怎么处理队列：
   - ATS：已完成（跑过）的保留，没跑过（还在待优化）的撤掉
   - Mock：只看这个岗位的 ATS 有没有跑过——
           跑过 → 这条岗位在 Mock 里的记录（待模拟/模拟中/已模拟）统统保留
           没跑过 → 直接撤掉，不留空壳 */
export function dropFavQueue(k) {
  let hit = false, kept = false;
  const QUE = state.que;
  const atsUsed = QUE.ats.some((x) => sameFavJob(x.k, k) && x.s === 'done');
  ['ats', 'mock'].forEach((ty) => {
    QUE[ty] = QUE[ty].filter((x) => {
      if (!sameFavJob(x.k, k)) return true;
      if (ty === 'ats') {
        if (x.s === 'done') { kept = true; return true; }
        hit = true;
        return false;
      }
      if (atsUsed) { kept = true; return true; }
      hit = true;
      return false;
    });
    lsSet(ty === 'ats' ? K_ATS : K_MOCK, QUE[ty]);
  });
  return { hit, kept };
}

export function qState(type, k) {
  const q = state.que[type].filter((x) => x.k === k)[0];
  return q ? q.s : null;
}

/* 收藏状态落本地：列表卡片和详情抽屉共用同一套逻辑，爱心永远同步 */
export function applySaveLocal(k, next, note) {
  const held = [];
  state.saved.forEach((s) => { if (sameFavJob(s, k)) held.push(s); });
  if (next) {
    state.saved.add(k);
    addQueue('ats', k, 'wait', 'fav');
    addQueue('mock', k, 'wait', 'fav');
    toast(note || '已收藏，并同步到 ATS 与 AI Mock 队列');
  } else {
    held.forEach((s) => { state.saved.delete(s); });
    const dr = dropFavQueue(k);
    toast(note || (dr.hit
      ? (dr.kept ? '已取消收藏，待办已移除，跑过的记录保留' : '已取消收藏，待办已同步移除')
      : (dr.kept ? '已取消收藏，跑过的记录保留' : '已取消收藏')));
  }
  lsSet(K_SAVED, Array.from(state.saved));
  renderQueue('ats');
  renderQueue('mock');
  paintBadges();
  hooks.renderJobs();
}

/* idOverride：选岗/详情里的岗位可能不在当前列表页，LXR.idByKey 查不到，
   但它们自己带着真实 job id，直接用它同步服务端收藏。 */
export function toggleSaved(k, onDone, idOverride) {
  const addFav = !isSaved(k);
  const favId = idOverride || ((window.LXR && window.LXR.idByKey) ? window.LXR.idByKey.get(k) : null);
  if (favId && window.LXR && window.LXR.toggleFavorite) {
    window.LXR.toggleFavorite(favId, addFav).then(() => {
      applySaveLocal(k, addFav);
      if (onDone) onDone(addFav);
    }).catch((err) => {
      const localDev = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
      if (err && (err.status === 403 || err.status === 405 || err.status === 501 || (localDev && err.status === 500))) {
        applySaveLocal(k, addFav, addFav ? '本地只读：收藏仅保存在本机' : '本地只读：已从本机移除收藏');
        if (onDone) onDone(addFav);
      } else {
        toast('收藏同步失败，请重试');
      }
    });
  } else {
    applySaveLocal(k, addFav);
    if (onDone) onDone(addFav);
  }
  return addFav;
}

export function qItemOf(type, k) {
  const arr = state.que[type];
  for (let i = 0; i < arr.length; i++) {
    if (arr[i].k === k) return arr[i];
  }
  return null;
}

export function isDone(type, k) {
  if (type === 'ats') return isOpt(k);
  return qState(type, k) === 'done';
}

export function markJobDone(type, k, summary) {
  if (!k) return;
  const q = qItemOf(type, k);
  if (q) { q.s = 'done'; q.t = q.t || Date.now(); q.summary = summary || ''; }
  else state.que[type].push({ k, s: 'done', t: Date.now(), summary: summary || '' });
  persist(type);
}

export function persist(type) {
  lsSet(type === 'ats' ? K_ATS : K_MOCK, state.que[type]);
  paintBadges();
  if ($('#rows')) hooks.renderJobs();
}

export function qItemHTML(type, it, plain) {
  const j = findJob(it.k);
  if (!j) return '';
  const off = state.offJobs.has(it.k);
  const deco = off && !plain;
  const pil = it.s === 'done'
    ? '<span class="pil done"><i></i>' + (type === 'ats' ? '已优化' : '已模拟') + '</span>'
    : it.s === 'run'
      ? '<span class="pil run"><i></i>' + (type === 'ats' ? '优化中' : '模拟中') + '</span>'
      : '<span class="pil wait"><i></i>' + (type === 'ats' ? '待优化' : '待模拟') + '</span>';
  const main = it.s === 'done' ? '查看结果' : it.s === 'run' ? '继续' : (type === 'ats' ? '开始优化' : '开始模拟');
  const d = new Date(it.t);
  return '<div class="qit' + (deco ? ' off' : '') + '">'
    + tileLogoHTML(j)
    + '<div class="qmain">'
    + '<div class="jt">' + esc(j.title) + '</div>'
    + '<div class="jc">' + jobMetaLine(j) + '</div>'
    + '<div class="jmeta"><span class="m">加入于 ' + (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日</span>'
    + (j.payText ? '<span class="m pay">' + esc(j.payText) + '</span>' : '') + '</div>'
    + '</div>'
    + '<div class="qside">'
    + pil
    + '<button class="act ' + (type === 'ats' ? 'ats' : 'mock') + '" data-run="' + type + '" data-k="' + esc(it.k) + '"' + ((off && it.s !== 'done') ? ' disabled' : '') + '>' + (deco && it.s !== 'done' ? '已下线' : main) + '</button>'
    + '<button class="ico" data-del="' + type + '" data-k="' + esc(it.k) + '" aria-label="移除">' + IC.trash + '</button>'
    + '</div>'
    + (deco ? '<div class="offcut"><i></i><b>该岗位已下线 · ' + (it.s === 'done' ? '不能再重跑' : '暂时不能开始') + '</b><i></i></div>' : '')
    + '</div>';
}

export function dItemHTML(type, it, plain) {
  const j = findJob(it.k);
  if (!j) return '';
  const off = state.offJobs.has(it.k);
  const deco = off && !plain;
  const d = new Date(it.t || Date.now());
  const dateStr = (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
  const label = type === 'ats' ? 'ATS 优化' : 'AI 面试';
  const summary = it.summary || (type === 'ats' ? '优化结果已保存' : '面试报告已生成');
  return '<div class="ditem' + (deco ? ' off' : '') + '">'
    + tileLogoHTML(j)
    + '<div class="qmain">'
    + '<div class="jt">' + esc(j.title) + '</div>'
    + '<div class="jc">' + jobMetaLine(j) + '</div>'
    + '<div class="dmeta">' + esc(label) + ' · ' + dateStr + ' · ' + esc(summary) + '</div>'
    + '</div>'
    + '<div class="dside">'
    + '<div class="dacts">'
    + (type === 'ats' && !off ? '<button class="mini" type="button" data-ats-diag-k="' + esc(it.k) + '">进入诊断</button>' : '')
    + '<button class="act ' + (type === 'ats' ? 'ats' : 'mock') + ' done" data-run="' + type + '" data-k="' + esc(it.k) + '">'
    + (type === 'ats' ? '查看对比' : '再面一次') + '</button>'
    + (type === 'mock' && !off ? '<button class="mini" data-rerun="' + type + '" data-k="' + esc(it.k) + '">重跑</button>' : '')
    + '<button class="ico" data-del="' + type + '" data-k="' + esc(it.k) + '" aria-label="移除">' + IC.trash + '</button>'
    + '</div>'
    + '</div>'
    + (deco ? '<div class="offcut"><i></i><b>该岗位已下线 · 不能再重跑</b><i></i></div>' : '')
    + '</div>';
}

export function fitQueueHeight(type) {
  // Mock 历史卡按文档流完整展开，不设内嵌滚动；只有 ATS 队列需要限高。
  if (type !== 'ats') return;
  const sc = document.getElementById(type === 'ats' ? 'atsScroll' : 'mockScroll');
  if (!sc || !sc.offsetParent) return;
  sc.style.maxHeight = '';
  const pager = document.getElementById(type === 'ats' ? 'atsPager' : 'mockPager');
  const pgh = (pager && !pager.hidden) ? pager.getBoundingClientRect().height : 0;
  const vh = document.documentElement.clientHeight;
  const avail = vh - sc.getBoundingClientRect().top - 40 - pgh;
  if (avail < 80) return;
  const rows = Array.prototype.slice.call(sc.querySelectorAll('.qit,.ditem,.dhead,.pend-empty')).filter((el) => el.offsetParent !== null && !el.closest('[hidden]'));
  if (!rows.length || sc.scrollHeight <= avail) return;
  sc.style.maxHeight = avail + 'px';
}

function qSegHTML(type, c, tab) {
  const L = type === 'ats' ? { wait: '待优化', done: '已完成' } : { wait: '待模拟', done: '已模拟' };
  return [['all', '全部', c.all], ['wait', L.wait, c.wait], ['done', L.done, c.done], ['off', '已下线', c.off]].map((x) => '<button type="button" class="qs' + (x[0] === 'off' ? ' qsoff' : '') + (tab === x[0] ? ' on' : '') + '" data-qseg="' + type + '" data-sg="' + x[0] + '">' + x[1] + ' <b>' + x[2] + '</b></button>').join('');
}

export function renderQueue(type) {
  const listEl = $(type === 'ats' ? '#atsList' : '#mockList');
  const emptyEl = $(type === 'ats' ? '#atsEmpty' : '#mockEmpty');
  const qEl = $(type === 'ats' ? '#atsQ' : '#mockQ');
  const segEl = $(type === 'ats' ? '#atsSeg' : '#mockSeg');
  if (!listEl || !emptyEl || !qEl) return;
  const q = (qEl.value || '').trim().toLowerCase();
  const all = state.que[type];
  const offJobs = state.offJobs;
  const match = (it) => {
    if (!q) return true;
    const j = findJob(it.k);
    if (!j) return false;
    return (j.title + j.c + j.city + j.ind).toLowerCase().indexOf(q) > -1;
  };
  const shown = all.filter(match);
  const offShown = shown.filter((it) => offJobs.has(it.k));
  const live = shown.filter((it) => !offJobs.has(it.k));
  const pending = live.filter((it) => it.s !== 'done');
  const done = live.filter((it) => it.s === 'done').sort((a, b) => (b.t || 0) - (a.t || 0));

  const repBox = document.getElementById(type === 'ats' ? 'atsServerHist' : 'msReports');
  const repCount = repBox ? repBox.querySelectorAll('.ms-rep-row').length : 0;
  const hasReports = repCount > 0;
  const aLive = all.filter((it) => !offJobs.has(it.k));
  const aDone = aLive.filter((it) => it.s === 'done');
  const aWait = aLive.filter((it) => it.s !== 'done');
  const aOff = all.length - aLive.length;
  const tab = qTab[type] || 'wait';
  if (segEl) {
    segEl.innerHTML = qSegHTML(type, {
      all: all.length + (all.length === 0 ? repCount : 0),
      wait: aWait.length,
      done: aDone.length || repCount,
      off: aOff,
    }, tab);
  }

  const total = tab === 'done' ? done.length : tab === 'off' ? offShown.length : pending.length;
  const pages = Math.max(1, Math.ceil(total / QPER));
  const pg = Math.min(Math.max(1, qPage[type][tab] || 1), pages);
  qPage[type][tab] = pg;
  const from = (pg - 1) * QPER;

  let note = '';
  if (tab === 'wait') {
    listEl.hidden = false;
    listEl.innerHTML = pending.slice(from, from + QPER).map((it) => qItemHTML(type, it)).join('');
    if (!pending.length && all.length) note = '待处理已清空，切到「' + (type === 'ats' ? '已完成' : '已模拟') + '」或「已下线」查看。';
  } else if (tab === 'done') {
    listEl.hidden = true;
    listEl.innerHTML = '';
    if (!done.length && !hasReports) note = '这个筛选下还没有记录。';
  } else if (tab === 'off') {
    listEl.hidden = true;
    listEl.innerHTML = '';
    if (!offShown.length) note = '没有已下线的岗位。';
  } else {
    listEl.hidden = false;
    listEl.innerHTML = pending.length
      ? '<div class="dsec" data-open="1"><div class="dhead phead">'
        + '<span class="seic wait"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/></svg></span>'
        + '<span class="secl">' + (type === 'ats' ? '待优化' : '待模拟') + ' <b>' + pending.length + '</b> 份</span><span class="dline"></span></div>'
        + '<div class="dbody">' + pending.slice(0, QPER).map((it) => qItemHTML(type, it)).join('') + '</div>'
        + (pending.length > QPER ? '<div class="dmore">还有 ' + (pending.length - QPER) + ' 条，切到「' + (type === 'ats' ? '待优化' : '待模拟') + '」翻页查看</div>' : '')
        + '</div>'
      // Mock 页的空态由 #mockEmpty（「暂无历史面试记录」引导卡）负责，这里不再叠一句重复提示。
      : (type === 'mock' || live.length || offShown.length ? '' : '<div class="pend-empty">待处理已清空，下面的「已完成」里都是跑过的岗位。</div>');
  }
  if (note) {
    listEl.hidden = false;
    listEl.innerHTML = '<div class="pend-empty">' + note + '</div>';
  }

  const osec = $(type === 'ats' ? '#atsOffSec' : '#mockOffSec');
  const obody = $(type === 'ats' ? '#atsOffBody' : '#mockOffBody');
  const on = $(type === 'ats' ? '#atsOffN' : '#mockOffN');
  if (osec) {
    const showOff = (tab === 'all' || tab === 'off') && offShown.length > 0;
    osec.hidden = !showOff;
    if (tab === 'off') { osec.setAttribute('data-solo', '1'); osec.setAttribute('data-open', '1'); }
    else { osec.removeAttribute('data-solo'); osec.setAttribute('data-open', oOpen[type] ? '1' : '0'); }
    const ot = $(type === 'ats' ? '#atsOffT' : '#mockOffT');
    if (ot) ot.textContent = (tab === 'off') ? '' : (oOpen[type] ? '收起' : '展开');
    if (on) on.textContent = offShown.length;
    offShown.sort((a, b) => (a.s === 'done' ? 1 : 0) - (b.s === 'done' ? 1 : 0));
    if (obody) {
      if (tab === 'off') {
        obody.innerHTML = offShown.slice(from, from + QPER).map((it) => (it.s === 'done' ? dItemHTML(type, it, true) : qItemHTML(type, it, true))).join('');
      } else {
        obody.innerHTML = offShown.slice(0, QPER).map((it) => (it.s === 'done' ? dItemHTML(type, it) : qItemHTML(type, it))).join('')
          + (offShown.length > QPER ? '<div class="dmore">还有 ' + (offShown.length - QPER) + ' 条，切到「已下线」翻页查看</div>' : '');
      }
    }
  }

  const dsec = $(type === 'ats' ? '#atsDsec' : '#mockDsec');
  const dbody = $(type === 'ats' ? '#atsDoneBody' : '#mockDoneBody');
  const dn = $(type === 'ats' ? '#atsDoneN' : '#mockDoneN');
  const dt = $(type === 'ats' ? '#atsDoneT' : '#mockDoneT');
  if (dsec) {
    const showDone = (tab === 'all' || tab === 'done') && done.length > 0;
    dsec.hidden = !showDone;
    if (tab === 'done') { dsec.setAttribute('data-solo', '1'); dsec.setAttribute('data-open', '1'); }
    else { dsec.removeAttribute('data-solo'); dsec.setAttribute('data-open', dOpen[type] ? '1' : '0'); }
    if (dt) dt.textContent = (tab === 'done') ? '' : (dOpen[type] ? '收起' : '展开');
    if (dn) dn.textContent = done.length;
    if (dbody) {
      const dRows = (tab === 'done') ? done.slice(from, from + QPER) : (dAll[type] ? done : done.slice(0, QPER));
      dbody.innerHTML = dRows.map((it) => dItemHTML(type, it)).join('');
      if (tab !== 'done' && !dAll[type] && done.length > QPER) {
        dbody.innerHTML += '<button class="dmore" type="button" data-dmore="' + type + '">展开全部 ' + done.length + ' 份记录</button>';
      }
    }
  }

  const clr = $(type === 'ats' ? '#atsClear' : '#mockClear');
  if (clr) clr.style.display = all.length ? '' : 'none';
  if (repBox) {
    repBox.hidden = !(hasReports && (tab === 'all' || tab === 'done' || (tab === 'wait' && all.length === 0)));
  }
  const showReportsHere = Boolean(repBox && !repBox.hidden);
  if (all.length === 0) {
    if (showReportsHere) {
      emptyEl.hidden = true;
    } else {
      emptyEl.hidden = false;
      const h3 = $(type === 'ats' ? '#atsEmptyT' : '#mockEmpty h3');
      const p = $(type === 'ats' ? '#atsEmptyP' : '#mockEmpty p');
      if (h3) h3.textContent = type === 'ats' ? '暂时还没有需要优化的岗位' : '暂时还没有模拟面试的岗位';
      if (p) {
        p.textContent = type === 'ats'
          ? '在岗位搜索里收藏岗位，或点「ATS 优化」选「稍后优化」，就会出现在这里。'
          : '在岗位搜索里收藏岗位，或点「AI Mock」选「稍后练习」，就会出现在这里。';
      }
    }
  } else if (pending.length === 0 && done.length === 0 && offShown.length === 0 && !note && !showReportsHere) {
    emptyEl.hidden = false;
    const h3 = $(type === 'ats' ? '#atsEmptyT' : '#mockEmpty h3');
    const p = $(type === 'ats' ? '#atsEmptyP' : '#mockEmpty p');
    if (h3) h3.textContent = '没有匹配的岗位';
    if (p) p.textContent = '换个关键词试试，队列里的岗位还在。';
  } else {
    emptyEl.hidden = true;
  }

  const pagerEl = $(type === 'ats' ? '#atsPager' : '#mockPager');
  if (pagerEl) {
    if (tab === 'all' || pages <= 1) {
      pagerEl.hidden = true;
      pagerEl.innerHTML = '';
    } else {
      pagerEl.hidden = false;
      pagerEl.innerHTML = '<span>共 <b>' + total + '</b> 条 · 每页 ' + QPER + ' 条</span><span class="qbtns">'
        + '<button type="button" data-qpage="' + type + '" data-pd="-1"' + (pg <= 1 ? ' disabled' : '') + '>‹ 上一页</button>'
        + '<span class="cur">' + pg + ' / ' + pages + '</span>'
        + '<button type="button" data-qpage="' + type + '" data-pd="1"' + (pg >= pages ? ' disabled' : '') + '>下一页 ›</button></span>';
    }
  }
  wireTileLogos(listEl);
  wireTileLogos(obody);
  wireTileLogos(dbody);
  hydrateQueueLogos(type);
  fitQueueHeight(type);
  paintBadges();
}

const logoHydrateTried = new Set();

function hydrateQueueLogos(type) {
  if (!window.LXR || typeof window.LXR.interviewJobs !== 'function') return;
  const list = state.que[type] || [];
  const missingCompanies = [];
  for (let i = 0; i < list.length && missingCompanies.length < 5; i++) {
    const it = list[i];
    if (!it || !it.k) continue;
    const j = findJob(it.k);
    if (!j) continue;
    const co = String(j.c || '').trim();
    if (!co || co === '未知公司') continue;
    const hasLogo = Boolean(j.logo || j.logoFallback);
    if (hasLogo) continue;
    const key = co.toLowerCase();
    if (logoHydrateTried.has(key)) continue;
    logoHydrateTried.add(key);
    missingCompanies.push(co);
  }
  missingCompanies.forEach((company) => {
    window.LXR.interviewJobs(company).then((data) => {
      const jobs = (data && Array.isArray(data.jobs)) ? data.jobs : [];
      if (!jobs.length) return;
      const firstLogoJob = jobs.find((r) => r && (r.logo_url || r.logo_fallback_url));
      const logo = firstLogoJob ? String(firstLogoJob.logo_url || '') : '';
      const fb = firstLogoJob ? String(firstLogoJob.logo_fallback_url || '') : '';
      if (logo || fb) rememberCompanyLogo(company, logo, fb);
      let changedAts = false, changedMock = false;
      ['ats', 'mock'].forEach((ty) => {
        (state.que[ty] || []).forEach((it) => {
          const j = findJob(it.k);
          if (!j || String(j.c || '').trim().toLowerCase() !== company.toLowerCase()) return;
          const exact = jobs.find((r) => r && String(r.title || '').trim().toLowerCase() === String(j.title || '').trim().toLowerCase());
          const nextLogo = String((exact && exact.logo_url) || logo || '');
          const nextFb = String((exact && exact.logo_fallback_url) || fb || '');
          const nextCity = String((exact && exact.region) || j.city || '');
          const nextId = String((exact && exact.id) || j.id || it.jobId || '');
          if (!nextLogo && !nextFb && !nextCity) return;
          it.meta = Object.assign({}, j, it.meta || {}, {
            id: nextId,
            c: j.c || company,
            i: j.i || company.charAt(0).toUpperCase() || '?',
            title: j.title || '',
            city: nextCity,
            logo: nextLogo,
            logoFallback: nextFb,
          });
          if (nextId && !it.jobId) it.jobId = nextId;
          if (ty === 'ats') changedAts = true; else changedMock = true;
        });
      });
      if (changedAts) lsSet(K_ATS, state.que.ats);
      if (changedMock) lsSet(K_MOCK, state.que.mock);
      if ((changedAts && state.view === 'ats') || (changedMock && state.view === 'mock')) {
        renderQueue(state.view);
      }
    }).catch(() => {});
  });
}
