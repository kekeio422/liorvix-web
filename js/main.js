// ES module entry point; incrementally absorbs modules from app.js.
import * as stateMod from './state.js';
import * as uiMod from './ui.js';
import * as queueMod from './queue.js';
import * as queueModalsMod from './queue-modals.js';

window.__LRX_MOD__ = window.__LRX_MOD__ || {};
window.__LRX_MOD__.state = stateMod;
window.__LRX_MOD__.ui = uiMod;
window.__LRX_MOD__.queue = { ...queueMod, ...queueModalsMod };
uiMod.initTheme();
