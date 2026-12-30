import {
  K_ATS, K_MOCK, K_MOCK_DISMISSED, K_OFF, K_OFF_IDS, K_OPT, K_REAL_ATS, K_SAVED,
  QPER, findJob, hooks, jobByKeyOrId, jobKey, lookupCompanyLogo, lsSet, rememberCompanyLogo, state,
} from './state.js';
import { $, esc, IC, jobMetaLine, tileLogoHTML, toast, wireTileLogos } from './ui.js';
import { t, fmtDate } from './i18n-mod.js';
import { syncMobileNavBadges } from './mobile-nav.js';

export const dOpen = { ats: true, mock: true };
export const dAll = { ats: false, mock: false };
export const oOpen = { ats: true, mock: true };
export const qTab = { ats: 'wait', mock: 'wait' };
export const qPage = { ats: { wait: 1, done: 1, off: 1, all: 1 }, mock: { wait: 1, done: 1, off: 1, all: 1 } };

function sortQueueByNewest(items) {
  return (items || []).slice().sort((a, b) => (Number(b && b.t) || 0) - (Number(a && a.t) || 0));
}

export function paintBadges() {
  const QUE = state.que, offJobs = state.offJobs;
  const aTot = QUE.ats.length, mTot = QUE.mock.length;
  const a = QUE.ats.filter((x) => x.s !== 'done' && !offJobs.has(x.k)).length;
  const m = QUE.mock.filter((x) => x.s !== 'done' && !offJobs.has(x.k)).length;
  const set = (id, n) => { const el = $('#' + id); if (!el) return; el.textContent = n; el.classList.toggle('on', n > 0); };
  set('nbAts', a);
  set('nbMock', m);
  syncMobileNavBadges(a, m, state.saved ? state.saved.size : 0);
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

function normalizeMetaObj(raw, k) {
  if (!raw || typeof raw !== 'object') return null;
  const c = String(raw.c || raw.company || '').trim();
  const title = String(raw.title || raw.position || '').trim();
  const id = raw.id ? String(raw.id) : ((window.LXR && window.LXR.idByKey && window.LXR.idByKey.get(k)) ? String(window.LXR.idByKey.get(k)) : '');
  const cachedLogo = (!raw.logo && !raw.logoFallback && c) ? lookupCompanyLogo(c) : { src: '', fb: '' };
  const rawCity = String(raw.city || raw.region || '').trim();
  const rawLevel = String(raw.level || '').trim();
  return {
    id,
    c,
    i: raw.i || (c ? c.charAt(0).toUpperCase() : '?'),
    title,
    city: rawCity === '—' ? '' : rawCity,
    level: (rawLevel === 'ATS 专项' || rawLevel === 'ATS 專項') ? '' : rawLevel,
    ind: String(raw.ind || ''),
    payText: String(raw.payText || ''),
    logo: String(raw.logo || raw.logo_url || cachedLogo.src || ''),
    logoFallback: String(raw.logoFallback || raw.logo_fallback_url || cachedLogo.fb || ''),
  };
}

function queueMetaOf(k, metaOverride) {
  const fromCatalog = normalizeMetaObj(findJob(k), k);
  const fromOverride = normalizeMetaObj(metaOverride, k);
  if (!fromCatalog) return fromOverride;
  if (!fromOverride) return fromCatalog;
  return {
    id: fromCatalog.id || fromOverride.id,
    c: fromCatalog.c || fromOverride.c,
    i: fromCatalog.i || fromOverride.i,
    title: fromCatalog.title || fromOverride.title,
    city: fromCatalog.city || fromOverride.city,
    level: fromCatalog.level || fromOverride.level,
    ind: fromCatalog.ind || fromOverride.ind,
    payText: fromCatalog.payText || fromOverride.payText,
    logo: fromCatalog.logo || fromOverride.logo,
    logoFallback: fromCatalog.logoFallback || fromOverride.logoFallback,
  };
}

export function isMockDismissed(k) {
  if (!k) return false;
  if (state.mockDismissed.has(k)) return true;
  let hit = false;
  state.mockDismissed.forEach((s) => { if (!hit && sameFavJob(s, k)) hit = true; });
  return hit;
}

export function markMockDismissed(k) {
  if (!k) return;
  state.mockDismissed.add(k);
  lsSet(K_MOCK_DISMISSED, Array.from(state.mockDismissed));
}

export function clearMockDismissed(k) {
  if (!k) return;
  const drop = [];
  state.mockDismissed.forEach((s) => { if (sameFavJob(s, k)) drop.push(s); });
  if (!drop.length) return;
  drop.forEach((s) => state.mockDismissed.delete(s));
  lsSet(K_MOCK_DISMISSED, Array.from(state.mockDismissed));
}

export function addQueue(type, k, status, src, metaOverride, opts) {
  const silent = Boolean(opts && opts.silent);
  const meta = queueMetaOf(k, metaOverride);
  if (type === 'mock' && src !== 'ats-sync') clearMockDismissed(k);
  const ex = state.que[type].filter((x) => sameFavJob(x.k, k))[0];
  if (ex) {
    ex.k = k;
    if (meta && (!ex.meta || (!ex.meta.id && meta.id) || (!ex.meta.logo && meta.logo) || (!ex.meta.city && meta.city))) {
      ex.meta = ex.meta ? Object.assign({}, meta, ex.meta, {
        id: ex.meta.id || meta.id,
        logo: ex.meta.logo || meta.logo,
        logoFallback: ex.meta.logoFallback || meta.logoFallback,
        city: ex.meta.city || meta.city,
      }) : meta;
    }
    if (meta && meta.id && !ex.jobId) ex.jobId = meta.id;
    if (status === 'run') ex.s = 'run';
    if (src === 'fav' || src === 'ats') ex.src = src;
    if (silent) lsSet(type === 'ats' ? K_ATS : K_MOCK, state.que[type]);
    else persist(type);
    return false;
  }
  const entry = { k, s: status, t: Date.now(), src: src || 'manual' };
  if (meta) {
    entry.meta = meta;
    if (meta.id) entry.jobId = meta.id;
  }
  state.que[type].unshift(entry);
  if (src !== 'ats-sync' && qPage[type]) {
    qPage[type].wait = 1;
    qPage[type].all = 1;
  }
  if (silent) lsSet(type === 'ats' ? K_ATS : K_MOCK, state.que[type]);
  else persist(type);
  return true;
}

/* ATS 优化完成后自动进入 AI Mock 待模拟列表（仅限站内有真实 jobId 且未下线的岗位，
   避免塞入外部粘贴 JD 导致 /api/interview/chat 报 JOB_REQUIRED）。 */
export function enqueueAtsOptimizedToMock(k, jobMeta, opts) {
  const keyStr = String(k || '').trim();
  if (!keyStr || state.offJobs.has(keyStr)) return false;
  const respectDismissed = Boolean(opts && opts.respectDismissed);
  if (respectDismissed && isMockDismissed(keyStr)) return false;
  const meta = queueMetaOf(keyStr, jobMeta);
  const jobId = Number((meta && meta.id) || (jobMeta && jobMeta.id) || 0);
  if (!Number.isFinite(jobId) || jobId <= 0) return false;
  if (!respectDismissed) clearMockDismissed(keyStr);
  const existed = inQueue('mock', keyStr);
  addQueue('mock', keyStr, 'wait', respectDismissed ? 'ats-sync' : 'ats', meta);
  return !existed;
}

export function isSaved(k, idOverride) {
  if (idOverride != null && window.LXR && window.LXR.favoriteIds && typeof window.LXR.favoriteIds.has === 'function') {
    const idStr = String(idOverride);
    if (window.LXR.favoriteIds.has(idStr) || window.LXR.favoriteIds.has(Number(idOverride))) return true;
  }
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
  const atsUsed = QUE.ats.some((x) => sameFavJob(x.k, k) && x.s === 'done') || isOpt(k);
  ['ats', 'mock'].forEach((ty) => {
    QUE[ty] = QUE[ty].filter((x) => {
      if (!sameFavJob(x.k, k)) return true;
      if (ty === 'ats') {
        if (x.s === 'done') { kept = true; return true; }
        hit = true;
        return false;
      }
      if (atsUsed || x.src === 'ats') { kept = true; return true; }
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

const saveSeqByKey = new Map();
const saveRollbackSnapByKey = new Map();

function normSaveKey(k) {
  return String(k == null ? '' : k).replace(/\s+/g, '').toLowerCase();
}

export function clearPendingSaveState() {
  saveSeqByKey.clear();
  saveRollbackSnapByKey.clear();
}

function cloneQueueItems(arr) {
  return (arr || []).map((x) => (x && typeof x === 'object' ? { ...x, meta: x.meta ? { ...x.meta } : x.meta } : x));
}

function captureSaveSnapshot(k) {
  const savedMatches = [];
  state.saved.forEach((s) => { if (sameFavJob(s, k)) savedMatches.push(s); });
  return {
    savedMatches,
    favJobs: state.favoriteJobs.filter((j) => j && sameFavJob(jobKey(j), k)),
    atsQueue: cloneQueueItems(state.que.ats),
    mockQueue: cloneQueueItems(state.que.mock),
  };
}

function paintSaveViews(changedKey, opts) {
  renderQueue('ats');
  renderQueue('mock');
  paintBadges();
  if (changedKey && state.S.tab !== 'saved' && typeof hooks.syncJobCardState === 'function') {
    hooks.syncJobCardState(changedKey, opts);
  } else {
    if ($('#rows')) hooks.renderJobs();
    if (changedKey && $('#coRows') && typeof hooks.syncJobCardState === 'function') {
      hooks.syncJobCardState(changedKey, opts);
    }
  }
  if (typeof hooks.renderRecPanel === 'function') hooks.renderRecPanel();
  if (typeof hooks.refreshJobDialog === 'function') hooks.refreshJobDialog();
}

function restoreSaveSnapshot(k, snap) {
  if (!snap) return;
  const curHeld = [];
  state.saved.forEach((s) => { if (sameFavJob(s, k)) curHeld.push(s); });
  curHeld.forEach((s) => state.saved.delete(s));
  snap.savedMatches.forEach((s) => state.saved.add(s));
  state.favoriteJobs = state.favoriteJobs.filter((j) => !(j && sameFavJob(jobKey(j), k)));
  if (snap.favJobs.length) state.favoriteJobs = snap.favJobs.concat(state.favoriteJobs);
  state.que.ats = snap.atsQueue;
  state.que.mock = snap.mockQueue;
  lsSet(K_SAVED, Array.from(state.saved));
  lsSet(K_ATS, state.que.ats);
  lsSet(K_MOCK, state.que.mock);
  paintSaveViews(k, { animatePop: false });
}

/* 收藏状态落本地：列表卡片和详情抽屉共用同一套逻辑，单次批量渲染避免 4× 重复重绘 */
export function applySaveLocal(k, next, note, opts) {
  const silentToast = Boolean(opts && opts.silentToast);
  const held = [];
  state.saved.forEach((s) => { if (sameFavJob(s, k)) held.push(s); });
  if (next) {
    state.saved.add(k);
    const hit = findJob(k);
    if (hit && !state.favoriteJobs.some((j) => j && (sameFavJob(jobKey(j), k) || (hit.id && String(j.id) === String(hit.id))))) {
      state.favoriteJobs.unshift(hit);
    }
    addQueue('ats', k, 'wait', 'fav', null, { silent: true });
    addQueue('mock', k, 'wait', 'fav', null, { silent: true });
    if (!silentToast) toast(note || t('queue.savedToast'));
  } else {
    held.forEach((s) => { state.saved.delete(s); });
    state.favoriteJobs = state.favoriteJobs.filter((j) => !(j && sameFavJob(jobKey(j), k)));
    const dr = dropFavQueue(k);
    if (!silentToast) {
      toast(note || (dr.hit
        ? (dr.kept ? t('queue.unsavedBoth') : t('queue.unsavedDropped'))
        : (dr.kept ? t('queue.unsavedKept') : t('queue.unsaved'))));
    }
  }
  lsSet(K_SAVED, Array.from(state.saved));
  paintSaveViews(k, { id: opts && opts.id, animatePop: Boolean(next && !(opts && opts.silentPop)) });
}

/* idOverride：选岗/详情里的岗位可能不在当前列表页，LXR.idByKey 查不到，
   但它们自己带着真实 job id，直接用它同步服务端收藏。
   采用 0ms 乐观更新 + 后台串行落库，失败时无损回滚到点击前快照。 */
export function toggleSaved(k, onDone, idOverride) {
  const addFav = !isSaved(k, idOverride);
  const favId = idOverride || ((window.LXR && window.LXR.idByKey) ? window.LXR.idByKey.get(k) : null);
  const nk = normSaveKey(k);
  const seq = (saveSeqByKey.get(nk) || 0) + 1;
  saveSeqByKey.set(nk, seq);

  if (favId && window.LXR && window.LXR.toggleFavorite) {
    if (!saveRollbackSnapByKey.has(nk)) {
      saveRollbackSnapByKey.set(nk, captureSaveSnapshot(k));
    }
    const jobHint = findJob(k) || null;
    const syncPromise = window.LXR.toggleFavorite(favId, addFav, {
      job: jobHint,
      skipBridgeRefresh: true,
    });
    applySaveLocal(k, addFav, null, { id: favId });
    if (onDone) onDone(addFav);

    syncPromise.then(() => {
      if (saveSeqByKey.get(nk) === seq) {
        saveRollbackSnapByKey.delete(nk);
      }
    }).catch((err) => {
      if (saveSeqByKey.get(nk) !== seq) return;
      const snap = saveRollbackSnapByKey.get(nk);
      saveRollbackSnapByKey.delete(nk);
      const localDev = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
      if (err && (err.status === 403 || err.status === 405 || err.status === 501 || (localDev && err.status === 500))) {
        toast(addFav ? t('queue.localSaved') : t('queue.localUnsaved'));
        return;
      }
      restoreSaveSnapshot(k, snap);
      if (err && err.status === 404) {
        markJobOffline(k, Number(favId));
        toast((err.serverMessage && String(err.serverMessage).trim()) || t('queue.saveSyncFail'));
      } else if (!(err && err.unauthenticated)) {
        toast(t('queue.saveSyncFail'));
      }
      if (onDone) onDone(!addFav);
    });
  } else {
    applySaveLocal(k, addFav, null, { id: idOverride });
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

function realAtsOf(k) {
  if (!k || !state.realAts) return null;
  if (state.realAts[k]) return state.realAts[k];
  const keys = Object.keys(state.realAts);
  for (let i = 0; i < keys.length; i++) {
    if (sameFavJob(keys[i], k)) return state.realAts[keys[i]];
  }
  return null;
}

function parseAtsScores(obj, summaryText) {
  if (obj) {
    const cmp = obj.comparison || obj.score_comparison;
    const bCmp = cmp && cmp.original && Number(cmp.original.match_score);
    const aCmp = cmp && cmp.optimized && Number(cmp.optimized.match_score);
    if (Number.isFinite(bCmp) && Number.isFinite(aCmp)) return { before: Math.round(bCmp), after: Math.round(aCmp) };
    const bNum = Number(obj.originalScore ?? obj.original_score);
    const aNum = Number(obj.optimizedScore ?? obj.optimized_score);
    if (Number.isFinite(bNum) || Number.isFinite(aNum)) {
      return {
        before: Number.isFinite(bNum) ? Math.round(bNum) : null,
        after: Number.isFinite(aNum) ? Math.round(aNum) : null,
      };
    }
  }
  const m = String(summaryText || '').match(/(\d{1,3})\s*→\s*(\d{1,3})/);
  if (m) return { before: Number(m[1]), after: Number(m[2]) };
  return { before: null, after: null };
}

function historyRecordForJob(k, jobObj, item) {
  const items = (typeof hooks.atsHistoryItems === 'function' ? hooks.atsHistoryItems() : []) || [];
  if (!items.length) return null;
  const j = jobObj || findJob(k) || (item && item.meta) || null;
  const jobId = Number((item && item.jobId) || (j && j.id) || (window.LXR && window.LXR.idByKey && window.LXR.idByKey.get(k)) || 0);
  if (jobId > 0) {
    const byId = items.find((rec) => rec && Number(rec.job_id) === jobId);
    if (byId) return byId;
  }
  const co = String((j && j.c) || '').replace(/\s+/g, '').toLowerCase();
  const title = String((j && j.title) || '').replace(/\s+/g, '').toLowerCase();
  if (!title) return null;
  return items.find((rec) => {
    if (!rec) return false;
    const rTitle = String(rec.target_position || '').replace(/\s+/g, '').toLowerCase();
    if (!rTitle || rTitle !== title) return false;
    const rCo = String(rec.target_company || '').replace(/\s+/g, '').toLowerCase();
    return !co || !rCo || rCo === co;
  }) || null;
}

/* 计算某个岗位在当前用户下的 ATS 状态，供 AI Mock 列表行展示和守卫判断复用。 */
export function atsStatusOfJob(k, jobObj, item) {
  const j = jobObj || findJob(k) || (item && item.meta) || null;
  const jobId = Number((item && item.jobId) || (j && j.id) || 0);
  const atsQ = (state.que.ats || []).find((x) => {
    if (!x) return false;
    if (sameFavJob(x.k, k)) return true;
    const xId = Number(x.jobId || (x.meta && x.meta.id) || 0);
    return jobId > 0 && xId > 0 && xId === jobId;
  }) || null;
  const realRec = realAtsOf(k);
  const histRec = historyRecordForJob(k, j, item);
  const opted = isOpt(k);

  if (atsQ && atsQ.s === 'run') {
    return {
      tone: 'run',
      label: t('queue.ats.run'),
      title: t('queue.ats.runTip'),
      action: 'view',
      historyId: '',
    };
  }
  if ((realRec && realRec.data && !realRec.saved) || (atsQ && atsQ.s === 'done' && (atsQ.summary === '待确认保存' || atsQ.summary === '待確認儲存' || atsQ.summary === 'Pending review') && !histRec && !(realRec && realRec.saved))) {
    return {
      tone: 'review',
      label: t('queue.ats.review'),
      title: t('queue.ats.reviewTip'),
      action: 'view',
      historyId: histRec ? String(histRec.id) : '',
    };
  }
  if ((realRec && realRec.saved) || histRec || (atsQ && atsQ.s === 'done') || opted) {
    let sc = parseAtsScores(realRec, atsQ && atsQ.summary);
    if (sc.before == null && sc.after == null && histRec) sc = parseAtsScores(histRec, '');
    const label = sc.before != null && sc.after != null
      ? t('queue.ats.doneScore', { before: sc.before, after: sc.after })
      : (sc.after != null ? t('queue.ats.doneSingle', { after: sc.after }) : t('queue.ats.done'));
    const tip = sc.before != null && sc.after != null
      ? t('queue.ats.doneTipRange', { before: sc.before, after: sc.after })
      : t('queue.ats.doneTip');
    return {
      tone: 'done',
      label,
      title: tip,
      action: 'view',
      historyId: histRec ? String(histRec.id) : '',
    };
  }
  if (atsQ && atsQ.s === 'wait') {
    return {
      tone: 'wait',
      label: t('queue.ats.wait'),
      title: t('queue.ats.waitTip'),
      action: 'start',
      historyId: '',
    };
  }
  return {
    tone: 'none',
    label: t('queue.ats.none'),
    title: t('queue.ats.noneTip'),
    action: 'start',
    historyId: '',
  };
}

function mockAtsPillHTML(it, j, off) {
  const st = atsStatusOfJob(it.k, j, it);
  const icon = st.tone === 'done'
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.6 4.4 4.4L19 7.2"/></svg>'
    : st.tone === 'review'
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8.2v4.2l2.6 1.5"/></svg>'
      : st.tone === 'run'
        ? '<i aria-hidden="true"></i>'
        : st.tone === 'wait'
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8.5Z"/><path d="M14 3.5v5h4.5"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M7 12h10"/></svg>';
  const disabled = off && st.action !== 'view';
  return '<button type="button" class="mock-ats-st is-' + st.tone + '"'
    + ' data-mock-ats-k="' + esc(it.k) + '"'
    + ' data-mock-ats-act="' + st.action + '"'
    + (st.historyId ? ' data-mock-ats-hist="' + esc(st.historyId) + '"' : '')
    + ' title="' + esc(st.title) + '"'
    + (disabled ? ' disabled' : '') + '>'
    + icon + '<span>' + esc(st.label) + '</span></button>';
}

export function isJobOffline(k, jobId, item) {
  if (item && item.job_is_offline === true) return true;
  if (k && state.offJobs.has(k)) return true;
  const id = Number(jobId || (item && (item.job_id || item.jobId || (item.meta && item.meta.id))) || 0);
  if (Number.isFinite(id) && id > 0 && state.offJobIds.has(id)) return true;
  return false;
}

export function markJobOffline(k, jobId) {
  let changed = false;
  const keyStr = String(k || '').trim();
  const nid = Number(jobId || 0);
  if (keyStr && !state.offJobs.has(keyStr)) {
    state.offJobs.add(keyStr);
    lsSet(K_OFF, Array.from(state.offJobs));
    changed = true;
  }
  if (Number.isFinite(nid) && nid > 0 && !state.offJobIds.has(nid)) {
    state.offJobIds.add(nid);
    lsSet(K_OFF_IDS, Array.from(state.offJobIds));
    changed = true;
    ['ats', 'mock'].forEach((ty) => {
      (state.que[ty] || []).forEach((it) => {
        const itId = Number(it && (it.jobId || (it.meta && it.meta.id)));
        if (itId === nid && it.k && !state.offJobs.has(it.k)) {
          state.offJobs.add(it.k);
          lsSet(K_OFF, Array.from(state.offJobs));
        }
      });
    });
  }
  if (changed) {
    renderQueue('ats');
    renderQueue('mock');
    paintBadges();
    if (typeof hooks.renderAtsWorkspace === 'function' && (state.view === 'ats' || state.view === 'diag')) hooks.renderAtsWorkspace();
  }
  return changed;
}

export function similarJobBtnHTML({ jobId, title, company, cls }) {
  const id = Number(jobId || 0);
  const ttl = String(title || '').trim();
  const co = String(company || '').trim();
  if (!(id > 0) && !ttl && !co) return '';
  return '<button type="button" class="' + (cls || 'mini is-sim') + '" data-similar-job'
    + (id > 0 ? ' data-similar-id="' + esc(String(id)) + '"' : '')
    + (ttl ? ' data-similar-title="' + esc(ttl) + '"' : '')
    + (co ? ' data-similar-company="' + esc(co) + '"' : '')
    + '>' + esc(t('modal.simTitle')) + '</button>';
}

export function resolveJobId(k, jobObj, item) {
  const j = jobObj || (k ? findJob(k) : null) || (item && item.meta) || null;
  const direct = Number((item && item.jobId) || (j && j.id) || (k && window.LXR && window.LXR.idByKey && window.LXR.idByKey.get(k)) || 0);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const hist = historyRecordForJob(k, j, item);
  const hid = Number(hist && hist.job_id);
  return (Number.isFinite(hid) && hid > 0) ? hid : 0;
}

export function jobInfoBtnHTML(jobId, cls) {
  const id = Number(jobId);
  if (!Number.isFinite(id) || id <= 0) return '';
  return '<button type="button" class="' + (cls || 'mini jinfo-btn') + '" data-job-info="' + esc(String(id)) + '">' + esc(t('room.jobInfo')) + '</button>';
}

export function mockStatusOfJob(k, jobObj, item) {
  const j = jobObj || (k ? findJob(k) : null) || (item && item.meta) || null;
  const jobId = Number((item && item.jobId) || (j && j.id) || (k && window.LXR && window.LXR.idByKey && window.LXR.idByKey.get(k)) || 0);
  const mockQ = (state.que.mock || []).find((x) => {
    if (!x) return false;
    if (k && sameFavJob(x.k, k)) return true;
    const xId = Number(x.jobId || (x.meta && x.meta.id) || 0);
    return jobId > 0 && xId > 0 && xId === jobId;
  }) || null;
  const mockHist = (typeof hooks.mockHistoryItems === 'function' ? hooks.mockHistoryItems() : []) || [];
  const histHit = jobId > 0
    ? mockHist.find((rec) => rec && Number(rec.job_id) === jobId)
    : null;
  if ((mockQ && mockQ.s === 'done') || histHit) {
    return { tone: 'done', label: t('queue.mock.done'), title: t('queue.mock.doneTip') };
  }
  if (mockQ && mockQ.s === 'run') {
    return { tone: 'run', label: t('queue.mock.run'), title: t('queue.mock.runTip') };
  }
  if (mockQ && mockQ.s === 'wait') {
    return { tone: 'wait', label: t('queue.mock.wait'), title: t('queue.mock.waitTip') };
  }
  return { tone: 'none', label: t('jobs.card.mock'), title: t('queue.mock.noneTip') };
}

export function isAtsOptimized(k) {
  if (isOpt(k)) return true;
  const st = atsStatusOfJob(k);
  return st.tone === 'done' || st.tone === 'review';
}

export function isDone(type, k) {
  if (type === 'ats') return isOpt(k);
  return qState(type, k) === 'done';
}

export function markJobDone(type, k, summary, extra) {
  if (!k) return;
  const q = qItemOf(type, k);
  const sid = Number(extra && extra.sessionId);
  const jid = Number(extra && extra.jobId);
  if (q) {
    q.s = 'done';
    q.t = q.t || Date.now();
    q.summary = summary || '';
    if (Number.isFinite(sid) && sid > 0) q.lastSessionId = sid;
    if (Number.isFinite(jid) && jid > 0 && !q.jobId) q.jobId = String(jid);
  } else {
    const entry = { k, s: 'done', t: Date.now(), summary: summary || '' };
    if (Number.isFinite(sid) && sid > 0) entry.lastSessionId = sid;
    if (Number.isFinite(jid) && jid > 0) entry.jobId = String(jid);
    state.que[type].unshift(entry);
  }
  persist(type);
}

function mockHistorySessionIdOf(it, j, infoId) {
  const directSid = Number(it && it.lastSessionId);
  if (Number.isFinite(directSid) && directSid > 0) return directSid;
  const list = (typeof hooks.mockHistoryItems === 'function' ? hooks.mockHistoryItems() : []) || [];
  if (!Array.isArray(list) || !list.length) return 0;
  const numericJobId = Number(infoId || 0);
  if (numericJobId > 0) {
    const byJob = list.find((rec) => rec && Number(rec.job_id) === numericJobId);
    if (byJob && Number(byJob.id) > 0) return Number(byJob.id);
  }
  const co = String((j && (j.c || j.company)) || '').trim().toLowerCase();
  const title = String((j && j.title) || '').trim().toLowerCase();
  if (co && title) {
    const byTitle = list.find((rec) => rec
      && String(rec.target_company || '').trim().toLowerCase() === co
      && String(rec.job_title || '').trim().toLowerCase() === title);
    if (byTitle && Number(byTitle.id) > 0) return Number(byTitle.id);
  }
  return 0;
}

export function persist(type) {
  lsSet(type === 'ats' ? K_ATS : K_MOCK, state.que[type]);
  paintBadges();
  if ($('#rows')) hooks.renderJobs();
  if (typeof hooks.renderRecPanel === 'function') hooks.renderRecPanel();
  if (typeof hooks.refreshJobDialog === 'function') hooks.refreshJobDialog();
}

export function qItemHTML(type, it, plain) {
  const j = findJob(it.k);
  if (!j) return '';
  const pil = it.s === 'done'
    ? '<span class="pil done"><i></i>' + esc(type === 'ats' ? t('jobs.card.atsDone') : t('jobs.card.mockDone')) + '</span>'
    : it.s === 'run'
      ? '<span class="pil run"><i></i>' + esc(type === 'ats' ? t('jobs.card.atsRun') : t('queue.mock.run')) + '</span>'
      : '<span class="pil wait"><i></i>' + esc(type === 'ats' ? t('jobs.card.atsWait') : t('jobs.card.mockWait')) + '</span>';
  const main = it.s === 'done'
    ? (type === 'ats' ? t('queue.viewResult') : t('queue.practiceAgain'))
    : it.s === 'run' ? t('queue.continue') : (type === 'ats' ? t('queue.startAts') : t('queue.startMock'));
  const dateStr = fmtDate(it.t || Date.now(), { month: 'short', day: 'numeric' });
  const infoId = resolveJobId(it.k, j, it);
  const mockSid = (type === 'mock' && it.s === 'done') ? mockHistorySessionIdOf(it, j, infoId) : 0;
  const isOff = isJobOffline(it.k, infoId, it);
  const deco2 = isOff && !plain;
  return '<div class="qit' + (deco2 ? ' off' : '') + '">'
    + tileLogoHTML(j)
    + '<div class="qmain">'
    + '<div class="jt">' + esc(j.title) + '</div>'
    + '<div class="jc">' + jobMetaLine(j) + '</div>'
    + '<div class="jmeta"><span class="m">' + esc(t('queue.addedOn', { date: dateStr })) + '</span>'
    + (j.payText ? '<span class="m pay">' + esc(j.payText) + '</span>' : '') + '</div>'
    + '</div>'
    + '<div class="qside">'
    + (type === 'mock' ? mockAtsPillHTML(it, j, isOff) : '')
    + pil
    + jobInfoBtnHTML(infoId, 'mini jinfo-btn')
    + (mockSid > 0 ? '<button type="button" class="mini" data-mock-history-id="' + esc(String(mockSid)) + '">' + esc(t('queue.viewReport')) + '</button>' : '')
    + (type === 'ats' && isOff ? similarJobBtnHTML({ jobId: infoId, title: j.title, company: j.c, cls: 'mini is-sim' }) : '')
    + '<button class="act ' + (type === 'ats' ? 'ats' : 'mock') + '" data-run="' + type + '" data-k="' + esc(it.k) + '"' + ((isOff && (it.s !== 'done' || type === 'mock')) ? ' disabled' : '') + '>' + esc(deco2 && it.s !== 'done' ? t('jobs.card.offline') : main) + '</button>'
    + '<button class="ico" data-del="' + type + '" data-k="' + esc(it.k) + '" aria-label="' + esc(t('ui.remove')) + '">' + IC.trash + '</button>'
    + '</div>'
    + (deco2 ? '<div class="offcut"><i></i><b>' + esc(it.s === 'done' ? t('queue.offlineCannotRerun') : t('queue.offlineCannotStart')) + '</b><i></i></div>' : '')
    + '</div>';
}

export function dItemHTML(type, it, plain) {
  const j = findJob(it.k);
  if (!j) return '';
  const dateStr = fmtDate(it.t || Date.now(), { month: 'short', day: 'numeric' });
  const label = type === 'ats' ? t('nav.ats') : t('nav.mock');
  const summary = it.summary || (type === 'ats' ? t('queue.summaryAts') : t('queue.summaryMock'));
  const infoId = resolveJobId(it.k, j, it);
  const mockSid = type === 'mock' ? mockHistorySessionIdOf(it, j, infoId) : 0;
  const isOff = isJobOffline(it.k, infoId, it);
  const deco2 = isOff && !plain;
  return '<div class="ditem' + (deco2 ? ' off' : '') + '">'
    + tileLogoHTML(j)
    + '<div class="qmain">'
    + '<div class="jt">' + esc(j.title) + '</div>'
    + '<div class="jc">' + jobMetaLine(j) + '</div>'
    + '<div class="dmeta">' + esc(label) + ' · ' + esc(dateStr) + ' · ' + esc(summary) + '</div>'
    + '</div>'
    + '<div class="dside">'
    + '<div class="dacts">'
    + (type === 'mock' ? mockAtsPillHTML(it, j, isOff) : '')
    + jobInfoBtnHTML(infoId, 'mini jinfo-btn')
    + (mockSid > 0 ? '<button class="mini" type="button" data-mock-history-id="' + esc(String(mockSid)) + '">' + esc(t('queue.viewReport')) + '</button>' : '')
    + (type === 'ats'
      ? (isOff
        ? similarJobBtnHTML({ jobId: infoId, title: j.title, company: j.c, cls: 'mini is-sim' })
        : '<button class="mini" type="button" data-ats-diag-k="' + esc(it.k) + '">' + esc(t('queue.openDiag')) + '</button>')
      : '')
    + '<button class="act ' + (type === 'ats' ? 'ats' : 'mock') + ' done" data-run="' + type + '" data-k="' + esc(it.k) + '"' + ((type === 'mock' && isOff) ? ' disabled' : '') + '>'
    + esc(type === 'ats' ? t('queue.viewCompare') : t('queue.practiceAgain')) + '</button>'
    + (type === 'mock' && !isOff ? '<button class="mini" data-rerun="' + type + '" data-k="' + esc(it.k) + '">' + esc(t('queue.rerun')) + '</button>' : '')
    + '<button class="ico" data-del="' + type + '" data-k="' + esc(it.k) + '" aria-label="' + esc(t('ui.remove')) + '">' + IC.trash + '</button>'
    + '</div>'
    + '</div>'
    + (deco2 ? '<div class="offcut"><i></i><b>' + esc(t('queue.offlineCannotRerun')) + '</b><i></i></div>' : '')
    + '</div>';
}

export function fitQueueHeight(type) {
  // ATS 与 AI Mock 队列均按文档流完整展开（配合每页 10 条分页），
  // 禁止再对 .qscroll 写内联 maxHeight（否则与 #atsBox overflow:hidden 冲突截断列表）。
  const sc = document.getElementById(type === 'ats' ? 'atsScroll' : 'mockScroll');
  if (sc && sc.style.maxHeight) sc.style.maxHeight = '';
}

function qSegHTML(type, c, tab) {
  const L = type === 'ats'
    ? { wait: t('queue.seg.waitAts'), done: t('queue.seg.doneAts') }
    : { wait: t('queue.seg.waitMock'), done: t('queue.seg.doneMock') };
  return [['all', t('queue.seg.all'), c.all], ['wait', L.wait, c.wait], ['done', L.done, c.done], ['off', t('queue.seg.off'), c.off]].map((x) => '<button type="button" class="qs' + (x[0] === 'off' ? ' qsoff' : '') + (tab === x[0] ? ' on' : '') + '" data-qseg="' + type + '" data-sg="' + x[0] + '">' + esc(x[1]) + ' <b>' + x[2] + '</b></button>').join('');
}

function queuePageTokens(pg, pages) {
  if (pages <= 7) {
    const all = [];
    for (let i = 1; i <= pages; i++) all.push(i);
    return all;
  }
  const out = [1];
  const lo = Math.max(2, pg - 1);
  const hi = Math.min(pages - 1, pg + 1);
  if (lo > 2) out.push('…');
  for (let i = lo; i <= hi; i++) out.push(i);
  if (hi < pages - 1) out.push('…');
  out.push(pages);
  return out;
}

function queuePagerHTML(type, pg, pages, total) {
  const start = (pg - 1) * QPER + 1;
  const end = Math.min(total, pg * QPER);
  const prevTxt = String(t('queue.pagerPrev') || '').replace(/^[‹›\s]+|[‹›\s]+$/g, '');
  const nextTxt = String(t('queue.pagerNext') || '').replace(/^[‹›\s]+|[‹›\s]+$/g, '');
  const prevSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
  const nextSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
  const nums = queuePageTokens(pg, pages).map((tok) => {
    if (tok === '…') return '<span class="qpg-ell" aria-hidden="true">…</span>';
    const active = tok === pg;
    return '<button type="button" class="qpg-num' + (active ? ' on' : '') + '"'
      + ' data-qpage="' + type + '" data-p="' + tok + '"'
      + (active ? ' aria-current="page"' : '') + '>' + tok + '</button>';
  }).join('');
  return '<div class="qpg-meta">'
    + '<span class="qpg-range">' + start + '–' + end + '</span>'
    + '<span class="qpg-info">' + t('queue.pagerInfo', { total, per: QPER }) + '</span>'
    + '</div>'
    + '<nav class="qbtns" aria-label="Pagination">'
    + '<button type="button" class="qpg-nav" data-qpage="' + type + '" data-pd="-1"' + (pg <= 1 ? ' disabled' : '') + '>' + prevSvg + '<span>' + esc(prevTxt) + '</span></button>'
    + '<span class="qpg-pages">' + nums + '</span>'
    + '<button type="button" class="qpg-nav" data-qpage="' + type + '" data-pd="1"' + (pg >= pages ? ' disabled' : '') + '><span>' + esc(nextTxt) + '</span>' + nextSvg + '</button>'
    + '</nav>';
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
  const pending = sortQueueByNewest(live.filter((it) => it.s !== 'done'));
  const done = sortQueueByNewest(live.filter((it) => it.s === 'done'));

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
    if (!pending.length && all.length) note = t('queue.note.waitEmpty', { done: type === 'ats' ? t('queue.seg.doneAts') : t('queue.seg.doneMock') });
  } else if (tab === 'done') {
    listEl.hidden = true;
    listEl.innerHTML = '';
    if (!done.length && !hasReports) note = t('queue.note.doneEmpty');
  } else if (tab === 'off') {
    listEl.hidden = true;
    listEl.innerHTML = '';
    if (!offShown.length) note = t('queue.note.offEmpty');
  } else {
    listEl.hidden = false;
    const waitLbl = type === 'ats' ? t('queue.seg.waitAts') : t('queue.seg.waitMock');
    listEl.innerHTML = pending.length
      ? '<div class="dsec" data-open="1"><div class="dhead phead">'
        + '<span class="seic wait"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/></svg></span>'
        + '<span class="secl">' + esc(waitLbl) + ' <b>' + pending.length + '</b>' + esc(t('view.ats.queueSuffix')) + '</span><span class="dline"></span></div>'
        + '<div class="dbody">' + pending.slice(0, QPER).map((it) => qItemHTML(type, it)).join('') + '</div>'
        + (pending.length > QPER ? '<button type="button" class="dmore" data-qseg="' + type + '" data-sg="wait">' + esc(t('queue.note.morePending', { n: pending.length - QPER, tab: waitLbl })) + '</button>' : '')
        + '</div>'
      : (type === 'mock' || live.length || offShown.length ? '' : '<div class="pend-empty">' + esc(t('queue.note.allWaitCleared')) + '</div>');
  }
  if (note) {
    listEl.hidden = false;
    listEl.innerHTML = '<div class="pend-empty">' + esc(note) + '</div>';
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
    if (ot) ot.textContent = (tab === 'off') ? '' : (oOpen[type] ? t('ui.collapse') : t('ui.expand'));
    if (on) on.textContent = offShown.length;
    offShown.sort((a, b) => (a.s === 'done' ? 1 : 0) - (b.s === 'done' ? 1 : 0) || ((Number(b && b.t) || 0) - (Number(a && a.t) || 0)));
    if (obody) {
      if (tab === 'off') {
        obody.innerHTML = offShown.slice(from, from + QPER).map((it) => (it.s === 'done' ? dItemHTML(type, it, true) : qItemHTML(type, it, true))).join('');
      } else {
        obody.innerHTML = offShown.slice(0, QPER).map((it) => (it.s === 'done' ? dItemHTML(type, it) : qItemHTML(type, it))).join('')
          + (offShown.length > QPER ? '<button type="button" class="dmore" data-qseg="' + type + '" data-sg="off">' + esc(t('queue.note.moreOff', { n: offShown.length - QPER })) + '</button>' : '');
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
    if (dt) dt.textContent = (tab === 'done') ? '' : (dOpen[type] ? t('ui.collapse') : t('ui.expand'));
    if (dn) dn.textContent = done.length;
    if (dbody) {
      const dRows = (tab === 'done') ? done.slice(from, from + QPER) : (dAll[type] ? done : done.slice(0, QPER));
      dbody.innerHTML = dRows.map((it) => dItemHTML(type, it)).join('');
      if (tab !== 'done' && !dAll[type] && done.length > QPER) {
        dbody.innerHTML += '<button class="dmore" type="button" data-dmore="' + type + '">' + esc(t('queue.expandAllDone', { n: done.length })) + '</button>';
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
      if (h3) h3.textContent = type === 'ats' ? t('view.ats.emptyTitle') : t('view.mock.emptyTitle');
      if (p) p.textContent = type === 'ats' ? t('view.ats.emptyDesc') : t('queue.emptyMockDesc');
    }
  } else if (pending.length === 0 && done.length === 0 && offShown.length === 0 && !note && !showReportsHere) {
    emptyEl.hidden = false;
    const h3 = $(type === 'ats' ? '#atsEmptyT' : '#mockEmpty h3');
    const p = $(type === 'ats' ? '#atsEmptyP' : '#mockEmpty p');
    if (h3) h3.textContent = t('queue.noMatchTitle');
    if (p) p.textContent = t('queue.noMatchDesc');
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
      pagerEl.innerHTML = queuePagerHTML(type, pg, pages, total);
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
const numericHealTried = new Set();

function rewriteKeyAcrossStores(oldKey, newKey, card) {
  if (!oldKey || !newKey || oldKey === newKey) return false;
  const meta = normalizeMetaObj(card, newKey);
  const realId = String((meta && meta.id) || (card && card.id) || '');
  let changed = false;

  ['ats', 'mock'].forEach((ty) => {
    const arr = state.que[ty] || [];
    if (!arr.some((it) => it && it.k === oldKey)) return;
    const next = [];
    let existingTarget = arr.find((it) => it && it.k !== oldKey && sameFavJob(it.k, newKey)) || null;
    arr.forEach((it) => {
      if (!it) return;
      if (it.k !== oldKey) {
        next.push(it);
        return;
      }
      changed = true;
      if (existingTarget) {
        if (it.s === 'done' && existingTarget.s !== 'done') {
          existingTarget.s = 'done';
          if (it.summary && !existingTarget.summary) existingTarget.summary = it.summary;
        }
        if (meta) {
          existingTarget.meta = Object.assign({}, meta, existingTarget.meta || {}, {
            id: existingTarget.meta?.id || meta.id,
            logo: existingTarget.meta?.logo || meta.logo,
            logoFallback: existingTarget.meta?.logoFallback || meta.logoFallback,
            city: existingTarget.meta?.city || meta.city,
          });
        }
        if (realId && !existingTarget.jobId) existingTarget.jobId = realId;
        return;
      }
      it.k = newKey;
      if (realId) it.jobId = realId;
      if (meta) it.meta = meta;
      existingTarget = it;
      next.push(it);
    });
    state.que[ty] = next;
    lsSet(ty === 'ats' ? K_ATS : K_MOCK, next);
  });

  if (state.saved.has(oldKey)) {
    state.saved.delete(oldKey);
    state.saved.add(newKey);
    lsSet(K_SAVED, Array.from(state.saved));
    changed = true;
  }
  if (state.opt.has(oldKey)) {
    state.opt.delete(oldKey);
    state.opt.add(newKey);
    lsSet(K_OPT, Array.from(state.opt));
    changed = true;
  }
  if (state.offJobs.has(oldKey)) {
    state.offJobs.delete(oldKey);
    state.offJobs.add(newKey);
    lsSet(K_OFF, Array.from(state.offJobs));
    changed = true;
  }
  if (state.mockDismissed.has(oldKey)) {
    state.mockDismissed.delete(oldKey);
    state.mockDismissed.add(newKey);
    lsSet(K_MOCK_DISMISSED, Array.from(state.mockDismissed));
    changed = true;
  }
  if (state.realAts && state.realAts[oldKey]) {
    if (!state.realAts[newKey]) state.realAts[newKey] = state.realAts[oldKey];
    delete state.realAts[oldKey];
    lsSet(K_REAL_ATS, state.realAts);
    changed = true;
  }
  return changed;
}

/* 自动修复历史遗留的纯数字 key（如旧版「为你推荐」写进队列/收藏的 "763172"）：
   优先用已加载岗位库/缓存同步替换，未命中时用 /api/jobs/:id 回填真实公司、岗位名与 Logo。 */
export function healNumericQueueKeys() {
  const numericKeys = new Set();
  ['ats', 'mock'].forEach((ty) => {
    (state.que[ty] || []).forEach((it) => {
      if (it && typeof it.k === 'string' && /^\d+$/.test(it.k.trim())) numericKeys.add(it.k.trim());
    });
  });
  state.saved.forEach((k) => { if (typeof k === 'string' && /^\d+$/.test(k.trim())) numericKeys.add(k.trim()); });
  state.opt.forEach((k) => { if (typeof k === 'string' && /^\d+$/.test(k.trim())) numericKeys.add(k.trim()); });
  Object.keys(state.realAts || {}).forEach((k) => { if (/^\d+$/.test(k.trim())) numericKeys.add(k.trim()); });
  if (!numericKeys.size) return false;

  let syncChanged = false;
  const needFetch = [];

  numericKeys.forEach((nk) => {
    let hit = jobByKeyOrId(nk);
    if (!hit) {
      const cards = Object.values(state.matchCards || {});
      hit = cards.find((c) => c && String(c.id) === nk && c.c && c.title && !c.pendingHydrate) || null;
    }
    if (hit && hit.c && hit.title) {
      const realKey = jobKey(hit);
      if (window.LXR && window.LXR.idByKey) window.LXR.idByKey.set(realKey, String(hit.id || nk));
      if (rewriteKeyAcrossStores(nk, realKey, hit)) syncChanged = true;
      return;
    }
    if (!numericHealTried.has(nk)) needFetch.push(nk);
  });

  if (syncChanged) {
    renderQueue('ats');
    renderQueue('mock');
    paintBadges();
    if (hooks.renderJobs) hooks.renderJobs();
    if (state.view === 'diag' && hooks.renderAtsWorkspace) hooks.renderAtsWorkspace();
  }

  if (needFetch.length && window.LXR && typeof window.LXR.jobDetail === 'function') {
    needFetch.slice(0, 8).forEach((nk) => {
      numericHealTried.add(nk);
      window.LXR.jobDetail(nk).then((detail) => {
        if (!detail) return;
        const co = String(detail.company || '').trim();
        const title = String(detail.title || '').trim();
        if (!co || !title) return;
        const card = {
          id: String(detail.id || nk),
          c: co,
          i: co.charAt(0).toUpperCase() || '?',
          title,
          city: String(detail.region || '').trim(),
          level: '',
          ind: '',
          payText: String(detail.salary_range || '').trim(),
          logo: String(detail.logo_url || '').trim(),
          logoFallback: String(detail.logo_fallback_url || '').trim(),
        };
        const realKey = jobKey(card);
        state.matchCards[realKey] = card;
        if (window.LXR && window.LXR.idByKey) window.LXR.idByKey.set(realKey, card.id);
        if (rewriteKeyAcrossStores(nk, realKey, card)) {
          renderQueue('ats');
          renderQueue('mock');
          paintBadges();
          if (hooks.renderJobs) hooks.renderJobs();
          if (state.view === 'diag' && hooks.renderAtsWorkspace) hooks.renderAtsWorkspace();
        }
      }).catch((err) => {
        if (err && (err.status === 404 || err.status === 410)) {
          markJobOffline(nk, Number(nk));
        }
      });
    });
  }
  return syncChanged;
}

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
    if (!co || co === '未知公司' || co === 'Unknown Company') continue;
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
