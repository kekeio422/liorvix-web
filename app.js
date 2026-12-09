
(function(){
  "use strict";

  /* ==================================================== 共享状态（来自 js/*.js） */
  var _st = window.__LRX_MOD__.state, _ui = window.__LRX_MOD__.ui, _q = window.__LRX_MOD__.queue, _flt = window.__LRX_MOD__.filters, _jb = window.__LRX_MOD__.jobs, _dt = window.__LRX_MOD__.detail, _ats = window.__LRX_MOD__.ats, _mk = window.__LRX_MOD__.mock, _res = window.__LRX_MOD__.resume, _me = window.__LRX_MOD__.me, _mt = window.__LRX_MOD__.match;
  var state = _st.state, hooks = _st.hooks;
  var $ = _ui.$, $$ = _ui.$$, key = _ui.key, esc = _ui.esc, jobMetaLine = _ui.jobMetaLine;
  var SV = _ui.SV, IC = _ui.IC, ago = _ui.ago, fmtN = _ui.fmtN, fmtTs = _ui.fmtTs;
  var go = _ui.go, toast = _ui.toast, renderPoints = _ui.renderPoints;
  var dOpen = _q.dOpen, dAll = _q.dAll, oOpen = _q.oOpen, qTab = _q.qTab, qPage = _q.qPage;
  var paintBadges = _q.paintBadges, inQueue = _q.inQueue, addQueue = _q.addQueue, isSaved = _q.isSaved, isOpt = _q.isOpt;
  var toggleSaved = _q.toggleSaved, qItemOf = _q.qItemOf, isDone = _q.isDone, markJobDone = _q.markJobDone, persist = _q.persist;
  var renderQueue = _q.renderQueue, openAsk = _q.openAsk, closeAsk = _q.closeAsk, openDel = _q.openDel, closeDel = _q.closeDel;
  var doRemove = _q.doRemove, onAskNow = _q.onAskNow, onAskLater = _q.onAskLater, openClear = _q.openClear, closeClear = _q.closeClear;
  var jobFiltered = _flt.jobFiltered, activeFilters = _flt.activeFilters, syncVisaUI = _flt.syncVisaUI, setVisa = _flt.setVisa;
  var syncRange = _flt.syncRange, renderFilterBody = _flt.renderFilterBody, toggleFilter = _flt.toggleFilter, syncFilterMode = _flt.syncFilterMode;
  var openFilters = _flt.openFilters, closeFilters = _flt.closeFilters, clearFilters = _flt.clearFilters;
  var openPop = _flt.openPop, getPopFor = _flt.getPopFor, setPopFor = _flt.setPopFor;
  var jobsHash = _flt.jobsHash, parseJobsHash = _flt.parseJobsHash, applyHashFilters = _flt.applyHashFilters, applyServerFilters = _flt.applyServerFilters;
  var renderJobs = _jb.renderJobs, scheduleSkeleton = _jb.scheduleSkeleton, clearSkeleton = _jb.clearSkeleton;
  var getJobCtx = _dt.getJobCtx, jdFocusables = _dt.jdFocusables, openJob = _dt.openJob, closeJob = _dt.closeJob, reloadJobDetail = _dt.reloadJobDetail;
  var getAtsOpt = _ats.getAtsOpt, startOpt = _ats.startOpt, saveRealOpt = _ats.saveRealOpt, closeDirty = _ats.closeDirty;
  var keepOrigOpt = _ats.keepOrigOpt, requestExit = _ats.requestExit, toggleChange = _ats.toggleChange, discardOpt = _ats.discardOpt;
  var openRunner = _ats.openRunner, closeRunner = _ats.closeRunner;
  var getRealInterview = _mk.getRealInterview, openRealInterview = _mk.openRealInterview, closeRealInterview = _mk.closeRealInterview;
  var sendRealAnswer = _mk.sendRealAnswer, endRealInterview = _mk.endRealInterview, renderMockRunner = _mk.renderMockRunner;
  var renderRes = _res.renderRes, openPv = _res.openPv, closePv = _res.closePv, closeFm = _res.closeFm;
  var setResFilter = _res.setResFilter, getPvCtx = _res.getPvCtx, pickFmFolder = _res.pickFmFolder, confirmFmOk = _res.confirmFmOk;
  var askFolderNew = _res.askFolderNew, askFolderRename = _res.askFolderRename, askFolderDel = _res.askFolderDel;
  var askResMove = _res.askResMove, askResRename = _res.askResRename, askResDel = _res.askResDel, initFolderDrag = _res.initFolderDrag;
  var meData = _me.meData, applyBridgeProfile = _me.applyBridgeProfile, paintMe = _me.paintMe;
  var upRun = _me.upRun, syncMeCard = _me.syncMeCard, initMe = _me.initMe;
  var renderMatch = _mt.renderMatch, renderMatchBalance = _mt.renderMatchBalance;
  var startMatch = _mt.startMatch, cancelMatch = _mt.cancelMatch, explainMatchPending = _mt.explainMatchPending;
  var toggleMatchFilter = _mt.toggleMatchFilter, toggleMatchBreakdown = _mt.toggleMatchBreakdown;
  var setMatchLimit = _mt.setMatchLimit, matchToggleSave = _mt.matchToggleSave, matchQueue = _mt.matchQueue;
  hooks.meData = meData;
  hooks.paintMe = paintMe;
  hooks.syncMeCard = syncMeCard;
  hooks.saveParsedProfile = _me.saveParsedProfile;
  hooks.applyResumeFilters = _me.applyResumeFilters;
  hooks.renderMockEntry = renderMockRunner;
  hooks.toast = toast;
  hooks.go = go;
  hooks.renderPoints = renderPoints;
  hooks.renderFilterBody = renderFilterBody;
  hooks.closeFilters = closeFilters;
  hooks.renderQueue = renderQueue;
  hooks.renderMatch = renderMatch;
  hooks.renderRes = renderRes;
  hooks.jobsHash = jobsHash;
  hooks.renderJobs = renderJobs;
  hooks.startOpt = startOpt;
  hooks.openRunner = openRunner;
  var JOBS = state.jobs;
  var DIMS = _st.DIMS, DIM_BY_ST = _st.DIM_BY_ST, ALLOWED = _st.ALLOWED, LABEL = _st.LABEL, COUNTRY_ZH = _st.COUNTRY_ZH;
  var loadVocab = _st.loadVocab, vocabList = _st.vocabList, countryLabel = _st.countryLabel, dimText = _st.dimText, selectedOf = _st.selectedOf;
  var FL = state.fl, buildDims = _st.buildDims, SORTS = _st.SORTS;
  var K_ATS = _st.K_ATS, K_MOCK = _st.K_MOCK, K_SAVED = _st.K_SAVED, K_OPT = _st.K_OPT, K_SET = _st.K_SET;
  var K_MATCH_CARDS = _st.K_MATCH_CARDS, K_REAL_ATS = _st.K_REAL_ATS, K_OFF = _st.K_OFF, K_FILTER = _st.K_FILTER;
  var lsGet = _st.lsGet, lsSet = _st.lsSet;
  var QUE = state.que, saved = state.saved, bridgeApplied = state.bridgeApplied, applyBridgeFavorites = _st.applyBridgeFavorites;
  var opt = state.opt, REAL_ATS = state.realAts, offJobs = state.offJobs, MATCH_CARDS = state.matchCards;
  var applyCredits = _st.applyCredits, S = state.S, PER = _st.PER, resetList = _st.resetList;
  var normalizeSelection = _st.normalizeSelection, filterSig = _st.filterSig, saveFilters = _st.saveFilters, loadFilters = _st.loadFilters;
  var relaxAutoFilters = _st.relaxAutoFilters, hasServerFilterSelection = _st.hasServerFilterSelection, visibleTotal = _st.visibleTotal;
  var PAY_MAX = _st.PAY_MAX, PAY_STEP = _st.PAY_STEP, payRangeText = _st.payRangeText;
  var K_RES = _st.K_RES, K_RES_CUR = _st.K_RES_CUR;
  var applyBridgeResumes = _st.applyBridgeResumes, saveRes = _st.saveRes, resFolderName = _st.resFolderName;
  var realResumeId = _st.realResumeId, resById = _st.resById, folderById = _st.folderById;
  var findJob = _st.findJob, confirmedResumeId = _st.confirmedResumeId;
  var runCtx = state.runCtx;

  /* ==================================================== 岗位搜索与卡片（来自 js/filters.js + js/jobs.js） */
  /* ==================================================== 岗位详情抽屉（来自 js/detail.js） */



  /* ==================================================== 队列（来自 js/queue.js） */

  /* ==================================================== 优化 / 模拟页 */
  /* ==================================================== ATS：执行优化 → 左右对比 → 采纳 → 保存（来自 js/ats.js + js/state.js） */

  /* ==================================================== 真实 AI 面试（来自 js/mock.js） */

  /* ==================================================== 简历管理（来自 js/resume.js） */

  /* ==================================================== AI 选岗（来自 js/match-render.js + js/match.js） */

  /* ==================================================== 个人信息与简历解析（来自 js/me.js + js/resume-parser.js） */

  /* ==================================================== 筛选浮层（来自 js/filters.js） */

  /* ==================================================== 文件夹拖拽排序（来自 js/resume.js） */
  initFolderDrag();

  /* ==================================================== 事件 */
  document.addEventListener('click', function(e){
    var qseg = e.target.closest('[data-qseg]');
    if(qseg){
      var qt = qseg.dataset.qseg, sg = qseg.dataset.sg;
      if(qTab[qt] !== sg){ qTab[qt] = sg; renderQueue(qt); }
      var sc = document.getElementById(qt==='ats'?'atsScroll':'mockScroll');
      if(sc) sc.scrollTop = 0;
      return;
    }
    if(e.target.closest('#visaFriendly')){ setVisa(S.sponsor !== 'yes'); return; }
    /* ---- 筛选 ---- */
    if(e.target.closest('#fEdit') || e.target.closest('#fMore')){ openFilters(); return; }
    if(e.target.closest('[data-morecountry]')){ S.moreCountry = !S.moreCountry; renderFilterBody(); return; }
    if(e.target.closest('#autoEdit')){ openFilters(); return; }
    if(e.target.closest('#autoClear')){ clearFilters(); toast('已清空筛选，回到全部岗位'); return; }
    var frmChip = e.target.closest('[data-frm]');
    if(frmChip){ toggleFilter(frmChip.dataset.frm, frmChip.dataset.fv); return; }
    var fOpt = e.target.closest('[data-fs]');
    if(fOpt){ if(!fOpt.disabled) toggleFilter(fOpt.dataset.fs, fOpt.dataset.fv); return; }
    if(e.target.closest('[data-loose]')){ toggleFilter('loose'); return; }
    if(e.target.closest('#fDone')){ closeFilters(); return; }
    if(e.target.closest('[data-fclose]')){ closeFilters(); return; }
    if(e.target.closest('#fClear')){ clearFilters(true); return; }
    var qpg = e.target.closest('[data-qpage]');
    if(qpg){
      var pt = qpg.dataset.qpage, pd = parseInt(qpg.dataset.pd,10) || 0;
      var sg2 = qTab[pt] || 'wait';
      qPage[pt][sg2] = (qPage[pt][sg2] || 1) + pd;
      renderQueue(pt);
      var sc2 = document.getElementById(pt==='ats'?'atsScroll':'mockScroll');
      if(sc2) sc2.scrollTop = 0;
      return;
    }
    var cvt = e.target.closest('[data-cvh]');
    if(cvt){ toggleChange(parseInt(cvt.dataset.cvh,10)); return; }
    var dvc = e.target.closest('[data-dvclose]');
    if(dvc){ closeDirty(); return; }
    if(e.target.closest('[data-dvkeep]')){ keepOrigOpt(); return; }
    if(e.target.closest('[data-dvsave]')){ closeDirty(); if(getAtsOpt() && getAtsOpt().real) saveRealOpt(); return; }
    var cvd = e.target.closest('[data-cvdiscard]');
    if(cvd){ discardOpt(); return; }
    var cvs = e.target.closest('[data-cvsave]');
    if(cvs){ if(getAtsOpt() && getAtsOpt().real) saveRealOpt(); return; }
    var t = e.target.closest('[data-go]');
    if(t){ e.preventDefault(); go(t.dataset.go); return; }

    /* ---- AI 选岗 ---- */
    var mstart = e.target.closest('[data-mstart]');
    if(mstart){ if(!mstart.disabled) startMatch(); return; }
    if(e.target.closest('[data-mcancel]')){ cancelMatch(); return; }
    var mexpl = e.target.closest('[data-mexplain]');
    if(mexpl){ if(!mexpl.disabled) explainMatchPending(); return; }
    var mretry = e.target.closest('[data-mretry]');
    if(mretry){ startMatch(); return; }
    var mf = e.target.closest('[data-mf]');
    if(mf){ toggleMatchFilter(mf.dataset.mf, mf.dataset.mv); return; }
    var mbrk = e.target.closest('[data-mbrk]');
    if(mbrk){ toggleMatchBreakdown(mbrk.dataset.mbrk); return; }
    var mfav = e.target.closest('[data-mfav]');
    if(mfav){ matchToggleSave(mfav); return; }
    var mats = e.target.closest('[data-mats]');
    if(mats){ matchQueue('ats', mats); return; }
    var mmock = e.target.closest('[data-mmock]');
    if(mmock){ matchQueue('mock', mmock); return; }
    var mopen = e.target.closest('[data-mopen]');
    if(mopen){ openJob(mopen.dataset.mopen, mopen); return; }

    var more = e.target.closest('[data-more]');
    if(more){
      if(more.disabled) return;
      more.disabled = true;
      more.textContent = '加载中…';
      LXR.loadMore().then(function(res){
        if(!res || !res.added) toast('没有更多岗位了');
        renderJobs();
      }).catch(function(){
        toast('加载失败，请重试');
        renderJobs();
      });
      return;
    }

    var save = e.target.closest('[data-save]');
    if(save){
      toggleSaved(save.dataset.save);
      return;
    }

    var ats = e.target.closest('[data-ats]');
    if(ats){
      var ak = ats.dataset.ats;
      if(offJobs.has(ak) && !ats.classList.contains('done')){ toast('该岗位已下线，不能再做 ATS 优化'); return; }
      if(ats.classList.contains('done')){ go('ats'); openRunner('ats', ak); }
      else { openAsk('ats', ak); }
      return;
    }

    var mck = e.target.closest('[data-mock]');
    if(mck){
      var mk = mck.dataset.mock;
      if(offJobs.has(mk) && !isDone('mock', mk)){ toast('该岗位已下线，不能再做 AI Mock'); return; }
      if(isDone('mock', mk)){ go('mock'); openRunner('mock', mk); }
      else { openAsk('mock', mk); }
      return;
    }

    /* ---- 岗位详情抽屉 ---- */
    if(e.target.closest('[data-jdclose]')){ closeJob(); return; }
    if(e.target.closest('[data-jdretry]')){ reloadJobDetail(); return; }
    var jdSave = e.target.closest('[data-jdsave]');
    if(jdSave){
      var ctxS = getJobCtx();
      if(!ctxS || !ctxS.k) return;
      toggleSaved(ctxS.k, function(next){
        var btn = $('#jobDlg [data-jdsave]');
        if(!btn) return;
        btn.classList.toggle('on', next);
        btn.setAttribute('aria-pressed', next ? 'true' : 'false');
        var lbl = btn.querySelector('span');
        if(lbl) lbl.textContent = next ? '已收藏' : '收藏';
      }, ctxS.id);
      return;
    }
    if(e.target.closest('[data-jdapply]')){
      var ctxA = getJobCtx();
      if(!ctxA) return;
      var popup = window.open('/api/jobs/' + encodeURIComponent(ctxA.id) + '/open', '_blank');
      if(popup){ try{ popup.opener = null; }catch(err){} }
      else toast('浏览器拦截了新窗口，请允许弹窗后重试');
      return;
    }
    if(e.target.closest('[data-jdats]')){
      var ctxT = getJobCtx();
      if(!ctxT || !ctxT.k) return;
      var jdAtsK = ctxT.k;
      closeJob();
      if(isDone('ats', jdAtsK)){ go('ats'); openRunner('ats', jdAtsK); }
      else { openAsk('ats', jdAtsK); }
      return;
    }
    if(e.target.closest('[data-jdmock]')){
      var ctxM = getJobCtx();
      if(!ctxM || !ctxM.k) return;
      var jdMockK = ctxM.k;
      closeJob();
      if(isDone('mock', jdMockK)){ go('mock'); openRunner('mock', jdMockK); }
      else { openAsk('mock', jdMockK); }
      return;
    }
    if(e.target.closest('[data-jdresume]')){ closeJob(); go('resume'); return; }
    var jdSim = e.target.closest('[data-jdsim]');
    if(jdSim){
      /* 同一抽屉内切换：openJob 会 abort 旧请求并整块重渲染（滚动回到顶部） */
      var ctxSim = getJobCtx();
      var jdSimFrom = ctxSim ? ctxSim.trigger : null;
      openJob(jdSim.dataset.jdsim, jdSimFrom || jdSim);
      return;
    }
    var openCard = e.target.closest('[data-open]');
    if(openCard && openCard.dataset.open && !e.target.closest('button,a')){
      openJob(openCard.dataset.open, openCard);
      return;
    }

    var pgBtn = e.target.closest('#pager [data-pg]');
    if(pgBtn && !pgBtn.disabled){
      var pv = pgBtn.dataset.pg;
      var totalP = Math.max(1, Math.ceil(jobFiltered().length / PER));
      if(pv==='prev') S.page = Math.max(1, S.page-1);
      else if(pv==='next') S.page = Math.min(totalP, S.page+1);
      else S.page = Math.max(1, Math.min(totalP, parseInt(pv,10)||1));
      renderJobs();
      var vj = $('#v-jobs');
      if(vj) window.scrollTo({ top: vj.offsetTop - 24, behavior:'smooth' });
      return;
    }

    var seg = e.target.closest('#seg button');
    if(seg){ S.tab = seg.dataset.tab; renderJobs(); return; }

    var run = e.target.closest('[data-run]');
    if(run){
      var rt = run.dataset.run, rk = run.dataset.k;
      if(offJobs.has(rk) && !isDone(rt, rk)){ toast('该岗位已下线，这个入口暂时不可用'); return; }
      if(rt==='ats'){
        if(isDone('ats', rk)){ go('ats'); openRunner('ats', rk); }
        else { startOpt(rk); }
      } else {
        go('mock'); openRunner('mock', rk);
      }
      renderJobs();
      return;
    }

    var del = e.target.closest('[data-del]');
    if(del){
      var dtype = del.dataset.del, dk = del.dataset.k;
      var dit = qItemOf(dtype, dk);
      var hasHist = isDone(dtype, dk);
      if(hasHist){ openDel(dtype, dk); return; }
      doRemove(dtype, dk, false);
      return;
    }

    var dtg = e.target.closest('[data-dtoggle]');
    if(dtg){ var dty = dtg.dataset.dtoggle; dOpen[dty] = !dOpen[dty]; renderQueue(dty); return; }

    var otg = e.target.closest('[data-otoggle]');
    if(otg){ var oty = otg.dataset.otoggle; oOpen[oty] = !oOpen[oty]; renderQueue(oty); return; }

    var dmo = e.target.closest('[data-dmore]');
    if(dmo){ dAll[dmo.dataset.dmore] = true; renderQueue(dmo.dataset.dmore); return; }

    var rr = e.target.closest('[data-rerun]');
    if(rr){
      var rrT = rr.dataset.rerun, rrK = rr.dataset.k;
      if(offJobs.has(rrK)){ toast('该岗位已下线，不能再重跑'); return; }
      if(rrT==='mock'){ go('mock'); openRunner('mock', rrK); return; }
      if(rrT==='ats'){
        /* 重跑 = 丢掉本机缓存的对比，重新请求服务端；积分由服务端结算 */
        if(REAL_ATS[rrK]){ delete REAL_ATS[rrK]; lsSet(K_REAL_ATS, REAL_ATS); }
        var qa = qItemOf('ats', rrK); if(qa) qa.s = 'wait';
        persist('ats');
        startOpt(rrK);
        return;
      }
      return;
    }

    var back = e.target.closest('[data-back]');
    if(back){ requestExit(back.dataset.back); return; }

    var ppg = e.target.closest('#ptsPager [data-ppg]');
    if(ppg && !ppg.disabled){
      var tp = Math.max(1, Math.ceil(state.plog.length/_st.PPL));
      var pv = ppg.dataset.ppg;
      if(pv==='prev') state.pLogPage = Math.max(1, state.pLogPage-1);
      else if(pv==='next') state.pLogPage = Math.min(tp, state.pLogPage+1);
      else state.pLogPage = Math.max(1, Math.min(tp, parseInt(pv,10)||1));
      renderPoints();
      return;
    }

    if(e.target.closest('[data-delclose]')){ closeDel(); return; }
    if(e.target.closest('[data-delok]')){
      _q.confirmDel();
      return;
    }
    /* ---- 真实 AI 面试 ---- */
    var riStart = e.target.closest('[data-ristart]');
    if(riStart){ openRealInterview(riStart.dataset.k || runCtx.mock); return; }
    if(e.target.closest('[data-riclose]')){ closeRealInterview(); return; }
    if(e.target.closest('[data-riagain]')){
      var curRi = getRealInterview();
      var riK = curRi && curRi.k ? curRi.k : null;
      closeRealInterview();
      if(riK) openRealInterview(riK);
      return;
    }
    if(e.target.closest('#riSend')){ sendRealAnswer(); return; }
    if(e.target.closest('[data-riend]')){ endRealInterview(); return; }

    var swl = e.target.closest('[data-sw]');
    if(swl){
      if(swl.id === 'swVisaOnly'){ setVisa(S.sponsor !== 'yes'); return; }
      if(swl.disabled || swl.hasAttribute('data-soon')) return;
      swl.classList.toggle('on');
      if(swl.hasAttribute('aria-pressed')) swl.setAttribute('aria-pressed', swl.classList.contains('on') ? 'true' : 'false');
      if(swl.dataset.set){
        var cfg = lsGet(K_SET, null) || {};
        cfg[swl.dataset.set] = swl.classList.contains('on');
        lsSet(K_SET, cfg);
      }
      return;
    }

    var sortB = e.target.closest('#sortPop button[data-sort]');
    if(sortB){ S.sort = sortB.dataset.sort; $('#sortPop').classList.remove('on'); renderJobs(); return; }

    var optBtn = e.target.closest('#pop button[data-opt]');
    if(optBtn){
      S[getPopFor()] = optBtn.dataset.opt || null;
      $('#pop').classList.remove('on');
      renderJobs(); return;
    }

    if(!e.target.closest('#pop')) $('#pop').classList.remove('on');
    if(!e.target.closest('#sortPop') && !e.target.closest('#sortBtn')) $('#sortPop').classList.remove('on');
  });

  $('#askClose').addEventListener('click', closeAsk);
  $('#askLater').addEventListener('click', onAskLater);
  $('#askNow').addEventListener('click', onAskNow);
  $('#askMask').addEventListener('click', function(e){ if(e.target===$('#askMask')) closeAsk(); });
  $('#delMask').addEventListener('click', function(e){ if(e.target===$('#delMask')) closeDel(); });
  $('#jobMask').addEventListener('click', function(e){ if(e.target===$('#jobMask')) closeJob(); });
  $('#fmMask').addEventListener('click', function(e){ if(e.target===$('#fmMask')) closeFm(); });
  $('#dvMask').addEventListener('click', function(e){ if(e.target===$('#dvMask')) closeDirty(); });
  $('#riMask').addEventListener('click', function(e){ if(e.target===$('#riMask')) closeRealInterview(); });

  /* AI 选岗的「结果条数」下拉：只在匹配视图里，选择本身不触发请求 */
  document.addEventListener('change', function(e){
    var el = e.target;
    if(!el || el.id !== 'matchLimit') return;
    setMatchLimit(el.value);
  });
  (function(){
    var box = $('#riText');
    if(box) box.addEventListener('keydown', function(e){
      if((e.ctrlKey || e.metaKey) && e.key === 'Enter'){ e.preventDefault(); sendRealAnswer(); }
    });
    document.addEventListener('keydown', function(e){
      if(e.key === 'Escape' && getRealInterview()){ closeRealInterview(); }
    });
  })();

  function closeFloating(){
    var pop = $('#pop'), sp = $('#sortPop');
    if(pop && pop.classList.contains('on')) pop.classList.remove('on');
    if(sp && sp.classList.contains('on')) sp.classList.remove('on');
    setPopFor(null);
  }
  window.addEventListener('scroll', function(e){
    var t = e.target;
    if(t && t.nodeType===1 && t.closest && t.closest('#pop, #sortPop')) return;
    closeFloating();
  }, { passive:true, capture:true });
  window.addEventListener('resize', closeFloating);
  var frowEl = $('#frow');
  if(frowEl){ frowEl.addEventListener('scroll', closeFloating, { passive:true }); }

  document.addEventListener('keydown', function(e){
    if(e.key==='Escape'){
      if(getJobCtx()) closeJob();
      closeAsk(); $('#pop').classList.remove('on'); $('#sortPop').classList.remove('on'); if($('#fdrawer').classList.contains('on')) closeFilters(); if($('#clrMask').classList.contains('on')) closeClear();
    }
    if(e.key==='/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)){
      var el = state.view==='ats'?'#atsQ':state.view==='mock'?'#mockQ':'#q';
      var target = $(el);
      if(target){ e.preventDefault(); go(state.view==='ats'||state.view==='mock'?state.view:'jobs'); setTimeout(function(){ target.focus(); },30); }
    }
  });

  /* 卡片键盘可达：Tab 到卡片上按 Enter / 空格打开详情（按钮自己处理自己的键） */
  document.addEventListener('keydown', function(e){
    if(e.key!=='Enter' && e.key!==' ' && e.key!=='Spacebar') return;
    var card = e.target && e.target.closest ? e.target.closest('.job[data-open]') : null;
    if(!card || e.target !== card) return;
    e.preventDefault();
    openJob(card.dataset.open, card);
  });

  /* 详情抽屉内的焦点循环：Tab 不跑到背景页面 */
  document.addEventListener('keydown', function(e){
    if(!getJobCtx() || e.key !== 'Tab') return;
    var list = jdFocusables();
    if(!list.length) return;
    var first = list[0], last = list[list.length-1];
    if(e.shiftKey && (document.activeElement === first || !$('#jobDlg').contains(document.activeElement))){
      e.preventDefault();
      last.focus();
    } else if(!e.shiftKey && document.activeElement === last){
      e.preventDefault();
      first.focus();
    }
  });

  /* ---------- 筛选条件 ⇄ 服务端参数 / URL hash（来自 js/filters.js） ---------- */

  var qTimer = 0;
  $('#q').addEventListener('input', function(e){
    S.q = e.target.value;
    clearTimeout(qTimer);
    if(!window.LXR || !LXR.filterJobs){ renderJobs(); return; }
    qTimer = setTimeout(applyServerFilters, 350);
  });
  document.addEventListener('input', function(e){
    var el = e.target;
    if(!el || !el.classList || !el.classList.contains('frin')) return;
    syncRange(el.dataset.rng, el.closest('[data-frtrack]'));
  });
  /* 点轨道空白处：离得近的那个把手跳过去 */
  document.addEventListener('click', function(e){
    var box = e.target && e.target.closest ? e.target.closest('[data-frtrack]') : null;
    if(!box || (e.target.classList && e.target.classList.contains('frin'))) return;
    var a = box.querySelector('[data-part="lo"]'), b = box.querySelector('[data-part="hi"]');
    if(!a || !b) return;
    var r = box.getBoundingClientRect(); if(!r.width) return;
    var max = Number(a.max), step = Number(a.step) || 1;
    var v = Math.round(Math.min(1, Math.max(0, (e.clientX - r.left)/r.width)) * max / step) * step;
    var lo = Number(a.value), hi = Number(b.value);
    if(Math.abs(v - lo) <= Math.abs(v - hi)) a.value = v; else b.value = v;
    a.dispatchEvent(new Event('input', { bubbles: true }));
  });
  $('#atsQ').addEventListener('input', function(){ qPage.ats = {wait:1,done:1,off:1,all:1}; renderQueue('ats'); });
  $('#mockQ').addEventListener('input', function(){ qPage.mock = {wait:1,done:1,off:1,all:1}; renderQueue('mock'); });

  $('#resetAll').addEventListener('click', function(){
    clearFilters(false);
  });
  $('#emptyReset').addEventListener('click', function(){
    if(this.dataset.act==='q'){
      S.q=''; var qi=$('#q'); if(qi) qi.value='';
      S.page=1;
      applyServerFilters();
      return;
    }
    S.tab='all'; clearFilters(false);
  });

  $('#sortBtn').addEventListener('click', function(e){
    e.stopPropagation();
    $('#sortPop').classList.toggle('on');
    this.setAttribute('aria-expanded', $('#sortPop').classList.contains('on')?'true':'false');
  });

  $('#atsClear').addEventListener('click', function(){ openClear('ats'); });
  $('#mockClear').addEventListener('click', function(){ openClear('mock'); });
  $('#clrOk').addEventListener('click', _q.confirmClear);
  $('#clrMask').addEventListener('click', function(e){ if(e.target === this) closeClear(); });
  $$('#clrMask [data-clrclose]').forEach(function(b){ b.addEventListener('click', closeClear); });

  $('#btnRefresh').addEventListener('click', function(){
    var svg = this.querySelector('svg');
    svg.style.transition='transform .55s'; svg.style.transform='rotate(360deg)';
    toast('正在刷新页面…');
    setTimeout(function(){ location.reload(); }, 480);
  });
  var jobsRetry = $('#jobsRetry');
  if(jobsRetry) jobsRetry.addEventListener('click', function(){ location.reload(); });

  document.addEventListener('click', function(e){
    var rf = e.target.closest('#foldBar [data-rf]');
    if(rf){ setResFilter(rf.dataset.rf); renderRes(); return; }
    if(e.target.closest('[data-fnew]')){ askFolderNew(); return; }
    if(e.target.closest('[data-fren]')){ askFolderRename(); return; }
    if(e.target.closest('[data-fdel]')){ askFolderDel(); return; }
    var pv = e.target.closest('[data-pv]');
    if(pv){ openPv(pv.dataset.pv); return; }
    if(e.target.closest('[data-pvclose]')){ closePv(); return; }
    if(e.target.closest('[data-pvuse]') && getPvCtx()){
      var it0 = resById(getPvCtx().id); if(!it0) return;
      state.resCur = it0.id; lsSet(K_RES_CUR, state.resCur);
      $('#pvUse').style.display = 'none';
      renderRes();
      var ps = $('#pvSub'); if(ps && !ps.querySelector('.pvcur')) ps.insertAdjacentHTML('beforeend', '<span class="pvcur">ATS 使用中</span>');
      toast('ATS 会用「'+it0.name+'」');
      return;
    }
    var ruse = e.target.closest('[data-ruse]');
    if(ruse){ state.resCur = ruse.dataset.ruse; lsSet(K_RES_CUR, state.resCur); renderRes();
      var u = resById(state.resCur); toast('ATS 会用「'+(u?u.name:'')+'」'); return; }
    var rmv = e.target.closest('[data-rmove]');
    if(rmv){ askResMove(rmv.dataset.rmove); return; }
    var rrn = e.target.closest('[data-rren]');
    if(rrn){ askResRename(rrn.dataset.rren); return; }
    var rdl = e.target.closest('[data-rdel]');
    if(rdl){ askResDel(rdl.dataset.rdel); return; }
    var fpk = e.target.closest('[data-fpick]');
    if(fpk){ pickFmFolder(fpk.dataset.fpick); return; }
    if(e.target.closest('[data-fmclose]')){ closeFm(); return; }
    if(e.target.closest('#fmOk')){ confirmFmOk(); return; }
  });

  var dz = $('#dropZone');
  if(dz){
    dz.addEventListener('click', function(){ $('#upFile').click(); });
    ['dragenter','dragover'].forEach(function(ev){
      dz.addEventListener(ev, function(e){ e.preventDefault(); dz.classList.add('drop'); });
    });
    ['dragleave','dragend'].forEach(function(ev){
      dz.addEventListener(ev, function(e){ e.preventDefault(); dz.classList.remove('drop'); });
    });
    dz.addEventListener('drop', function(e){
      e.preventDefault(); dz.classList.remove('drop');
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if(f) upRun(f.name, f);
    });
  }
  $('#pvMask').addEventListener('click', function(e){ if(e.target===this) closePv(); });
  /* 退出登录：本站会话存在 localStorage（bridge.js 的 SESSION_KEY），清掉后回登录页。 */
  $('#btnLogout').addEventListener('click', function(){
    try{ localStorage.removeItem('liorvix.auth.session.v1'); }catch(e){}
    location.href = '/login';
  });

  /* ==================================================== 侧栏收起（来自 js/ui.js） */
  var applyMini = _ui.applyMini;
  _ui.initSidebar();
  /* 收起态下按 Esc 也能展开 */
  document.addEventListener('keydown', function(e){
    if(e.key==='Escape' && getPvCtx()){ closePv(); return; }
    if(e.key==='Escape' && document.body.classList.contains('mini')) applyMini(false);
  });

  /* ==================================================== 桥接层增量数据 */
  var bridgeRefreshTimer = 0;
  var bridgeRefreshMode = 'data';
  function scheduleBridgeRefresh(mode){
    if(mode === 'jobs') bridgeRefreshMode = 'jobs';
    else if(bridgeRefreshMode !== 'jobs') bridgeRefreshMode = mode;
    if(bridgeRefreshTimer) return;
    bridgeRefreshTimer = setTimeout(function(){
      bridgeRefreshTimer = 0;
      var next = bridgeRefreshMode;
      bridgeRefreshMode = 'data';
      refreshBridgeState(next);
    }, 0);
  }
  /* 有服务端条件时才在首包到达后自动重筛一次；纯本地条件（技能 / 薪资）不用重打接口 */
  function hasSavedServerFilters(){
    return hasServerFilterSelection();
  }
  /* syncMeCard 来自 js/me.js */
  /* 桥接层每拿到一块数据就调一次：只重跑渲染，不重复绑定事件。
     mode='jobs' 表示岗位首屏数据刚换过（可触发一次服务端筛选），
     mode='data' 表示收藏/画像/积分/简历晚到，只增量刷新对应视图。 */
  function refreshBridgeState(mode){
    var lxr = window.LXR;
    if(!lxr){
      if(mode === 'init') scheduleSkeleton();
      return;
    }
    _st.setJobs(Array.isArray(lxr.jobs) ? lxr.jobs
      : (Array.isArray(window.LRX_JOBS) ? window.LRX_JOBS : []));
    buildDims();
    if(lxr.favoritesReady && !bridgeApplied.favorites){
      bridgeApplied.favorites = true;
      applyBridgeFavorites();
    }
    if(lxr.creditsReady && lxr.credits && !bridgeApplied.credits){
      bridgeApplied.credits = true;
      applyCredits(lxr.credits);
    }
    if(lxr.resumesReady && !bridgeApplied.resumes){
      bridgeApplied.resumes = true;
      applyBridgeResumes();
    }
    if(lxr.meProfile && !bridgeApplied.profile){
      bridgeApplied.profile = applyBridgeProfile() || bridgeApplied.profile;
    }
    var jobsArrived = lxr.jobsReady === true || !!lxr.jobsError;
    var jobsMode = mode === 'jobs' || (mode === 'init' && jobsArrived);
    if(jobsArrived){
      clearSkeleton();
    }
    if(!jobsArrived){
      scheduleSkeleton();
      renderJobs();
    } else if(jobsMode && lxr.jobsReady && hasSavedServerFilters() && lxr.filterJobs){
      applyServerFilters();
    } else if(state.serverFilterPending === 0){
      renderJobs();
    }
    renderPoints();
    paintBadges();
    paintMe();
    syncMeCard();
    renderQueue('ats');
    renderQueue('mock');
    renderRes();
    renderMatchBalance();
    if(state.view === 'match') renderMatch();
    /* 桥接数据会写 localStorage（收藏/简历快照）。这些写入是本页自己造成的，
       不能让 1.5s 的兜底轮询当成「别的标签页改过」再重绘一次——那会把正在
       打开详情/编辑的用户手里的 DOM 换掉。 */
    if(typeof stampOf === 'function') _syncStamp = stampOf();
  }
  ['lxr:jobs','lxr:favorites','lxr:profile','lxr:credits','lxr:resumes','lxr:bootstrap'].forEach(function(name){
    window.addEventListener(name, function(){
      /* 数据到齐的通知只做一次全量增量刷新；岗位事件保留「可重新筛选」语义 */
      scheduleBridgeRefresh(name === 'lxr:jobs' ? 'jobs' : 'data');
    });
  });

  /* ==================================================== 初始化 */
  /* 旧版本把本地演示分数写进了队列（h / score / hit）；这里一次性清掉，
     只保留「已完成 + 时间 + 一句状态」这一层真实状态。 */
  ['ats','mock'].forEach(function(ty){
    QUE[ty] = (QUE[ty] || []).filter(function(it){ return it && it.k && typeof it.k === 'string'; });
    QUE[ty].forEach(function(it){
      delete it.h;
      if(it.s==='run') it.s = 'wait';
      if(it.s==='done' && !it.summary) it.summary = (ty==='ats' ? '优化结果已保存' : '面试报告已生成');
    });
    lsSet(ty==='ats'?K_ATS:K_MOCK, QUE[ty]);
  });
  /* 深链优先：#jobs?… 里的条件覆盖本机缓存；没有深链才回填上次落盘的条件 */
  var hashLink = parseJobsHash();
  if(hashLink) applyHashFilters(hashLink);
  else loadFilters();
  syncVisaUI();
  syncFilterMode();
  /* 筛选入口的稳定钩子：外部探针 / 深链脚本按 data-fopen 找入口，不依赖按钮文案 */
  var fEntry = $('#fEdit'); if(fEntry) fEntry.setAttribute('data-fopen','');
  // 列表排序只用服务端能解释的口径（最新发布），匹配度在「AI 选岗」里看
  if(S.sort === 'match') S.sort = 'new';
  // 岗位可能还没到：先渲染（未到时是 300ms 后出现的骨架），服务端筛选交给
  // refreshBridgeState('init') / `lxr:jobs`，避免和 bridge 的首屏请求重复打接口。
  renderJobs();
  renderPoints();
  paintBadges();
  initMe();
  _ui.initSet();
  var hv = location.hash.replace('#','');
  if(hashLink){ go('jobs'); }
  else if(hv && $('#v-'+hv)) go(hv);
  state.booted = true;
  /* 数据可能在上面的解析期间已经到齐：用当前 LXR 快照补一次渲染。
     还没到齐时这里只负责把 300ms 骨架定时器挂上。 */
  refreshBridgeState('init');
  /* 词表（3 个接口，bridge 内存缓存 5 分钟）提前拉一次：抽屉打开时选项与计数已经就绪 */
  loadVocab();
  /* 多开标签页时，别让某个旧标签把手里的旧队列写回去 */
  function syncStore(){
    QUE.ats = lsGet(K_ATS,[]); QUE.mock = lsGet(K_MOCK,[]);
    _st.replaceSet(saved, lsGet(K_SAVED,[])); _st.replaceSet(opt, lsGet(K_OPT,[]));
    _st.replaceSet(offJobs, lsGet(K_OFF, []));
    state.resData = lsGet(K_RES, state.resData); state.resCur = lsGet(K_RES_CUR, state.resCur);
  }
  function syncAndPaint(){
    syncStore(); paintBadges(); renderJobs(); renderQueue('ats'); renderQueue('mock');
    if(typeof renderRes === 'function') renderRes();
  }
  /* 兜底轮询：file:// 多标签下 storage 事件不稳定，定时比对本地存储，变了就重绘 */
  var _syncStamp = '';
  function stampOf(){
    return [K_ATS,K_MOCK,K_SAVED,K_OPT,K_OFF,K_RES,K_RES_CUR].map(function(k){ return localStorage.getItem(k)||''; }).join('\u00a6');
  }
  setInterval(function(){
    var s = stampOf();
    if(s !== _syncStamp){ _syncStamp = s; syncAndPaint(); }
  }, 1500);
  _syncStamp = stampOf();
  window.addEventListener('storage', function(ev){
    if(!ev.key) return;
    if(ev.key!==K_ATS && ev.key!==K_MOCK && ev.key!==K_SAVED && ev.key!==K_OPT && ev.key!==K_OFF && ev.key!==K_RES && ev.key!==K_RES_CUR) return;
    syncAndPaint();
  });
  /* file:// 下部分浏览器不派发 storage 事件：切回页面 / 切换视图时主动对齐一次 */
  window.addEventListener('focus', syncAndPaint);
  document.addEventListener('visibilitychange', function(){ if(!document.hidden) syncAndPaint(); });
  var _dockT = 0;
  window.addEventListener('resize', function(){
    clearTimeout(_dockT);
    _dockT = setTimeout(function(){ syncFilterMode(); renderJobs(); }, 160);
  });
  /* 站内改 hash（站外链接、前进后退）也要切到对应视图 */
  window.addEventListener('hashchange', function(){
    var h = location.hash.replace('#','');
    syncStore();
    /* 岗位深链（#jobs?…）：条件以链接为准，重新走一次服务端筛选 */
    if(/^#jobs\?/.test(location.hash)){
      var jobLink = parseJobsHash();
      if(jobLink){
        applyHashFilters(jobLink);
        if(state.view !== 'jobs') go('jobs');
        resetList();
        applyServerFilters();
        return;
      }
    }
    if(h && $('#v-'+h) && h!==state.view) go(h);
    paintBadges(); renderJobs(); renderQueue('ats'); renderQueue('mock');
  });
})();
