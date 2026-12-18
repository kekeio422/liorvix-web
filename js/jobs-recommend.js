// R-3b: "为你推荐" Top-30 panel inside #v-jobs (all states, skeleton, score & disclaimer).
import { state, hooks, jobIdOf, jobKey } from './state.js';
import { $, esc, go, companyMonogram, companyTone } from './ui.js';
import { inQueue, isSaved, isOpt } from './queue.js';
import { openSegPanel } from './resume-seg.js';
import { requireAuth } from './auth-modal.js';
import {
  activeRealResumeId, applyResumeContextPrefill, maybeAutoPrefillFromResume,
  markPrefillTouched, resetPrefillFlag,
} from './jobs-prefill.js';

export { maybeAutoPrefillFromResume, markPrefillTouched };

const DEFAULT_DISCLAIMER = '按简历硬条件估算，非录用概率';
const DEFAULT_SCOPE_NOTE = '按简历全市场估算 Top30，不受当前列表筛选条件影响';

let recOpen = false;
let recLoading = false;
let recError = null;
let recData = null;
let recAbort = null;

export function isRecommendationsOpen() {
  return recOpen;
}

export function resetPrefillRuntime() {
  resetPrefillFlag();
  recOpen = false;
  recLoading = false;
  recError = null;
  recData = null;
  if (recAbort) {
    try { recAbort.abort(); } catch (e) {}
    recAbort = null;
  }
  syncRecVisibility();
}

export function syncRecVisibility() {
  const panel = $('#recPanel');
  const rows = $('#rows');
  const empty = $('#jempty');
  const err = $('#jerror');
  const more = $('#lxrMore');
  const foot = document.querySelector('#v-jobs .bfoot');
  const btn = $('#btnForYou');
  const tabAll = $('#tabAll');
  const fav = $('#btnFavorites');

  if (panel) panel.hidden = !recOpen;
  if (rows) rows.hidden = recOpen;
  if (recOpen) {
    if (empty) empty.hidden = true;
    if (err) err.hidden = true;
    if (more) more.hidden = true;
  }
  if (foot) foot.hidden = recOpen;
  if (btn) {
    btn.classList.toggle('on', recOpen);
    btn.setAttribute('aria-pressed', recOpen ? 'true' : 'false');
    btn.setAttribute('aria-selected', recOpen ? 'true' : 'false');
  }
  if (tabAll) {
    const on = !recOpen && state.S.tab === 'all';
    tabAll.classList.toggle('on', on);
    tabAll.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  if (fav) {
    const on = !recOpen && state.S.tab === 'saved';
    fav.classList.toggle('on', on);
    fav.setAttribute('aria-pressed', on ? 'true' : 'false');
    fav.setAttribute('aria-selected', on ? 'true' : 'false');
  }
}

export function closeRecommendations(skipRender) {
  if (!recOpen) {
    syncRecVisibility();
    return;
  }
  recOpen = false;
  syncRecVisibility();
  if (!skipRender && hooks.renderJobs) hooks.renderJobs();
}

function recLogoHTML(j) {
  const src = String(j.logo || '');
  const mono = companyMonogram(j.c || j.i || '?');
  const tone = companyTone(j.c || j.i || '');
  return '<div class="tile' + (src ? ' has-img ok' : '') + '" aria-hidden="true">'
    + '<span class="tmono t' + tone + '">' + esc(mono) + '</span>'
    + (src ? '<img class="timg ok" src="' + esc(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '')
    + '</div>';
}

function recSkeletonHTML() {
  const cards = [0, 1, 2, 3].map(() => (
    '<div class="rec-skel" aria-hidden="true">'
    + '<div class="rec-skel-bar w1"></div>'
    + '<div class="rec-skel-bar w2"></div>'
    + '<div class="rec-skel-bar w3"></div>'
    + '</div>'
  )).join('');
  return '<div class="rec-head">'
    + '<div><h3>为你推荐 · 正在按简历估算全市场 Top30…</h3>'
    + '<p class="rec-sub">' + DEFAULT_SCOPE_NOTE + '</p></div>'
    + '<button class="btn-ghost" type="button" data-rec-back>返回相关岗位</button>'
    + '</div><div class="rec-list">' + cards + '</div>';
}

function recEmptyStateHTML(title, body, ctaHtml) {
  return '<div class="rec-head">'
    + '<div><h3>为你推荐</h3><p class="rec-sub">' + DEFAULT_SCOPE_NOTE + '</p></div>'
    + '<button class="btn-ghost" type="button" data-rec-back>返回相关岗位</button>'
    + '</div>'
    + '<div class="rec-empty">'
    + '<h4>' + esc(title) + '</h4>'
    + '<p>' + esc(body) + '</p>'
    + '<div class="rec-empty-acts">' + (ctaHtml || '')
    + '<button class="btn-ghost" type="button" data-rec-back>返回相关岗位</button>'
    + '</div></div>';
}

function recKeyOf(j) {
  if (!j) return '';
  if (j.k && String(j.k).indexOf('|') > -1) return String(j.k);
  if (j.c && j.title) return jobKey(j);
  return String(j.k || j.id || '');
}

function recCardHTML(j, showScore) {
  const r = j.rec || {};
  const rank = r.rank || '';
  const score = (showScore && typeof r.display_score === 'number') ? Math.round(r.display_score) : null;
  const reasons = Array.isArray(r.reasons) ? r.reasons.slice(0, 2) : [];
  const gap = typeof r.gap === 'string' && r.gap.trim() ? r.gap.trim() : '';
  const k = recKeyOf(j);
  const jid = jobIdOf(j);
  if (k && j) {
    state.matchCards[k] = j;
    if (jid && window.LXR && window.LXR.idByKey) window.LXR.idByKey.set(k, jid);
  }
  const sv = isSaved(k);
  const od = isOpt(k);
  const atsQueued = inQueue('ats', k);
  const mockQueued = inQueue('mock', k);

  const metaBits = [];
  if (j.city && j.city !== '—') metaBits.push(j.city);
  if (j.kind) metaBits.push(j.kind);
  if (j.level) metaBits.push(j.level);
  if (j.pay > 0 && j.payText && j.payText !== '面议') metaBits.push(j.payText);

  return '<article class="rec-card" data-open="' + esc(jid) + '" tabindex="0">'
    + '<div class="rec-top">'
    + recLogoHTML(j)
    + '<div class="rec-main">'
    + '<div class="rec-titleline">'
    + (rank ? '<span class="rec-rank">#' + esc(String(rank)) + '</span>' : '')
    + '<h4 class="rec-title">' + esc(j.title) + '</h4>'
    + '</div>'
    + '<div class="rec-co">' + esc(j.c)
    + (metaBits.length ? ' <span>· ' + esc(metaBits.join(' · ')) + '</span>' : '') + '</div>'
    + '</div>'
    + (score !== null
      ? '<div class="rec-score" title="' + esc(DEFAULT_DISCLAIMER) + '"><b>' + score + '</b><span>推荐分</span></div>'
      : '')
    + '</div>'
    + (reasons.length
      ? '<ul class="rec-reasons">' + reasons.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul>'
      : '')
    + (gap ? '<div class="rec-gap"><span>提醒：</span>' + esc(gap) + '</div>' : '')
    + '<div class="rec-acts">'
    + '<button type="button" class="btn-ghost" data-view="' + esc(jid) + '">查看详情</button>'
    + '<button type="button" class="btn-ghost' + (sv ? ' on' : '') + '" data-save="' + esc(k) + '"' + (jid ? ' data-save-id="' + esc(jid) + '"' : '') + '>' + (sv ? '已收藏' : '收藏') + '</button>'
    + '<button type="button" class="btn-ghost' + (od ? ' done' : '') + '" data-ats="' + esc(k) + '">' + (od ? '已优化' : atsQueued ? '待优化' : 'ATS 优化') + '</button>'
    + '<button type="button" class="btn-ghost" data-mock="' + esc(k) + '">' + (mockQueued ? '待模拟' : 'AI Mock') + '</button>'
    + '</div>'
    + '</article>';
}

export function renderRecommendationsPanel() {
  const panel = $('#recPanel');
  if (!panel) return;
  syncRecVisibility();
  if (!recOpen) return;

  if (recLoading) { panel.innerHTML = recSkeletonHTML(); return; }
  if (recError) {
    panel.innerHTML = recEmptyStateHTML('推荐暂时加载失败', recError, '<button class="btn-lime" type="button" data-rec-retry>重试</button>');
    return;
  }
  const data = recData;
  if (!data) { panel.innerHTML = recSkeletonHTML(); return; }
  const meta = data.meta || {};
  const status = data.status || 'ready';

  if (status === 'no_resume') {
    panel.innerHTML = recEmptyStateHTML(
      '先上传一份简历',
      '上传并确认求职画像后，系统会基于你的硬条件与目标岗位生成免费的全市场 Top30 推荐。',
      '<button class="btn-lime" type="button" data-go="resume">去上传简历</button>',
    );
    return;
  }
  if (status === 'parsing') {
    panel.innerHTML = recEmptyStateHTML(
      '简历正在解析中',
      '请稍等片刻，解析完成后即可查看为你推荐的岗位。',
      '<button class="btn-lime" type="button" data-rec-retry>重新检查</button>',
    );
    return;
  }
  if (status === 'needs_confirmation') {
    const rid = meta.resumeId || activeRealResumeId();
    panel.innerHTML = recEmptyStateHTML(
      '先确认你的求职画像',
      '确认求职阶段、目标地区与岗位方向后，推荐结果才能按你的真实条件过滤不匹配岗位。',
      '<button class="btn-lime" type="button" data-rec-confirm="' + esc(String(rid || '')) + '">去确认求职画像</button>',
    );
    return;
  }
  if (status === 'disabled' || status === 'market_unavailable') {
    panel.innerHTML = recEmptyStateHTML(
      status === 'disabled' ? '为你推荐暂未开放' : '当前目标市场暂未开放推荐分',
      meta.reason || '该市场暂只保留「相关岗位」列表与筛选排序，你可以继续使用上方筛选条件查找最新岗位。',
      '',
    );
    return;
  }
  const items = Array.isArray(data.items) ? data.items : [];
  if (status === 'no_candidates' || !items.length) {
    panel.innerHTML = recEmptyStateHTML(
      '暂无完全符合当前硬条件的推荐岗位',
      '系统不会把不满足地区或职级条件的岗位硬塞进 Top30。建议先在相关岗位中放宽条件查看。',
      '<button class="btn-lime" type="button" data-rec-refresh>重新估算</button>',
    );
    return;
  }

  const showScore = meta.showScore !== false;
  const disclaimer = meta.disclaimer || DEFAULT_DISCLAIMER;
  const scopeNote = meta.scopeNote || DEFAULT_SCOPE_NOTE;
  const cacheTag = meta.cached ? '<span class="rec-badge">已命中 6h 缓存</span>' : '';

  panel.innerHTML = '<div class="rec-head">'
    + '<div>'
    + '<div class="rec-headline"><h3>为你推荐 Top ' + items.length + '</h3>' + cacheTag + '</div>'
    + '<p class="rec-sub">' + esc(scopeNote) + ' · ' + esc(disclaimer) + '</p>'
    + '</div>'
    + '<div class="rec-hacts">'
    + '<button class="btn-ghost" type="button" data-rec-refresh>刷新推荐</button>'
    + '<button class="btn-ghost" type="button" data-rec-back>返回相关岗位</button>'
    + '</div>'
    + '</div>'
    + '<div class="rec-list">' + items.map((item) => recCardHTML(item, showScore)).join('') + '</div>';
}

export function openRecommendations(options) {
  const refresh = Boolean(options && options.refresh);
  requireAuth({ type: 'recommendations' }, '登录后即可根据你的简历查看全市场为你推荐岗位', () => {
    if (state.view !== 'jobs') go('jobs');
    recOpen = true;
    recLoading = true;
    recError = null;
    if (recAbort) { try { recAbort.abort(); } catch (e) {} }
    recAbort = typeof AbortController === 'function' ? new AbortController() : null;
    renderRecommendationsPanel();

    if (!window.LXR || typeof window.LXR.jobRecommendations !== 'function') {
      recLoading = false;
      recError = '推荐服务暂不可用，请刷新页面后重试';
      renderRecommendationsPanel();
      return;
    }

    const rid = activeRealResumeId(options && options.resumeId);
    window.LXR.jobRecommendations(rid, { refresh, signal: recAbort ? recAbort.signal : undefined })
      .then((res) => {
        recLoading = false;
        recData = res;
        if (res && Array.isArray(res.items) && res.items.length) {
          res.items.forEach((j) => {
            const rk = recKeyOf(j);
            if (!rk) return;
            state.matchCards[rk] = j;
            if (j.id && window.LXR && window.LXR.idByKey) window.LXR.idByKey.set(rk, j.id);
          });
        }
        renderRecommendationsPanel();
      })
      .catch((err) => {
        if (err && err.name === 'AbortError') return;
        recLoading = false;
        recError = (err && err.message) || '网络异常，无法加载推荐结果';
        renderRecommendationsPanel();
      });
  });
}

export function handleRecClick(e) {
  if (e.target.closest('[data-rec-open]')) {
    if (recOpen) closeRecommendations();
    else openRecommendations();
    return true;
  }
  if (e.target.closest('[data-rec-back]')) { closeRecommendations(); return true; }
  if (e.target.closest('[data-rec-retry]')) { openRecommendations({ refresh: false }); return true; }
  if (e.target.closest('[data-rec-refresh]')) { openRecommendations({ refresh: true }); return true; }
  const confirmBtn = e.target.closest('[data-rec-confirm]');
  if (confirmBtn) {
    const rid = confirmBtn.dataset.recConfirm;
    closeRecommendations(true);
    go('resume');
    if (rid) openSegPanel(rid);
    return true;
  }
  const rjobs = e.target.closest('[data-rjobs]');
  if (rjobs) {
    const rid = rjobs.dataset.rjobs;
    go('jobs');
    applyResumeContextPrefill(rid, { force: true, silent: false, onApplied: () => closeRecommendations(true) });
    return true;
  }
  return false;
}
