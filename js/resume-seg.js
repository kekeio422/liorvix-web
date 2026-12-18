// Resume segmentation confirmation/override panel and full structured resume preview.
import { state, hooks, lsSet, K_RES, K_RES_CUR, applyBridgeResumes } from './state.js';
import { $, $$, esc, toast } from './ui.js';

const STAGE_OPTIONS = [
  { v: 'junior', label: '低年级 · 实习预备' },
  { v: 'senior', label: '应届生 · 校招' },
  { v: 'returning_intern', label: '实习转正' },
  { v: 'experienced', label: '社招 · 有经验' },
];
const TIER_OPTIONS = [
  { v: 1, label: 'T1 · 目标/顶尖院校' },
  { v: 2, label: 'T2 · 重点院校' },
  { v: 3, label: 'T3 · 普通院校' },
];
const MAJOR_OPTIONS = [
  { v: 'aligned', label: '专业强相关' },
  { v: 'related', label: '相关可迁移' },
  { v: 'unrelated', label: '跨专业' },
];
const REGION_OPTIONS = [
  { v: 'us', label: '美国 US' },
  { v: 'uk', label: '英国 UK' },
  { v: 'sg', label: '新加坡 SG' },
  { v: 'cn_t1', label: '国内一线' },
  { v: 'cn_t2', label: '国内二三线' },
];

const STAGE_LABEL = Object.fromEntries(STAGE_OPTIONS.map((o) => [o.v, o.label]));
const REGION_LABEL = Object.fromEntries(REGION_OPTIONS.map((o) => [o.v, o.label]));

let segDraft = null;
let segDismissedId = null;
let segBusy = false;
let segView = 'resume'; // 草稿画在哪个视图：resume（简历页，默认）| ats（ATS 空状态的上传卡内）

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
    fileName: (raw && raw.file_name) || '简历 #' + realId,
    confirmed: Boolean(raw && raw.segmentation_confirmed),
    careerStage: normStage(ov.careerStage || seg.careerStage),
    schoolTier: [1, 2, 3].includes(Number(ov.schoolTier || seg.schoolTier)) ? Number(ov.schoolTier || seg.schoolTier) : 2,
    majorMatch: ['aligned', 'related', 'unrelated'].includes(ov.majorMatch || seg.majorMatch) ? (ov.majorMatch || seg.majorMatch) : 'aligned',
    regions: normRegions(ov.regions || seg.regions),
    rolesText: roles.join(', '),
    summary: seg.summary || '',
  };
}

/* 确认面板默认画在简历页；在 ATS 空状态里点开的，就地画在上传卡内（#atsSegPanel）。
   人离开 ATS 后草稿跟着回到简历页，两边共用同一份 segDraft。 */
function segHost() {
  if (segView === 'ats' && state.view !== 'ats' && state.view !== 'diag') segView = 'resume';
  return segView === 'ats' ? $('#atsSegPanel') : $('#resSegPanel');
}

export function openSegPanel(realId) {
  if (!realId) return;
  segDismissedId = null;
  segView = (state.view === 'ats' || state.view === 'diag') && $('#atsSegPanel') ? 'ats' : 'resume';
  initDraftFrom(realId);
  renderSegPanel();
  const box = segHost();
  if (box) try { box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
}

export function closeSegPanel() {
  if (segDraft) segDismissedId = segDraft.realId;
  segDraft = null;
  const box = segHost();
  if (box) { box.hidden = true; box.innerHTML = ''; }
}

/* ATS 空状态每次重绘都会换一个新的 #atsSegPanel 节点：确认面板还开着就把它画回去。 */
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
  /* ATS 空状态只在用户主动点开时展开确认面板，不跟简历页的「待确认自动展开」走。 */
  if (!segDraft && segView !== 'ats' && pendingItem && String(pendingItem.realId) !== String(segDismissedId)) {
    initDraftFrom(pendingItem.realId);
  }
  if (!segDraft) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  /* ATS 上传卡会被 bridge 事件整块重绘：重绘前先留住正在输入的岗位方向和焦点。 */
  const rolesEl = segView === 'ats' ? box.querySelector('#segRolesInput') : null;
  const keepFocus = Boolean(rolesEl && document.activeElement === rolesEl);
  if (rolesEl) segDraft.rolesText = rolesEl.value;

  const d = segDraft;
  const chipGroup = (field, options, activeVal, isMulti) => options.map((opt) => {
    const on = isMulti ? activeVal.includes(opt.v) : String(activeVal) === String(opt.v);
    return '<button type="button" class="seg-chip' + (on ? ' on' : '') + '" data-seg-field="' + field + '" data-seg-val="' + esc(opt.v) + '">'
      + esc(opt.label) + '</button>';
  }).join('');

  box.hidden = false;
  box.innerHTML = '<div class="seg-head">'
    + '<div><span class="seg-badge">' + (d.confirmed ? '画像修正' : '待确认画像') + '</span>'
    + '<h3>' + esc(d.fileName) + ' · 求职画像核对</h3>'
    + '<p>AI 选岗、ATS 优化与模拟面试会按以下标尺评估；核对无误后点击确认即可解锁全部 AI 功能。</p></div>'
    + '<button type="button" class="btn-ghost seg-close" data-seg-close>收起</button></div>'
    + (d.summary ? '<div class="seg-summary">AI 识别摘要：' + esc(d.summary) + '</div>' : '')
    + '<div class="seg-grid">'
    + '<div class="seg-row"><label>求职阶段</label><div class="seg-chips">' + chipGroup('careerStage', STAGE_OPTIONS, d.careerStage, false) + '</div></div>'
    + '<div class="seg-row"><label>目标地区（可多选）</label><div class="seg-chips">' + chipGroup('regions', REGION_OPTIONS, d.regions, true) + '</div></div>'
    + '<div class="seg-row"><label>院校背景</label><div class="seg-chips">' + chipGroup('schoolTier', TIER_OPTIONS, d.schoolTier, false) + '</div></div>'
    + '<div class="seg-row"><label>专业匹配度</label><div class="seg-chips">' + chipGroup('majorMatch', MAJOR_OPTIONS, d.majorMatch, false) + '</div></div>'
    + '<div class="seg-row seg-wide"><label for="segRolesInput">目标岗位方向（逗号分隔）</label>'
    + '<input id="segRolesInput" class="seg-input" type="text" value="' + esc(d.rolesText) + '" placeholder="例如：Software Engineer, Backend Engineer"></div>'
    + '</div>'
    + '<div class="seg-foot"><span class="seg-hint" id="segError"></span>'
    + '<button type="button" class="btn-lime" id="segConfirmBtn" data-seg-submit' + (segBusy ? ' disabled' : '') + '>'
    + (segBusy ? '确认中…' : (d.confirmed ? '保存修正并重新确认' : '确认画像并解锁 AI 功能')) + '</button></div>';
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
    toast('求职画像已确认，已解锁 AI 选岗 / ATS / Mock');
  }).catch((error) => {
    segBusy = false;
    renderSegPanel();
    const boxErr = $('#segError');
    const msg = (error && (error.serverMessage || error.message)) || '确认失败，请稍后重试';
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

  const name = String(info.name || d.name || '').trim() || '未填写姓名';
  const subParts = [info.email || d.mail, info.phone, info.region || d.loc].filter(Boolean).map((x) => esc(String(x)));
  const segTags = [];
  if (seg.careerStage) segTags.push(STAGE_LABEL[normStage(seg.careerStage)] || seg.careerStage);
  if (Array.isArray(seg.regions) && seg.regions.length) {
    segTags.push(seg.regions.map((r) => REGION_LABEL[String(r).toLowerCase()] || r).join(' / '));
  }
  if (raw) segTags.push(raw.segmentation_confirmed ? '画像已确认' : '待确认画像');

  let out = '<div class="pvpaper"><div class="pvhd"><div class="pvnm">' + esc(name) + '</div>'
    + (subParts.length ? '<div class="pvcx">' + subParts.join(' · ') + '</div>' : '')
    + (segTags.length ? '<div class="pvtags">' + segTags.map((t) => '<span>' + esc(t) + '</span>').join('') + '</div>' : '')
    + '</div>';

  const eduList = Array.isArray(prof.education) && prof.education.length
    ? prof.education.map((e) => [e.school, e.degree, e.major, [e.startYear, e.endYear].filter(Boolean).join('–'), e.gpa ? 'GPA ' + e.gpa : ''].filter(Boolean).join(' · '))
    : [[info.school || d.school, info.degree, info.major || d.major, d.cohort].filter(Boolean).join(' · ')].filter(Boolean);
  if (eduList.length) {
    out += '<div class="pvsec"><div class="pvh">教育经历 · EDUCATION</div>'
      + eduList.map((t) => '<div class="pvline">' + esc(t) + '</div>').join('') + '</div>';
  }

  const workAll = [
    ...(Array.isArray(prof.workExperience) ? prof.workExperience : []),
    ...(Array.isArray(prof.internships) ? prof.internships : []),
  ];
  out += renderExpGroup('工作与实习经历 · EXPERIENCE', workAll, false);
  out += renderExpGroup('项目经历 · PROJECTS', prof.projects, true);

  const skills = Array.isArray(prof.skills) && prof.skills.length
    ? prof.skills
    : (Array.isArray(info.skills) && info.skills.length ? info.skills : (d.stack || []));
  if (skills.length) {
    out += '<div class="pvsec"><div class="pvh">技能栈 · SKILLS</div><div class="pvchips">'
      + skills.map((s) => '<span>' + esc(String(s)) + '</span>').join('') + '</div></div>';
  }

  const intention = prof.intention || {};
  const intentLines = [];
  if (Array.isArray(intention.roles) && intention.roles.length) intentLines.push('意向岗位：' + intention.roles.join(' / '));
  if (Array.isArray(intention.locations) && intention.locations.length) intentLines.push('意向地点：' + intention.locations.join(' / '));
  if (intention.visaStatus || d.visa) intentLines.push('签证/身份：' + (intention.visaStatus || d.visa));
  if (Array.isArray(prof.certificates) && prof.certificates.length) intentLines.push('证书资质：' + prof.certificates.join(' · '));
  if (intentLines.length) {
    out += '<div class="pvsec"><div class="pvh">求职意向与补充 · TARGET</div>'
      + intentLines.map((t) => '<div class="pvline">' + esc(t) + '</div>').join('') + '</div>';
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

  const name = String(data.name || info.name || d.name || '').trim() || '未填写姓名';
  const subParts = [
    contact.email || info.email || d.mail,
    contact.phone || info.phone,
    contact.location || info.region || d.loc,
    contact.linkedin,
    contact.github,
  ].filter(Boolean).map((x) => esc(String(x)));

  const tags = ['ATS 优化版本'];
  const targetTxt = [rec.target_company, rec.target_position].filter(Boolean).join(' · ');
  if (targetTxt) tags.push(targetTxt);
  const origScore = rec.score_comparison && rec.score_comparison.original && Number.isFinite(Number(rec.score_comparison.original.match_score))
    ? Math.round(Number(rec.score_comparison.original.match_score))
    : (Number.isFinite(Number(rec.original_score)) ? Math.round(Number(rec.original_score)) : null);
  const optScore = rec.score_comparison && rec.score_comparison.optimized && Number.isFinite(Number(rec.score_comparison.optimized.match_score))
    ? Math.round(Number(rec.score_comparison.optimized.match_score))
    : (Number.isFinite(Number(rec.optimized_score)) ? Math.round(Number(rec.optimized_score)) : null);
  if (origScore != null && optScore != null) tags.push('评分 ' + origScore + ' → ' + optScore + ' 分');
  else if (optScore != null) tags.push('评分 ' + optScore + ' 分');

  let out = '<div class="pvpaper"><div class="pvhd"><div class="pvnm">' + esc(name) + '</div>'
    + (subParts.length ? '<div class="pvcx">' + subParts.join(' · ') + '</div>' : '')
    + '<div class="pvtags">' + tags.map((t) => '<span>' + esc(t) + '</span>').join('') + '</div>'
    + '</div>';

  if (data.summary && String(data.summary).trim()) {
    out += '<div class="pvsec"><div class="pvh">个人简介 · SUMMARY</div>'
      + '<div class="pvline">' + esc(String(data.summary).trim()) + '</div></div>';
  }

  const eduList = Array.isArray(data.education)
    ? data.education.map((e) => {
      if (!e || typeof e !== 'object') return String(e || '').trim();
      return [e.school, e.degree, e.major, e.period || [e.startYear, e.endYear].filter(Boolean).join('–'), e.gpa ? 'GPA ' + e.gpa : ''].filter(Boolean).join(' · ');
    }).filter(Boolean)
    : [];
  if (eduList.length) {
    out += '<div class="pvsec"><div class="pvh">教育经历 · EDUCATION</div>'
      + eduList.map((t) => '<div class="pvline">' + esc(t) + '</div>').join('') + '</div>';
  }

  out += renderExpGroup('工作与实习经历 · EXPERIENCE', data.experience, false);
  out += renderExpGroup('项目经历 · PROJECTS', data.projects, true);

  const skills = Array.isArray(data.skills) ? data.skills.filter(Boolean) : [];
  if (skills.length) {
    out += '<div class="pvsec"><div class="pvh">技能栈 · SKILLS</div><div class="pvchips">'
      + skills.map((s) => '<span>' + esc(String(s)) + '</span>').join('') + '</div></div>';
  }

  const certs = Array.isArray(data.certifications) ? data.certifications.filter(Boolean) : [];
  if (certs.length) {
    out += '<div class="pvsec"><div class="pvh">证书资质 · CERTIFICATIONS</div>'
      + certs.map((c) => '<div class="pvline">' + esc(String(c)) + '</div>').join('') + '</div>';
  }

  return out + '</div>';
}
