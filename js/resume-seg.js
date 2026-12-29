// Resume segmentation confirmation/override panel and full structured resume preview.
import { state, hooks, lsSet, K_RES, K_RES_CUR, applyBridgeResumes } from './state.js';
import { $, esc, toast } from './ui.js';
import { t, onLocaleChange } from './i18n-mod.js';
import { orderedResumeSections, resumeSectionHeading, customSectionByKey } from './ats-resume-text.js';

function getStageOptions() {
  return [
    { v: 'junior', label: t('res.seg.stage.junior') },
    { v: 'senior', label: t('res.seg.stage.senior') },
    { v: 'returning_intern', label: t('res.seg.stage.returning_intern') },
    { v: 'experienced', label: t('res.seg.stage.experienced') },
  ];
}

function getTierOptions() {
  return [
    { v: 1, label: t('res.seg.tier.1') },
    { v: 2, label: t('res.seg.tier.2') },
    { v: 3, label: t('res.seg.tier.3') },
  ];
}

function getMajorOptions() {
  return [
    { v: 'aligned', label: t('res.seg.major.aligned') },
    { v: 'related', label: t('res.seg.major.related') },
    { v: 'unrelated', label: t('res.seg.major.unrelated') },
  ];
}

function getRegionOptions() {
  return [
    { v: 'us', label: t('res.seg.region.us') },
    { v: 'uk', label: t('res.seg.region.uk') },
    { v: 'sg', label: t('res.seg.region.sg') },
    { v: 'cn_t1', label: t('res.seg.region.cn_t1') },
    { v: 'cn_t2', label: t('res.seg.region.cn_t2') },
  ];
}

function stageLabel(raw) {
  const code = normStage(raw);
  const hit = getStageOptions().find((o) => o.v === code);
  return hit ? hit.label : String(raw || '');
}

function regionLabel(code) {
  const c = String(code || '').toLowerCase();
  const hit = getRegionOptions().find((o) => o.v === c);
  return hit ? hit.label : String(code || '');
}

let segDraft = null;
let segDismissedId = null;
let segBusy = false;
let segView = 'resume'; // Host view for the draft panel: 'resume' (default) | 'ats' (empty-state upload card)

function rawResumeOf(realId) {
  const map = window.LXR && window.LXR.resumesById;
  if (map && typeof map.get === 'function') return map.get(String(realId)) || null;
  return null;
}

function normStage(raw) {
  const s = String(raw || '').toLowerCase();
  if (s === 'junior' || s === 'senior' || s === 'experienced' || s === 'returning_intern') return s;
  if (s === 'new_grad' || s === 'grad') return 'senior';
  return 'senior';
}

function normRegions(list) {
  const map = { us: 'us', usa: 'us', ca: 'us', uk: 'uk', gb: 'uk', sg: 'sg', cn: 'cn_t1', cn_t1: 'cn_t1', cn_t2: 'cn_t2' };
  const out = [];
  (Array.isArray(list) ? list : []).forEach((item) => {
    const code = map[String(item || '').trim().toLowerCase()];
    if (code && !out.includes(code)) out.push(code);
  });
  return out.length ? out : ['us'];
}

function initDraftFrom(realId) {
  const raw = rawResumeOf(realId);
  const seg = (raw && raw.segmentation) || {};
  const ov = (raw && raw.segmentation_overrides) || {};
  const intention = (raw && raw.profile && raw.profile.intention) || {};
  const roles = Array.isArray(intention.roles) ? intention.roles : (Array.isArray(seg.roles) ? seg.roles : []);
  segDraft = {
    realId: String(realId),
    fileName: (raw && raw.file_name) || '',
    confirmed: Boolean(raw && raw.segmentation_confirmed),
    careerStage: normStage(ov.careerStage || seg.careerStage),
    schoolTier: [1, 2, 3].includes(Number(ov.schoolTier || seg.schoolTier)) ? Number(ov.schoolTier || seg.schoolTier) : 2,
    majorMatch: ['aligned', 'related', 'unrelated'].includes(ov.majorMatch || seg.majorMatch) ? (ov.majorMatch || seg.majorMatch) : 'aligned',
    regions: normRegions(ov.regions || seg.regions),
    rolesText: roles.join(', '),
    summary: seg.summary || '',
  };
}

// Defaults to the resume view; when opened from the ATS empty state, mounts inside #atsSegPanel.
function segHost() {
  if (segView === 'ats' && state.view !== 'ats' && state.view !== 'diag') segView = 'resume';
  return segView === 'ats' ? $('#atsSegPanel') : $('#resSegPanel');
}

export function activeAtsSegId() {
  return segDraft && segView === 'ats' && (state.view === 'ats' || state.view === 'diag')
    ? String(segDraft.realId)
    : '';
}

export function openSegPanel(realId) {
  if (!realId) return;
  segDismissedId = null;
  segView = (state.view === 'ats' || state.view === 'diag') && $('#atsSegPanel') ? 'ats' : 'resume';
  initDraftFrom(realId);
  if (segView === 'ats' && typeof hooks.renderAtsWorkspace === 'function') hooks.renderAtsWorkspace();
  else renderSegPanel();
  const box = segHost();
  if (box) try { box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
}

export function closeSegPanel() {
  const wasAts = segView === 'ats';
  if (segDraft) segDismissedId = segDraft.realId;
  segDraft = null;
  const box = segHost();
  if (box) { box.hidden = true; box.innerHTML = ''; }
  if (wasAts && (state.view === 'ats' || state.view === 'diag') && typeof hooks.renderAtsWorkspace === 'function') {
    hooks.renderAtsWorkspace();
  }
}

// Auto-prepares the inline confirmation panel in ATS/Diag empty state when a pending resume exists,
// unless the user explicitly collapsed it in this session.
export function ensureAtsSegPanel() {
  if (state.view !== 'ats' && state.view !== 'diag') return '';
  const items = state.resData.items || [];
  if (segDraft && !items.some((it) => it && String(it.realId) === String(segDraft.realId) && !it.confirmed)) {
    segDraft = null;
  }
  if (segDraft) {
    segView = 'ats';
    return String(segDraft.realId);
  }
  const pending = items.filter((it) => it && it.realId && it.needsConfirmation);
  if (!pending.length) return '';
  const picked = pending.find((it) => it.id === state.resCur) || pending.find((it) => it.isPrimary) || pending[0];
  if (!picked || String(picked.realId) === String(segDismissedId)) return '';
  segView = 'ats';
  initDraftFrom(String(picked.realId));
  return String(picked.realId);
}

// Re-mounts the confirmation panel after ATS empty state re-renders #atsSegPanel.
export function restoreSegPanel() {
  if (segDraft && segView === 'ats' && (state.view === 'ats' || state.view === 'diag')) renderSegPanel();
}

export function renderSegPanel() {
  const box = segHost();
  if (!box) return;
  const items = state.resData.items || [];
  const pendingItem = items.find((it) => it && it.realId && it.needsConfirmation);

  if (segDraft && !items.some((it) => String(it.realId) === String(segDraft.realId))) {
    segDraft = null;
  }
  // Do not auto-expand inside ATS empty state; only expand when explicitly opened there.
  if (!segDraft && segView !== 'ats' && pendingItem && String(pendingItem.realId) !== String(segDismissedId)) {
    initDraftFrom(pendingItem.realId);
  }
  if (!segDraft) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  // Preserve in-progress role input and focus across bridge or locale re-renders.
  const rolesEl = box.querySelector('#segRolesInput');
  const keepFocus = Boolean(rolesEl && document.activeElement === rolesEl);
  if (rolesEl) segDraft.rolesText = rolesEl.value;

  const d = segDraft;
  const displayName = d.fileName || t('res.fallbackName', { id: d.realId });
  const chipGroup = (field, options, activeVal, isMulti) => options.map((opt) => {
    const on = isMulti ? activeVal.includes(opt.v) : String(activeVal) === String(opt.v);
    return '<button type="button" class="seg-chip' + (on ? ' on' : '') + '" data-seg-field="' + field + '" data-seg-val="' + esc(opt.v) + '">'
      + esc(opt.label) + '</button>';
  }).join('');

  box.hidden = false;
  box.innerHTML = '<div class="seg-head">'
    + '<div><span class="seg-badge">' + esc(d.confirmed ? t('res.seg.badgeEdit') : t('res.seg.badgePending')) + '</span>'
    + '<h3>' + esc(t('res.seg.title', { name: displayName })) + '</h3>'
    + '<p>' + esc(t('res.seg.desc')) + '</p></div>'
    + '<button type="button" class="btn-ghost seg-close" data-seg-close>' + esc(t('res.seg.collapse')) + '</button></div>'
    + (d.summary ? '<div class="seg-summary">' + esc(t('res.seg.aiSummary', { summary: d.summary })) + '</div>' : '')
    + '<div class="seg-grid">'
    + '<div class="seg-row"><label>' + esc(t('res.seg.lblStage')) + '</label><div class="seg-chips">' + chipGroup('careerStage', getStageOptions(), d.careerStage, false) + '</div></div>'
    + '<div class="seg-row"><label>' + esc(t('res.seg.lblRegions')) + '</label><div class="seg-chips">' + chipGroup('regions', getRegionOptions(), d.regions, true) + '</div></div>'
    + '<div class="seg-row"><label>' + esc(t('res.seg.lblTier')) + '</label><div class="seg-chips">' + chipGroup('schoolTier', getTierOptions(), d.schoolTier, false) + '</div></div>'
    + '<div class="seg-row"><label>' + esc(t('res.seg.lblMajor')) + '</label><div class="seg-chips">' + chipGroup('majorMatch', getMajorOptions(), d.majorMatch, false) + '</div></div>'
    + '<div class="seg-row seg-wide"><label for="segRolesInput">' + esc(t('res.seg.lblRoles')) + '</label>'
    + '<input id="segRolesInput" class="seg-input" type="text" value="' + esc(d.rolesText) + '" placeholder="' + esc(t('res.seg.rolesPh')) + '"></div>'
    + '</div>'
    + '<div class="seg-foot"><span class="seg-hint" id="segError"></span>'
    + '<button type="button" class="btn-lime" id="segConfirmBtn" data-seg-submit' + (segBusy ? ' disabled' : '') + '>'
    + esc(segBusy ? t('res.seg.submitting') : (d.confirmed ? t('res.seg.saveAndReconfirm') : t('res.seg.confirmUnlock'))) + '</button></div>';
  if (keepFocus) {
    const next = box.querySelector('#segRolesInput');
    if (next) {
      next.focus();
      try { next.setSelectionRange(next.value.length, next.value.length); } catch (e) {}
    }
  }
}

export function handleSegPanelClick(e) {
  if (e.target.closest('[data-seg-close]')) { closeSegPanel(); return true; }
  const chip = e.target.closest('[data-seg-field]');
  if (chip && segDraft) {
    const field = chip.dataset.segField;
    const val = chip.dataset.segVal;
    if (field === 'careerStage') segDraft.careerStage = val;
    else if (field === 'schoolTier') segDraft.schoolTier = Number(val);
    else if (field === 'majorMatch') segDraft.majorMatch = val;
    else if (field === 'regions') {
      const idx = segDraft.regions.indexOf(val);
      if (idx >= 0 && segDraft.regions.length > 1) segDraft.regions.splice(idx, 1);
      else if (idx < 0) segDraft.regions.push(val);
    }
    const rolesEl = $('#segRolesInput');
    if (rolesEl) segDraft.rolesText = rolesEl.value;
    renderSegPanel();
    return true;
  }
  if (e.target.closest('[data-seg-submit]') && segDraft && !segBusy) {
    submitSegPanel();
    return true;
  }
  return false;
}

function submitSegPanel() {
  if (!segDraft || !window.LXR || typeof window.LXR.confirmResumeSegmentation !== 'function') return;
  const rolesEl = $('#segRolesInput');
  const rawRoles = rolesEl ? rolesEl.value : segDraft.rolesText;
  const roles = String(rawRoles || '').split(/[,，、/]/).map((s) => s.trim()).filter(Boolean).slice(0, 8);
  const errEl = $('#segError');
  if (errEl) errEl.textContent = '';

  segBusy = true;
  renderSegPanel();
  const payload = {
    overrides: {
      careerStage: segDraft.careerStage,
      schoolTier: segDraft.schoolTier,
      majorMatch: segDraft.majorMatch,
      regions: segDraft.regions.slice(),
    },
    confirm: true,
  };
  if (roles.length) payload.profile = { intention: { roles } };

  const targetId = segDraft.realId;
  window.LXR.confirmResumeSegmentation(targetId, payload).then(() => {
    segBusy = false;
    segDraft = null;
    segDismissedId = targetId;
    applyBridgeResumes();
    lsSet(K_RES, state.resData);
    lsSet(K_RES_CUR, state.resCur);
    hooks.renderRes();
    hooks.paintMe();
    if ((state.view === 'ats' || state.view === 'diag') && hooks.renderAtsWorkspace) hooks.renderAtsWorkspace();
    toast(t('res.seg.toastConfirmed'));
  }).catch((error) => {
    segBusy = false;
    renderSegPanel();
    const boxErr = $('#segError');
    const msg = (error && (error.serverMessage || error.message)) || t('res.seg.confirmFailed');
    if (boxErr) boxErr.textContent = msg;
    toast(msg);
  });
}

function renderExpGroup(title, list, isProject) {
  if (!Array.isArray(list) || !list.length) return '';
  let body = '';
  list.forEach((entry) => {
    if (!entry || typeof entry !== 'object') return;
    const head = isProject
      ? [entry.name, entry.role, Array.isArray(entry.techStack) ? entry.techStack.join(' · ') : ''].filter(Boolean).join(' · ')
      : [entry.role || entry.title, entry.company, [entry.startDate, entry.endDate].filter(Boolean).join(' – ') || entry.period].filter(Boolean).join(' · ');
    const bullets = isProject ? (entry.outcomes || entry.highlights) : entry.highlights;
    body += '<div class="pvexp">' + (head ? '<div class="pvexp-h">' + esc(head) + '</div>' : '');
    if (entry.description) body += '<div class="pvline">' + esc(entry.description) + '</div>';
    if (Array.isArray(bullets) && bullets.length) {
      body += '<ul class="pvbullets">' + bullets.filter(Boolean).map((b) => '<li>' + esc(String(b)) + '</li>').join('') + '</ul>';
    }
    body += '</div>';
  });
  return body ? '<div class="pvsec"><div class="pvh">' + esc(title) + '</div>' + body + '</div>' : '';
}

export function buildStructuredResumeHTML(item, fallbackMe) {
  const raw = item && item.realId ? rawResumeOf(item.realId) : null;
  const info = (raw && raw.user_info) || {};
  const prof = (raw && raw.profile) || {};
  const seg = (raw && raw.segmentation) || {};
  const d = fallbackMe || {};

  const name = String(info.name || d.name || '').trim() || t('res.pv.unnamed');
  const subParts = [info.email || d.mail, info.phone, info.region || d.loc].filter(Boolean).map((x) => esc(String(x)));
  const segTags = [];
  if (seg.careerStage) segTags.push(stageLabel(seg.careerStage));
  if (Array.isArray(seg.regions) && seg.regions.length) {
    segTags.push(seg.regions.map((r) => regionLabel(r)).join(' / '));
  }
  if (raw) segTags.push(raw.segmentation_confirmed ? t('res.pv.profileConfirmed') : t('res.pv.profilePending'));

  let out = '<div class="pvpaper"><div class="pvhd"><div class="pvnm">' + esc(name) + '</div>'
    + (subParts.length ? '<div class="pvcx">' + subParts.join(' · ') + '</div>' : '')
    + (segTags.length ? '<div class="pvtags">' + segTags.map((tg) => '<span>' + esc(tg) + '</span>').join('') + '</div>' : '')
    + '</div>';

  const eduList = Array.isArray(prof.education) && prof.education.length
    ? prof.education.map((e) => [e.school, e.degree, e.major, [e.startYear, e.endYear].filter(Boolean).join('–'), e.gpa ? 'GPA ' + e.gpa : ''].filter(Boolean).join(' · '))
    : [[info.school || d.school, info.degree, info.major || d.major, d.cohort].filter(Boolean).join(' · ')].filter(Boolean);
  if (eduList.length) {
    out += '<div class="pvsec"><div class="pvh">' + esc(t('res.pv.secEducation')) + '</div>'
      + eduList.map((line) => '<div class="pvline">' + esc(line) + '</div>').join('') + '</div>';
  }

  const workAll = [
    ...(Array.isArray(prof.workExperience) ? prof.workExperience : []),
    ...(Array.isArray(prof.internships) ? prof.internships : []),
  ];
  out += renderExpGroup(t('res.pv.secExperience'), workAll, false);
  out += renderExpGroup(t('res.pv.secProjects'), prof.projects, true);

  const skills = Array.isArray(prof.skills) && prof.skills.length
    ? prof.skills
    : (Array.isArray(info.skills) && info.skills.length ? info.skills : (d.stack || []));
  if (skills.length) {
    out += '<div class="pvsec"><div class="pvh">' + esc(t('res.pv.secSkills')) + '</div><div class="pvchips">'
      + skills.map((s) => '<span>' + esc(String(s)) + '</span>').join('') + '</div></div>';
  }

  const intention = prof.intention || {};
  const intentLines = [];
  if (Array.isArray(intention.roles) && intention.roles.length) {
    intentLines.push(t('res.pv.intentRoles', { value: intention.roles.join(' / ') }));
  }
  if (Array.isArray(intention.locations) && intention.locations.length) {
    intentLines.push(t('res.pv.intentLocations', { value: intention.locations.join(' / ') }));
  }
  if (intention.visaStatus || d.visa) {
    intentLines.push(t('res.pv.intentVisa', { value: intention.visaStatus || d.visa }));
  }
  if (Array.isArray(prof.certificates) && prof.certificates.length) {
    intentLines.push(t('res.pv.intentCerts', { value: prof.certificates.join(' · ') }));
  }
  if (intentLines.length) {
    out += '<div class="pvsec"><div class="pvh">' + esc(t('res.pv.secTarget')) + '</div>'
      + intentLines.map((line) => '<div class="pvline">' + esc(line) + '</div>').join('') + '</div>';
  }
  return out + '</div>';
}

export function buildOptimizedResumeHTML(record, fallbackMe) {
  const rec = record || {};
  const data = (rec.reviewed_content && typeof rec.reviewed_content === 'object')
    ? rec.reviewed_content
    : ((rec.optimized_content && typeof rec.optimized_content === 'object')
      ? rec.optimized_content
      : (rec.original_data && typeof rec.original_data === 'object' ? rec.original_data : {}));
  const raw = rec.resume_id ? rawResumeOf(rec.resume_id) : null;
  const info = (raw && raw.user_info) || {};
  const d = fallbackMe || {};
  const contact = (data.contact && typeof data.contact === 'object') ? data.contact : {};

  const name = String(data.name || info.name || d.name || '').trim() || t('res.pv.unnamed');
  const subParts = [
    contact.email || info.email || d.mail,
    contact.phone || info.phone,
    contact.location || info.region || d.loc,
    contact.linkedin,
    contact.github,
    contact.website,
  ].filter(Boolean).map((x) => esc(String(x)));

  const tags = [t('res.pv.atsOptTag')];
  const targetTxt = [rec.target_company, rec.target_position].filter(Boolean).join(' · ');
  if (targetTxt) tags.push(targetTxt);
  const origScore = rec.score_comparison && rec.score_comparison.original && Number.isFinite(Number(rec.score_comparison.original.match_score))
    ? Math.round(Number(rec.score_comparison.original.match_score))
    : (Number.isFinite(Number(rec.original_score)) ? Math.round(Number(rec.original_score)) : null);
  const optScore = rec.score_comparison && rec.score_comparison.optimized && Number.isFinite(Number(rec.score_comparison.optimized.match_score))
    ? Math.round(Number(rec.score_comparison.optimized.match_score))
    : (Number.isFinite(Number(rec.optimized_score)) ? Math.round(Number(rec.optimized_score)) : null);
  if (origScore != null && optScore != null) tags.push(t('res.pv.scoreDelta', { from: origScore, to: optScore }));
  else if (optScore != null) tags.push(t('res.scoreSingle', { score: optScore }));

  let out = '<div class="pvpaper"><div class="pvhd"><div class="pvnm">' + esc(name) + '</div>'
    + (subParts.length ? '<div class="pvcx">' + subParts.join(' · ') + '</div>' : '')
    + '<div class="pvtags">' + tags.map((tg) => '<span>' + esc(tg) + '</span>').join('') + '</div>'
    + '</div>';

  orderedResumeSections(data).forEach((secKey) => {
    const heading = resumeSectionHeading(data, secKey);
    if (secKey === 'summary') {
      out += '<div class="pvsec"><div class="pvh">' + esc(heading) + '</div>'
        + '<div class="pvline">' + esc(String(data.summary || '').trim()) + '</div></div>';
    } else if (secKey === 'education') {
      const eduHtml = (Array.isArray(data.education) ? data.education : []).map((e) => {
        if (!e || typeof e !== 'object') return '<div class="pvline">' + esc(String(e || '').trim()) + '</div>';
        const line = [e.school, e.degree, e.major, e.location, e.period || [e.startYear, e.endYear].filter(Boolean).join('–'), e.gpa ? 'GPA ' + e.gpa : ''].filter(Boolean).join(' · ');
        const dets = Array.isArray(e.details) ? e.details.filter(Boolean).map((dt) => '<div class="pvline">' + esc(String(dt)) + '</div>').join('') : '';
        return (line ? '<div class="pvline">' + esc(line) + '</div>' : '') + dets;
      }).filter(Boolean).join('');
      if (eduHtml) out += '<div class="pvsec"><div class="pvh">' + esc(heading) + '</div>' + eduHtml + '</div>';
    } else if (secKey === 'experience') {
      out += renderExpGroup(heading, data.experience, false);
    } else if (secKey === 'projects') {
      out += renderExpGroup(heading, data.projects, true);
    } else if (secKey === 'skills') {
      const groups = (Array.isArray(data.skill_groups) ? data.skill_groups : []).filter((g) => g && Array.isArray(g.items) && g.items.length);
      if (groups.length) {
        out += '<div class="pvsec"><div class="pvh">' + esc(heading) + '</div>'
          + groups.map((g) => '<div class="pvline">' + (g.category ? '<strong>' + esc(String(g.category)) + ': </strong>' : '') + esc(g.items.join(', ')) + '</div>').join('')
          + '</div>';
      } else {
        const skills = Array.isArray(data.skills) ? data.skills.filter(Boolean) : [];
        if (skills.length) {
          out += '<div class="pvsec"><div class="pvh">' + esc(heading) + '</div><div class="pvchips">'
            + skills.map((s) => '<span>' + esc(String(s)) + '</span>').join('') + '</div></div>';
        }
      }
    } else if (secKey === 'certifications') {
      const certs = Array.isArray(data.certifications) ? data.certifications.filter(Boolean) : [];
      if (certs.length) {
        out += '<div class="pvsec"><div class="pvh">' + esc(heading) + '</div>'
          + certs.map((c) => '<div class="pvline">' + esc(String(c)) + '</div>').join('') + '</div>';
      }
    } else if (secKey.startsWith('custom:')) {
      const sec = customSectionByKey(data, secKey);
      if (!sec) return;
      let body = '';
      if (Array.isArray(sec.items) && sec.items.length) {
        body += '<ul class="pvbullets">' + sec.items.filter(Boolean).map((it) => '<li>' + esc(String(it)) + '</li>').join('') + '</ul>';
      }
      (Array.isArray(sec.entries) ? sec.entries : []).forEach((en) => {
        if (!en) return;
        const head = [en.heading, en.subheading, en.location, en.period].filter(Boolean).join(' · ');
        body += '<div class="pvexp">' + (head ? '<div class="pvexp-h">' + esc(head) + '</div>' : '');
        if (Array.isArray(en.bullets) && en.bullets.length) {
          body += '<ul class="pvbullets">' + en.bullets.filter(Boolean).map((b) => '<li>' + esc(String(b)) + '</li>').join('') + '</ul>';
        }
        body += '</div>';
      });
      if (body) out += '<div class="pvsec"><div class="pvh">' + esc(heading) + '</div>' + body + '</div>';
    }
  });

  return out + '</div>';
}

onLocaleChange(() => {
  if (segDraft) renderSegPanel();
});
