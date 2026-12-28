// ATS session target matching, score extraction, acceptance mutators, and local queue sync helpers.
import { state, hooks, K_OPT, K_REAL_ATS, lsSet, jobKey, lookupCompanyLogo } from './state.js';
import { toast } from './ui.js';
import { t } from './i18n-mod.js';
import { markJobDone, renderQueue, enqueueAtsOptimizedToMock } from './queue.js';
import { getAtsHistoryState, refreshAtsHistory, isOptRecordSaved } from './ats-workspace.js';
import { optimizePayload, getTarget } from './ats-diagnose-state.js';
import { coerceResumeData, mapRealOptimization, verificationFlags } from './ats-export.js';
import { buildRunnerHead } from './ats-runner-view.js';

const COMPARE_TABS = ['compare', 'report', 'keywords', 'history'];

export function resumeNameOf(resumeId) {
  const hit = ((window.LXR && window.LXR.resumeItems) || []).find((it) => String(it.realId) === String(resumeId));
  return hit ? String(hit.name || hit.fileName || '') : '';
}

function normText(v) { return String(v || '').trim().toLowerCase(); }

export function jobKeyForId(jobId) {
  const nid = Number(jobId);
  if (!nid) return '';
  const hit = (state.jobs || []).find((j) => j && Number(j.id) === nid);
  return hit ? jobKey(hit) : '';
}

export function makeTargetJob(id, company, position, region, level) {
  const c = company || t('ats.common.customTarget');
  const title = position || t('ats.common.targetRole');
  const hit = company ? lookupCompanyLogo(company) : { src: '', fb: '' };
  return {
    id: id || 0, c, title, city: region || '—', level: level || t('ats.common.atsTrack'), payText: '',
    i: String(company || position || 'A').trim().charAt(0).toUpperCase() || 'A',
    logo: hit.src, logoFallback: hit.fb,
  };
}

export function resolveOptJobKey(jobId, company, position, region) {
  const fromList = jobKeyForId(jobId);
  if (fromList) return fromList;
  const nid = Number(jobId);
  const co = String(company || '').trim();
  const pos = String(position || '').trim();
  if (co && pos) {
    const k = jobKey({ c: co, title: pos });
    if (Number.isFinite(nid) && nid > 0) {
      if (window.LXR && window.LXR.idByKey && !window.LXR.idByKey.get(k)) {
        window.LXR.idByKey.set(k, String(nid));
      }
      if (!state.matchCards[k]) {
        state.matchCards[k] = makeTargetJob(String(nid), co, pos, region || '', '');
      }
    }
    return k;
  }
  return (Number.isFinite(nid) && nid > 0) ? String(nid) : '';
}

export function resolveSessionQueueKey(atsOpt) {
  if (!atsOpt) return '';
  const k = atsOpt.k || jobKeyForId(atsOpt.j && atsOpt.j.id)
    || (atsOpt.j && Number(atsOpt.j.id) > 0 && atsOpt.j.c && atsOpt.j.title ? jobKey(atsOpt.j) : '');
  if (k && !atsOpt.k) atsOpt.k = k;
  return k;
}

export function formatScoreSummary(before, after) {
  const b = Number(before);
  const a = Number(after);
  if (Number.isFinite(b) && Number.isFinite(a)) {
    const diff = a - b;
    const tag = diff > 0 ? ' (+' + diff + ')' : diff < 0 ? ' (' + diff + ')' : ' (' + t('ats.score.flat') + ')';
    return t('ats.score.savedRange', { before: b, after: a, tag });
  }
  if (Number.isFinite(a)) return t('ats.score.savedAfter', { after: a });
  return t('ats.score.savedOnly');
}

export function syncSavedQueueAndCache(atsOpt, statusText, enqueueMock) {
  const qKey = resolveSessionQueueKey(atsOpt);
  if (!qKey) return false;
  if (!state.realAts[qKey]) {
    state.realAts[qKey] = {
      data: atsOpt.realData || null,
      sections: atsOpt.sections || [],
      changes: atsOpt.changes || [],
      acc: atsOpt.acc || {},
      saved: atsOpt.saved || null,
    };
  } else {
    state.realAts[qKey].saved = atsOpt.saved || null;
    state.realAts[qKey].acc = atsOpt.acc || {};
    if (atsOpt.comparison) {
      state.realAts[qKey].comparison = atsOpt.comparison;
      state.realAts[qKey].originalScore = atsOpt.originalScore;
      state.realAts[qKey].optimizedScore = atsOpt.optimizedScore;
    }
  }
  lsSet(K_REAL_ATS, state.realAts);
  state.opt.add(qKey);
  lsSet(K_OPT, Array.from(state.opt));
  markJobDone('ats', qKey, statusText);
  const added = enqueueMock ? enqueueAtsOptimizedToMock(qKey, atsOpt.j) : false;
  renderQueue('ats');
  renderQueue('mock');
  return added;
}

export function matchTargetIdentity(target, candidate) {
  if (!target || !candidate) return false;
  const tRid = String(target.resumeId || '');
  const cRid = String(candidate.resumeId || '');
  if (tRid && cRid && tRid !== cRid) return false;
  const tJob = Number(target.jobId) || 0;
  const cJob = Number(candidate.jobId) || 0;
  if (tJob && cJob) return tJob === cJob;
  if (tJob || cJob) return false;
  const tPos = normText(target.targetPosition);
  const cPos = normText(candidate.targetPosition);
  if (!tPos || !cPos || tPos !== cPos) return false;
  const tCo = normText(target.targetCompany);
  const cCo = normText(candidate.targetCompany);
  return !tCo || !cCo || tCo === cCo;
}

export function extractScores(obj) {
  const cmp = obj && (obj.comparison || obj.score_comparison);
  const bCmp = cmp && cmp.original && Number(cmp.original.match_score);
  const aCmp = cmp && cmp.optimized && Number(cmp.optimized.match_score);
  if (Number.isFinite(bCmp) && Number.isFinite(aCmp)) return { beforeScore: bCmp, afterScore: aCmp, comparison: cmp };
  const bNum = Number(obj && (obj.originalScore ?? obj.original_score ?? obj.diagnosis?.before?.score?.overall));
  const aNum = Number(obj && (obj.optimizedScore ?? obj.optimized_score ?? obj.diagnosis?.after?.score?.overall));
  return {
    beforeScore: Number.isFinite(bNum) ? bNum : null,
    afterScore: Number.isFinite(aNum) ? aNum : null,
    comparison: cmp || null,
  };
}

export function lookupSavedOpt(target, lastVersion) {
  if (!target || !target.resumeId) return null;
  if (lastVersion && lastVersion.saved && !lastVersion.dirty) {
    const j = lastVersion.j || {};
    const ok = matchTargetIdentity(target, {
      resumeId: lastVersion.resumeId,
      jobId: j.id,
      targetPosition: j.title,
      targetCompany: j.c,
    });
    if (ok) {
      const sc = extractScores(lastVersion);
      return {
        optimizationId: lastVersion.optimizationId,
        beforeScore: sc.beforeScore,
        afterScore: sc.afterScore,
        comparison: sc.comparison,
        k: lastVersion.k || jobKeyForId(j.id),
        jobId: Number(j.id) || 0,
        fromMemory: true,
        st: lastVersion,
      };
    }
  }
  const hist = getAtsHistoryState();
  const items = Array.isArray(hist && hist.items) ? hist.items : [];
  const rec = items.find((item) => item && isOptRecordSaved(item) && matchTargetIdentity(target, {
    resumeId: item.resume_id,
    jobId: item.job_id,
    targetPosition: item.target_position,
    targetCompany: item.target_company,
  }));
  if (rec) {
    const sc = extractScores(rec);
    return {
      optimizationId: rec.id,
      beforeScore: sc.beforeScore,
      afterScore: sc.afterScore,
      comparison: sc.comparison,
      k: resolveOptJobKey(rec.job_id, rec.target_company, rec.target_position, rec.target_region),
      jobId: Number(rec.job_id) || 0,
      fromMemory: false,
      record: rec,
    };
  }
  return null;
}

export function resolveOptimizePayload(atsOpt, fallbackResumeId) {
  const fromDiag = optimizePayload();
  const target = getTarget();
  if (state.view === 'ats' && atsOpt && atsOpt.j) {
    const runnerCand = {
      resumeId: atsOpt.resumeId || fallbackResumeId,
      jobId: atsOpt.j.id,
      targetPosition: atsOpt.j.title,
      targetCompany: atsOpt.j.c,
    };
    if (fromDiag && target && matchTargetIdentity(target, runnerCand)) return fromDiag;
    const rid = Number(atsOpt.resumeId || fallbackResumeId || (target && target.resumeId));
    if (rid > 0) {
      const out = { resumeId: rid };
      if (Number(atsOpt.j.id) > 0) out.jobId = Number(atsOpt.j.id);
      if (atsOpt.j.title) out.targetPosition = atsOpt.j.title;
      if (atsOpt.j.c && atsOpt.j.c !== t('ats.common.customTarget')) out.targetCompany = atsOpt.j.c;
      if (atsOpt.j.city && atsOpt.j.city !== '—') out.targetRegion = atsOpt.j.city;
      const jd = (atsOpt.realData && atsOpt.realData.jd_content) || '';
      if (jd) out.jdContent = jd;
      return out;
    }
  }
  if (!fromDiag || !target || !target.resumeId) return null;
  return fromDiag;
}

export function applyModuleAcceptance(atsOpt, sec, mode, onChanged) {
  if (!atsOpt) return;
  let changed = false;
  let flaggedAccepted = 0;
  atsOpt.changes.forEach((c) => {
    if (c.sec !== sec) return;
    if (mode === 'accept') {
      if (!atsOpt.acc[c.id]) {
        atsOpt.acc[c.id] = 1;
        changed = true;
        if (c.flagDetail) flaggedAccepted++;
      }
    } else if (mode === 'skip' && atsOpt.acc[c.id]) {
      atsOpt.acc[c.id] = 0;
      changed = true;
    }
  });
  if (changed) {
    onChanged();
    if (mode === 'accept' && flaggedAccepted > 0) {
      toast(t('ats.toast.acceptedWithFlagged', { count: flaggedAccepted }));
    }
  }
}

export function applyAllAcceptance(atsOpt, mode, onChanged) {
  if (!atsOpt || !Array.isArray(atsOpt.changes) || !atsOpt.changes.length) return;
  const targetVal = mode === 'accept' ? 1 : 0;
  let changed = false;
  let flaggedTotal = 0;
  atsOpt.changes.forEach((c) => {
    if (c.flagDetail) flaggedTotal++;
    if (Number(Boolean(atsOpt.acc[c.id])) !== targetVal) {
      atsOpt.acc[c.id] = targetVal;
      changed = true;
    }
  });
  if (changed) onChanged();
  const total = atsOpt.changes.length;
  if (mode === 'accept') {
    toast(flaggedTotal > 0
      ? t('ats.toast.allAcceptedWithFlagged', { total, flagged: flaggedTotal })
      : t('ats.toast.allAccepted', { total }));
  } else {
    toast(t('ats.toast.allSkipped', { total }));
  }
}

export function switchCompareTab(atsOpt, tab, repaint) {
  if (!atsOpt) return;
  const next = COMPARE_TABS.indexOf(tab) > -1 ? tab : 'compare';
  atsOpt.tab = next;
  if (next === 'history' && !getAtsHistoryState().loaded) refreshAtsHistory();
  repaint();
}

export function markAcceptanceDirty(atsOpt, repaint) {
  if (!atsOpt) return;
  atsOpt.justSaved = false;
  atsOpt.saveError = '';
  if (atsOpt.saved) atsOpt.dirty = true;
  if (atsOpt.comparison) atsOpt.comparison = null;
  repaint();
  hooks.renderJobs();
}

export function buildPatchChangeItems(changes, acc) {
  const accepted = acc || {};
  return (Array.isArray(changes) ? changes : []).slice(0, 24).map((c, idx) => ({
    id: String((c && c.serverId) || ('change-' + (idx + 1))).trim().slice(0, 100),
    section: String((c && c.section) || 'summary').trim().slice(0, 100) || 'summary',
    title: String((c && (c.title || c.label)) || '').trim().slice(0, 200),
    before: String((c && c.before) || '').slice(0, 2000),
    after: String((c && c.after) || '').trim().slice(0, 2000) || String((c && c.before) || '-').slice(0, 2000) || '-',
    rationale: String((c && c.rationale) || '').trim().slice(0, 1000),
    evidence: String((c && c.evidence) || '').slice(0, 2000),
    jd_keywords: Array.isArray(c && c.jdKeywords)
      ? c.jdKeywords.map((x) => String(x || '').trim().slice(0, 80)).filter(Boolean).slice(0, 12)
      : [],
    status: accepted[c.id] ? 'accepted' : 'skipped',
  }));
}

export function buildSavedHistoryRecord(st, reviewData, items, serverRow) {
  const srv = serverRow && typeof serverRow === 'object' ? serverRow : {};
  const raw = st && st.realData && typeof st.realData === 'object' ? st.realData : {};
  const j = (st && st.j) || {};
  const nowIso = new Date().toISOString();
  const id = Number(srv.id || (st && st.optimizationId) || 0);
  if (!id) return null;
  const company = srv.target_company ?? raw.target_company
    ?? (j.c && j.c !== t('ats.common.customTarget') ? j.c : '');
  const position = srv.target_position ?? raw.target_position ?? j.title ?? '';
  const region = srv.target_region ?? raw.target_region ?? (j.city && j.city !== '—' ? j.city : '');
  return Object.assign({}, raw, srv, {
    id,
    resume_id: srv.resume_id ?? raw.resume_id ?? (st && st.resumeId ? Number(st.resumeId) : null),
    job_id: srv.job_id ?? raw.job_id ?? (Number(j.id) > 0 ? Number(j.id) : null),
    target_company: company || '',
    target_position: position || '',
    target_region: region || null,
    original_data: srv.original_data || (st && st.originalData) || raw.original_data || {},
    optimized_content: (srv.optimized_content && typeof srv.optimized_content === 'object')
      ? srv.optimized_content
      : ((st && st.baseResumeData) || reviewData),
    reviewed_content: reviewData,
    change_items: items,
    score_comparison: (st && st.comparison) || srv.score_comparison || raw.score_comparison || null,
    original_score: (st && st.originalScore != null) ? st.originalScore : (srv.original_score ?? raw.original_score ?? null),
    optimized_score: (st && st.optimizedScore != null) ? st.optimizedScore : (srv.optimized_score ?? raw.optimized_score ?? null),
    diagnosis: (st && st.diagnosis) || raw.diagnosis || null,
    verification: (st && st.verification) || raw.verification || null,
    engine: (st && st.engine) || raw.engine || null,
    created_at: srv.created_at || raw.created_at || nowIso,
    updated_at: srv.updated_at || nowIso,
  });
}

export function buildHistoryOptState(record) {
  const j = makeTargetJob(record.job_id, record.target_company, record.target_position, record.target_region, t('ats.hist.versionNum', { id: record.id }));
  const baseResumeData = coerceResumeData(record.optimized_content, record.reviewed_content);
  const resumeData = coerceResumeData(record.reviewed_content, record.optimized_content);
  const originalData = coerceResumeData(record.original_data, null);
  const mapped = mapRealOptimization({
    original_data: originalData, resume_data: baseResumeData,
    change_items: Array.isArray(record.change_items) ? record.change_items : [],
  });
  const flags = verificationFlags(record);
  const acc = {};
  mapped.changes.forEach((c) => {
    const hit = flags[String(c.serverId)];
    if (hit) c.flagDetail = hit;
    acc[c.id] = c.status === 'skipped' ? 0 : (c.status === 'pending' && hit ? 0 : 1);
  });
  const alreadySaved = isOptRecordSaved(record);
  return {
    j, k: resolveOptJobKey(record.job_id, record.target_company, record.target_position, record.target_region),
    head: buildRunnerHead(j, t('ats.runner.statusHistory'), alreadySaved), real: true, isHistory: true,
    realData: record, baseResumeData, originalData, resumeData, optimizationId: record.id,
    sections: mapped.sections, changes: mapped.changes, acc,
    saved: alreadySaved ? { real: true, name: t('ats.hist.optVersionNum', { id: record.id }) } : null,
    comparison: alreadySaved ? (record.score_comparison || null) : null, scoring: false, saving: false, diagnosis: record.diagnosis || null,
    originalScore: record.original_score, optimizedScore: record.optimized_score,
    resumeId: record.resume_id, resumeName: resumeNameOf(record.resume_id),
    verification: record.verification || null, engine: record.engine || null,
  };
}

export function resolveSavedExportState(target, lastVersion) {
  const hit = lookupSavedOpt(target, lastVersion);
  if (!hit) return null;
  if (hit.fromMemory && hit.st && hit.st.saved && !hit.st.dirty && hit.st.resumeData) return hit.st;
  if (hit.record) {
    const st = buildHistoryOptState(hit.record);
    return (st && st.saved && st.resumeData) ? st : null;
  }
  return null;
}

export function saveToastOpts(optId) {
  return optId && typeof hooks.openResumeAtsOpt === 'function'
    ? { tone: 'ok', duration: 4800, actionLabel: t('ats.toast.viewInResume'), onAction: () => hooks.openResumeAtsOpt(optId) }
    : { tone: 'ok' };
}
