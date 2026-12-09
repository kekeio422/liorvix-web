
(function(){
  "use strict";

  /* ==================================================== 共享状态（来自 js/*.js） */
  var _st = window.__LRX_MOD__.state, _ui = window.__LRX_MOD__.ui, _q = window.__LRX_MOD__.queue, _flt = window.__LRX_MOD__.filters, _jb = window.__LRX_MOD__.jobs, _dt = window.__LRX_MOD__.detail, _ats = window.__LRX_MOD__.ats, _mk = window.__LRX_MOD__.mock, _res = window.__LRX_MOD__.resume, _me = window.__LRX_MOD__.me;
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

  /* ==================================================== AI 选岗（服务端匹配） */
  /* 这一块只负责调用 POST /api/ai/match（stream:true）并展示服务端结果。
     分数、推荐类型、证据、缺口全部来自接口，前端不再有任何评分公式。 */
  var MATCH_REGIONS = [
    {v:'美国',t:'美国'}, {v:'加拿大',t:'加拿大'}, {v:'英国',t:'英国'},
    {v:'新加坡',t:'新加坡'}, {v:'香港',t:'香港'}, {v:'澳大利亚',t:'澳大利亚'}
  ];
  var MATCH_DIRECTIONS = [
    {v:'SDE',t:'软件工程'}, {v:'ML/AI',t:'AI / ML'}, {v:'Data',t:'数据'},
    {v:'PM',t:'产品'}, {v:'Infra',t:'基础设施'}
  ];
  var MATCH_JOBTYPES = [{v:'实习',t:'实习'}, {v:'校招',t:'校招'}, {v:'社招',t:'社招'}];
  var MATCH_SPONSORSHIP = [
    {v:'',t:'跟随画像'}, {v:'any',t:'不限'}, {v:'exclude_no',t:'排除不支持'}, {v:'require_yes',t:'只要明确支持'}
  ];
  var MATCH_BREAKDOWN_LABELS = {
    ats:'ATS 命中度', keywords:'关键词匹配', experience:'经验匹配',
    evidence:'证据充分度', region:'地区匹配', profile_fit:'岗位方向契合'
  };
  var MATCH_STAGES = [
    {k:'retrieval',t:'检索候选'}, {k:'ranking',t:'服务端排序'}, {k:'explaining',t:'逐条解释'}
  ];
  var MATCH_STAGE_TEXT = {retrieval:'正在检索候选岗位…', ranking:'正在按简历排序…', explaining:'正在逐条写解释…', complete:'匹配完成'};
  /* 报告条数：后端 reportLimit 默认 8、上限 24；explainLimit 默认 8（多出来的行
     会是 explain_status:'pending'，卡片上如实提示「解释生成中」）。 */
  var MATCH_LIMITS = [8, 16, 24];
  var MATCH = {
    filters:null, running:false, abort:null, matches:[], meta:null, error:null,
    stage:'', stageCurrent:0, stageTotal:0, cancelled:false, stale:true, done:false,
    open:{}, cooldownUntil:0, cooldownTimer:0, forResume:'',
    explainInflight:false, explainAbort:null, explainError:''
  };

  function matchConfirmedItem(){
    var items = (window.LXR && LXR.resumeItems) || [];
    for(var i=0;i<items.length;i++){
      if(items[i] && items[i].realId && items[i].confirmed) return items[i];
    }
    return null;
  }
  function matchHasRealResume(){
    var items = (window.LXR && LXR.resumeItems) || [];
    for(var i=0;i<items.length;i++){ if(items[i] && items[i].realId) return true; }
    return false;
  }
  function matchRegionLabel(code){
    /* 后端 regions 收的是中文地区标签（美国/加拿大/…），不是地区代码 */
    var map = {us:'美国', ca:'加拿大', uk:'英国', sg:'新加坡', hk:'香港', au:'澳大利亚'};
    return map[code] || '';
  }
  function matchDefaultFilters(){
    var f = { regions:[], directions:[], jobTypes:[], sponsorship:'', reportLimit:8 };
    var item = matchConfirmedItem();
    var m = (item && item.match) || null;
    if(!m) return f;
    (m.regions || []).forEach(function(code){
      var label = matchRegionLabel(code);
      if(label && f.regions.indexOf(label) < 0) f.regions.push(label);
    });
    var stageTypes = { junior:['实习'], returning_intern:['实习','校招'], senior:['校招'], experienced:['社招'] };
    (stageTypes[m.careerStage] || []).forEach(function(t){
      if(f.jobTypes.indexOf(t) < 0) f.jobTypes.push(t);
    });
    /* 方向直接从简历意向映射到服务端 direction 词表值，不再经过本地 5 项映射 */
    dirFromRoles(m.roles || []).forEach(function(d){ if(f.directions.indexOf(d) < 0) f.directions.push(d); });
    /* 签证状态需要 sponsor 时，默认排除明确不支持的岗位；其余交给服务端画像判断 */
    if(/^us_(h1b|opt|stem_opt|cpt)$/.test(String(m.visaStatus || '').toLowerCase())
       && f.regions.indexOf('美国') > -1) f.sponsorship = 'exclude_no';
    return f;
  }

  function matchChipsHTML(kind, options, selected, multi){
    return options.map(function(o){
      var on = multi ? selected.indexOf(o.v) > -1 : selected === o.v;
      return '<button type="button" class="mchip' + (on ? ' on' : '') + '" data-mf="' + kind + '"'
        + ' data-mv="' + esc(o.v) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(o.t) + '</button>';
    }).join('');
  }
  function renderMatchFilters(){
    var box = $('#matchFilters'); if(!box) return;
    var f = MATCH.filters || matchDefaultFilters();
    MATCH.filters = f;
    var rows = [
      {kind:'region', label:'地区', opts:MATCH_REGIONS, sel:f.regions, multi:true},
      {kind:'direction', label:'方向', opts:MATCH_DIRECTIONS, sel:f.directions, multi:true},
      {kind:'jobType', label:'岗位类型', opts:MATCH_JOBTYPES, sel:f.jobTypes, multi:true},
      {kind:'sponsorship', label:'赞助', opts:MATCH_SPONSORSHIP, sel:f.sponsorship, multi:false}
    ];
    box.innerHTML = rows.map(function(row){
      return '<div class="mfg"><span class="mfl">' + row.label + '</span><div class="mfc">'
        + matchChipsHTML(row.kind, row.opts, row.sel, row.multi)
        + '</div></div>';
    }).join('') + '<div class="mfhint">不选 = 不限；默认值来自已确认的简历画像。</div>';
  }
  function toggleMatchFilter(field, value){
    var f = MATCH.filters; if(!f) return;
    function flip(arr){
      var at = arr.indexOf(value);
      if(at > -1) arr.splice(at, 1); else arr.push(value);
    }
    if(field === 'region') flip(f.regions);
    else if(field === 'direction') flip(f.directions);
    else if(field === 'jobType') flip(f.jobTypes);
    else if(field === 'sponsorship') f.sponsorship = f.sponsorship === value ? '' : value;
    renderMatchFilters();
  }

  function matchGateHTML(){
    if(!matchHasRealResume()){
      return '<div class="card"><div class="empty">'
        + '<div class="ic">' + IC.doc + '</div>'
        + '<h3>先上传一份简历</h3>'
        + '<p>AI 选岗按你已确认的简历画像打分。<br>没有简历时不会用演示数据凑结果。</p>'
        + '<button class="btn-lime" type="button" data-go="me">去上传简历</button>'
        + '</div></div>';
    }
    return '<div class="card"><div class="empty">'
      + '<div class="ic">' + IC.spark + '</div>'
      + '<h3>求职画像还没确认</h3>'
      + '<p>服务端只给「已确认画像」的简历打分（未确认时接口返回 409）。<br>去简历页确认分层画像后再回来。</p>'
      + '<button class="btn-lime" type="button" data-go="resume">去简历页</button>'
      + '</div></div>';
  }
  function matchSetupHTML(item){
    var f = MATCH.filters || matchDefaultFilters();
    var name = (item && item.name) || '已确认简历';
    var opts = MATCH_LIMITS.map(function(n){
      return '<option value="' + n + '"' + (f.reportLimit === n ? ' selected' : '') + '>' + n + ' 条</option>';
    }).join('');
    return '<div class="card msetup">'
      + '<div class="mresline">'
      +   '<span class="mric">' + IC.doc + '</span>'
      +   '<div class="mrtxt"><b>' + esc(name) + '</b><span>画像已确认 · 分数由服务端确定性评分给出，前端不重算</span></div>'
      +   '<button class="lnkbtn" type="button" data-go="resume">换一份简历</button>'
      + '</div>'
      + '<div class="mfilters" id="matchFilters"></div>'
      + '<div class="mrunrow">'
      +   '<label class="mlimit">结果条数 <select id="matchLimit">' + opts + '</select></label>'
      +   '<span class="mprice">一次匹配按服务端规则扣积分</span>'
      +   '<span class="mspacer"></span>'
      +   '<button class="btn-ghost" type="button" data-mcancel id="matchCancel" hidden>取消</button>'
      +   '<button class="btn-lime" type="button" data-mstart id="matchStart">开始匹配</button>'
      + '</div>'
      + '</div>';
  }
  function matchProgressHTML(){
    var steps = MATCH_STAGES.map(function(s){
      return '<span class="mpstep" data-mps="' + s.k + '"><i></i><span>' + s.t + '</span></span>';
    }).join('<span class="mparr" aria-hidden="true">→</span>');
    return '<div class="mprog" id="matchProg" hidden>'
      + '<div class="mpsteps" id="matchSteps">' + steps + '</div>'
      + '<div class="mpbar"><i id="matchFill"></i></div>'
      + '<div class="mptext" id="matchProgTxt" role="status" aria-live="polite"></div>'
      + '</div>';
  }
  function renderMatchBalance(){
    var el = $('#matchBal'); if(!el) return;
    var bal = window.LXR && LXR.credits ? Number(LXR.credits.balance) : NaN;
    el.textContent = Number.isFinite(bal) ? '可用积分 ' + bal : '积分未知';
  }
  function renderMatch(){
    var body = $('#matchBody'); if(!body) return;
    renderMatchBalance();
    if(!matchConfirmedItem()){
      body.innerHTML = matchGateHTML();
      return;
    }
    /* 换过简历就重新按新画像推导默认筛选；同一份简历保留用户手动改过的条件 */
    var item = matchConfirmedItem();
    var rid = String(item.realId);
    if(MATCH.forResume !== rid){
      MATCH.forResume = rid;
      MATCH.filters = matchDefaultFilters();
      MATCH.matches = [];
      MATCH.meta = null;
      MATCH.error = null;
      MATCH.done = false;
      MATCH.stage = '';
      if(MATCH.explainAbort){ try{ MATCH.explainAbort.abort(); }catch(e){} }
      MATCH.explainInflight = false;
      MATCH.explainAbort = null;
      MATCH.explainError = '';
    }
    if(!MATCH.filters) MATCH.filters = matchDefaultFilters();
    body.innerHTML = matchSetupHTML(item)
      + matchProgressHTML()
      + '<div class="mnotice" id="matchNotice" hidden></div>'
      + '<div class="mresults" id="matchResults"></div>';
    renderMatchFilters();
    syncMatchControls();
    paintMatchProgress();
    paintMatchNotice();
    renderMatchResults();
  }
  function syncMatchControls(){
    var start = $('#matchStart'), cancel = $('#matchCancel'), limit = $('#matchLimit');
    var cooling = Date.now() < MATCH.cooldownUntil;
    if(start){
      start.disabled = MATCH.running || cooling;
      start.textContent = MATCH.running ? '正在匹配…'
        : cooling ? '请等 ' + Math.ceil((MATCH.cooldownUntil - Date.now())/1000) + ' 秒'
        : '开始匹配';
    }
    if(cancel) cancel.hidden = !MATCH.running;
    if(limit) limit.disabled = MATCH.running;
  }
  function paintMatchProgress(){
    var box = $('#matchProg'); if(!box) return;
    var show = MATCH.running || (!MATCH.error && (MATCH.done || MATCH.matches.length > 0));
    box.hidden = !show;
    if(!show) return;
    var order = { retrieval:0, ranking:1, explaining:2, complete:3 };
    var at = order[MATCH.stage];
    if(at === undefined) at = MATCH.running ? 0 : 3;
    $$('#matchSteps .mpstep').forEach(function(el){
      var i = order[el.dataset.mps];
      el.classList.toggle('done', at > i || (!MATCH.running && MATCH.done));
      el.classList.toggle('on', MATCH.running && at === i);
    });
    var fill = 0;
    if(MATCH.stage === 'retrieval') fill = 12;
    else if(MATCH.stage === 'ranking') fill = 45;
    else if(MATCH.stage === 'explaining') fill = 50 + (MATCH.stageTotal ? 45 * Math.min(1, MATCH.stageCurrent / MATCH.stageTotal) : 10);
    else if(MATCH.stage === 'complete' || (!MATCH.running && MATCH.done)) fill = 100;
    else if(MATCH.running) fill = 8;
    var bar = $('#matchFill'); if(bar) bar.style.width = fill + '%';
    var txt = $('#matchProgTxt'); if(!txt) return;
    if(MATCH.running){
      var base = MATCH_STAGE_TEXT[MATCH.stage] || '正在匹配…';
      txt.textContent = (MATCH.stage === 'explaining' && MATCH.stageTotal)
        ? base + ' ' + MATCH.stageCurrent + '/' + MATCH.stageTotal
        : base;
    } else if(MATCH.done){
      txt.textContent = '匹配完成 · 共 ' + MATCH.matches.length + ' 条';
    } else if(MATCH.cancelled){
      txt.textContent = '已取消，已出的结果保留在下面';
    } else {
      txt.textContent = '这次没有跑完，已保留已经出来的结果';
    }
  }
  function matchSponsorText(v){
    return v === 'yes' ? '明确支持' : v === 'no' ? '不支持' : '未注明';
  }
  function matchDeadlineText(raw){
    var ts = Date.parse(raw || '');
    if(!Number.isFinite(ts)) return { text:'未标注', cls:'' };
    var d = new Date(ts);
    var days = Math.ceil((ts - Date.now()) / 86400000);
    if(days < 0) return { text:'已过期', cls:'bad' };
    var label = (d.getMonth()+1) + ' 月 ' + d.getDate() + ' 日';
    if(days <= 7) return { text: label + ' · 剩 ' + days + ' 天', cls:'warn' };
    return { text: label, cls:'' };
  }
  function matchResultById(id){
    var want = String(id);
    for(var i=0;i<MATCH.matches.length;i++){
      if(String(MATCH.matches[i].job_id) === want) return MATCH.matches[i];
    }
    return null;
  }
  function matchCardKey(r){
    return String((r && r.company) || '') + '|' + String((r && r.job_title) || '');
  }
  /* 队列/详情复用既有入口：把选岗结果登记成一张最小的岗位卡，不并入 JOBS */
  function registerMatchCard(r){
    if(!r || !r.job_id || !r.job_title || !r.company) return null;
    var k = matchCardKey(r);
    MATCH_CARDS[k] = {
      id: String(r.job_id), c: r.company,
      i: String(r.company).trim().charAt(0).toUpperCase() || '?',
      title: r.job_title, ind: '', city: r.region || '',
      region: '',
      level: r.role_fit === 'direct' ? '方向对口' : '方向相关',
      exp: '未标注', fn: '', mode: '未标注', pay: 0,
      payText: r.salary_range || '薪资未公开', skills: [], ago: 0, fresh: false
    };
    var keys = Object.keys(MATCH_CARDS);
    if(keys.length > 60) delete MATCH_CARDS[keys[0]];
    lsSet(K_MATCH_CARDS, MATCH_CARDS);
    return MATCH_CARDS[k];
  }
  function registerMatchCards(){
    MATCH.matches.forEach(function(r){ registerMatchCard(r); });
  }
  function matchCardHTML(r){
    var id = String(r.job_id);
    var score = Number(r.match_score);
    score = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 0;
    var elig = r.eligibility || {};
    var blocked = elig.status === 'blocked';
    var label = blocked ? '硬性条件不符' : (JD_RECOMMEND_LABELS[r.recommendation_type] || '待评估');
    var labelCls = blocked ? ' stop' : (r.recommendation_type === 'apply_now' ? ' go' : '');
    var conf = Number(r.confidence);
    var confText = Number.isFinite(conf) ? (conf >= 75 ? '高' : conf >= 50 ? '中' : '低') : '—';
    var k = matchCardKey(r);
    var sv = isSaved(k);
    var inAts = inQueue('ats', k), inMock = inQueue('mock', k);
    var pending = r.explain_status === 'pending';
    var failed = r.explain_status === 'failed';
    var reason = String(r.match_reason || '').trim();
    if(!reason) reason = pending ? '解释还在生成中，先看分数与六维拆解。'
      : failed ? '这次解释没有生成成功，可以重试匹配。' : '这条结果暂时没有解释。';
    var ev = Array.isArray(r.evidence) ? r.evidence.slice(0, 3) : [];
    var gaps = Array.isArray(r.key_gaps) ? r.key_gaps.slice(0, 3) : [];
    var bk = r.score_breakdown || {};
    var labels = r.breakdown_labels || MATCH_BREAKDOWN_LABELS;
    var open = !!MATCH.open[id];

    var meta = [];
    if(r.region) meta.push('<span class="mm"><b>地区</b>' + esc(r.region) + '</span>');
    meta.push('<span class="mm"><b>赞助</b>' + esc(matchSponsorText(r.sponsorship)) + '</span>');
    var dl = matchDeadlineText(r.valid_through);
    meta.push('<span class="mm' + (dl.cls ? ' ' + dl.cls : '') + '"><b>截止</b>' + esc(dl.text) + '</span>');

    var fq = r.field_quality || {};
    var miss = [];
    if(fq.salary === 'missing') miss.push('薪资未公开');
    if(fq.deadline === 'missing') miss.push('截止未标注');
    if(fq.sponsorship === 'missing') miss.push('赞助未核实');
    if(fq.salary === 'pending_recheck') miss.push('薪资待复核');
    var fqHTML = '<span class="mfq">' + miss.map(function(t){ return '<i>' + esc(t) + '</i>'; }).join('')
      + '<b>置信度 ' + confText + '</b></span>';

    var why = '';
    if(elig.status === 'blocked' && (elig.reasons || []).length){
      why = '<div class="mwhy"><b>为什么不符合</b><ul>'
        + elig.reasons.slice(0, 3).map(function(t){ return '<li>' + esc(t) + '</li>'; }).join('')
        + '</ul></div>';
    } else if(elig.status === 'uncertain' && (elig.reasons || []).length){
      why = '<div class="mwhy warn"><b>需要你确认</b><ul>'
        + elig.reasons.slice(0, 3).map(function(t){ return '<li>' + esc(t) + '</li>'; }).join('')
        + '</ul></div>';
    }

    var bars = Object.keys(MATCH_BREAKDOWN_LABELS).map(function(key){
      var v = Number(bk[key]);
      if(!Number.isFinite(v)) v = 0;
      v = Math.max(0, Math.min(100, Math.round(v)));
      var text = labels[key] || MATCH_BREAKDOWN_LABELS[key];
      return '<div class="mbrkrow"><span class="mbl">' + esc(text) + '</span>'
        + '<span class="mbtrack"><i style="width:' + v + '%"></i></span>'
        + '<b class="mbv">' + v + '</b></div>';
    }).join('');

    var html = [];
    html.push('<article class="mcard2' + (blocked ? ' blocked' : '') + '" data-mcard="' + id + '">');
    html.push('<div class="mchead">');
    html.push('  <div class="mcscore"><b>' + score + '</b><span>分</span></div>');
    html.push('  <div class="mcname"><div class="mctitle">' + esc(r.job_title || '未知岗位') + '</div>'
      + '<div class="mcsub">' + esc(r.company || '未知公司') + '</div></div>');
    html.push('  <span class="mclabel' + labelCls + '">' + esc(label) + '</span>');
    html.push('</div>');
    html.push('<p class="mcreason">' + esc(reason) + '</p>');
    if(pending || failed){
      var explainBusy = pending && MATCH.explainInflight;
      var explainBad = failed || (pending && !!MATCH.explainError);
      var explainText = failed ? '解释生成失败'
        : explainBusy ? '正在生成解释（最多 8 条一批）'
        : MATCH.explainError ? '解释生成失败，可以重试'
        : '解释生成中（已返回分数与证据）';
      var explainBtn = pending
        ? '<button type="button" class="lnkbtn" data-mexplain'
          + (MATCH.explainInflight ? ' disabled aria-busy="true"' : ' aria-busy="false"') + '>'
          + (MATCH.explainInflight ? '生成中…' : (MATCH.explainError ? '重试' : '生成解释')) + '</button>'
        : '<button type="button" class="lnkbtn" data-mretry>重试匹配</button>';
      html.push('<div class="mcexp' + (explainBad ? ' bad' : '') + '">'
        + ((pending && !MATCH.explainError) || explainBusy ? '<i class="mspin" aria-hidden="true"></i>' : '')
        + '<span>' + explainText + '</span>'
        + explainBtn + '</div>');
    }
    if(ev.length){
      html.push('<div class="mcev"><b>匹配依据</b><ul>'
        + ev.map(function(t){ return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>');
    }
    if(gaps.length){
      html.push('<div class="mcgap"><b>还差什么</b><ul>'
        + gaps.map(function(t){ return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>');
    }
    html.push('<div class="mcmeta">' + meta.join('') + '</div>');
    html.push('<div class="mcfoot">' + fqHTML + '</div>');
    html.push(why);
    html.push('<div class="mcbrk">'
      + '<button type="button" class="mbrkbtn" data-mbrk="' + id + '" aria-expanded="' + (open ? 'true' : 'false') + '">'
      + '<span>六维拆解</span><b>' + (open ? '收起' : '展开') + '</b></button>'
      + '<div class="mbrkbody"' + (open ? '' : ' hidden') + '>' + bars
      + '<span class="mbrknote">口径：服务端确定性评分（' + esc(String(r.score_version || 'weights-1.0.0')) + '）· 同简历版本内可比</span>'
      + '</div></div>');
    html.push('<div class="mcacts">'
      + '<button class="jdbtn' + (sv ? ' on' : '') + '" type="button" data-mfav="' + id + '" data-mkey="' + esc(k) + '" aria-pressed="' + (sv ? 'true' : 'false') + '">' + (sv ? '已收藏' : '收藏') + '</button>'
      + '<button class="jdbtn' + (inAts ? ' on' : '') + '" type="button" data-mats="' + id + '" data-mkey="' + esc(k) + '">' + (inAts ? '已在 ATS 队列' : '加入 ATS') + '</button>'
      + '<button class="jdbtn' + (inMock ? ' on' : '') + '" type="button" data-mmock="' + id + '" data-mkey="' + esc(k) + '">' + (inMock ? '已在 Mock 队列' : '加入 Mock') + '</button>'
      + '<button class="jdbtn primary" type="button" data-mopen="' + id + '">看详情</button>'
      + '</div>');
    html.push('</article>');
    return html.join('');
  }
  function renderMatchResults(){
    var box = $('#matchResults'); if(!box) return;
    if(!MATCH.matches.length){
      if(MATCH.done && !MATCH.error){
        var meta = MATCH.meta && MATCH.meta.match_summary;
        var why = meta && meta.empty_reason === 'no_suitable' ? '放宽地区或赞助条件后再试一次。' : '换个方向或地区再试一次。';
        box.innerHTML = '<div class="card"><div class="empty">'
          + '<div class="ic">' + IC.scan + '</div><h3>这次没有匹配到合适的岗位</h3>'
          + '<p>' + why + '<br>不会用本地公式补一条假结果。</p></div></div>';
      } else {
        box.innerHTML = '<div class="memptyhint">选好条件后点「开始匹配」，结果会在这里逐条出现。</div>';
      }
      return;
    }
    var head = '<div class="mreshead"><b>' + MATCH.matches.length + ' 条结果</b>'
      + '<span>按服务端分数排序' + (MATCH.running ? ' · 正在更新' : '') + '</span></div>';
    box.innerHTML = head + '<div class="mlist' + (MATCH.running && MATCH.stale ? ' stale' : '') + '">'
      + MATCH.matches.map(matchCardHTML).join('') + '</div>';
  }
  function matchErrorInfo(error){
    var status = error && error.status;
    var code = error && error.code;
    var message = (error && error.message) || '';
    if(code === 'CREDIT_INSUFFICIENT' || status === 402){
      return { kind:'credits', title:'积分不足', message:'这次 AI 选岗需要扣积分，当前账户余额不够。' };
    }
    if(status === 401){ return { kind:'auth', title:'登录已过期', message:'正在跳转登录，重新登录后再试。' }; }
    if(status === 409){ return { kind:'profile', title:'简历画像还没确认', message:'服务端只给已确认画像的简历打分，先去简历页确认。' }; }
    if(status === 429){
      return { kind:'throttle', title:'匹配请求太频繁', message:'短时间内请求过多，稍等一下再试。',
        retryAfter: Number(error && error.retryAfter) || 30 };
    }
    if(status === 504){ return { kind:'timeout', title:'这次匹配超时了', message:'已经出来的结果会保留，可以缩小范围或直接重试。' }; }
    if(status === 400){ return { kind:'bad', title:'请求参数不对', message: message || '检查一下筛选条件再试。' }; }
    if(status === 502 || status === 503){ return { kind:'upstream', title:'匹配服务暂时不可用', message:'上游还没准备好，稍后重试。' }; }
    return { kind:'network', title:'匹配没跑起来', message: message || '网络或服务端出了点问题，可以重试。' };
  }
  function matchErrorHTML(err){
    var actions = [];
    if(err.kind === 'credits') actions.push('<button class="btn-ghost" type="button" data-go="pts">去积分</button>');
    if(err.kind === 'profile') actions.push('<button class="btn-ghost" type="button" data-go="resume">去简历页</button>');
    if(err.kind !== 'profile' && err.kind !== 'auth'){
      actions.push('<button class="btn-ghost" type="button" data-mretry>重试</button>');
    }
    var extra = '';
    if(err.kind === 'credits'){
      var bal = window.LXR && LXR.credits ? Number(LXR.credits.balance) : NaN;
      if(Number.isFinite(bal)) extra = ' 当前余额 ' + bal + ' 积分。';
    }
    return '<div class="mnotice bad" role="alert"><b>' + esc(err.title) + '</b>'
      + '<span>' + esc(err.message) + esc(extra) + '</span>'
      + (actions.length ? '<div class="mact">' + actions.join('') + '</div>' : '')
      + '</div>';
  }
  function paintMatchNotice(){
    var box = $('#matchNotice'); if(!box) return;
    var parts = [];
    if(MATCH.error) parts.push(matchErrorHTML(MATCH.error));
    if(MATCH.cancelled && !MATCH.running && MATCH.matches.length){
      parts.push('<div class="mnotice info"><b>已取消</b><span>已经出来的 ' + MATCH.matches.length + ' 条结果保留在下面，可以重新开始。</span></div>');
    }
    var meta = MATCH.meta;
    if(meta){
      if(meta.restored) parts.push('<div class="mnotice info"><b>恢复上次报告</b><span>24 小时内同样的筛选会直接恢复，没有重复扣积分。</span></div>');
      if(meta.partial) parts.push('<div class="mnotice warn"><b>部分解释没生成</b><span>有批次失败；分数和证据已经返回，解释可以重试。</span></div>');
      if(meta.retrieval_degraded) parts.push('<div class="mnotice warn"><b>候选范围被缩小</b><span>检索降级运行，结果可能比平时少。</span></div>');
      if(meta.persistence_warning) parts.push('<div class="mnotice info"><b>结果没存进历史</b><span>' + esc(meta.persistence_warning) + '</span></div>');
    }
    box.innerHTML = parts.join('');
    box.hidden = !parts.length;
  }
  function upsertMatch(match){
    if(!match || !match.job_id) return;
    var id = String(match.job_id), hit = false;
    for(var i=0;i<MATCH.matches.length;i++){
      if(String(MATCH.matches[i].job_id) === id){ MATCH.matches[i] = match; hit = true; break; }
    }
    if(!hit) MATCH.matches.push(match);
    registerMatchCard(match);
  }
  function startMatch(){
    if(MATCH.running) return;
    if(Date.now() < MATCH.cooldownUntil) return;
    var resumeId = confirmedResumeId();
    if(!resumeId){ MATCH.error = { kind:'profile', title:'简历画像还没确认', message:'服务端只给已确认画像的简历打分。' }; paintMatchNotice(); return; }
    if(!window.LXR || typeof LXR.matchJobs !== 'function'){ toast('当前环境拿不到匹配接口'); return; }
    var f = MATCH.filters || matchDefaultFilters();
    MATCH.filters = f;
    var payload = {
      resumeId: resumeId,
      regions: f.regions.slice(),
      directions: f.directions.slice(),
      jobTypes: f.jobTypes.slice(),
      locale: 'zh',
      stream: true,
      reportLimit: f.reportLimit
    };
    if(f.sponsorship) payload.sponsorship = f.sponsorship;
    MATCH.running = true;
    MATCH.cancelled = false;
    MATCH.error = null;
    MATCH.meta = null;
    MATCH.done = false;
    MATCH.stale = true;
    MATCH.stage = '';
    MATCH.stageCurrent = 0;
    MATCH.stageTotal = 0;
    MATCH.abort = (typeof AbortController === 'function') ? new AbortController() : null;
    if(MATCH.explainAbort){ try{ MATCH.explainAbort.abort(); }catch(e){} }
    MATCH.explainInflight = false;
    MATCH.explainAbort = null;
    MATCH.explainError = '';
    syncMatchControls();
    paintMatchNotice();
    paintMatchProgress();
    renderMatchResults();
    var renderBalanceSoon = function(){
      if(window.LXR && typeof LXR.refreshCredits === 'function'){
        LXR.refreshCredits().then(renderMatchBalance).catch(function(){});
      }
    };
    LXR.matchJobs(payload, function(ev){
      if(!ev || !ev.type) return;
      if(ev.type === 'stage'){
        MATCH.stage = ev.stage || '';
        MATCH.stageCurrent = Number(ev.current) || 0;
        MATCH.stageTotal = Number(ev.total) || 0;
        paintMatchProgress();
        return;
      }
      if(ev.type === 'ranked'){
        MATCH.matches = Array.isArray(ev.matches) ? ev.matches.slice() : [];
        MATCH.stale = false;
        registerMatchCards();
        renderMatchResults();
        paintMatchProgress();
        return;
      }
      if(ev.type === 'explanation'){
        upsertMatch(ev.match);
        MATCH.stale = false;
        renderMatchResults();
        paintMatchProgress();
        return;
      }
      if(ev.type === 'done'){
        if(ev.payload && Array.isArray(ev.payload.matches)) MATCH.matches = ev.payload.matches.slice();
        MATCH.meta = ev.payload || {};
        MATCH.stale = false;
        MATCH.done = true;
        MATCH.stage = 'complete';
        registerMatchCards();
        renderMatchResults();
        paintMatchProgress();
        paintMatchNotice();
        renderBalanceSoon();
        return;
      }
      if(ev.type === 'error'){
        MATCH.error = { kind:'sse', title:'匹配中断', message: String(ev.error || 'AI 匹配失败') };
        paintMatchNotice();
      }
    }, MATCH.abort ? { signal: MATCH.abort.signal } : {}).then(function(){
      finishMatch(null, renderBalanceSoon);
    }).catch(function(error){
      finishMatch(error, renderBalanceSoon);
    });
  }
  function finishMatch(error, renderBalanceSoon){
    MATCH.running = false;
    MATCH.abort = null;
    if(error && error.name === 'AbortError'){
      MATCH.cancelled = true;
      toast('已取消匹配，已出的结果保留');
    } else if(error){
      var info = matchErrorInfo(error);
      MATCH.error = info;
      if(info.kind === 'throttle'){
        var wait = Math.max(1, Number(info.retryAfter) || 30);
        MATCH.cooldownUntil = Date.now() + wait * 1000;
        clearTimeout(MATCH.cooldownTimer);
        MATCH.cooldownTimer = setTimeout(function(){
          MATCH.cooldownUntil = 0;
          syncMatchControls();
        }, wait * 1000);
      }
      if(info.kind === 'credits' || info.kind === 'auth') renderBalanceSoon();
    }
    MATCH.stale = false;
    syncMatchControls();
    paintMatchProgress();
    paintMatchNotice();
    renderMatchResults();
  }
  function cancelMatch(){
    if(!MATCH.running || !MATCH.abort) return;
    try{ MATCH.abort.abort(); }catch(e){}
  }
  function matchToggleSave(btn){
    var id = btn.dataset.mfav, k = btn.dataset.mkey;
    var r = matchResultById(id);
    if(r) registerMatchCard(r);
    toggleSaved(k, function(){ renderMatchResults(); }, id);
  }
  function matchQueue(type, btn){
    var id = btn.dataset.mats || btn.dataset.mmock || btn.getAttribute('data-mats') || btn.getAttribute('data-mmock');
    var k = btn.dataset.mkey;
    var r = matchResultById(id);
    if(!r) return;
    registerMatchCard(r);
    addQueue(type, k, 'wait', 'manual');
    renderQueue(type);
    renderMatchResults();
    toast(type === 'ats' ? '已加入 ATS 优化队列' : '已加入 AI Mock 队列');
  }

  /* ---- 懒解释：只对已经出了分数、但 explain_status=pending 的卡片补解释 ----
     POST /api/ai/match/explain 一次最多 8 个 id；没有检索/评分，成功就局部
     替换理由、证据、缺口，失败只在卡片上给重试。 */
  function matchPendingExplainIds(limit){
    var ids = [];
    for(var i=0;i<MATCH.matches.length;i++){
      var r = MATCH.matches[i];
      if(!r || String(r.explain_status) !== 'pending') continue;
      var id = String(r.job_id);
      if(ids.indexOf(id) < 0) ids.push(id);
      if(ids.length >= limit) break;
    }
    return ids;
  }
  function applyMatchExplanation(row){
    if(!row) return;
    var r = matchResultById(row.job_id);
    if(!r) return;
    if(row.match_reason) r.match_reason = String(row.match_reason);
    if(Array.isArray(row.evidence)) r.evidence = row.evidence.slice(0, 3);
    if(Array.isArray(row.key_gaps)) r.key_gaps = row.key_gaps.slice(0, 3);
    if(typeof row.suggestions === 'string' && row.suggestions) r.suggestions = row.suggestions;
    r.explain_status = row.explain_status === 'failed' ? 'failed'
      : row.explain_status === 'pending' ? 'pending' : 'ready';
  }
  function explainMatchPending(){
    if(MATCH.explainInflight) return;
    if(!window.LXR || typeof LXR.api !== 'function'){ toast('当前环境拿不到解释接口'); return; }
    var ids = matchPendingExplainIds(8);
    if(!ids.length) return;
    var resumeId = confirmedResumeId();
    if(!resumeId){ toast('先确认简历画像，再生成解释'); return; }
    MATCH.explainInflight = true;
    MATCH.explainError = '';
    MATCH.explainAbort = (typeof AbortController === 'function') ? new AbortController() : null;
    renderMatchResults();
    LXR.api('/api/ai/match/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resumeId: Number(resumeId) || resumeId, jobIds: ids.map(Number), locale: 'zh' }),
      signal: MATCH.explainAbort ? MATCH.explainAbort.signal : undefined
    }).then(function(response){
      return response.json();
    }).then(function(data){
      MATCH.explainInflight = false;
      MATCH.explainAbort = null;
      var rows = data && Array.isArray(data.explanations) ? data.explanations : null;
      if(!rows || !rows.length){
        MATCH.explainError = '解释暂时没生成出来，可以重试。';
        renderMatchResults();
        return;
      }
      rows.forEach(applyMatchExplanation);
      var left = matchPendingExplainIds(1).length > 0;
      MATCH.explainError = left ? '部分解释还没生成，可以再试一次。' : '';
      renderMatchResults();
      if(!left) toast('解释已更新');
    }).catch(function(error){
      MATCH.explainInflight = false;
      MATCH.explainAbort = null;
      if(error && error.name === 'AbortError'){ renderMatchResults(); return; }
      MATCH.explainError = '解释生成失败，可以重试。';
      renderMatchResults();
    });
  }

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
    if(mbrk){
      var mbid = String(mbrk.dataset.mbrk);
      MATCH.open[mbid] = !MATCH.open[mbid];
      renderMatchResults();
      return;
    }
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
    MATCH.filters = MATCH.filters || matchDefaultFilters();
    var n = Number(el.value);
    MATCH.filters.reportLimit = MATCH_LIMITS.indexOf(n) > -1 ? n : 8;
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
