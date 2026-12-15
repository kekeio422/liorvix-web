/* ATS runner 视图（纯拼装，不碰状态）：
   进度头、左右对照（原文 / 当前采纳版）、引擎校验提示、同口径评分对比、导出条、保存区。
   编排（发起、采纳、保存、评分、导出）留在 ats.js。 */
import { esc, jobMetaLine } from './ui.js';
import { cvLineLeft, cvLineRight, scoreComparisonHTML } from './ats-export.js';

export function optAccepted(st) {
  const opt = st || {};
  let n = 0;
  (opt.changes || []).forEach((c) => { if (opt.acc[c.id]) n++; });
  return n;
}

function verifyBanner(st) {
  const vf = st.verification && Array.isArray(st.verification.flagged) ? st.verification.flagged : [];
  if (!vf.length) return '';
  /* 一条改动可能命中多个校验（例如既无依据又新增了数字），所以按 changeId 去重再显示条数，
     否则会出现「共 4 处改动 / 3 处被标记 / 已采纳 2 处」这种自相矛盾的计数。 */
  const ids = {};
  vf.forEach((f) => { if (f && f.changeId != null) ids[String(f.changeId)] = 1; });
  const n = Object.keys(ids).length || vf.length;
  return '<div class="cmpverify"><b>' + n + '</b> 处改动未通过原文溯源（引擎 version '
    + esc((st.verification && st.verification.engineVersion) || '—') + '），已默认不勾选，请逐条确认后再采纳。</div>';
}

export function cmpHTML(st) {
  const secs = st.sections || [];
  if (!st.changes.length) {
    return '<div class="cmpacts"><div class="cmpnote">服务端这次没有返回可改写的条目（可能简历原文与该岗位 JD 已对齐）。可换岗位或调整 JD 后重试。</div>'
      + '<div class="cmpbtns"><button class="btn-ghost" data-back="ats">返回诊断台</button></div></div>';
  }
  const map = {};
  st.changes.forEach((c) => { if (!c.add) map[c.sec + '|' + c.line] = c; });
  let left = '', right = '';
  secs.forEach((sec, si) => {
    const lh = '<div class="cvsec"><div class="cvh">' + esc(sec.h) + '</div>';
    left += lh; right += lh;
    sec.lines.forEach((t, li) => {
      const c = map[si + '|' + li];
      left += c ? cvLineLeft(c, t) : '<div class="cvline">' + esc(t) + '</div>';
      right += c ? cvLineRight(c, t, st.acc[c.id]) : '<div class="cvline">' + esc(t) + '</div>';
    });
    st.changes.forEach((c) => {
      if (c.add && c.sec === si) {
        left += '<div class="cvline" style="height:2px"></div>';
        right += cvLineRight(c, '', st.acc[c.id]);
      }
    });
    left += '</div>'; right += '</div>';
  });
  const n = st.changes.length, acc = optAccepted(st);
  /* 生成响应里的 after 是「模型改动全部采纳」后的引擎实算分，不是前端预估分。 */
  const afterScore = st.diagnosis && st.diagnosis.after && st.diagnosis.after.score;
  const after = afterScore && Number.isFinite(Number(afterScore.overall))
    ? Number(afterScore.overall)
    : null;
  const afterChip = after == null
    ? ''
    : '<span class="cmpafter">全部采纳后得分（引擎实算）<b>' + after + '</b></span>';
  const exportBar = '<div class="ats-export-bar">'
    + '<span>导出当前采纳版本（' + acc + '/' + n + ' 处改动）：</span>'
    + '<div class="aeb-btns">'
    + '<button class="btn-ghost" type="button" data-ats-export="pdf">打印 / 导出 PDF</button>'
    + '<button class="btn-ghost" type="button" data-ats-export="docx">导出 Word（.docx）</button>'
    + '<button class="btn-ghost" type="button" data-ats-export="md">下载 Markdown</button>'
    + '<button class="btn-ghost" type="button" data-ats-export="copy">复制纯文本</button>'
    + '</div></div>';
  const saveArea = st.saved
    ? '<div class="savedbar"><b>已保存这次优化</b><span>服务端已记录采纳结果（' + acc + '/' + n + ' 处）</span>'
      + '<div class="cmpbtns"><button class="btn-ghost" data-back="ats">返回诊断台</button>'
      + '<button class="btn-lime" data-cvsave>保存更新</button></div></div>'
    : '<div class="cmpacts"><div class="cmpnote">勾「跳过」的改动会还原成原文；确认后保存，服务端会记录这次采纳结果。</div>'
      + '<div class="cmpbtns"><button class="btn-ghost" data-cvdiscard>放弃，保留原简历</button>'
      + '<button class="btn-lime" data-cvsave>保存这次优化</button></div></div>';
  return '<div class="cmpbar">'
    + afterChip
    + '<div class="cmpstat">AI 仅润色表达与对齐关键词，绝不编造经历 · 共 <b>' + n + '</b> 处改动 · 已采纳 <b>' + acc + '</b> 处</div>'
    + '</div>'
    + verifyBanner(st)
    + '<div class="cmp">'
    + '<div class="paper"><div class="ph"><span class="t">优化前 · 原文</span><span class="n">简历</span></div><div class="pbody">' + left + '</div></div>'
    + '<div class="paper after"><div class="ph"><span class="t">优化后 · ' + (st.saved ? '已保存' : '待确认') + '</span><span class="n">荧光黄 = 改动</span></div><div class="pbody">' + right + '</div></div>'
    + '</div>'
    + scoreComparisonHTML(
      st.comparison, st.scoring, st.optimizationId, st.engine,
      Boolean(st.saved && !st.dirty))
    + exportBar
    + saveArea;
}

export function buildRunnerHead(j, statusLabel, isDoneState) {
  return '<div class="rhead">'
    + '<button class="back" data-back="ats">'
    + '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m13 5-7 7 7 7"/></svg>'
    + '返回诊断台</button>'
    + '<span class="pil ' + (isDoneState ? 'done' : 'run') + '"><i></i>' + esc(statusLabel) + '</span></div>'
    + '<div class="rtop"><div class="tile">' + esc(j.i || 'A') + '</div><div>'
    + '<h2>' + esc(j.title || '目标岗位') + '</h2>'
    + '<p>' + jobMetaLine(j) + (j.payText ? ' · ' + esc(j.payText) : '') + '</p></div></div>';
}
