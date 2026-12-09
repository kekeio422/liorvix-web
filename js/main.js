// ES module entry point; incrementally absorbs modules from app.js.
import * as stateMod from './state.js';
import * as uiMod from './ui.js';
import * as queueMod from './queue.js';
import * as queueModalsMod from './queue-modals.js';
import * as filtersMod from './filters.js';
import * as jobsMod from './jobs.js';
import * as detailMod from './detail.js';
import * as atsMod from './ats.js';

window.__LRX_MOD__ = window.__LRX_MOD__ || {};
window.__LRX_MOD__.state = stateMod;
window.__LRX_MOD__.ui = uiMod;
window.__LRX_MOD__.queue = { ...queueMod, ...queueModalsMod };
window.__LRX_MOD__.filters = filtersMod;
window.__LRX_MOD__.jobs = jobsMod;
window.__LRX_MOD__.detail = detailMod;
window.__LRX_MOD__.ats = atsMod;
stateMod.hooks.toast = uiMod.toast;
stateMod.hooks.go = uiMod.go;
stateMod.hooks.renderJobs = jobsMod.renderJobs;
stateMod.hooks.renderFilterBody = filtersMod.renderFilterBody;
stateMod.hooks.closeFilters = filtersMod.closeFilters;
stateMod.hooks.jobsHash = filtersMod.jobsHash;
stateMod.hooks.startOpt = atsMod.startOpt;
stateMod.hooks.openRunner = atsMod.openRunner;
uiMod.initTheme();
