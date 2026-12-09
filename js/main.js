// ES module entry point; incrementally absorbs modules from app.js.
import * as stateMod from './state.js';
import * as uiMod from './ui.js';

window.__LRX_MOD__ = window.__LRX_MOD__ || {};
window.__LRX_MOD__.state = stateMod;
window.__LRX_MOD__.ui = uiMod;
uiMod.initTheme();
