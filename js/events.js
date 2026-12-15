// Global click, input, keyboard, scroll, and modal event bindings for the workspace.
import {
  state, K_SET, K_REAL_ATS, K_RES_CUR, PER, PPL, lsGet, lsSet, resById, isGuestSession,
} from './state.js';
import { $, $$, go, toast, renderPoints, applyMini, syncSearchUI } from './ui.js';
import { requireAuth, openAuthModal, closeAuthModal } from './auth-modal.js';
import {
  dOpen, dAll, oOpen, qTab, qPage, isDone, qItemOf, persist, toggleSaved, renderQueue,
} from './queue.js';
import {
  openAsk, closeAsk, openDel, closeDel, confirmDel, doRemove,
  onAskNow, onAskLater, openClear, closeClear, confirmClear,
} from './queue-modals.js';
import {
  jobFiltered, setVisa, syncRange, renderFilterBody, toggleFilter,
  openFilters, closeFilters, clearFilters, getPopFor, setPopFor, applyServerFilters,
} from './filters.js';
import { renderJobs, loadMoreJobs, toggleFold } from './jobs.js';
import { getJobCtx, jdFocusables, openJob, closeJob, reloadJobDetail } from './detail.js';
import {
  getAtsOpt, startOpt, saveRealOpt, toggleChange, openRunner, cancelRealOpt, runAtsScore, exportCurrentAts,
} from './ats.js';
import { closeDirty, keepOrigOpt, requestExit, discardOpt } from './ats-exit.js';
import { handleAtsWorkspaceClick } from './ats-workspace.js';
import { handleAtsDashClick } from './ats-dashboard.js';
import {
  getRealInterview, openRealInterview, closeRealInterview, sendRealAnswer, endRealInterview,
  clickAskButton, pressAskButton, releaseAskButton,
  interruptInterviewer, toggleMockMute, nextGauntletRound,
  toggleInterviewCam, toggleInterviewPause, skipCurrentQuestion, toggleInterviewChat,
} from './mock.js';
import { handleMockSetupClick } from './mock-setup.js';
import {
  setResFilter, renderRes, openPv, closePv, getPvCtx, closeFm, pickFmFolder, confirmFmOk,
  askFolderNew, askFolderRename, askFolderDel, askResMove, askResRename, askResDel, initFolderDrag,
} from './resume.js';
import { openSegPanel, handleSegPanelClick } from './resume-seg.js';
import { upRun } from './me.js';
import {
  startMatch, cancelMatch, explainMatchPending, toggleMatchFilter,
  toggleMatchBreakdown, setMatchLimit, matchToggleSave, matchQueue,
  toggleMatchSelect, clearMatchSelection, startBatchMatch, submitMatchFeedback,
} from './match.js';

function closeFloating() {
  const pop = $('#pop'), sp = $('#sortPop');
  if (pop && pop.classList.contains('on')) pop.classList.remove('on');
  if (sp && sp.classList.contains('on')) sp.classList.remove('on');
  setPopFor(null);
}

function handleMainClick(e) {
  const S = state.S, offJobs = state.offJobs;
  const qseg = e.target.closest('[data-qseg]');
  if (qseg) {
    const qt = qseg.dataset.qseg, sg = qseg.dataset.sg;
    if (qTab[qt] !== sg) { qTab[qt] = sg; renderQueue(qt); }
    const sc = document.getElementById(qt === 'ats' ? 'atsScroll' : 'mockScroll');
    if (sc) sc.scrollTop = 0;
    return;
  }
  if (e.target.closest('#visaFriendly')) { setVisa(S.sponsor !== 'yes'); return; }
  if (e.target.closest('#fEdit')) { openFilters(); return; }
  if (e.target.closest('#fMore')) { S.chipsAll = !S.chipsAll; renderJobs(); return; }
  if (e.target.closest('[data-morecountry]')) { S.moreCountry = !S.moreCountry; renderFilterBody(); return; }
  if (e.target.closest('#autoEdit')) {
    const btn = document.querySelector('[data-fd="function"]');
    if (btn) btn.click(); else openFilters();
    return;
  }
  if (e.target.closest('#autoClear')) { clearFilters(); toast('已清空筛选，回到全部岗位'); return; }
  const frmChip = e.target.closest('[data-frm]');
  if (frmChip) { toggleFilter(frmChip.dataset.frm, frmChip.dataset.fv); return; }
  const fOpt = e.target.closest('[data-fs]');
  if (fOpt) { if (!fOpt.disabled) toggleFilter(fOpt.dataset.fs, fOpt.dataset.fv); return; }
  if (e.target.closest('[data-loose]')) { toggleFilter('loose'); return; }
  if (e.target.closest('#fDone')) { closeFilters(); return; }
  if (e.target.closest('[data-fclose]')) { closeFilters(); return; }
  if (e.target.closest('#fClear')) { clearFilters(true); return; }
  const qpg = e.target.closest('[data-qpage]');
  if (qpg) {
    const pt = qpg.dataset.qpage, pd = parseInt(qpg.dataset.pd, 10) || 0;
    const sg2 = qTab[pt] || 'wait';
    qPage[pt][sg2] = (qPage[pt][sg2] || 1) + pd;
    renderQueue(pt);
    const sc2 = document.getElementById(pt === 'ats' ? 'atsScroll' : 'mockScroll');
    if (sc2) sc2.scrollTop = 0;
    return;
  }
  if (handleAtsWorkspaceClick(e)) return;
  if (handleAtsDashClick(e)) return;
  if (handleMockSetupClick(e)) return;
  if (e.target.closest('[data-ats-cancel]')) { cancelRealOpt(); return; }
  if (e.target.closest('[data-ats-score]')) { runAtsScore(); return; }
  const atsExp = e.target.closest('[data-ats-export]');
  if (atsExp) { exportCurrentAts(atsExp.dataset.atsExport); return; }
  const cvt = e.target.closest('[data-cvh]');
  if (cvt) { toggleChange(parseInt(cvt.dataset.cvh, 10)); return; }
  if (e.target.closest('[data-dvclose]')) { closeDirty(); return; }
  if (e.target.closest('[data-dvkeep]')) { keepOrigOpt(); return; }
  if (e.target.closest('[data-dvsave]')) { closeDirty(); if (getAtsOpt() && getAtsOpt().real) saveRealOpt(); return; }
  if (e.target.closest('[data-cvdiscard]')) { discardOpt(); return; }
  if (e.target.closest('[data-cvsave]')) { if (getAtsOpt() && getAtsOpt().real) saveRealOpt(); return; }
  const t = e.target.closest('[data-go]');
  if (t) { e.preventDefault(); go(t.dataset.go); return; }

  const mstart = e.target.closest('[data-mstart]');
  if (mstart) {
    if (!mstart.disabled) {
      requireAuth({ type: 'match' }, '登录后即可根据你的简历与求职意向进行 AI 选岗', () => {
        startMatch();
      });
    }
    return;
  }
  if (e.target.closest('[data-mcancel]')) { cancelMatch(); return; }
  const mexpl = e.target.closest('[data-mexplain]');
  if (mexpl) { if (!mexpl.disabled) explainMatchPending(); return; }
  if (e.target.closest('[data-mretry]')) { startMatch({ refresh: true }); return; }
  const mf = e.target.closest('[data-mf]');
  if (mf) { toggleMatchFilter(mf.dataset.mf, mf.dataset.mv); return; }
  const mbrk = e.target.closest('[data-mbrk]');
  if (mbrk) { toggleMatchBreakdown(mbrk.dataset.mbrk); return; }
  const mfav = e.target.closest('[data-mfav]');
  if (mfav) { matchToggleSave(mfav); return; }
  const mats = e.target.closest('[data-mats]');
  if (mats) { matchQueue('ats', mats); return; }
  const mgoAts = e.target.closest('[data-mgo-ats]');
  if (mgoAts) { matchQueue('ats', mgoAts, true); return; }
  const mmock = e.target.closest('[data-mmock]');
  if (mmock) { matchQueue('mock', mmock); return; }
  const mopen = e.target.closest('[data-mopen]');
  if (mopen) { openJob(mopen.dataset.mopen, mopen); return; }
  const mfb = e.target.closest('[data-mfb]');
  if (mfb) { submitMatchFeedback(mfb); return; }
  if (e.target.closest('[data-mbatch-clear]')) { clearMatchSelection(); return; }
  if (e.target.closest('[data-mbatch-run]')) { startBatchMatch(); return; }
  const msel = e.target.closest('[data-msel]');
  if (msel) { toggleMatchSelect(msel.dataset.msel); return; }

  const guestUnlock = e.target.closest('[data-guest-unlock]');
  if (guestUnlock) {
    requireAuth({ type: 'jobs_more' }, '登录后即可浏览全部在招岗位，解锁不限量翻页与精准筛选');
    return;
  }

  const more = e.target.closest('[data-more]');
  if (more) {
    if (more.disabled) return;
    more.disabled = true;
    more.textContent = '加载中…';
    loadMoreJobs().then((res) => {
      if (res && res.guestCapped) {
        requireAuth({ type: 'jobs_more' }, '已达游客 20 条预览上限，登录后即可解锁全部岗位');
        renderJobs();
        return;
      }
      if (!res || !res.added) toast('没有更多岗位了');
      renderJobs();
    }).catch(() => {
      toast('加载失败，请重试');
      renderJobs();
    });
    return;
  }

  const fold = e.target.closest('[data-fold-co]');
  if (fold) { toggleFold(fold.dataset.foldCo, fold, false); return; }
  const foldClose = e.target.closest('[data-fold-close]');
  if (foldClose) { toggleFold(foldClose.dataset.foldClose, foldClose, true); return; }

  const guestLogin = e.target.closest('#guestLogin');
  if (guestLogin) {
    requireAuth({ type: 'resume' }, '登录后即可上传简历并按求职方向精准匹配岗位', () => {
      go('resume');
    });
    return;
  }

  const save = e.target.closest('[data-save]');
  if (save) {
    const sk = save.dataset.save;
    requireAuth({ type: 'save', k: sk }, '登录后即可跨设备收藏岗位并同步申请进度', () => {
      toggleSaved(sk);
    });
    return;
  }

  const ats = e.target.closest('[data-ats]');
  if (ats) {
    const ak = ats.dataset.ats;
    if (offJobs.has(ak) && !ats.classList.contains('done')) { toast('该岗位已下线，不能再做 ATS 优化'); return; }
    requireAuth({ type: 'ats', k: ak }, '登录后即可针对该岗位生成 ATS 简历优化方案', () => {
      if (ats.classList.contains('done')) { go('ats'); openRunner('ats', ak); }
      else openAsk('ats', ak);
    });
    return;
  }

  const mck = e.target.closest('[data-mock]');
  if (mck) {
    const mk = mck.dataset.mock;
    if (offJobs.has(mk) && !isDone('mock', mk)) { toast('该岗位已下线，不能再做 AI Mock'); return; }
    requireAuth({ type: 'mock', k: mk }, '登录后即可开始该岗位的 AI 模拟面试', () => {
      if (isDone('mock', mk)) { go('mock'); openRunner('mock', mk); }
      else openAsk('mock', mk);
    });
    return;
  }

  if (e.target.closest('[data-jdclose]')) { closeJob(); return; }
  if (e.target.closest('[data-jdretry]')) { reloadJobDetail(); return; }
  if (e.target.closest('[data-jdsave]')) {
    const ctxS = getJobCtx();
    if (!ctxS || !ctxS.k) return;
    requireAuth({ type: 'save', k: ctxS.k, id: ctxS.id }, '登录后即可收藏该岗位并同步到多设备', () => {
      toggleSaved(ctxS.k, (next) => {
        const btn = $('#jobDlg [data-jdsave]');
        if (!btn) return;
        btn.classList.toggle('on', next);
        btn.setAttribute('aria-pressed', next ? 'true' : 'false');
        const lbl = btn.querySelector('span');
        if (lbl) lbl.textContent = next ? '已收藏' : '收藏';
      }, ctxS.id);
    });
    return;
  }
  if (e.target.closest('[data-jdapply]')) {
    const ctxA = getJobCtx();
    if (!ctxA) return;
    const popup = window.open('/api/jobs/' + encodeURIComponent(ctxA.id) + '/open', '_blank');
    if (popup) { try { popup.opener = null; } catch (err) {} }
    else toast('浏览器拦截了新窗口，请允许弹窗后重试');
    return;
  }
  if (e.target.closest('[data-jdats]')) {
    const ctxT = getJobCtx();
    if (!ctxT || !ctxT.k) return;
    const jdAtsK = ctxT.k;
    closeJob();
    requireAuth({ type: 'ats', k: jdAtsK }, '登录后即可针对该岗位生成 ATS 简历优化方案', () => {
      if (isDone('ats', jdAtsK)) { go('ats'); openRunner('ats', jdAtsK); }
      else openAsk('ats', jdAtsK);
    });
    return;
  }
  if (e.target.closest('[data-jdmock]')) {
    const ctxM = getJobCtx();
    if (!ctxM || !ctxM.k) return;
    const jdMockK = ctxM.k;
    closeJob();
    requireAuth({ type: 'mock', k: jdMockK }, '登录后即可开始该岗位的 AI 模拟面试', () => {
      if (isDone('mock', jdMockK)) { go('mock'); openRunner('mock', jdMockK); }
      else openAsk('mock', jdMockK);
    });
    return;
  }
  if (e.target.closest('[data-jdresume]')) { closeJob(); go('resume'); return; }
  const jdCoToggle = e.target.closest('[data-jdco-toggle]');
  if (jdCoToggle) {
    const prose = jdCoToggle.closest('.jdco-prose');
    if (prose) {
      const next = !prose.classList.contains('is-expanded');
      prose.classList.toggle('is-expanded', next);
      jdCoToggle.setAttribute('aria-expanded', next ? 'true' : 'false');
      jdCoToggle.textContent = next ? '收起介绍' : '展开完整介绍';
    }
    return;
  }
  const jdCompanyJobs = e.target.closest('[data-jdcompany-jobs]');
  if (jdCompanyJobs) {
    const company = String(jdCompanyJobs.getAttribute('data-jdcompany-jobs') || '').trim();
    if (!company) return;
    closeJob(true);
    state.S.tab = 'all';
    state.S.q = company;
    state.S.page = 1;
    const qi = $('#q');
    if (qi) {
      qi.value = company;
      try { qi.focus({ preventScroll: true }); } catch (err) {}
    }
    syncSearchUI();
    if (window.LXR && window.LXR.filterJobs) applyServerFilters();
    else renderJobs();
    const vj = $('#v-jobs');
    if (vj) window.scrollTo({ top: Math.max(0, vj.offsetTop - 24), behavior: 'smooth' });
    toast('已筛选「' + company + '」在招岗位');
    return;
  }
  const jdSim = e.target.closest('[data-jdsim]');
  if (jdSim) {
    const ctxSim = getJobCtx();
    openJob(jdSim.dataset.jdsim, (ctxSim ? ctxSim.trigger : null) || jdSim);
    return;
  }
  const openCard = e.target.closest('[data-open]');
  if (openCard && openCard.dataset.open && !e.target.closest('button,a')) {
    openJob(openCard.dataset.open, openCard);
    return;
  }

  const pgBtn = e.target.closest('#pager [data-pg]');
  if (pgBtn && !pgBtn.disabled) {
    const pv = pgBtn.dataset.pg;
    const totalP = Math.max(1, Math.ceil(jobFiltered().length / PER));
    if (pv === 'prev') S.page = Math.max(1, S.page - 1);
    else if (pv === 'next') S.page = Math.min(totalP, S.page + 1);
    else S.page = Math.max(1, Math.min(totalP, parseInt(pv, 10) || 1));
    renderJobs();
    const vj = $('#v-jobs');
    if (vj) window.scrollTo({ top: vj.offsetTop - 24, behavior: 'smooth' });
    return;
  }

  const seg = e.target.closest('#seg button');
  if (seg) {
    const nextTab = seg.dataset.tab;
    if (nextTab !== 'all' && isGuestSession()) {
      requireAuth({ type: 'view', view: 'jobs' }, '登录后即可查看你的收藏与已优化岗位');
      return;
    }
    S.tab = nextTab;
    renderJobs();
    return;
  }

  const run = e.target.closest('[data-run]');
  if (run) {
    const rt = run.dataset.run, rk = run.dataset.k;
    if (offJobs.has(rk) && !isDone(rt, rk)) { toast('该岗位已下线，这个入口暂时不可用'); return; }
    if (rt === 'ats') {
      if (isDone('ats', rk)) { go('ats'); openRunner('ats', rk); }
      else startOpt(rk);
    } else {
      go('mock'); openRunner('mock', rk);
    }
    renderJobs();
    return;
  }

  const del = e.target.closest('[data-del]');
  if (del) {
    const dtype = del.dataset.del, dk = del.dataset.k;
    if (isDone(dtype, dk)) { openDel(dtype, dk); return; }
    doRemove(dtype, dk, false);
    return;
  }

  const dtg = e.target.closest('[data-dtoggle]');
  if (dtg) { const dty = dtg.dataset.dtoggle; dOpen[dty] = !dOpen[dty]; renderQueue(dty); return; }
  const otg = e.target.closest('[data-otoggle]');
  if (otg) { const oty = otg.dataset.otoggle; oOpen[oty] = !oOpen[oty]; renderQueue(oty); return; }
  const dmo = e.target.closest('[data-dmore]');
  if (dmo) { dAll[dmo.dataset.dmore] = true; renderQueue(dmo.dataset.dmore); return; }

  const rr = e.target.closest('[data-rerun]');
  if (rr) {
    const rrT = rr.dataset.rerun, rrK = rr.dataset.k;
    if (offJobs.has(rrK)) { toast('该岗位已下线，不能再重跑'); return; }
    if (rrT === 'mock') { go('mock'); openRunner('mock', rrK); return; }
    if (rrT === 'ats') {
      if (state.realAts[rrK]) { delete state.realAts[rrK]; lsSet(K_REAL_ATS, state.realAts); }
      const qa = qItemOf('ats', rrK); if (qa) qa.s = 'wait';
      persist('ats');
      startOpt(rrK);
    }
    return;
  }

  const back = e.target.closest('[data-back]');
  if (back) { requestExit(back.dataset.back); return; }

  const ppg = e.target.closest('#ptsPager [data-ppg]');
  if (ppg && !ppg.disabled) {
    const tp = Math.max(1, Math.ceil(state.plog.length / PPL));
    const pv = ppg.dataset.ppg;
    if (pv === 'prev') state.pLogPage = Math.max(1, state.pLogPage - 1);
    else if (pv === 'next') state.pLogPage = Math.min(tp, state.pLogPage + 1);
    else state.pLogPage = Math.max(1, Math.min(tp, parseInt(pv, 10) || 1));
    renderPoints();
    return;
  }

  if (e.target.closest('[data-delclose]')) { closeDel(); return; }
  if (e.target.closest('[data-delok]')) { confirmDel(); return; }

  const riStart = e.target.closest('[data-ristart]');
  if (riStart) { openRealInterview(riStart.dataset.ristart || riStart.dataset.k || state.runCtx.mock); return; }
  if (e.target.closest('[data-riclose]')) { closeRealInterview(); return; }
  if (e.target.closest('[data-riagain]')) {
    const curRi = getRealInterview();
    const riK = curRi && curRi.k ? curRi.k : null;
    closeRealInterview();
    if (riK) openRealInterview(riK);
    return;
  }
  if (e.target.closest('#riSend')) { sendRealAnswer(); return; }
  if (e.target.closest('[data-ri-commit]')) { commitVoiceAnswer(); return; }
  if (e.target.closest('[data-ri-interrupt]')) { interruptInterviewer(); return; }
  if (e.target.closest('[data-ri-mute]')) { toggleMockMute(); return; }
  if (e.target.closest('[data-ri-nextround]')) { nextGauntletRound(); return; }
  if (e.target.closest('[data-riend]')) { endRealInterview(); return; }

  const swl = e.target.closest('[data-sw]');
  if (swl) {
    if (swl.id === 'swVisaOnly') { setVisa(S.sponsor !== 'yes'); return; }
    if (swl.disabled || swl.hasAttribute('data-soon')) return;
    swl.classList.toggle('on');
    if (swl.hasAttribute('aria-pressed')) swl.setAttribute('aria-pressed', swl.classList.contains('on') ? 'true' : 'false');
    if (swl.dataset.set) {
      const cfg = lsGet(K_SET, null) || {};
      cfg[swl.dataset.set] = swl.classList.contains('on');
      lsSet(K_SET, cfg);
    }
    return;
  }

  const sortB = e.target.closest('#sortPop button[data-sort]');
  if (sortB) { S.sort = sortB.dataset.sort; $('#sortPop').classList.remove('on'); renderJobs(); return; }

  const optBtn = e.target.closest('#pop button[data-opt]');
  if (optBtn) {
    S[getPopFor()] = optBtn.dataset.opt || null;
    $('#pop').classList.remove('on');
    renderJobs();
    return;
  }

  if (!e.target.closest('#pop')) $('#pop').classList.remove('on');
  if (!e.target.closest('#sortPop') && !e.target.closest('#sortBtn')) $('#sortPop').classList.remove('on');
}

function activateResumeItem(it) {
  if (!it) return;
  state.resCur = it.id;
  lsSet(K_RES_CUR, state.resCur);
  renderRes();
  toast('ATS 会用「' + it.name + '」');
  if (it.realId && window.LXR && typeof window.LXR.setActiveResume === 'function') {
    window.LXR.setActiveResume(it.realId).then(() => {
      renderRes();
    }).catch((error) => {
      toast((error && (error.serverMessage || error.message)) || '切换主简历失败，请稍后重试');
    });
  }
}

function handleResumeClick(e) {
  if (handleSegPanelClick(e)) return;
  const rconfirm = e.target.closest('[data-rconfirm]');
  if (rconfirm) { openSegPanel(rconfirm.dataset.rconfirm); return; }
  const rreparse = e.target.closest('[data-rreparse]');
  if (rreparse) {
    const rid = rreparse.dataset.rreparse;
    if (!window.LXR || typeof window.LXR.reparseResume !== 'function') return;
    rreparse.disabled = true;
    rreparse.textContent = '解析中…';
    window.LXR.reparseResume(rid).then(() => {
      renderRes();
      toast('已重新触发简历解析');
      if (window.LXR.waitForResume) {
        return window.LXR.waitForResume(rid).then((res) => {
          return window.LXR.resumes().then(() => {
            renderRes();
            if (res && (res.processing_status === 'needs_confirmation' || res.segmentation_confirmed !== true)) {
              openSegPanel(rid);
            }
          });
        });
      }
      return null;
    }).catch((error) => {
      rreparse.disabled = false;
      rreparse.textContent = '重解析';
      toast((error && (error.serverMessage || error.message)) || '重解析失败，请稍后重试');
    });
    return;
  }
  const rf = e.target.closest('#foldBar [data-rf]');
  if (rf) { setResFilter(rf.dataset.rf); renderRes(); return; }
  if (e.target.closest('[data-fnew]')) { askFolderNew(); return; }
  if (e.target.closest('[data-fren]')) { askFolderRename(); return; }
  if (e.target.closest('[data-fdel]')) { askFolderDel(); return; }
  const pv = e.target.closest('[data-pv]');
  if (pv) { openPv(pv.dataset.pv); return; }
  if (e.target.closest('[data-pvclose]')) { closePv(); return; }
  if (e.target.closest('[data-pvuse]') && getPvCtx()) {
    const it0 = resById(getPvCtx().id); if (!it0) return;
    activateResumeItem(it0);
    $('#pvUse').style.display = 'none';
    const ps = $('#pvSub');
    if (ps && !ps.querySelector('.pvcur')) ps.insertAdjacentHTML('beforeend', '<span class="pvcur">ATS 使用中</span>');
    return;
  }
  const ruse = e.target.closest('[data-ruse]');
  if (ruse) {
    activateResumeItem(resById(ruse.dataset.ruse));
    return;
  }
  const rmv = e.target.closest('[data-rmove]');
  if (rmv) { askResMove(rmv.dataset.rmove); return; }
  const rrn = e.target.closest('[data-rren]');
  if (rrn) { askResRename(rrn.dataset.rren); return; }
  const rdl = e.target.closest('[data-rdel]');
  if (rdl) { askResDel(rdl.dataset.rdel); return; }
  const fpk = e.target.closest('[data-fpick]');
  if (fpk) { pickFmFolder(fpk.dataset.fpick); return; }
  if (e.target.closest('[data-fmclose]')) { closeFm(); return; }
  if (e.target.closest('#fmOk')) { confirmFmOk(); }
}

export function initEvents() {
  initFolderDrag();

  document.addEventListener('click', handleMainClick);
  document.addEventListener('click', handleResumeClick);

  $('#askClose').addEventListener('click', closeAsk);
  $('#askLater').addEventListener('click', onAskLater);
  $('#askNow').addEventListener('click', onAskNow);
  $('#askMask').addEventListener('click', (e) => { if (e.target === $('#askMask')) closeAsk(); });
  $('#delMask').addEventListener('click', (e) => { if (e.target === $('#delMask')) closeDel(); });
  $('#jobMask').addEventListener('click', (e) => { if (e.target === $('#jobMask')) closeJob(); });
  $('#fmMask').addEventListener('click', (e) => { if (e.target === $('#fmMask')) closeFm(); });
  $('#dvMask').addEventListener('click', (e) => { if (e.target === $('#dvMask')) closeDirty(); });
  $('#riMask').addEventListener('click', (e) => { if (e.target === $('#riMask')) closeRealInterview(); });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el && el.id === 'matchLimit') setMatchLimit(el.value);
  });

  const riBox = $('#riText');
  if (riBox) {
    riBox.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); sendRealAnswer(); }
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && getRealInterview()) closeRealInterview();
  });

  window.addEventListener('scroll', (e) => {
    const t = e.target;
    if (t && t.nodeType === 1 && t.closest && t.closest('#pop, #sortPop')) return;
    closeFloating();
  }, { passive: true, capture: true });
  window.addEventListener('resize', closeFloating);
  const frowEl = $('#frow');
  if (frowEl) frowEl.addEventListener('scroll', closeFloating, { passive: true });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if ($('#authMask')?.classList.contains('on')) closeAuthModal(false);
      if (getJobCtx()) closeJob();
      closeAsk();
      $('#pop').classList.remove('on');
      $('#sortPop').classList.remove('on');
      if ($('#fdrawer').classList.contains('on')) closeFilters();
      if ($('#clrMask').classList.contains('on')) closeClear();
    }
    if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) {
      // ATS 视图没有搜索框（诊断工作台按目标岗位驱动），`/` 只服务岗位与 Mock 列表。
      const el = state.view === 'ats' ? '' : state.view === 'mock' ? '#mockQ' : '#q';
      if (!el) return;
      const target = $(el);
      if (target) {
        e.preventDefault();
        go(state.view === 'ats' || state.view === 'mock' ? state.view : 'jobs');
        setTimeout(() => { target.focus(); }, 30);
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    const card = e.target && e.target.closest ? e.target.closest('.job[data-open]') : null;
    if (!card || e.target !== card) return;
    e.preventDefault();
    openJob(card.dataset.open, card);
  });

  document.addEventListener('keydown', (e) => {
    if (!getJobCtx() || e.key !== 'Tab') return;
    const list = jdFocusables();
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1];
    if (e.shiftKey && (document.activeElement === first || !$('#jobDlg').contains(document.activeElement))) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus();
    }
  });

  let qTimer = 0;
  const runQuerySearch = (val) => {
    clearTimeout(qTimer);
    state.S.q = val;
    state.S.page = 1;
    syncSearchUI();
    if (!window.LXR || !window.LXR.filterJobs) { renderJobs(); return; }
    applyServerFilters();
  };
  $('#q').addEventListener('input', (e) => {
    state.S.q = e.target.value;
    syncSearchUI();
    clearTimeout(qTimer);
    if (!window.LXR || !window.LXR.filterJobs) { renderJobs(); return; }
    qTimer = setTimeout(applyServerFilters, e.target.value.trim() ? 350 : 120);
  });
  $('#q').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    runQuerySearch(e.target.value);
  });
  const qGo = $('#qGo');
  if (qGo) {
    qGo.addEventListener('click', () => {
      const qi = $('#q');
      runQuerySearch(qi ? qi.value : state.S.q);
    });
  }
  const qClear = $('#qClear');
  if (qClear) {
    qClear.addEventListener('click', () => {
      const qi = $('#q');
      if (qi) {
        qi.value = '';
        try { qi.focus({ preventScroll: true }); } catch (err) {}
      }
      runQuerySearch('');
    });
  }
  const qBox = document.querySelector('.search-main');
  if (qBox) {
    qBox.addEventListener('click', (e) => {
      if (e.target.closest('button, input')) return;
      const qi = $('#q');
      if (qi) qi.focus();
    });
  }
  syncSearchUI();
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el || !el.classList || !el.classList.contains('frin')) return;
    syncRange(el.dataset.rng, el.closest('[data-frtrack]'));
  });
  document.addEventListener('click', (e) => {
    const box = e.target && e.target.closest ? e.target.closest('[data-frtrack]') : null;
    if (!box || (e.target.classList && e.target.classList.contains('frin'))) return;
    const a = box.querySelector('[data-part="lo"]'), b = box.querySelector('[data-part="hi"]');
    if (!a || !b) return;
    const r = box.getBoundingClientRect(); if (!r.width) return;
    const max = Number(a.max), step = Number(a.step) || 1;
    const v = Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * max / step) * step;
    const lo = Number(a.value), hi = Number(b.value);
    if (Math.abs(v - lo) <= Math.abs(v - hi)) a.value = v; else b.value = v;
    a.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // ATS 队列卡已经退出 #v-ats（改成诊断工作台），这两个入口按存在与否绑定。
  const atsQ = $('#atsQ');
  if (atsQ) atsQ.addEventListener('input', () => { qPage.ats = { wait: 1, done: 1, off: 1, all: 1 }; renderQueue('ats'); });
  $('#mockQ').addEventListener('input', () => { qPage.mock = { wait: 1, done: 1, off: 1, all: 1 }; renderQueue('mock'); });

  $('#resetAll').addEventListener('click', () => { clearFilters(false); });
  $('#emptyReset').addEventListener('click', function () {
    if (this.dataset.act === 'q') {
      state.S.q = ''; const qi = $('#q'); if (qi) qi.value = '';
      syncSearchUI();
      state.S.page = 1;
      applyServerFilters();
      return;
    }
    state.S.tab = 'all'; clearFilters(false);
  });

  $('#sortBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    $('#sortPop').classList.toggle('on');
    this.setAttribute('aria-expanded', $('#sortPop').classList.contains('on') ? 'true' : 'false');
  });

  const atsClear = $('#atsClear');
  if (atsClear) atsClear.addEventListener('click', () => { openClear('ats'); });
  $('#mockClear').addEventListener('click', () => { openClear('mock'); });
  $('#clrOk').addEventListener('click', confirmClear);
  $('#clrMask').addEventListener('click', function (e) { if (e.target === this) closeClear(); });
  $$('#clrMask [data-clrclose]').forEach((b) => { b.addEventListener('click', closeClear); });

  $('#btnRefresh').addEventListener('click', function () {
    const svg = this.querySelector('svg');
    svg.style.transition = 'transform .55s'; svg.style.transform = 'rotate(360deg)';
    toast('正在刷新页面…');
    setTimeout(() => { location.reload(); }, 480);
  });
  const jobsRetry = $('#jobsRetry');
  if (jobsRetry) jobsRetry.addEventListener('click', () => { location.reload(); });

  const dz = $('#dropZone');
  if (dz) {
    dz.addEventListener('click', () => { $('#upFile').click(); });
    ['dragenter', 'dragover'].forEach((ev) => {
      dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drop'); });
    });
    ['dragleave', 'dragend'].forEach((ev) => {
      dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drop'); });
    });
    dz.addEventListener('drop', (e) => {
      e.preventDefault(); dz.classList.remove('drop');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) upRun(f.name, f);
    });
  }
  $('#pvMask').addEventListener('click', function (e) { if (e.target === this) closePv(); });
  $('#btnLogout').addEventListener('click', () => {
    if (isGuestSession()) {
      openAuthModal('登录后可跨设备同步简历、收藏与优化记录');
      return;
    }
    if (window.LXR && typeof window.LXR.signOut === 'function') {
      window.LXR.signOut('/login');
      return;
    }
    try { localStorage.removeItem('liorvix.auth.session.v1'); } catch (e) {}
    location.href = '/login';
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && getPvCtx()) { closePv(); return; }
    if (e.key === 'Escape' && document.body.classList.contains('mini')) applyMini(false);
  });
}
