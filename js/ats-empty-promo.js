/* ATS 空状态底部的三张能力展示卡与三步流程示意（纯静态渲染，无接口依赖，从 ats-empty.js 拆出以保持单文件 ≤400 行）。 */
import { esc } from './ui.js';
import { t } from './i18n-mod.js';

const SV = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const I = {
  gauge: SV('<path d="M4.4 17a8 8 0 1 1 15.2 0"/><path d="m12 14.4 3.4-4.6"/><circle cx="12" cy="14.8" r="1.4"/>'),
  key: SV('<circle cx="8.4" cy="15.6" r="3.9"/><path d="m11.2 12.8 8-8"/><path d="m16.6 7.4 2.5 2.5M14.1 9.9l2 2"/>'),
  trend: SV('<path d="M3.8 17.6 9.4 12l3.2 3.2L20.2 8"/><path d="M15.6 8h4.6v4.6"/>'),
  rocket: SV('<path d="M12.9 4.3c2.4-1.2 5-1.2 6.8-.9.3 1.8.3 4.4-.9 6.8-1 2-2.9 4.1-5.5 6.3l-3.4.6.6-3.4c2.2-2.6 1.2-7.4 2.4-9.4Z"/><path d="M9.2 14.9c-1.7-.5-3.4.5-4.4 3.7 3.2-1 4.2-2.7 3.7-4.4Z"/><circle cx="14.9" cy="9.1" r="1.5"/>'),
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.8 12.4 4.6 4.6L19.2 7"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.4 3.4 19.6h17.2L12 4.4Z"/><path d="M12 10.2v4.2M12 17.4h.01"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.2 14.1 9.9 21.8 12l-7.7 2.1L12 21.8 9.9 14.1 2.2 12l7.7-2.1Z"/></svg>',
  curve: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 6c6.2 0 9.6 2.6 10.4 8.4"/><path d="m12.2 11.6 3.4 3.2 3-3.6"/></svg>',
};

export function promoHTML() {
  const ring = (v, hi) => '<span class="atse-ring' + (hi ? ' hi' : '') + '" style="--p:' + v + '">'
    + '<svg viewBox="0 0 44 44" aria-hidden="true"><circle class="bg" cx="22" cy="22" r="18"/>'
    + '<circle class="fg" cx="22" cy="22" r="18" pathLength="100"/></svg><b>' + v + '</b></span>';
  const chip = (kind, icon, text) => '<span class="c' + (kind ? ' ' + kind : '') + '">' + icon + esc(text) + '</span>';
  const bar = (w) => '<i' + (w ? ' class="' + w + '"' : '') + '></i>';
  const feats = [
    {
      icon: I.gauge, title: t('ats.empty.feat1Title'),
      desc: t('ats.empty.feat1Desc'),
      ill: '<div class="atse-score">' + ring(68) + '<i class="atse-arrow">→</i>' + ring(94, true)
        + '<span class="atse-spark a">' + I.spark + '</span><span class="atse-spark b">' + I.spark + '</span></div>',
    },
    {
      icon: I.key, title: t('ats.empty.feat2Title'),
      desc: t('ats.empty.feat2Desc'),
      ill: '<div class="atse-chips">' + chip('', '', t('ats.empty.illJdHard')) + chip('ok', I.check, t('ats.empty.illCovered'))
        + chip('bad', I.warn, t('ats.empty.illMissing')) + chip('ok', I.check, t('ats.empty.illEmbedded')) + '</div>',
    },
    {
      icon: I.trend, title: t('ats.empty.feat3Title'),
      desc: t('ats.empty.feat3Desc'),
      ill: '<div class="atse-rewrite"><span class="atse-spark tr">' + I.trend + '</span>'
        + '<div class="atse-paper">' + bar() + bar('s') + bar() + bar('s') + '</div>'
        + '<i class="atse-curve">' + I.curve + '</i>'
        + '<div class="atse-paper b">' + bar('k') + bar('k') + bar() + bar('s') + '<span class="ok">' + I.check + '</span></div></div>',
    },
  ];
  return '<div class="atse-feats">' + feats.map((f) => (
    '<div class="atsd-card atse-feat"><div class="atse-ill" aria-hidden="true">' + f.ill + '</div>'
    + '<h3 class="atse-feat-t"><i class="ic">' + f.icon + '</i>' + esc(f.title) + '</h3>'
    + '<p class="atse-feat-d">' + esc(f.desc) + '</p></div>'
  )).join('') + '</div>'
    + '<div class="atse-flow"><span class="atse-flow-lead"><i class="ic">' + I.rocket + '</i>' + esc(t('ats.empty.flowLead')) + '</span>'
    + '<ol><li><b>1</b>' + esc(t('ats.empty.flowStep1')) + '</li><li><b>2</b>' + esc(t('ats.empty.flowStep2')) + '</li>'
    + '<li><b>3</b>' + esc(t('ats.empty.flowStep3')) + '</li></ol></div>';
}
