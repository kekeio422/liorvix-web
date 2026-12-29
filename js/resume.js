// Resume library view: folder chips, fixed original/ATS folders, drag sorting, preview modal, and CRUD modals.
import {
  state, hooks, K_RES_CUR, lsSet, saveRes, resById, folderById,
} from './state.js';
import { $, $$, esc, IC, toast } from './ui.js';
import { t, fmtNum, fmtDate, onLocaleChange } from './i18n-mod.js';
import { renderSegPanel, buildStructuredResumeHTML, buildOptimizedResumeHTML } from './resume-seg.js';
import { getAtsHistoryState, removeAtsHistoryItem, isOptRecordSaved } from './ats-workspace.js';
import { downloadBlob, exportAtsResume } from './ats-export.js';
import { exportServerResumeFile } from './ats-resume-text.js';
import { jobInfoBtnHTML } from './queue.js';

let resFilter = '';
let atsSubFilter = 'all'; // 'all' | 'saved' | 'draft'
let highlightedOptId = 0;
let highlightTimer = null;
let fmCfg = null;
let fmPick = null;
let pvCtx = null;
let fDragId = null;
let rDragId = null;

const REPARSE_ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';

function isReservedFolderName(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return false;
  const localized = [t('res.folderOrig'), t('res.folderAts')].map((s) => s.trim().toLowerCase());
  if (localized.includes(n)) return true;
  return /^(original\s*resumes?|ats\s*optimi[sz]ed|原始[简簡][历歷]|ats\s*[优優]化)$/.test(n);
}

function regionShortLabel(code) {
  const c = String(code || '').toLowerCase();
  if (c === 'us') return t('res.regionShort.us');
  if (c === 'uk') return t('res.regionShort.uk');
  if (c === 'sg') return t('res.regionShort.sg');
  if (c === 'cn_t1') return t('res.regionShort.cn_t1');
  if (c === 'cn_t2') return t('res.regionShort.cn_t2');
  if (c === 'cn') return t('res.regionShort.cn');
  return String(code || '').toUpperCase();
}

function displayFolderName(id) {
  if (id === ':ats') return t('res.folderAts');
  if (!id) return t('res.folderOrig');
  const f = folderById(id);
  if (!f) return t('res.folderOrig');
  if (f.id === 'f0' && /^(默认|默認|default)$/i.test(String(f.name || '').trim())) {
    return t('res.folderDefault');
  }
  return f.name;
}

function formatResumeVer(it) {
  const rawVer = String((it && it.ver) || '').trim();
  if ((it && it.isPrimary) || /^(主[简簡][历歷]|primary(\s*resume)?)$/i.test(rawVer)) {
    return t('res.verPrimary');
  }
  if (!rawVer || /^(原始[简簡][历歷]|original(\s*resume)?)$/i.test(rawVer)) {
    return t('res.verOriginal');
  }
  return rawVer;
}

function originalResumes() {
  return (state.resData.items || []).filter((it) => it && !it.ats);
}

function formatOptDate(iso) {
  if (!iso) return '';
  const formatted = fmtDate(iso);
  return formatted || String(iso).slice(0, 10);
}

function formatItemUpd(it) {
  const map = window.LXR && window.LXR.resumesById;
  const raw = it && it.realId && map && typeof map.get === 'function' ? map.get(String(it.realId)) : null;
  const iso = raw && (raw.updated_at || raw.created_at);
  if (iso) {
    const formatted = fmtDate(iso);
    if (formatted) return formatted;
  }
  const s = String((it && it.upd) || '').trim();
  if (!s || /^未知$/i.test(s)) return t('res.unknownDate');
  const m = s.match(/^(\d{1,2})\s*月\s*(\d{1,2})\s*日$/);
  if (m) {
    const d = new Date(new Date().getFullYear(), Number(m[1]) - 1, Number(m[2]));
    const formatted = fmtDate(d);
    if (formatted) return formatted;
  }
  return s;
}

function mapOptRecordToItem(rec) {
  const idNum = Number(rec && rec.id);
  if (!Number.isFinite(idNum) || idNum <= 0) return null;
  const company = String(rec.target_company || '').trim();
  const position = String(rec.target_position || '').trim();
  const name = [company, position].filter(Boolean).join(' · ') || t('res.atsOptUntitled', { id: idNum });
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
    saved: isOptRecordSaved(rec),
    origScore,
    optScore,
    accept: changes.length ? (accepted + '/' + changes.length) : '',
    upd: formatOptDate(rec.updated_at || rec.created_at),
    ver: t('res.verAtsOpt'),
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
    const regTxt = regions.slice(0, 2).map((r) => regionShortLabel(r)).join('/');
    return roles[0] + (regTxt ? ' · ' + regTxt : '');
  }
  const jobTxt = String((it && it.job) || '').trim();
  if (!jobTxt) return '';
  if (/^通用版$/i.test(jobTxt)) return t('res.jobGeneral');
  return jobTxt;
}

export function getPvCtx() { return pvCtx; }

export function getResFilter() { return resFilter; }

export function setResFilter(next) { resFilter = next; }

export function setResAtsSub(sub) {
  atsSubFilter = sub === 'saved' || sub === 'draft' ? sub : 'all';
  renderRes();
}

export function focusAtsOpt(optId) {
  resFilter = ':ats';
  atsSubFilter = 'all';
  highlightedOptId = Number(optId) || 0;
  clearTimeout(highlightTimer);
  renderRes();
  if (highlightedOptId > 0) {
    requestAnimationFrame(() => {
      const row = document.querySelector('#resList .rit[data-opt-id="' + highlightedOptId + '"]');
      if (row && typeof row.scrollIntoView === 'function') {
        try { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
      }
    });
    highlightTimer = setTimeout(() => {
      highlightedOptId = 0;
      const row = document.querySelector('#resList .rit.is-just-saved');
      if (row) row.classList.remove('is-just-saved');
    }, 6500);
  }
}

export function canUploadInCurrentFolder() { return !resFilter; }

function resFoldersHTML() {
  const origItems = originalResumes();
  const optItems = atsOptItems();
  let out = '<button class="fchip' + (!resFilter ? ' on' : '') + '" type="button" data-rf="" title="' + esc(t('res.folderOrigTip')) + '">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/></svg>'
    + '<span>' + esc(t('res.folderOrig')) + '</span><b>' + origItems.length + '</b></button>';

  out += '<button class="fchip fchip-ats' + (resFilter === ':ats' ? ' on' : '') + '" type="button" data-rf=":ats" title="' + esc(t('res.folderAtsTip')) + '">'
    + '<i class="fdot"></i><span>' + esc(t('res.folderAts')) + '</span><b>' + optItems.length + '</b></button>';

  state.resData.folders.forEach((f) => {
    const n = origItems.filter((i) => i.folder === f.id).length;
    out += '<button class="fchip' + (resFilter === f.id ? ' on' : '') + '" type="button" draggable="true" title="' + esc(t('res.folderDragTip')) + '" data-rf="' + f.id + '">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>'
      + '<span>' + esc(displayFolderName(f.id)) + '</span><b>' + n + '</b></button>';
  });
  out += '<button class="fnew" type="button" data-fnew>' + esc(t('res.folderNewBtn')) + '</button>';
  if (resFilter && resFilter !== ':ats') {
    out += '<div class="lm"><button class="btn-ghost" type="button" data-fren>' + esc(t('res.rename')) + '</button>'
      + '<button class="btn-ghost" type="button" data-fdel>' + esc(t('res.folderDelBtn')) + '</button></div>';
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
  toast(t('res.toastFolderReordered'));
}

function fileExtLabel(name) {
  const s = String(name || '');
  if (/\.docx$/i.test(s)) return 'DOCX';
  if (/\.doc$/i.test(s)) return 'DOC';
  if (/\.txt$/i.test(s)) return 'TXT';
  return 'PDF';
}

function statusTagHTML(it) {
  if (it.processingStatus === 'failed') return '<span class="rtag err">' + esc(t('res.statusFailed')) + '</span>';
  if (it.processingStatus && it.processingStatus !== 'ready' && it.processingStatus !== 'needs_confirmation') {
    return '<span class="rtag warn">' + esc(t('res.statusParsing')) + '</span>';
  }
  if (it.confirmed) {
    return it.realId
      ? '<span class="rtag ok" data-rconfirm="' + it.realId + '" title="' + esc(t('res.statusConfirmedTip')) + '">' + esc(t('res.statusConfirmed')) + '</span>'
      : '<span class="rtag ok">' + esc(t('res.statusConfirmed')) + '</span>';
  }
  if (it.needsConfirmation) {
    return it.realId
      ? '<span class="rtag warn" data-rconfirm="' + it.realId + '" title="' + esc(t('res.statusNeedsConfirmTip')) + '">' + esc(t('res.statusNeedsConfirm')) + '</span>'
      : '<span class="rtag warn">' + esc(t('res.statusNeedsConfirm')) + '</span>';
  }
  return '';
}

function renderResHeadActs() {
  const box = $('#resHeadActs');
  if (!box) return;
  const origItems = originalResumes();
  const optItems = atsOptItems();
  const total = origItems.length + optItems.length;
  const active = origItems.find((it) => it && it.id === state.resCur && it.realId && (it.processingStatus === 'ready' || it.confirmed));
  const fallback = origItems.find((it) => it && it.realId && (it.processingStatus === 'ready' || it.confirmed));
  const target = active || fallback;
  const allowUpload = canUploadInCurrentFolder();

  const totalKey = total === 1 ? 'res.totalCountOne' : 'res.totalCount';
  let out = '<span class="today">' + t(totalKey, { count: '<b>' + esc(fmtNum(total)) + '</b>' }) + '</span>';
  if (target) {
    out += '<button class="btn-ghost" type="button" data-rjobs="' + target.realId + '">'
      + '<span>' + esc(t('res.viewMatchingJobs')) + '</span>'
      + '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'
      + '</button>';
  }
  if (allowUpload) {
    out += '<button class="btn-dark" type="button" data-res-upload>'
      + '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
      + '<span>' + esc(t('res.uploadBtn')) + '</span></button>';
  } else {
    out += '<button class="btn-dark is-upload-blocked" type="button" data-res-upload-blocked="1" title="' + esc(t('res.uploadBlockedTip')) + '">'
      + '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
      + '<span>' + esc(t('res.uploadBtn')) + '</span></button>';
  }
  box.innerHTML = out;
}

function atsOptRowHTML(it) {
  const metaParts = [
    '<span>' + esc(t('res.verAtsOpt')) + '</span>',
    '<span>' + esc(t('res.folderAts')) + '</span>',
  ];
  if (it.sourceResumeName) metaParts.push('<span>' + esc(t('res.basedOn', { name: it.sourceResumeName })) + '</span>');
  if (it.origScore != null && it.optScore != null) {
    const diff = it.optScore - it.origScore;
    const diffSuffix = diff > 0 ? ' (+' + diff + ')' : diff < 0 ? ' (' + diff + ')' : '';
    metaParts.push('<span class="rscore' + (diff > 0 ? ' is-up' : '') + '">' + esc(t('res.scoreDelta', { from: it.origScore, to: it.optScore }) + diffSuffix) + '</span>');
  } else if (it.optScore != null) {
    metaParts.push('<span class="rscore">' + esc(t('res.scoreSingle', { score: it.optScore })) + '</span>');
  }
  if (it.accept) metaParts.push('<span>' + esc(t('res.acceptedEdits', { ratio: it.accept })) + '</span>');
  if (it.upd) metaParts.push('<span>' + esc(t('res.updatedAt', { date: it.upd })) + '</span>');

  const isHighlighted = highlightedOptId > 0 && it.optId === highlightedOptId;
  const statusTag = it.saved
    ? '<span class="rtag ok">' + esc(t('res.optSaved')) + '</span>'
    : '<span class="rtag warn">' + esc(t('res.optUnsaved')) + '</span>';
  const freshTag = isHighlighted
    ? '<span class="rtag just-saved">' + esc(t('res.justSaved')) + '</span>'
    : '';

  return '<div class="rit is-ats-opt' + (isHighlighted ? ' is-just-saved' : '') + '" draggable="false" data-rid="' + esc(it.id) + '" data-opt-id="' + it.optId + '">'
    + '<div class="rfile is-ats-opt"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="m9 15 2 2 4-4"/></svg></div>'
    + '<div class="rmain"><div class="rname">'
    + '<span class="pvlink" data-pv="' + esc(it.id) + '" title="' + esc(t('res.previewOptTip')) + '">' + esc(it.name) + '</span>'
    + '<span class="rtag opt"><i></i>' + esc(t('res.folderAts')) + '</span>'
    + statusTag
    + freshTag
    + '</div>'
    + '<div class="rsub">' + metaParts.join('<span>·</span>') + '</div></div>'
    + '<div class="racts">'
    + (it.jobId > 0 ? jobInfoBtnHTML(it.jobId, 'btn-ghost rsa') : '')
    + '<button class="btn-ghost rsa" type="button" data-pv="' + esc(it.id) + '">' + esc(t('res.preview')) + '</button>'
    + '<button class="btn-ghost rsa" type="button" data-res-open-opt="' + it.optId + '">' + esc(t('res.viewCompare')) + '</button>'
    + '<button class="btn-ghost rsa" type="button" data-res-export-opt="' + it.optId + '">' + esc(t('res.exportDocx')) + '</button>'
    + '<button class="ico" type="button" data-rdel="' + esc(it.id) + '" aria-label="' + esc(t('res.deleteOptAria')) + '" title="' + esc(t('res.deleteOptAria')) + '">' + IC.trash + '</button>'
    + '</div></div>';
}

function originalRowHTML(it) {
  const cur = state.resCur === it.id;
  const needConfirm = Boolean(it.realId && it.needsConfirmation);
  const hasSize = Boolean(it.size && it.size !== '—');
  const extTxt = fileExtLabel(it.name) + (hasSize ? ' · ' + it.size : '');
  const metaParts = [
    '<span>' + esc(formatResumeVer(it)) + '</span>',
    '<span>' + esc(displayFolderName(it.folder)) + '</span>',
    '<span>' + esc(extTxt) + '</span>',
  ];
  const dirLabel = resumeDirectionLabel(it);
  if (dirLabel) metaParts.push('<span class="rdir">' + esc(dirLabel) + '</span>');
  const updTxt = formatItemUpd(it);
  if (updTxt) metaParts.push('<span>' + esc(t('res.updatedAt', { date: updTxt })) + '</span>');

  return '<div class="rit' + (cur ? ' is-cur' : '') + '" draggable="true" data-rid="' + it.id + '">'
    + '<div class="rfile"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/></svg></div>'
    + '<div class="rmain"><div class="rname"><span class="pvlink" data-pv="' + it.id + '" title="' + esc(t('res.previewTip')) + '">' + esc(it.name) + '</span>'
    + (cur ? '<span class="rtag">' + esc(t('res.inUseAts')) + '</span>' : '')
    + statusTagHTML(it) + '</div>'
    + (it.processingError ? '<div class="rerr">' + esc(it.processingError) + '</div>' : '')
    + '<div class="rsub">' + metaParts.join('<span>·</span>') + '</div></div>'
    + '<div class="racts">'
    + '<button class="btn-ghost rsa" type="button" data-pv="' + it.id + '">' + esc(t('res.preview')) + '</button>'
    + (needConfirm ? '<button class="btn-ghost rsa is-warn" type="button" data-rconfirm="' + it.realId + '">' + esc(t('res.confirmProfile')) + '</button>' : '')
    + (cur ? '' : '<button class="btn-ghost rsa" type="button" data-ruse="' + it.id + '">' + esc(t('res.setActive')) + '</button>')
    + '<button class="btn-ghost rsa" type="button" data-rmove="' + it.id + '">' + esc(t('res.move')) + '</button>'
    + '<button class="btn-ghost rsa" type="button" data-rren="' + it.id + '">' + esc(t('res.rename')) + '</button>'
    + (it.realId ? '<button class="ico" type="button" data-rreparse="' + it.realId + '" aria-label="' + esc(t('res.reparse')) + '" title="' + esc(t('res.reparse')) + '">' + REPARSE_ICO + '</button>' : '')
    + '<button class="ico" type="button" data-rdel="' + it.id + '" aria-label="' + esc(t('res.delete')) + '" title="' + esc(t('res.delete')) + '">' + IC.trash + '</button>'
    + '</div></div>';
}

export function renderRes() {
  const bar = $('#foldBar'), list = $('#resList'), dz = $('#dropZone');
  if (!bar || !list) return;
  if (resFilter && resFilter !== ':ats' && !folderById(resFilter)) resFilter = '';
  renderResHeadActs();
  renderSegPanel();
  bar.innerHTML = resFoldersHTML();
  // Uploads are only allowed in the Original Resumes folder; hide drop zone otherwise.
  if (dz) dz.style.display = canUploadInCurrentFolder() ? '' : 'none';

  if (resFilter === ':ats') {
    const hist = getAtsHistoryState();
    const allItems = atsOptItems();
    if (!allItems.length) {
      const msg = hist && hist.loading
        ? t('res.atsSyncing')
        : (hist && hist.error ? hist.error : t('res.atsEmpty'));
      list.innerHTML = '<div class="rempty">' + esc(msg) + '</div>';
      return;
    }
    const savedCnt = allItems.filter((x) => x.saved).length;
    const draftCnt = allItems.length - savedCnt;
    if ((atsSubFilter === 'saved' && !savedCnt) || (atsSubFilter === 'draft' && !draftCnt)) atsSubFilter = 'all';
    const items = atsSubFilter === 'saved'
      ? allItems.filter((x) => x.saved)
      : (atsSubFilter === 'draft' ? allItems.filter((x) => !x.saved) : allItems);
    const subTabs = savedCnt > 0 && draftCnt > 0
      ? '<div class="res-ats-tabs" role="group">'
        + '<button type="button" class="res-ats-tab' + (atsSubFilter === 'all' ? ' on' : '') + '" data-res-ats-sub="all">' + esc(t('res.atsSubAll', { count: allItems.length })) + '</button>'
        + '<button type="button" class="res-ats-tab' + (atsSubFilter === 'saved' ? ' on' : '') + '" data-res-ats-sub="saved">' + esc(t('res.atsSubSaved', { count: savedCnt })) + '</button>'
        + '<button type="button" class="res-ats-tab' + (atsSubFilter === 'draft' ? ' on' : '') + '" data-res-ats-sub="draft">' + esc(t('res.atsSubDraft', { count: draftCnt })) + '</button>'
        + '</div>'
      : '';
    let html = '<div class="res-ats-bar"><div class="res-ats-meta">'
      + '<span>' + esc(t('res.atsBarSummary', { total: allItems.length, saved: savedCnt })) + '</span>'
      + subTabs + '</div>'
      + '<button type="button" class="btn-ghost rsa" data-res-go-ats>' + esc(t('res.atsGoNew')) + '</button></div>';
    html += items.map(atsOptRowHTML).join('');
    if (hist && hist.hasMore) {
      html += '<div class="res-opt-more"><button class="btn-ghost" type="button" data-res-opt-more'
        + (hist.loading ? ' disabled' : '') + '>'
        + esc(hist.loading ? t('res.loadingMore') : t('res.loadMoreOpt')) + '</button></div>';
    }
    list.innerHTML = html;
    return;
  }

  const origItems = originalResumes();
  const items = origItems.filter((it) => !resFilter || it.folder === resFilter);
  if (!items.length) {
    list.innerHTML = '<div class="rempty">' + esc(resFilter ? t('res.folderEmpty') : t('res.origEmpty')) + '</div>';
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
    const subParts = ['<span>' + esc(t('res.verAtsOpt')) + '</span>', '<span>' + esc(t('res.folderAts')) + '</span>'];
    if (optIt.origScore != null && optIt.optScore != null) {
      subParts.push('<span>' + esc(t('res.scoreDelta', { from: optIt.origScore, to: optIt.optScore })) + '</span>');
    } else if (optIt.optScore != null) {
      subParts.push('<span>' + esc(t('res.scoreSingle', { score: optIt.optScore })) + '</span>');
    }
    if (optIt.upd) subParts.push('<span>' + esc(t('res.updatedAt', { date: optIt.upd })) + '</span>');
    $('#pvSub').innerHTML = subParts.join('<span>·</span>');
    $('#pvBody').innerHTML = buildOptimizedResumeHTML(optIt.rawRecord, hooks.meData());
    $('#pvBody').scrollTop = 0;
    $('#pvNote').textContent = t('res.pvNoteOpt');
    const hb = $('#pvHi'); if (hb) hb.style.display = 'none';
    const pvUse = $('#pvUse'); if (pvUse) pvUse.hidden = true;
    const pvSeg = $('#pvSeg'); if (pvSeg) pvSeg.hidden = true;
    ['#pvOptCompare', '#pvOptCopy', '#pvOptPdf', '#pvOptDocx'].forEach((sel) => {
      const el = $(sel);
      if (el) el.hidden = false;
    });
    $('#pvMask').classList.add('on');
    return;
  }
  const it = resById(id); if (!it) return;
  pvCtx = { id };
  const hasSize = Boolean(it.size && it.size !== '—');
  const extTxt = fileExtLabel(it.name) + (hasSize ? ' · ' + it.size : '');
  $('#pvTitle').textContent = it.name;
  $('#pvSub').innerHTML = '<span>' + esc(formatResumeVer(it)) + '</span><span>·</span><span>' + esc(displayFolderName(it.folder)) + '</span>'
    + '<span>·</span><span>' + esc(extTxt) + '</span>'
    + '<span>·</span><span>' + esc(t('res.updatedAt', { date: formatItemUpd(it) || '—' })) + '</span>'
    + (state.resCur === it.id ? '<span class="pvcur">' + esc(t('res.inUseAts')) + '</span>' : '');
  $('#pvBody').innerHTML = buildStructuredResumeHTML(it, hooks.meData());
  $('#pvBody').scrollTop = 0;
  $('#pvNote').textContent = t('res.pvNoteOrig');
  const hb = $('#pvHi'); if (hb) hb.style.display = 'none';
  ['#pvOptCompare', '#pvOptCopy', '#pvOptPdf', '#pvOptDocx'].forEach((sel) => {
    const el = $(sel);
    if (el) el.hidden = true;
  });
  const pvUse = $('#pvUse');
  if (pvUse) {
    pvUse.hidden = state.resCur === it.id;
    pvUse.style.display = '';
  }
  const pvSeg = $('#pvSeg');
  if (pvSeg) {
    pvSeg.hidden = !it.realId;
    pvSeg.textContent = it.needsConfirmation ? t('res.confirmProfile') : t('res.editProfile');
  }
  $('#pvMask').classList.add('on');
}

export function closePv() {
  $('#pvMask').classList.remove('on');
  pvCtx = null;
}

export function openAtsOptCompare(optId) {
  const optIt = findOptItem(optId);
  if (!optIt || !optIt.rawRecord) { toast(t('res.toastOptNotFound')); return; }
  hooks.go('ats');
  if (typeof hooks.openHistoryOpt === 'function') hooks.openHistoryOpt(optIt.rawRecord);
}

export function exportAtsOptItem(optId, btn) {
  const optIt = findOptItem(optId);
  if (!optIt || !optIt.rawRecord) { toast(t('res.toastExportNotFound'), { tone: 'err' }); return; }
  if (!window.LXR || typeof window.LXR.exportOptimization !== 'function') {
    toast(t('res.toastExportNotReady'), { tone: 'err' });
    return;
  }
  const rec = optIt.rawRecord;
  const resumeData = rec.reviewed_content || rec.optimized_content || rec.original_data || {};
  const prevLabel = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = t('res.exporting'); }
  window.LXR.exportOptimization({
    optimizationId: optIt.optId,
    format: 'docx',
    resumeData,
    fileName: optIt.name,
  }).then((res) => {
    if (btn) { btn.disabled = false; btn.textContent = prevLabel || t('res.exportDocx'); }
    if (!res || !res.blob) {
      toast(t('res.toastExportFailed'), { tone: 'err' });
      return;
    }
    downloadBlob(res.blob, res.fileName || (optIt.name + '.docx'));
    toast(t('res.toastExported', { name: optIt.name }), { tone: 'ok' });
  }).catch((error) => {
    if (btn) { btn.disabled = false; btn.textContent = prevLabel || t('res.exportDocx'); }
    toast((error && (error.serverMessage || error.message)) || t('res.toastExportFailed'), { tone: 'err' });
  });
}

export function exportPvOpt(kind, btn) {
  if (!pvCtx || !pvCtx.ats || !pvCtx.optId) return;
  if (kind === 'docx') { exportAtsOptItem(pvCtx.optId, btn); return; }
  const optIt = findOptItem(pvCtx.optId);
  if (!optIt || !optIt.rawRecord) { toast(t('res.toastExportNotFound'), { tone: 'err' }); return; }
  const rec = optIt.rawRecord;
  const resumeData = rec.reviewed_content || rec.optimized_content || rec.original_data || {};
  if (kind === 'pdf') {
    const prevLabel = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = t('res.exporting'); }
    exportServerResumeFile(
      'pdf',
      {
        optimizationId: optIt.optId,
        resumeData,
        fileName: optIt.name,
        doneToast: t('res.toastExported', { name: optIt.name }),
      },
      downloadBlob,
      () => exportAtsResume('pdf', resumeData, optIt.name),
    ).finally(() => {
      if (btn) { btn.disabled = false; btn.textContent = prevLabel; }
    });
    return;
  }
  exportAtsResume(kind, resumeData, optIt.name);
}

export function openFm(cfg) {
  fmCfg = cfg;
  fmPick = cfg.pick || null;
  $('#fmBadge').textContent = cfg.badge || t('res.modalBadgeDefault');
  $('#fmTitle').textContent = cfg.title || '';
  $('#fmNote').textContent = cfg.note || '';
  $('#fmBody').innerHTML = cfg.body || '';
  $('#fmOk').textContent = cfg.okText || t('res.modalOkDefault');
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
    badge: t('res.modalFolderBadge'),
    title: t('res.modalFolderNewTitle'),
    note: t('res.modalFolderNewNote'),
    body: '<input class="fmin" id="fmInput" placeholder="' + esc(t('res.modalFolderNewPh')) + '">',
    okText: t('res.modalCreate'),
    onOk(v) {
      v = (v || '').trim();
      if (!v) { toast(t('res.toastFolderNameReq')); return; }
      if (isReservedFolderName(v)) { toast(t('res.toastFolderReserved', { name: v })); return; }
      if (state.resData.folders.some((f) => f.name === v || displayFolderName(f.id) === v)) {
        toast(t('res.toastFolderDup'));
        return;
      }
      const id = 'f' + Date.now();
      state.resData.folders.push({ id, name: v });
      saveRes(); resFilter = id; closeFm(); renderRes();
      toast(t('res.toastFolderCreated', { name: v }));
    },
  });
}

export function askFolderRename() {
  if (!resFilter || resFilter === ':ats') return;
  const f = folderById(resFilter); if (!f) return;
  openFm({
    badge: t('res.modalFolderBadge'),
    title: t('res.modalFolderRenTitle'),
    note: t('res.modalFolderRenNote'),
    body: '<input class="fmin" id="fmInput" value="' + esc(displayFolderName(f.id)) + '">',
    okText: t('res.save'),
    onOk(v) {
      v = (v || '').trim();
      if (!v) { toast(t('res.toastNameEmpty')); return; }
      if (isReservedFolderName(v)) { toast(t('res.toastFolderReserved', { name: v })); return; }
      if (state.resData.folders.some((x) => x.id !== f.id && (x.name === v || displayFolderName(x.id) === v))) {
        toast(t('res.toastFolderDup'));
        return;
      }
      f.name = v; saveRes(); closeFm(); renderRes();
      toast(t('res.toastFolderRenamed', { name: v }));
    },
  });
}

export function askFolderDel() {
  if (!resFilter || resFilter === ':ats') {
    toast(t('res.toastFolderFixedDel'));
    return;
  }
  const f = folderById(resFilter); if (!f) return;
  const origItems = originalResumes();
  const n = origItems.filter((i) => i.folder === f.id).length;
  const fallbackFolder = state.resData.folders.some((x) => x.id === 'f0' && x.id !== f.id) ? 'f0' : '';
  const fallbackLabel = fallbackFolder ? displayFolderName(fallbackFolder) : t('res.folderOrig');
  openFm({
    badge: t('res.modalFolderBadge'),
    title: t('res.modalFolderDelTitle', { name: displayFolderName(f.id) }),
    danger: true,
    note: n
      ? t('res.modalFolderDelNoteItems', { count: n, target: fallbackLabel })
      : t('res.modalFolderDelNoteEmpty'),
    okText: t('res.folderDelBtn'),
    onOk() {
      state.resData.items.forEach((i) => { if (i.folder === f.id) i.folder = fallbackFolder; });
      state.resData.folders = state.resData.folders.filter((x) => x.id !== f.id);
      saveRes(); resFilter = ''; closeFm(); renderRes();
      toast(n ? t('res.toastFolderDeletedItems', { count: n, target: fallbackLabel }) : t('res.toastFolderDeleted'));
    },
  });
}

export function askResMove(id) {
  const it = resById(id); if (!it || it.ats) return;
  const origItems = originalResumes();
  const body = '<div class="fmpicks">' + state.resData.folders.map((f) => {
    const cnt = origItems.filter((x) => x.folder === f.id).length;
    return '<button class="fmpick' + (it.folder === f.id ? ' on' : '') + '" type="button" data-fpick="' + f.id + '">'
      + '<span>' + esc(displayFolderName(f.id)) + '</span><b style="font-weight:400;font-size:11px;color:var(--muted-2)">'
      + esc(t('res.itemCountShort', { count: cnt })) + '</b></button>';
  }).join('') + '</div>';
  openFm({
    badge: t('res.modalMoveBadge'),
    title: t('res.modalMoveTitle', { name: it.name }),
    body,
    okText: t('res.modalMoveOk'),
    pick: it.folder,
    onOk(v, pick) {
      if (!pick || pick === ':ats') { toast(t('res.toastMovePickReq')); return; }
      it.folder = pick; saveRes(); closeFm(); renderRes();
      toast(t('res.toastMovedTo', { folder: displayFolderName(pick) }));
    },
  });
}

export function askResRename(id) {
  const it = resById(id); if (!it || it.ats) return;
  openFm({
    badge: t('res.rename'),
    title: t('res.modalResRenTitle'),
    body: '<input class="fmin" id="fmInput" value="' + esc(it.name) + '">',
    okText: t('res.save'),
    onOk(v) {
      v = (v || '').trim();
      if (!v) { toast(t('res.toastFileNameEmpty')); return; }
      it.name = v; saveRes(); closeFm(); renderRes();
      toast(t('res.toastRenamedTo', { name: v }));
    },
  });
}

export function askResDel(id) {
  if (String(id || '').startsWith('opt:')) {
    const optIt = findOptItem(id);
    if (!optIt) return;
    openFm({
      badge: t('res.modalDelOptBadge'),
      title: t('res.modalDelTitle', { name: optIt.name }),
      danger: true,
      note: t('res.modalDelOptNote'),
      okText: t('res.delete'),
      onOk() {
        function finish() {
          removeAtsHistoryItem(optIt.optId);
          closeFm();
          renderRes();
          toast(t('res.toastOptDeleted', { name: optIt.name }));
        }
        if (window.LXR && typeof window.LXR.deleteOptimization === 'function') {
          window.LXR.deleteOptimization(optIt.optId).then(finish).catch((error) => {
            if (error && error.status === 404) { finish(); return; }
            toast((error && (error.serverMessage || error.message)) || t('res.toastDelFailed'));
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
    badge: t('res.modalDelResBadge'),
    title: t('res.modalDelTitle', { name: it.name }),
    danger: true,
    note: cur ? t('res.modalDelCurNote') : t('res.modalDelOtherNote'),
    okText: t('res.delete'),
    onOk() {
      function finish() {
        const deletedRealId = it.realId ? String(it.realId) : '';
        if (deletedRealId && window.LXR) {
          if (Array.isArray(window.LXR.resumeItems)) {
            window.LXR.resumeItems = window.LXR.resumeItems.filter((x) => x && String(x.realId) !== deletedRealId);
          }
          if (window.LXR.resumesById && typeof window.LXR.resumesById.delete === 'function') {
            window.LXR.resumesById.delete(deletedRealId);
          }
          if (!window.LXR.resumeItems || !window.LXR.resumeItems.length) {
            window.LXR.meProfile = null;
          }
        }
        state.resData.items = state.resData.items.filter((x) => x.id !== id);
        if (cur) { state.resCur = state.resData.items.length ? state.resData.items[0].id : ''; lsSet(K_RES_CUR, state.resCur); }
        saveRes(); closeFm(); renderRes();
        if (typeof hooks.onResumeDeleted === 'function') hooks.onResumeDeleted(deletedRealId);
        if (typeof hooks.paintMe === 'function') hooks.paintMe();
        toast(t('res.toastResDeleted', { name: it.name }));
      }
      if (window.LXR && window.LXR.deleteResume && it.realId) {
        window.LXR.deleteResume(it.realId).then(finish).catch((error) => {
          const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
          if (error.status === 404) {
            finish();
            toast(t('res.toastResGoneLocal', { name: it.name }));
          } else if (isLocal && (error.status === 500 || error.status === 403 || error.status === 405)) {
            finish();
            toast(t('res.toastResLocalReadonly', { name: it.name }));
          } else {
            toast(t('res.toastDelFailed'));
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
        toast(t('res.toastResMoved', { name: it.name, folder: displayFolderName(targetFolder) }));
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

onLocaleChange(() => {
  if (!state.booted) return;
  renderRes();
  const mask = $('#pvMask');
  if (pvCtx && mask && mask.classList.contains('on')) {
    const body = $('#pvBody');
    const top = body ? body.scrollTop : 0;
    openPv(pvCtx.id);
    if (body) body.scrollTop = top;
  }
});
