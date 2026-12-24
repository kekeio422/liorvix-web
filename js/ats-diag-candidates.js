/* 诊断工作台下拉岗位候选（已收藏 + ATS 待优化列表，自动去重、过滤已下线）与选择器事件绑定（≤400 行）。 */
import { state, findJob, jobKey, countryLabel } from './state.js';
import { t } from './i18n-mod.js';
import { selectHTML } from './select.js';
import { isJobOffline } from './queue.js';
import { setTarget, setTargetResume } from './ats-diagnose-state.js';
import { getSelectedAtsResumeId, getAtsFavoriteOptions } from './ats-workspace.js';

export const ICON = {
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.4 3.4 19.6h17.2L12 4.4Z"/><path d="M12 10.2v4.2M12 17.4h.01"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M13.4 2.8 5.6 13.4h5.2l-.8 7.8 8-10.8h-5.4Z"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3.2H7.4A2.2 2.2 0 0 0 5.2 5.4v13.2a2.2 2.2 0 0 0 2.2 2.2h9.2a2.2 2.2 0 0 0 2.2-2.2V8.6Z"/><path d="M14 3.2v5.4h4.6"/><path d="M8.6 13.4h6.8M8.6 16.8h4.4"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10.6 3.2 12.4 8l4.8 1.8-4.8 1.8-1.8 4.8-1.8-4.8L4 9.8 8.8 8Z"/><path d="m17.8 14.4.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9Z"/></svg>',
  bulb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9.4 17.4h5.2M10.2 20.4h3.6"/><path d="M12 3.4a5.8 5.8 0 0 0-3.4 10.5v3h6.8v-3A5.8 5.8 0 0 0 12 3.4Z"/></svg>',
  brief: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="7" width="17" height="12.5" rx="2.2"/><path d="M9 7V5.4A1.4 1.4 0 0 1 10.4 4h3.2A1.4 1.4 0 0 1 15 5.4V7"/></svg>',
};

let lastDiagCandidates = [];
let diagSelectBound = false;

function sourceTagLabel(key) {
  return key === 'ats_queue' ? t('ats.dash.srcQueue') : t('ats.dash.srcSaved');
}

export function buildDiagJobCandidates() {
  const byId = new Map();
  const order = [];
  const savedSet = state.saved || new Set();
  const favSynced = Boolean(state.bridgeApplied && state.bridgeApplied.favorites);

  function upsert(item, srcKey) {
    const jid = Number(item && (item.jobId || item.id) || 0);
    if (!Number.isFinite(jid) || jid <= 0) return;
    const company = String(item.targetCompany || item.company || item.c || '').trim();
    const title = String(item.targetPosition || item.title || '').trim();
    if (!title) return;
    const k = item.k || (company && title ? jobKey({ c: company, title }) : '');
    if (isJobOffline(k, jid)) return;
    const region = String(item.targetRegion || item.region || countryLabel(item.cc) || ((item.city && item.city !== '—') ? item.city : '') || '').trim();
    const srcLabel = sourceTagLabel(srcKey);
    const existing = byId.get(jid);
    if (existing) {
      if (existing.sourceKeys.indexOf(srcKey) < 0) existing.sourceKeys.push(srcKey);
      if (existing.sources.indexOf(srcLabel) < 0) existing.sources.push(srcLabel);
      if (!existing.company && company) existing.company = company;
      if (!existing.region && region) existing.region = region;
      if (!existing.k && k) existing.k = k;
      return;
    }
    const entry = {
      jobId: jid,
      company,
      title,
      region,
      k,
      sourceKeys: [srcKey],
      sources: [srcLabel],
    };
    byId.set(jid, entry);
    order.push(entry);
  }

  (state.que.ats || []).forEach((q) => {
    if (!q || !q.k || q.s === 'done') return;
    const j = findJob(q.k) || (state.matchCards && state.matchCards[q.k]) || q.meta || null;
    if (!j) return;
    upsert({
      jobId: j.id || q.jobId,
      company: j.c || j.company,
      title: j.title,
      cc: j.cc,
      city: j.city,
      region: j.region,
      k: q.k,
    }, 'ats_queue');
  });

  (getAtsFavoriteOptions() || []).forEach((fav) => {
    if (!fav || !fav.id) return;
    const fk = (fav.company && fav.title) ? jobKey({ c: fav.company, title: fav.title }) : '';
    if (favSynced && fk && findJob(fk) && !savedSet.has(fk)) return;
    upsert({
      jobId: fav.id,
      company: fav.company,
      title: fav.title,
      region: fav.region,
      k: fk,
    }, 'saved');
  });

  savedSet.forEach((sk) => {
    const j = findJob(sk) || (state.matchCards && state.matchCards[sk]) || null;
    if (!j) return;
    upsert({
      jobId: j.id,
      company: j.c || j.company,
      title: j.title,
      cc: j.cc,
      city: j.city,
      region: j.region,
      k: sk,
    }, 'saved');
  });

  lastDiagCandidates = order;
  return order;
}

export function diagJobSelectHTML(currentTarget, opts) {
  const candidates = buildDiagJobCandidates();
  const options = candidates.map((c) => ({
    value: String(c.jobId),
    text: [c.company, c.title].filter(Boolean).join(' — '),
    desc: [c.sources.join(' · '), c.region].filter(Boolean).join(' · '),
  }));

  const curId = Number(currentTarget && (currentTarget.jobId || currentTarget.id) || 0);
  const curLabel = [
    currentTarget && (currentTarget.targetCompany || currentTarget.company),
    currentTarget && (currentTarget.targetPosition || currentTarget.position),
  ].filter(Boolean).join(' — ');
  let curValue = curId > 0 ? String(curId) : '';

  if (curValue && !options.some((o) => o.value === curValue) && curLabel) {
    options.unshift({
      value: curValue,
      text: curLabel,
      desc: t('ats.dash.currentDiagJob'),
    });
  } else if (!curValue && curLabel) {
    curValue = '__current__';
    options.unshift({
      value: curValue,
      text: curLabel,
      desc: t('ats.dash.currentDiagJob'),
    });
  }

  return selectHTML({
    id: (opts && opts.id) || 'diagJobSelect',
    label: t('ats.dash.switchTargetLabel'),
    size: 'sm',
    className: 'atsd-job-sel' + (opts && opts.className ? ' ' + opts.className : ''),
    icon: ICON.brief,
    value: curValue || (options[0] ? options[0].value : ''),
    options,
    placeholder: t('ats.dash.noCandidates'),
  });
}

export function bindDiagSelectEventsWithKey(onJobKey) {
  if (diagSelectBound || typeof document === 'undefined') return;
  diagSelectBound = true;
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el) return;
    if (el.id === 'diagJobSelect') {
      const val = String(el.value || '').trim();
      if (!val || val === '__current__') return;
      const numId = Number(val);
      const list = lastDiagCandidates.length ? lastDiagCandidates : buildDiagJobCandidates();
      const hit = list.find((c) => Number(c.jobId) === numId);
      if (!hit) return;
      if (typeof onJobKey === 'function') onJobKey(hit.k || '');
      setTarget({
        resumeId: getSelectedAtsResumeId(),
        jobId: hit.jobId,
        targetPosition: hit.title,
        targetCompany: hit.company,
        targetRegion: hit.region,
        jdContent: '',
      });
      return;
    }
    if (el.id === 'diagResumeSelect') {
      const rid = String(el.value || '').trim();
      if (rid) setTargetResume(rid);
    }
  });
}
