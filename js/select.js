/*
 * 通用自定义下拉选择器（替代原生 <select> 的弹层）
 *
 * 为什么要自绘：原生 select 展开后由操作系统绘制（Windows 上是灰底、直角、
 * 系统字体的浮层），CSS 只能改收起状态的外框，展开那一层完全不受控——这是
 * 设计稿和实际观感差距最大的地方。这里用 button + listbox 自绘，弹层、高亮、
 * 勾选、动效都归样式表管。
 *
 * 用法：
 *   markup = selectHTML({ id, label, value, options, icon, size, desc })
 *   initSelects()            // 全局只绑一次（委托到 document）
 *
 * 值仍然写进一个隐藏 <input id="…"> 并派发冒泡的 change，所以原来
 * `$('#xxx').value` / `addEventListener('change')` 的代码都不用改。
 */

import { t } from './i18n-mod.js';

const CHEV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9.2 6 6 6-6"/></svg>';
const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.8 12.4 4.6 4.6L19.2 7"/></svg>';

// 与 ui.js 的 esc 同义；本地留一份是为了让这个模块不依赖任何其它模块。
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/**
 * 生成一个下拉选择器的完整 HTML。
 * @param {object} o
 * @param {string} o.id            隐藏 input 的 id（原来的 select id）
 * @param {string} [o.label]       无障碍名称 / 字段名
 * @param {*} [o.value]            当前值
 * @param {Array} o.options        [{ value, text, desc? }]
 * @param {string} [o.icon]        左侧图标 SVG 字符串
 * @param {'md'|'sm'} [o.size]     尺寸，默认 md
 * @param {string} [o.placeholder] 无选项时的占位文案
 * @param {string} [o.className]   附加到根节点的类名
 * @param {boolean} [o.disabled]
 */
export function selectHTML(o) {
  const opt = o || {};
  const raw = Array.isArray(opt.options) ? opt.options.filter(Boolean) : [];
  const empty = raw.length === 0;
  const list = empty ? [{ value: '', text: opt.placeholder || t('ui.noOptions') }] : raw;
  const cur = list.find((it) => String(it.value) === String(opt.value)) || list[0];
  const id = String(opt.id || '');
  const popId = id ? id + '-pop' : '';
  const size = opt.size === 'sm' ? 'sm' : 'md';
  const disabled = Boolean(opt.disabled) || empty;
  const label = opt.label || '';

  const optsHtml = list.map((it, i) => {
    const on = String(it.value) === String(cur.value);
    const text = String(it.text == null ? '' : it.text);
    const desc = it.desc ? '<small class="lxsel-opt-d">' + esc(it.desc) + '</small>' : '';
    return '<button type="button" class="lxsel-opt" role="option"'
      + (id ? ' id="' + esc(id) + '-o' + i + '"' : '')
      + ' data-v="' + esc(String(it.value)) + '" data-t="' + esc(text) + '"'
      + ' aria-selected="' + (on ? 'true' : 'false') + '">'
      + '<span class="lxsel-opt-body"><span class="lxsel-opt-t">' + esc(text) + '</span>' + desc + '</span>'
      + '<span class="lxsel-tick" aria-hidden="true">' + TICK + '</span>'
      + '</button>';
  }).join('');

  return '<div class="lxsel' + (size === 'sm' ? ' lxsel-sm' : '') + (opt.className ? ' ' + opt.className : '') + '"'
    + ' data-lxsel data-size="' + size + '" data-open="0"'
    + ' data-label="' + esc(label) + '"'
    + (disabled ? ' data-disabled="1"' : '')
    + (empty ? ' data-empty="1"' : '')
    + '>'
    + '<button type="button" class="lxsel-btn" role="combobox" aria-haspopup="listbox"'
    + ' aria-expanded="false"' + (popId ? ' aria-controls="' + esc(popId) + '"' : '')
    + ' aria-label="' + esc(label ? label + ': ' + cur.text : cur.text) + '"'
    + (disabled ? ' disabled' : '') + '>'
    + (opt.icon ? '<span class="lxsel-ic" aria-hidden="true">' + opt.icon + '</span>' : '')
    + '<span class="lxsel-val">' + esc(cur.text) + '</span>'
    + '<span class="lxsel-chev" aria-hidden="true">' + CHEV + '</span>'
    + '</button>'
    + '<input type="hidden" data-lxsel-input' + (id ? ' id="' + esc(id) + '"' : '')
    + (opt.name ? ' name="' + esc(opt.name) + '"' : '')
    + ' value="' + esc(String(cur.value)) + '">'
    + '<div class="lxsel-pop"' + (popId ? ' id="' + esc(popId) + '"' : '') + ' role="listbox"'
    + ' aria-label="' + esc(label) + '" hidden>' + optsHtml + '</div>'
    + '</div>';
}

/* ------------------------------------------------------------------ 运行时 */

let bound = false;

export function initSelects() {
  if (bound || typeof document === 'undefined') return;
  bound = true;
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKeydown);
  document.addEventListener('mouseover', onMouseOver);
  window.addEventListener('resize', () => closeAll(), { passive: true });
  // 仅当包含下拉框的局部滚动容器（弹窗/抽屉内）滚动时收起，避免被裁剪；
  // 页面级 document/window 滚动时，position:absolute 弹层会随锚点同步移动，无需误收起。
  window.addEventListener('scroll', (e) => {
    const t = e.target;
    if (!t || t === window || t === document || t === document.documentElement || t === document.body) return;
    if (t.closest && t.closest('.lxsel-pop')) return;
    document.querySelectorAll('.lxsel[data-open="1"]').forEach((w) => {
      if (t.contains && t.contains(w)) closeWrap(w);
    });
  }, true);
}

/** 让某个由 selectHTML 生成的控件随状态启用/禁用（隐藏 input 没有视觉，需要同步外壳） */
export function setSelectDisabled(el, on) {
  if (!el) return;
  const wrap = el.closest ? el.closest('.lxsel') : null;
  if (wrap) wrap.dataset.disabled = on ? '1' : '';
  const btn = wrap ? wrap.querySelector('.lxsel-btn') : null;
  if (btn) btn.disabled = Boolean(on);
  if (wrap && on) closeWrap(wrap);
}

/** 只改当前值、不派发 change（给「外部重置表单」这类场景用） */
export function setSelectValue(el, value) {
  if (!el) return;
  const wrap = el.closest ? el.closest('.lxsel') : null;
  if (!wrap) return;
  const opt = Array.from(wrap.querySelectorAll('.lxsel-opt'))
    .find((it) => it.dataset.v === String(value));
  if (!opt) return;
  paint(wrap, opt);
}

function isDisabled(wrap) {
  return wrap.dataset.disabled === '1';
}

function closeWrap(wrap) {
  if (!wrap || wrap.dataset.open !== '1') return;
  wrap.dataset.open = '0';
  const btn = wrap.querySelector('.lxsel-btn');
  const pop = wrap.querySelector('.lxsel-pop');
  if (btn) {
    btn.setAttribute('aria-expanded', 'false');
    btn.removeAttribute('aria-activedescendant');
  }
  if (pop) {
    pop.hidden = true;
    pop.dataset.flip = '';
    pop.style.maxHeight = '';
    pop.querySelectorAll('.lxsel-opt[data-hl]').forEach((e) => e.removeAttribute('data-hl'));
  }
}

function closeAll(except) {
  document.querySelectorAll('.lxsel[data-open="1"]').forEach((w) => {
    if (w !== except) closeWrap(w);
  });
}

function openWrap(wrap) {
  if (!wrap || isDisabled(wrap) || wrap.dataset.open === '1') return;
  closeAll(wrap);
  wrap.dataset.open = '1';
  const btn = wrap.querySelector('.lxsel-btn');
  const pop = wrap.querySelector('.lxsel-pop');
  if (btn) btn.setAttribute('aria-expanded', 'true');
  if (!pop) return;
  pop.hidden = false;
  const sel = wrap.querySelector('.lxsel-opt[aria-selected="true"]') || wrap.querySelector('.lxsel-opt');
  highlight(sel);
  fit(wrap, pop, btn);
  scrollToOpt(pop, sel);
}

/*
 * 定位：卡片多为 overflow:hidden，绝对定位的弹层会被裁掉。
 * 先量出可用的上下空间（最近的可裁剪祖先 + 视口），够就向下、不够就向上，
 * 并把 max-height 收到空间内——任何位置都不会出现「只露一半」的弹层。
 */
function fit(wrap, pop, btn) {
  const GAP = 8;
  const PAD = 4;
  let top = PAD;
  let bottom = window.innerHeight - PAD;
  let node = wrap.parentElement;
  while (node && node !== document.documentElement) {
    const st = window.getComputedStyle(node);
    if (st.overflowY !== 'visible' || st.overflowX !== 'visible') {
      const r = node.getBoundingClientRect();
      top = Math.max(top, r.top + PAD);
      bottom = Math.min(bottom, r.bottom - PAD);
    }
    node = node.parentElement;
  }
  const box = btn ? btn.getBoundingClientRect() : wrap.getBoundingClientRect();
  const roomBelow = bottom - (box.bottom + GAP);
  const roomAbove = (box.top - GAP) - top;
  const natural = pop.scrollHeight;
  const flip = roomBelow < natural && roomAbove > roomBelow;
  const room = Math.max(120, Math.min(266, flip ? roomAbove : roomBelow));
  pop.dataset.flip = flip ? '1' : '';
  pop.style.maxHeight = Math.round(room) + 'px';
}

function scrollToOpt(pop, opt) {
  if (!opt) return;
  const target = opt.offsetTop - (pop.clientHeight - opt.offsetHeight) / 2;
  pop.scrollTop = Math.max(0, target);
}

function highlight(opt) {
  if (!opt) return;
  const wrap = opt.closest('.lxsel');
  if (!wrap) return;
  wrap.querySelectorAll('.lxsel-opt[data-hl]').forEach((e) => { if (e !== opt) e.removeAttribute('data-hl'); });
  opt.setAttribute('data-hl', '1');
  const btn = wrap.querySelector('.lxsel-btn');
  if (btn && opt.id) btn.setAttribute('aria-activedescendant', opt.id);
}

function paint(wrap, opt) {
  const input = wrap.querySelector('input[data-lxsel-input]');
  const text = opt.dataset.t || '';
  wrap.querySelectorAll('.lxsel-opt').forEach((e) => e.setAttribute('aria-selected', String(e === opt)));
  const val = wrap.querySelector('.lxsel-val');
  if (val) val.textContent = text;
  const btn = wrap.querySelector('.lxsel-btn');
  if (btn) {
    const label = wrap.dataset.label || '';
    btn.setAttribute('aria-label', label ? label + ': ' + text : text);
  }
  if (input) input.value = opt.dataset.v;
}

function choose(wrap, opt) {
  const input = wrap.querySelector('input[data-lxsel-input]');
  const changed = !input || input.value !== opt.dataset.v;
  paint(wrap, opt);
  const btn = wrap.querySelector('.lxsel-btn');
  closeWrap(wrap);
  if (btn && document.activeElement !== btn) btn.focus({ preventScroll: true });
  if (changed && input) input.dispatchEvent(new Event('change', { bubbles: true }));
}

function step(wrap, dir) {
  const items = Array.from(wrap.querySelectorAll('.lxsel-opt'));
  if (!items.length) return;
  const at = items.findIndex((e) => e.getAttribute('data-hl') === '1');
  let next = at < 0 ? (dir > 0 ? 0 : items.length - 1) : at + dir;
  if (next < 0) next = items.length - 1;
  if (next >= items.length) next = 0;
  highlight(items[next]);
  const pop = wrap.querySelector('.lxsel-pop');
  if (pop) scrollToOpt(pop, items[next]);
}

function onClick(e) {
  const t = e.target;
  if (!t || typeof t.closest !== 'function') return;

  const opt = t.closest('.lxsel-opt');
  if (opt) {
    const wrap = opt.closest('.lxsel');
    if (!wrap || isDisabled(wrap)) return;
    e.preventDefault();
    choose(wrap, opt);
    return;
  }

  const btn = t.closest('.lxsel-btn');
  if (btn) {
    const wrap = btn.closest('.lxsel');
    if (!wrap) return;
    e.preventDefault();
    if (wrap.dataset.open === '1') closeWrap(wrap);
    else openWrap(wrap);
    return;
  }

  // <label for="xxx"> 直接点标签也能展开（隐藏 input 自己收不到点击反馈）
  const lab = t.closest('label[for]');
  if (lab) {
    const field = document.getElementById(lab.getAttribute('for'));
    const wrap = field && field.closest ? field.closest('.lxsel') : null;
    if (wrap) {
      e.preventDefault();
      openWrap(wrap);
      const b = wrap.querySelector('.lxsel-btn');
      if (b) b.focus({ preventScroll: true });
      return;
    }
  }

  if (!t.closest('.lxsel')) closeAll();
}

function onMouseOver(e) {
  const opt = e.target && e.target.closest ? e.target.closest('.lxsel-opt') : null;
  if (!opt) return;
  const wrap = opt.closest('.lxsel');
  if (!wrap || wrap.dataset.open !== '1') return;
  highlight(opt);
}

function onKeydown(e) {
  const t = e.target;
  if (!t || typeof t.closest !== 'function') return;
  const wrap = t.closest('.lxsel');
  if (!wrap) return;
  const open = wrap.dataset.open === '1';

  if (e.key === 'Escape') {
    if (!open) return;
    e.preventDefault();
    closeWrap(wrap);
    const btn = wrap.querySelector('.lxsel-btn');
    if (btn) btn.focus({ preventScroll: true });
    return;
  }
  if (e.key === 'Tab') {
    if (open) closeWrap(wrap);
    return;
  }
  if (!open) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      if (isDisabled(wrap)) return;
      e.preventDefault();
      openWrap(wrap);
    }
    return;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    step(wrap, e.key === 'ArrowDown' ? 1 : -1);
  } else if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    const items = Array.from(wrap.querySelectorAll('.lxsel-opt'));
    highlight(e.key === 'Home' ? items[0] : items[items.length - 1]);
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    const on = wrap.querySelector('.lxsel-opt[data-hl="1"]')
      || wrap.querySelector('.lxsel-opt[aria-selected="true"]');
    if (on) choose(wrap, on);
  }
}
