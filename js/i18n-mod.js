/* ES-module facade over window.LXR_I18N (loaded synchronously in <head>). */

function api() {
  if (typeof window !== 'undefined' && window.LXR_I18N) return window.LXR_I18N;
  throw new Error('LXR_I18N is not initialized — load /js/i18n.js before ES modules.');
}

export const LOCALES = api().LOCALES;
export const DEFAULT_LOCALE = api().DEFAULT_LOCALE;
export const getLocale = () => api().getLocale();
export const setLocale = (code, opts) => api().setLocale(code, opts);
export const isEn = () => api().isEn();
export const isZh = () => api().isZh();
export const intlLocale = () => api().intlLocale();
export const htmlLang = () => api().htmlLang();
export const altchaLang = () => api().altchaLang();
export const localeHeaders = (extra) => api().headers(extra);
export const t = (key, vars, fallback) => api().t(key, vars, fallback);
export const pick = (map) => api().pick(map);
export const fmtNum = (n, opts) => api().fmtNum(n, opts);
export const fmtDate = (v, opts) => api().fmtDate(v, opts);
export const fmtDateTime = (v, opts) => api().fmtDateTime(v, opts);
export const fmtRelTime = (v) => api().fmtRelTime(v);
export const fmtCountry = (code, fallback) => api().fmtCountry(code, fallback);
export const applyDom = (root) => api().applyDom(root);
export const mountSwitchers = (root) => api().mountSwitchers(root);
export const onLocaleChange = (fn) => api().onChange(fn);
export const registerTriples = (map) => api().registerTriples(map);
export const registerMessages = (locale, map) => api().registerMessages(locale, map);
