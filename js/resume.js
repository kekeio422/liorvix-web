// Resume library view: folder chips, fixed original/ATS folders, drag sorting, preview modal, and CRUD modals.
import {
  state, hooks, K_RES_CUR, lsSet, saveRes, resFolderName, resById, folderById,
} from './state.js';
import { $, $$, esc, IC, toast } from './ui.js';
import { renderSegPanel, buildStructuredResumeHTML, buildOptimizedResumeHTML } from './resume-seg.js';
import { getAtsHistoryState, removeAtsHistoryItem } from './ats-workspace.js';
import { jobInfoBtnHTML } from './queue.js';

let resFilter = '';
let fmCfg = null;
let fmPick = null;
let pvCtx = null;
let fDragId = null;
let rDragId = null;

const RESERVED_FOLDER_NAMES = new Set(['原始简历', 'ATS 优化', 'ATS优化']);
const REGION_SHORT = { us: 'US', uk: 'UK', sg: 'SG', cn_t1: '国内一线', cn_t2: '国内二三线', cn: '国内' };
const REPARSE_ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';

function originalResumes() {
  return (state.resData.items || []).filter((it) => it && !it.ats);
}

function formatOptDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
}

function mapOptRecordToItem(rec) {
  const idNum = Number(rec && rec.id);
  if (!Number.isFinite(idNum) || idNum <= 0) return null;
  const company = String(rec.target_company || '').trim();
  const position = String(rec.target_position || '').trim();
  const name = [company, position].filter(Boolean).join(' · ') || ('ATS 优化版本 #' + idNum);
  const srcResume = originalResumes().find((r) => r && String(r.realId) === String(rec.resume_id));
  const origScore = rec.score_comparison && rec.score_comparison.original && Number.isFinite(Number(rec.score_comparison.original.match_score))
    ? Math.round(Number(rec.score_comparison.original.match_score))
    : (Number.isFinite(Number(rec.original_score)) ? Math.round(Number(rec.original_score)) : null);
  const optScore = rec.score_comparison && rec.score_comparison.optimized && Number.isFinite(Number(rec.score_comparison.optimized.match_score))
    ? Math.round(Number(rec.score_comparison.optimized.match_score))
    : (Number.isFinite(Number(rec.optimized_score)) ? Math.round(Number(rec.optimized_score)) : null);
  const changes = Array.isArray(rec.change_items) ? rec.change_items : [];
  const accepted = changes.filter((c) => c && c.status !== 'skipped').length;
  return {
    id: 'opt:' + idNum,
    optId: idNum,
    ats: true,
    folder: ':ats',
    name,
    company,
    job: position,
    jobId: Number(rec.job_id || 0),
    sourceResumeName: srcResume ? srcResume.name : '',
    saved: Boolean(rec.reviewed_content),
    origScore,
    optScore,
    accept: changes.length ? (accepted + '/' + changes.length) : '',
    upd: formatOptDate(rec.updated_at || rec.created_at),
    ver: 'ATS 优化版',
    rawRecord: rec,
  };
}

function atsOptItems() {
  const hist = getAtsHistoryState();
  const list = Array.isArray(hist && hist.items) ? hist.items : [];
  return list.map(mapOptRecordToItem).filter(Boolean);
}

function findOptItem(idOrNum) {
  const raw = String(idOrNum || '');
  const optId = raw.startsWith('opt:') ? Number(raw.slice(4)) : Number(raw);
  if (!Number.isFinite(optId) || optId <= 0) return null;
  return atsOptItems().find((x) => x.optId === optId) || null;
}

function resumeDirectionLabel(it) {
  const roles = it && it.match && Array.isArray(it.match.roles) ? it.match.roles.filter(Boolean) : [];
  const regions = it && it.match && Array.isArray(it.match.regions) ? it.match.regions.filter(Boolean) : [];
  if (roles.length) {
    const regTxt = regions.slice(0, 2).map((r) => REGION_SHORT[String(r).toLowerCase()] || String(r).toUpperCase()).join('/');
    return roles[0] + (regTxt ? ' · ' + regTxt : '');
  }
  return (it && it.job) ? it.job : '';
}

export function getPvCtx() { return pvCtx; }

export function getResFilter() { return resFilter; }

export function setResFilter(next) { resFilter = next; }

export function canUploadInCurrentFolder() { return !resFilter; }

function resFoldersHTML() {
  const origItems = originalResumes();
  const optItems = atsOptItems();
  let out = '<button class="fchip' + (!resFilter ? ' on' : '') + '" type="button" data-rf="" title="所有上传的原始简历（上传简历仅支持上传到这里）">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/></svg>'
    + '<span>原始简历</span><b>' + origItems.length + '</b></button>';

  out += '<button class="fchip fchip-ats' + (resFilter === ':ats' ? ' on' : '') + '" type="button" data-rf=":ats" title="系统固定文件夹，存放所有 ATS 优化后的版本简历，不可删除">'
    + '<i class="fdot"></i><span>ATS 优化</span><b>' + optItems.length + '</b></button>';

  state.resData.folders.forEach((f) => {
    const n = origItems.filter((i) => i.folder === f.id).length;
    out += '<button class="fchip' + (resFilter === f.id ? ' on' : '') + '" type="button" draggable="true" title="拖动可调整顺序" data-rf="' + f.id + '">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>'
      + '<span>' + esc(f.name) + '</span><b>' + n + '</b></button>';
  });
  out += '<button class="fnew" type="button" data-fnew>+ 新建文件夹</button>';
  if (resFilter && resFilter !== ':ats') {
    out += '<div class="lm"><button class="btn-ghost" type="button" data-fren>重命名</button>'
      + '<button class="btn-ghost" type="button" data-fdel>删除文件夹</button></div>';
  }
  return out;
}

function moveFolderOrder(fromId, toId, after) {
  if (fromId === toId) return;
  const byId = {};
  state.resData.folders.forEach((f) => { byId[f.id] = f; });
  const ids = state.resData.folders.map((f) => f.id);
  const fi = ids.indexOf(fromId); if (fi < 0) return;
  ids.splice(fi, 1);
  const ti = ids.indexOf(toId); if (ti < 0) return;
  ids.splice(after ? ti + 1 : ti, 0, fromId);
  state.resData.folders = ids.map((id) => byId[id]).filter(Boolean);
  saveRes();
  renderRes();
  toast('已调整文件夹顺序');
}

function fileExtLabel(name) {
  const s = String(name || '');
  if (/\.docx$/i.test(s)) return 'DOCX';
  if (/\.doc$/i.test(s)) return 'DOC';
  if (/\.txt$/i.test(s)) return 'TXT';
  return 'PDF';
}

function statusTagHTML(it) {
  if (it.processingStatus === 'failed') return '<span class="rtag err">解析失败</span>';
  if (it.processingStatus && it.processingStatus !== 'ready' && it.processingStatus !== 'needs_confirmation') {
    return '<span class="rtag warn">解析中</span>';
  }
  if (it.confirmed) {
    return it.realId
      ? '<span class="rtag ok" data-rconfirm="' + it.realId + '" title="点击修正求职画像">已确认</span>'
      : '<span class="rtag ok">已确认</span>';
  }
  if (it.needsConfirmation) {
    return it.realId
      ? '<span class="rtag warn" data-rconfirm="' + it.realId + '" title="点击核对并确认画像">待确认画像</span>'
      : '<span class="rtag warn">待确认画像</span>';
  }
  return '';
}

function renderResHeadActs() {
  const box = $('#resHeadActs');
  if (!box) return;
  const origItems = originalResumes();
  const optItems = atsOptItems();
  const active = origItems.find((it) => it && it.id === state.resCur && it.realId && (it.processingStatus === 'ready' || it.confirmed));
  const fallback = origItems.find((it) => it && it.realId && (it.processingStatus === 'ready' || it.confirmed));
  const target = active || fallback;
  const allowUpload = canUploadInCurrentFolder();

  let out = '<span class="today">共 <b>' + (origItems.length + optItems.length) + '</b> 份</span>';
  if (target) {
    out += '<button class="btn-ghost" type="button" data-rjobs="' + target.realId + '">'
      + '<span>查看相关岗位</span>'
      + '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'
      + '</button>';
  }
  if (allowUpload) {
    out += '<button class="btn-dark" type="button" data-res-upload>'
      + '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
      + '<span>上传简历</span></button>';
  } else {
    out += '<button class="btn-dark is-upload-blocked" type="button" data-res-upload-blocked="1" title="上传简历仅支持上传进「原始简历」">'
      + '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
      + '<span>上传简历</span></button>';
  }
  box.innerHTML = out;
}

function atsOptRowHTML(it) {
  const metaParts = [
    '<span>ATS 优化版</span>',
    '<span>ATS 优化</span>',
  ];
  if (it.sourceResumeName) metaParts.push('<span>基于 ' + esc(it.sourceResumeName) + '</span>');
  if (it.origScore != null && it.optScore != null) {
    metaParts.push('<span class="rscore">' + it.origScore + ' → ' + it.optScore + ' 分</span>');
  } else if (it.optScore != null) {
    metaParts.push('<span class="rscore">评分 ' + it.optScore + ' 分</span>');
  }
  if (it.accept) metaParts.push('<span>采纳 ' + esc(it.accept) + ' 处改动</span>');
  if (it.upd) metaParts.push('<span>更新于 ' + esc(it.upd) + '</span>');

  const statusTag = it.saved
    ? '<span class="rtag ok">已保存</span>'
    : '<span class="rtag warn">待确认保存</span>';

  return '<div class="rit is-ats-opt" draggable="false" data-rid="' + esc(it.id) + '" data-opt-id="' + it.optId + '">'
    + '<div class="rfile is-ats-opt"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="m9 15 2 2 4-4"/></svg></div>'
    + '<div class="rmain"><div class="rname">'
    + '<span class="pvlink" data-pv="' + esc(it.id) + '" title="预览这份 ATS 优化版简历">' + esc(it.name) + '</span>'
    + '<span class="rtag opt"><i></i>ATS 优化</span>'
    + statusTag
    + '</div>'
    + '<div class="rsub">' + metaParts.join('<span>·</span>') + '</div></div>'
    + '<div class="racts">'
    + (it.jobId > 0 ? jobInfoBtnHTML(it.jobId, 'btn-ghost rsa') : '')
    + '<button class="btn-ghost rsa" type="button" data-pv="' + esc(it.id) + '">预览</button>'
    + '<button class="btn-ghost rsa" type="button" data-res-open-opt="' + it.optId + '">查看对比</button>'
    + '<button class="btn-ghost rsa" type="button" data-res-export-opt="' + it.optId + '">导出 .docx</button>'
    + '<button class="ico" type="button" data-rdel="' + esc(it.id) + '" aria-label="删除优化版本" title="删除优化版本">' + IC.trash + '</button>'
    + '</div></div>';
}

function originalRowHTML(it) {
  const cur = state.resCur === it.id;
  const needConfirm = Boolean(it.realId && it.needsConfirmation);
  const hasSize = Boolean(it.size && it.size !== '—');
  const extTxt = fileExtLabel(it.name) + (hasSize ? ' · ' + it.size : '');
  const metaParts = [
    '<span>' + esc(it.ver || '原始简历') + '</span>',
    '<span>' + esc(resFolderName(it.folder)) + '</span>',
    '<span>' + esc(extTxt) + '</span>',
  ];
  const dirLabel = resumeDirectionLabel(it);
  if (dirLabel) metaParts.push('<span class="rdir">' + esc(dirLabel) + '</span>');
  if (it.upd) metaParts.push('<span>更新于 ' + esc(it.upd) + '</span>');

  return '<div class="rit' + (cur ? ' is-cur' : '') + '" draggable="true" data-rid="' + it.id + '">'
    + '<div class="rfile"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/></svg></div>'
    + '<div class="rmain"><div class="rname"><span class="pvlink" data-pv="' + it.id + '" title="预览这份简历">' + esc(it.name) + '</span>'
    + (cur ? '<span class="rtag">ATS 使用中</span>' : '')
    + statusTagHTML(it) + '</div>'
    + (it.processingError ? '<div class="rerr">' + esc(it.processingError) + '</div>' : '')
    + '<div class="rsub">' + metaParts.join('<span>·</span>') + '</div></div>'
    + '<div class="racts">'
    + '<button class="btn-ghost rsa" type="button" data-pv="' + it.id + '">预览</button>'
    + (needConfirm ? '<button class="btn-ghost rsa is-warn" type="button" data-rconfirm="' + it.realId + '">确认画像</button>' : '')
    + (cur ? '' : '<button class="btn-ghost rsa" type="button" data-ruse="' + it.id + '">设为使用</button>')
    + '<button class="btn-ghost rsa" type="button" data-rmove="' + it.id + '">移动</button>'
    + '<button class="btn-ghost rsa" type="button" data-rren="' + it.id + '">重命名</button>'
    + (it.realId ? '<button class="ico" type="button" data-rreparse="' + it.realId + '" aria-label="重新解析" title="重新解析">' + REPARSE_ICO + '</button>' : '')
    + '<button class="ico" type="button" data-rdel="' + it.id + '" aria-label="删除" title="删除">' + IC.trash + '</button>'
    + '</div></div>';
}

export function renderRes() {
  const bar = $('#foldBar'), list = $('#resList'), dz = $('#dropZone');
  if (!bar || !list) return;
  if (resFilter && resFilter !== ':ats' && !folderById(resFilter)) resFilter = '';
  renderResHeadActs();
  renderSegPanel();
  bar.innerHTML = resFoldersHTML();
  /* 上传简历仅支持上传进「原始简历」：切换到「ATS 优化」或自定义文件夹时隐藏底部上传区。 */
  if (dz) dz.style.display = canUploadInCurrentFolder() ? '' : 'none';

  if (resFilter === ':ats') {
    const hist = getAtsHistoryState();
    const items = atsOptItems();
    if (!items.length) {
      const msg = hist && hist.loading
        ? '正在同步 ATS 优化版简历…'
        : (hist && hist.error
          ? hist.error
          : '还没有 ATS 优化版简历。在 ATS 优化中生成或保存的优化版本会自动存入这个文件夹；该文件夹为系统固定文件夹，不支持上传或删除。');
      list.innerHTML = '<div class="rempty">' + esc(msg) + '</div>';
      return;
    }
    let html = items.map(atsOptRowHTML).join('');
    if (hist && hist.hasMore) {
      html += '<div class="res-opt-more"><button class="btn-ghost" type="button" data-res-opt-more'
        + (hist.loading ? ' disabled' : '') + '>'
        + (hist.loading ? '正在加载更多…' : '加载更多优化版本') + '</button></div>';
    }
    list.innerHTML = html;
    return;
  }

  const origItems = originalResumes();
  const items = origItems.filter((it) => !resFilter || it.folder === resFilter);
  if (!items.length) {
    list.innerHTML = '<div class="rempty">' + (resFilter
      ? '这个文件夹还没有原始简历。可从「原始简历」中将简历「移动」或拖拽进来；上传新简历请切回「原始简历」。'
      : '还没有原始简历，点击上方「上传简历」或拖拽 PDF / DOCX 到下方区域上传。') + '</div>';
    return;
  }
  list.innerHTML = items.map(originalRowHTML).join('');
}

export function openPv(id) {
  if (String(id || '').startsWith('opt:')) {
    const optIt = findOptItem(id);
    if (!optIt) return;
    pvCtx = { id: optIt.id, optId: optIt.optId, ats: true };
    $('#pvTitle').textContent = optIt.name;
    const subParts = ['<span>ATS 优化版</span>', '<span>ATS 优化</span>'];
    if (optIt.origScore != null && optIt.optScore != null) {
      subParts.push('<span>' + optIt.origScore + ' → ' + optIt.optScore + ' 分</span>');
    } else if (optIt.optScore != null) {
      subParts.push('<span>评分 ' + optIt.optScore + ' 分</span>');
    }
    if (optIt.upd) subParts.push('<span>更新于 ' + esc(optIt.upd) + '</span>');
    $('#pvSub').innerHTML = subParts.join('<span>·</span>');
    $('#pvBody').innerHTML = buildOptimizedResumeHTML(optIt.rawRecord, hooks.meData());
    $('#pvBody').scrollTop = 0;
    $('#pvNote').textContent = '预览内容来自该次 ATS 优化版本；如需继续编辑或对照原文，可点击列表中的「查看对比」。';
    const hb = $('#pvHi'); if (hb) hb.style.display = 'none';
    const pvUse = $('#pvUse'); if (pvUse) pvUse.hidden = true;
    const pvSeg = $('#pvSeg'); if (pvSeg) pvSeg.hidden = true;
    $('#pvMask').classList.add('on');
    return;
  }
  const it = resById(id); if (!it) return;
  pvCtx = { id };
  const hasSize = Boolean(it.size && it.size !== '—');
  const extTxt = fileExtLabel(it.name) + (hasSize ? ' · ' + it.size : '');
  $('#pvTitle').textContent = it.name;
  $('#pvSub').innerHTML = '<span>' + esc(it.ver || '原始简历') + '</span><span>·</span><span>' + esc(resFolderName(it.folder)) + '</span>'
    + '<span>·</span><span>' + esc(extTxt) + '</span>'
    + '<span>·</span><span>更新于 ' + esc(it.upd || '—') + '</span>'
    + (state.resCur === it.id ? '<span class="pvcur">ATS 使用中</span>' : '');
  $('#pvBody').innerHTML = buildStructuredResumeHTML(it, hooks.meData());
  $('#pvBody').scrollTop = 0;
  $('#pvNote').textContent = '预览内容来自服务端完整解析画像；原文以已保存的文件为准。';
  const hb = $('#pvHi'); if (hb) hb.style.display = 'none';
  const pvUse = $('#pvUse');
  if (pvUse) {
    pvUse.hidden = state.resCur === it.id;
    pvUse.style.display = '';
  }
  const pvSeg = $('#pvSeg');
  if (pvSeg) {
    pvSeg.hidden = !it.realId;
    pvSeg.textContent = it.needsConfirmation ? '确认画像' : '修正画像';
  }
  $('#pvMask').classList.add('on');
}

export function closePv() {
  $('#pvMask').classList.remove('on');
  pvCtx = null;
}

export function openAtsOptCompare(optId) {
  const optIt = findOptItem(optId);
  if (!optIt || !optIt.rawRecord) { toast('未找到该 ATS 优化版本'); return; }
  hooks.go('ats');
  if (typeof hooks.openHistoryOpt === 'function') hooks.openHistoryOpt(optIt.rawRecord);
}

export function exportAtsOptItem(optId, btn) {
  const optIt = findOptItem(optId);
  if (!optIt || !optIt.rawRecord) { toast('未找到可导出的优化版本'); return; }
  if (!window.LXR || typeof window.LXR.exportOptimization !== 'function') {
    toast('导出接口未就绪，请刷新后重试');
    return;
  }
  const rec = optIt.rawRecord;
  const resumeData = rec.reviewed_content || rec.optimized_content || rec.original_data || {};
  const prevTxt = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = '导出中…'; }
  window.LXR.exportOptimization({
    optimizationId: optIt.optId,
    format: 'docx',
    resumeData,
    fileName: optIt.name,
  }).then(() => {
    if (btn) { btn.disabled = false; btn.textContent = prevTxt || '导出 .docx'; }
    toast('已导出「' + optIt.name + '」(.docx)');
  }).catch((error) => {
    if (btn) { btn.disabled = false; btn.textContent = prevTxt || '导出 .docx'; }
    toast((error && (error.serverMessage || error.message)) || '导出失败，请稍后重试');
  });
}

export function openFm(cfg) {
  fmCfg = cfg;
  fmPick = cfg.pick || null;
  $('#fmBadge').textContent = cfg.badge || '简历';
  $('#fmTitle').textContent = cfg.title || '';
  $('#fmNote').textContent = cfg.note || '';
  $('#fmBody').innerHTML = cfg.body || '';
  $('#fmOk').textContent = cfg.okText || '确定';
  $('#fmOk').className = cfg.danger ? 'btn-del p' : 'btn-lime p';
  $('#fmMask').classList.add('on');
  if (cfg.onOpen) cfg.onOpen();
  const inp = $('#fmInput');
  if (inp) { inp.focus(); inp.select(); }
}

export function closeFm() {
  $('#fmMask').classList.remove('on');
  fmCfg = null;
  fmPick = null;
}

export function pickFmFolder(id) {
  fmPick = id;
  $$('#fmBody .fmpick').forEach((b) => { b.classList.toggle('on', b.dataset.fpick === fmPick); });
}

export function confirmFmOk() {
  if (!fmCfg) return;
  const val = $('#fmInput') ? $('#fmInput').value : '';
  fmCfg.onOk(val, fmPick);
}

export function askFolderNew() {
  openFm({
    badge: '文件夹', title: '新建文件夹', note: '用于归档分类你的原始简历，之后可以随时改名或移动。',
    body: '<input class="fmin" id="fmInput" placeholder="例如：2027 秋招 / 投产品岗">',
    okText: '创建',
    onOk(v) {
      v = (v || '').trim();
      if (!v) { toast('先给文件夹起个名字'); return; }
      if (RESERVED_FOLDER_NAMES.has(v)) { toast('「' + v + '」是系统固定文件夹名称，请换一个名字'); return; }
      if (state.resData.folders.some((f) => f.name === v)) { toast('已经有同名文件夹了'); return; }
      const id = 'f' + Date.now();
      state.resData.folders.push({ id, name: v });
      saveRes(); resFilter = id; closeFm(); renderRes();
      toast('已新建文件夹「' + v + '」');
    },
  });
}

export function askFolderRename() {
  if (!resFilter || resFilter === ':ats') return;
  const f = folderById(resFilter); if (!f) return;
  openFm({
    badge: '文件夹', title: '重命名文件夹', note: '只改名字，里面的简历不受影响。',
    body: '<input class="fmin" id="fmInput" value="' + esc(f.name) + '">',
    okText: '保存',
    onOk(v) {
      v = (v || '').trim();
      if (!v) { toast('名字不能为空'); return; }
      if (RESERVED_FOLDER_NAMES.has(v)) { toast('「' + v + '」是系统固定文件夹名称，请换一个名字'); return; }
      if (state.resData.folders.some((x) => x.id !== f.id && x.name === v)) { toast('已经有同名文件夹了'); return; }
      f.name = v; saveRes(); closeFm(); renderRes();
      toast('文件夹已改名为「' + v + '」');
    },
  });
}

export function askFolderDel() {
  if (!resFilter || resFilter === ':ats') {
    toast('系统固定文件夹不可删除');
    return;
  }
  const f = folderById(resFilter); if (!f) return;
  const origItems = originalResumes();
  const n = origItems.filter((i) => i.folder === f.id).length;
  const fallbackFolder = state.resData.folders.some((x) => x.id === 'f0' && x.id !== f.id) ? 'f0' : '';
  const fallbackLabel = fallbackFolder ? resFolderName(fallbackFolder) : '原始简历';
  openFm({
    badge: '文件夹', title: '删除文件夹「' + esc(f.name) + '」？', danger: true,
    note: n ? '里面有 ' + n + ' 份简历，删除文件夹后这些简历会保留在「' + esc(fallbackLabel) + '」，不会被删掉。' : '这个文件夹是空的，删除不会影响任何简历。',
    okText: '删除文件夹',
    onOk() {
      state.resData.items.forEach((i) => { if (i.folder === f.id) i.folder = fallbackFolder; });
      state.resData.folders = state.resData.folders.filter((x) => x.id !== f.id);
      saveRes(); resFilter = ''; closeFm(); renderRes();
      toast(n ? '文件夹已删除，' + n + ' 份简历保留在「' + fallbackLabel + '」' : '文件夹已删除');
    },
  });
}

export function askResMove(id) {
  const it = resById(id); if (!it || it.ats) return;
  const origItems = originalResumes();
  const body = '<div class="fmpicks">' + state.resData.folders.map((f) => (
    '<button class="fmpick' + (it.folder === f.id ? ' on' : '') + '" type="button" data-fpick="' + f.id + '">'
    + '<span>' + esc(f.name) + '</span><b style="font-weight:400;font-size:11px;color:var(--muted-2)">'
    + origItems.filter((x) => x.folder === f.id).length + ' 份</b></button>'
  )).join('') + '</div>';
  openFm({
    badge: '移动简历', title: '把「' + esc(it.name) + '」移到哪？', body, okText: '移动到这里',
    pick: it.folder,
    onOk(v, pick) {
      if (!pick || pick === ':ats') { toast('先选一个原始简历文件夹'); return; }
      it.folder = pick; saveRes(); closeFm(); renderRes();
      toast('已移到「' + resFolderName(pick) + '」');
    },
  });
}

export function askResRename(id) {
  const it = resById(id); if (!it || it.ats) return;
  openFm({
    badge: '重命名', title: '改个文件名',
    body: '<input class="fmin" id="fmInput" value="' + esc(it.name) + '">', okText: '保存',
    onOk(v) {
      v = (v || '').trim();
      if (!v) { toast('文件名不能为空'); return; }
      it.name = v; saveRes(); closeFm(); renderRes();
      toast('已改名为「' + v + '」');
    },
  });
}

export function askResDel(id) {
  if (String(id || '').startsWith('opt:')) {
    const optIt = findOptItem(id);
    if (!optIt) return;
    openFm({
      badge: '删除 ATS 优化版',
      title: '删除「' + esc(optIt.name) + '」？',
      danger: true,
      note: '删除后该次 ATS 优化版本将从「ATS 优化」文件夹及历史记录中移除，原始简历不受影响。',
      okText: '删除',
      onOk() {
        function finish() {
          removeAtsHistoryItem(optIt.optId);
          closeFm();
          renderRes();
          toast('已删除优化版本「' + optIt.name + '」');
        }
        if (window.LXR && typeof window.LXR.deleteOptimization === 'function') {
          window.LXR.deleteOptimization(optIt.optId).then(finish).catch((error) => {
            if (error && error.status === 404) { finish(); return; }
            toast((error && (error.serverMessage || error.message)) || '删除失败，请重试');
          });
          return;
        }
        finish();
      },
    });
    return;
  }

  const it = resById(id); if (!it) return;
  const cur = state.resCur === it.id;
  openFm({
    badge: '删除简历', title: '删除「' + esc(it.name) + '」？', danger: true,
    note: cur ? '这是 ATS 正在使用的一版，删除后会切回其余原始简历，且无法恢复。' : '删除后无法恢复，ATS 优化文件夹里已生成的优化版本不受影响。',
    okText: '删除',
    onOk() {
      function finish() {
        state.resData.items = state.resData.items.filter((x) => x.id !== id);
        if (cur) { state.resCur = state.resData.items.length ? state.resData.items[0].id : ''; lsSet(K_RES_CUR, state.resCur); }
        saveRes(); closeFm(); renderRes();
        toast('已删除「' + esc(it.name) + '」');
      }
      if (window.LXR && window.LXR.deleteResume && it.realId) {
        window.LXR.deleteResume(it.realId).then(finish).catch((error) => {
          const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
          if (error.status === 404) {
            finish();
            toast('简历已不存在，已从本机移除「' + it.name + '」');
          } else if (isLocal && (error.status === 500 || error.status === 403 || error.status === 405)) {
            finish();
            toast('本地只读：已从本机移除「' + it.name + '」');
          } else {
            toast('删除失败，请重试');
          }
        });
        return;
      }
      finish();
    },
  });
}

function chipOf(el) {
  return el && el.closest ? el.closest('#foldBar [data-rf]') : null;
}

function rowOf(el) {
  return el && el.closest ? el.closest('#resList .rit[data-rid]') : null;
}

function clearDragMarks() {
  [].slice.call(document.querySelectorAll('#foldBar .dragging, #foldBar .drop-hover, #resList .rit.dragging')).forEach((x) => {
    x.classList.remove('dragging', 'drop-hover');
  });
}

export function initFolderDrag() {
  document.addEventListener('dragstart', (e) => {
    const chip = chipOf(e.target);
    if (chip && chip.dataset.rf && chip.dataset.rf !== ':ats') {
      fDragId = chip.dataset.rf;
      rDragId = null;
      chip.classList.add('dragging');
      try { e.dataTransfer.setData('text/plain', fDragId); e.dataTransfer.effectAllowed = 'move'; } catch (err) {}
      return;
    }
    const row = rowOf(e.target);
    if (row && !String(row.dataset.rid || '').startsWith('opt:') && !e.target.closest('button, a, input')) {
      rDragId = row.dataset.rid;
      fDragId = null;
      row.classList.add('dragging');
      try { e.dataTransfer.setData('text/plain', rDragId); e.dataTransfer.effectAllowed = 'move'; } catch (err) {}
    }
  });
  document.addEventListener('dragover', (e) => {
    if (!fDragId && !rDragId) return;
    const chip = chipOf(e.target);
    if (!chip || !chip.dataset.rf || chip.dataset.rf === ':ats') return;
    if (fDragId && chip.dataset.rf === fDragId) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'move'; } catch (err) {}
    [].slice.call(document.querySelectorAll('#foldBar .drop-hover')).forEach((x) => { x.classList.remove('drop-hover'); });
    chip.classList.add('drop-hover');
  });
  document.addEventListener('dragleave', (e) => {
    const chip = chipOf(e.target);
    if (chip) chip.classList.remove('drop-hover');
  });
  document.addEventListener('drop', (e) => {
    if (!fDragId && !rDragId) return;
    const chip = chipOf(e.target);
    if (!chip || !chip.dataset.rf || chip.dataset.rf === ':ats') {
      fDragId = null; rDragId = null; clearDragMarks(); return;
    }
    e.preventDefault();
    if (rDragId) {
      const it = resById(rDragId);
      const targetFolder = chip.dataset.rf;
      if (it && !it.ats && it.folder !== targetFolder) {
        it.folder = targetFolder;
        saveRes();
        renderRes();
        toast('已将「' + it.name + '」移到「' + resFolderName(targetFolder) + '」');
      }
      rDragId = null;
      clearDragMarks();
      return;
    }
    if (fDragId && chip.dataset.rf !== fDragId) {
      const r = chip.getBoundingClientRect();
      moveFolderOrder(fDragId, chip.dataset.rf, e.clientX > r.left + r.width / 2);
    }
    fDragId = null;
    clearDragMarks();
  });
  document.addEventListener('dragend', () => { fDragId = null; rDragId = null; clearDragMarks(); });
}
