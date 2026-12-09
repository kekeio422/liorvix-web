// Resume library view: folder chips, drag sorting, preview modal, and folder/file CRUD modals.
import {
  state, hooks, K_RES_CUR, lsSet, saveRes, resFolderName, resById, folderById,
} from './state.js';
import { $, $$, esc, IC, toast } from './ui.js';

let resFilter = '';
let fmCfg = null;
let fmPick = null;
let pvCtx = null;
let fDragId = null;

export function getPvCtx() { return pvCtx; }

export function setResFilter(next) { resFilter = next; }

function resFoldersHTML() {
  let out = '<button class="fchip' + (!resFilter ? ' on' : '') + '" data-rf="">全部 <b>' + state.resData.items.length + '</b></button>';
  const atsN = state.resData.items.filter((i) => i.ats).length;
  if (atsN) {
    out += '<button class="fchip' + (resFilter === ':ats' ? ' on' : '') + '" data-rf=":ats"><i class="fdot"></i><span>ATS 优化</span><b>' + atsN + '</b></button>';
  }
  state.resData.folders.forEach((f) => {
    const n = state.resData.items.filter((i) => i.folder === f.id).length;
    out += '<button class="fchip' + (resFilter === f.id ? ' on' : '') + '" draggable="true" title="拖动可调整顺序" data-rf="' + f.id + '">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>'
      + '<span>' + esc(f.name) + '</span><b>' + n + '</b></button>';
  });
  out += '<button class="fnew" data-fnew>+ 新建文件夹</button>';
  if (resFilter && resFilter !== ':ats') {
    out += '<div class="lm"><button class="btn-ghost" data-fren>重命名</button>'
      + '<button class="btn-ghost" data-fdel>删除文件夹</button></div>';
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

export function renderRes() {
  const bar = $('#foldBar'), list = $('#resList'), dz = $('#dropZone');
  if (!bar || !list) return;
  bar.innerHTML = resFoldersHTML();
  if (dz) dz.style.display = (resFilter === ':ats') ? 'none' : '';
  const items = state.resData.items.filter((it) => {
    if (resFilter === ':ats') return !!it.ats;
    return !resFilter || it.folder === resFilter;
  });
  if (!items.length) {
    list.innerHTML = '<div class="rempty">' + (resFilter === ':ats'
      ? '还没有 ATS 优化版简历。做一次 ATS 优化，优化完成会自动归档到这里。'
      : resFilter
        ? '这个文件夹还没有简历。可以在 ATS 优化后保存一版，或把已有简历「移动」进来。'
        : '还没有简历，先上传一份；ATS 优化保存的新版本也会出现在这里。') + '</div>';
    return;
  }
  list.innerHTML = items.map((it) => {
    const cur = state.resCur === it.id;
    return '<div class="rit">'
      + '<div class="rfile"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/></svg></div>'
      + '<div><div class="rname pvlink" data-pv="' + it.id + '" title="预览这份简历">' + esc(it.name)
      + (it.ats ? '<span class="rtag opt"><i></i>ATS 优化</span>' : '')
      + (cur ? '<span class="rtag">ATS 使用中</span>' : '') + '</div>'
      + (it.ats && it.job ? '<div class="rjob"><b>' + esc(it.company || '') + '</b><span>·</span><span>' + esc(it.job) + '</span></div>' : '')
      + '<div class="rsub"><span>' + esc(it.ver) + '</span><span>·</span><span>' + esc(resFolderName(it.folder)) + '</span>'
      + '<span>·</span><span>PDF · ' + esc(it.size) + '</span>'
      + (it.score != null ? '<span>·</span><span class="rscore">匹配 ' + it.score + '%</span>' : '')
      + (it.accept ? '<span>·</span><span>采纳 ' + esc(it.accept) + ' 处改动</span>' : '')
      + ((it.job && !it.ats) ? '<span>·</span><span>' + esc(it.job) + '</span>' : '')
      + '<span>·</span><span>更新于 ' + esc(it.upd) + '</span>'
      + '</div></div>'
      + '<div class="racts">'
      + '<button class="btn-ghost rsa" data-pv="' + it.id + '">预览</button>'
      + (cur ? '' : '<button class="btn-ghost rsa" data-ruse="' + it.id + '">设为使用</button>')
      + '<button class="btn-ghost rsa" data-rmove="' + it.id + '">移动</button>'
      + '<button class="btn-ghost rsa" data-rren="' + it.id + '">重命名</button>'
      + '<button class="ico" data-rdel="' + it.id + '" aria-label="删除">' + IC.trash + '</button>'
      + '</div></div>';
  }).join('');
}

function pvHeaderHTML() {
  const d = hooks.meData();
  const p = (window.LXR && window.LXR.meProfile) || {};
  const name = String(d.name || p.name || '').trim();
  const mail = String(d.mail || p.mail || '').trim();
  const loc = String(d.loc || p.loc || '').trim();
  if (!name) {
    return '<div class="pvhd"><div class="pvnm">未填写</div>'
      + '<div class="pvcx">还没有简历，先上传一份；预览抬头会自动填好</div></div>';
  }
  const line = [];
  if (mail) line.push(esc(mail));
  if (loc) line.push(esc(loc));
  return '<div class="pvhd"><div class="pvnm">' + esc(name) + '</div>'
    + (line.length ? '<div class="pvcx">' + line.join(' · ') + '</div>' : '')
    + '</div>';
}

function pvPaperHTML() {
  const d = hooks.meData();
  const secs = [];
  const edu = [d.school, d.major, d.cohort].filter(Boolean).join(' · ');
  if (edu) secs.push({ h: '教育 · EDUCATION', lines: [edu] });
  if (d.visa || d.loc) secs.push({ h: '基本信息 · PROFILE', lines: [[d.loc, d.visa].filter(Boolean).join(' · ')] });
  if (d.roles && d.roles.length) secs.push({ h: '求职意向 · TARGET', lines: [d.roles.join(' · ')] });
  if (d.stack && d.stack.length) secs.push({ h: '技能 · SKILLS', lines: [d.stack.join(' · ')] });
  if (!secs.length) secs.push({ h: '简历内容', lines: ['解析画像暂时为空；上传简历后这里会显示从简历里读到的字段。'] });
  let out = '<div class="pvpaper">' + pvHeaderHTML();
  secs.forEach((sec) => {
    out += '<div class="pvsec"><div class="pvh">' + esc(sec.h) + '</div>';
    sec.lines.forEach((t) => { out += '<div class="pvline">' + esc(t) + '</div>'; });
    out += '</div>';
  });
  return out + '</div>';
}

export function openPv(id) {
  const it = resById(id); if (!it) return;
  pvCtx = { id };
  $('#pvTitle').textContent = it.name;
  $('#pvSub').innerHTML = '<span>' + esc(it.ver || '简历') + '</span><span>·</span><span>' + esc(resFolderName(it.folder)) + '</span>'
    + '<span>·</span><span>PDF · ' + esc(it.size || '—') + '</span>'
    + '<span>·</span><span>更新于 ' + esc(it.upd || '—') + '</span>'
    + (state.resCur === it.id ? '<span class="pvcur">ATS 使用中</span>' : '');
  $('#pvBody').innerHTML = pvPaperHTML();
  $('#pvBody').scrollTop = 0;
  $('#pvNote').textContent = '预览内容来自简历解析画像；原文以服务端保存的文件为准。';
  const hb = $('#pvHi'); if (hb) hb.style.display = 'none';
  $('#pvUse').style.display = (state.resCur === it.id) ? 'none' : '';
  $('#pvMask').classList.add('on');
}

export function closePv() {
  $('#pvMask').classList.remove('on');
  pvCtx = null;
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
    badge: '文件夹', title: '新建文件夹', note: '给这一批简历一个归属，之后可以随时改名或移动。',
    body: '<input class="fmin" id="fmInput" placeholder="例如：2027 秋招 / 投产品岗">',
    okText: '创建',
    onOk(v) {
      v = (v || '').trim();
      if (!v) { toast('先给文件夹起个名字'); return; }
      if (state.resData.folders.some((f) => f.name === v)) { toast('已经有同名文件夹了'); return; }
      const id = 'f' + Date.now();
      state.resData.folders.push({ id, name: v });
      saveRes(); resFilter = id; closeFm(); renderRes();
      toast('已新建文件夹「' + v + '」');
    },
  });
}

export function askFolderRename() {
  const f = folderById(resFilter); if (!f) return;
  openFm({
    badge: '文件夹', title: '重命名文件夹', note: '只改名字，里面的简历不受影响。',
    body: '<input class="fmin" id="fmInput" value="' + esc(f.name) + '">',
    okText: '保存',
    onOk(v) {
      v = (v || '').trim();
      if (!v) { toast('名字不能为空'); return; }
      f.name = v; saveRes(); closeFm(); renderRes();
      toast('文件夹已改名为「' + v + '」');
    },
  });
}

export function askFolderDel() {
  const f = folderById(resFilter); if (!f) return;
  const n = state.resData.items.filter((i) => i.folder === f.id).length;
  openFm({
    badge: '文件夹', title: '删除文件夹「' + esc(f.name) + '」？', danger: true,
    note: n ? '里面有 ' + n + ' 份简历，删除文件夹后这些简历会移到「默认」，不会被删掉。' : '这个文件夹是空的，删除不会影响任何简历。',
    okText: '删除文件夹',
    onOk() {
      state.resData.items.forEach((i) => { if (i.folder === f.id) i.folder = 'f0'; });
      state.resData.folders = state.resData.folders.filter((x) => x.id !== f.id);
      saveRes(); resFilter = ''; closeFm(); renderRes();
      toast(n ? '文件夹已删除，' + n + ' 份简历移到「默认」' : '文件夹已删除');
    },
  });
}

export function askResMove(id) {
  const it = resById(id); if (!it) return;
  const body = '<div class="fmpicks">' + state.resData.folders.map((f) => (
    '<button class="fmpick' + (it.folder === f.id ? ' on' : '') + '" data-fpick="' + f.id + '">'
    + '<span>' + esc(f.name) + '</span><b style="font-weight:400;font-size:11px;color:var(--muted-2)">'
    + state.resData.items.filter((x) => x.folder === f.id).length + ' 份</b></button>'
  )).join('') + '</div>';
  openFm({
    badge: '移动简历', title: '把「' + esc(it.name) + '」移到哪？', body, okText: '移动到这里',
    pick: it.folder,
    onOk(v, pick) {
      if (!pick) { toast('先选一个文件夹'); return; }
      it.folder = pick; saveRes(); closeFm(); renderRes();
      toast('已移到「' + resFolderName(pick) + '」');
    },
  });
}

export function askResRename(id) {
  const it = resById(id); if (!it) return;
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
  const it = resById(id); if (!it) return;
  const cur = state.resCur === it.id;
  openFm({
    badge: '删除简历', title: '删除「' + esc(it.name) + '」？', danger: true,
    note: cur ? '这是 ATS 正在使用的一版，删除后会切回默认简历，且无法恢复。' : '删除后无法恢复，ATS 里已有的优化记录不受影响。',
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

function clearDragMarks() {
  [].slice.call(document.querySelectorAll('#foldBar .dragging, #foldBar .drop-hover')).forEach((x) => {
    x.classList.remove('dragging', 'drop-hover');
  });
}

export function initFolderDrag() {
  document.addEventListener('dragstart', (e) => {
    const chip = chipOf(e.target);
    if (!chip || !chip.dataset.rf || chip.dataset.rf === ':ats') return;
    fDragId = chip.dataset.rf;
    chip.classList.add('dragging');
    try { e.dataTransfer.setData('text/plain', fDragId); e.dataTransfer.effectAllowed = 'move'; } catch (err) {}
  });
  document.addEventListener('dragover', (e) => {
    if (!fDragId) return;
    const chip = chipOf(e.target);
    if (!chip || !chip.dataset.rf || chip.dataset.rf === ':ats' || chip.dataset.rf === fDragId) return;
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
    if (!fDragId) return;
    const chip = chipOf(e.target);
    if (!chip || !chip.dataset.rf || chip.dataset.rf === ':ats' || chip.dataset.rf === fDragId) {
      fDragId = null; clearDragMarks(); return;
    }
    e.preventDefault();
    const r = chip.getBoundingClientRect();
    moveFolderOrder(fDragId, chip.dataset.rf, e.clientX > r.left + r.width / 2);
    fDragId = null;
    clearDragMarks();
  });
  document.addEventListener('dragend', () => { fDragId = null; clearDragMarks(); });
}
