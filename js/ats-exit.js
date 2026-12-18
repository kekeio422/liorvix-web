// ATS 生成工作台的退出/放弃流程：未保存改动确认、返回诊断台、保留原简历。
// 放在独立模块里，让 ats.js 专注编排（发起、采纳、保存、评分、导出）并保持单文件 ≤400 行。
import { state, hooks } from './state.js';
import { $, toast } from './ui.js';
import { getAtsOpt, closeRunner } from './ats.js';
import { optAccepted } from './ats-runner-view.js';

function openDirty() {
  const st = getAtsOpt();
  if (!st) return;
  const j = st.j;
  $('#dvTile').textContent = j.i;
  $('#dvJob').textContent = j.title;
  $('#dvMeta').textContent = j.c + ' · ' + j.city;
  $('#dvNote').textContent = '现在采纳 ' + optAccepted(st) + '/' + st.changes.length + ' 处。'
    + '不保存返回会回到上次已保存的采纳结果。';
  $('#dvMask').classList.add('on');
}

export function closeDirty() { $('#dvMask').classList.remove('on'); }

export function keepOrigOpt() {
  const st = getAtsOpt();
  if (!st) return;
  if (st.real && st.k && state.realAts[st.k]) st.acc = state.realAts[st.k].acc || {};
  closeDirty();
  closeRunner('ats');
  hooks.go('diag');
  hooks.renderJobs();
  toast('已返回诊断台，没有保存这次的改动');
}

export function requestExit(type) {
  const st = getAtsOpt();
  if (type === 'ats' && st && st.saved && st.dirty) { openDirty(); return; }
  closeRunner(type);
}

export function discardOpt() {
  if (!getAtsOpt()) return;
  closeRunner('ats');
  hooks.go('ats');
  hooks.renderJobs();
  toast('已保留原简历，没有保存任何改动');
}
