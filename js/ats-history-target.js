/* 用服务端优化历史兜底恢复 ATS 目标：
   没有收藏 / 投递、localStorage 里也没有目标时，取最近一条简历仍可用的历史记录
   （resume_id、job_id、target_*、jd_content）作为目标，诊断本身零积分。 */
import { state } from './state.js';
import { getTarget, setTarget } from './ats-diagnose-state.js';

const HISTORY_PAGE = 20;
let tried = false;

export function targetFromHistoryRecord(record, resumes, selectedResumeId) {
  if (!record) return null;
  if (record.job_is_offline === true) return null;
  const list = Array.isArray(resumes) ? resumes : [];
  const rid = record.resume_id ? String(record.resume_id) : '';
  if (rid && !list.some((it) => String(it.realId) === rid)) return null;
  const resumeId = rid || String(selectedResumeId || '');
  const pos = String(record.target_position || '').trim();
  const jobId = Number(record.job_id) || 0;
  if (jobId > 0 && state.offJobIds && state.offJobIds.has(jobId)) return null;
  if (!resumeId || (!pos && !jobId)) return null;
  return {
    resumeId,
    jobId,
    targetPosition: pos,
    targetCompany: String(record.target_company || ''),
    targetRegion: String(record.target_region || ''),
    jdContent: String(record.jd_content || ''),
  };
}

export function restoreTargetFromHistory(options) {
  const opts = options || {};
  if (tried || getTarget()) return;
  if (!window.LXR || typeof window.LXR.optimizeHistory !== 'function') return;
  tried = true;
  window.LXR.optimizeHistory(null, null, { limit: HISTORY_PAGE, offset: 0 }).then((data) => {
    const items = Array.isArray(data) ? data : ((data && data.optimizations) || []);
    const record = items.find((it) => targetFromHistoryRecord(it, opts.resumes, opts.selectedResumeId));
    const next = record ? targetFromHistoryRecord(record, opts.resumes, opts.selectedResumeId) : null;
    if (next && !getTarget()) setTarget(next);
  }).catch(() => { tried = false; });
}
