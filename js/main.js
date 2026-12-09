// ES module entry point; incrementally absorbs modules from app.js.
import * as stateMod from './state.js';

window.__LRX_MOD__ = window.__LRX_MOD__ || {};
window.__LRX_MOD__.state = stateMod;
