// User Center avatar renderer (image + monogram/icon fallback) and crop/upload modal.
import { isGuestSession } from './state.js';
import { $, esc, toast } from './ui.js';
import { t } from './i18n-mod.js';
import { openAuthModal } from './auth-modal.js';

const MAX_RAW_SIZE = 20 * 1024 * 1024;
const MAX_UPLOAD_SIZE = 5 * 1024 * 1024;
const OUTPUT_SIZE = 512;
const STAGE_SIZE = 240;
const ALLOWED_EXT = /\.(jpe?g|png|webp|gif)$/i;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const FALLBACK_USER_SVG =
  '<svg class="av-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<circle cx="12" cy="8.5" r="3.6"/><path d="M5.5 20v-1a6.5 6.5 0 0 1 13 0v1"/>'
  + '</svg>';

const brokenUrls = new Set();

let cropCtx = null;
let avatarBusy = false;
let onAvatarChanged = null;

function isSafeImageUrl(url) {
  const s = String(url || '').trim();
  if (!s || brokenUrls.has(s)) return false;
  return /^(https?:\/\/|data:image\/(png|jpeg|webp|gif);base64,)/i.test(s);
}

export function avatarMonogram(name, mail, isGuest) {
  if (isGuest) return t('me.guestAv');
  const n = String(name || '').trim();
  if (n) return /[\u4e00-\u9fa5]/.test(n) ? n.charAt(0) : n.charAt(0).toUpperCase();
  const m = String(mail || '').trim();
  if (m) return m.charAt(0).toUpperCase();
  return '';
}

export function renderAvatarInto(el, opts) {
  if (!el) return;
  const o = opts || {};
  const url = isSafeImageUrl(o.url) ? String(o.url).trim() : '';
  const mono = avatarMonogram(o.name, o.mail, Boolean(o.isGuest));
  const fbMarkup = mono ? '<span class="av-fb">' + esc(mono) + '</span>' : FALLBACK_USER_SVG;

  if (url) {
    if (el.dataset.avUrl === url && el.querySelector('img.av-img')) {
      const fb = el.querySelector('.av-fb');
      if (fb && mono) fb.textContent = mono;
      return;
    }
    el.dataset.avUrl = url;
    el.classList.add('has-img');
    el.classList.remove('ok');
    el.innerHTML = fbMarkup + '<img class="av-img" src="' + esc(url) + '" alt="" referrerpolicy="no-referrer">';
    const img = el.querySelector('img.av-img');
    if (img) {
      const onLoad = () => { img.classList.add('ok'); el.classList.add('ok'); };
      const onErr = () => {
        brokenUrls.add(url);
        if (img.parentNode) img.remove();
        el.classList.remove('has-img', 'ok');
        delete el.dataset.avUrl;
      };
      if (img.complete) {
        if (img.naturalWidth > 0) onLoad();
        else onErr();
      } else {
        img.addEventListener('load', onLoad, { once: true });
        img.addEventListener('error', onErr, { once: true });
      }
    }
    return;
  }

  delete el.dataset.avUrl;
  el.classList.remove('has-img', 'ok');
  el.innerHTML = fbMarkup;
}

function clampOffsets(c) {
  if (!c || c.isGif) return;
  const scaledW = c.natW * c.baseScale * c.zoom;
  const scaledH = c.natH * c.baseScale * c.zoom;
  const maxX = Math.max(0, (scaledW - STAGE_SIZE) / 2);
  const maxY = Math.max(0, (scaledH - STAGE_SIZE) / 2);
  c.dx = Math.max(-maxX, Math.min(maxX, c.dx));
  c.dy = Math.max(-maxY, Math.min(maxY, c.dy));
}

function paintCropPreview() {
  if (!cropCtx) return;
  const img = $('#avCropImg');
  if (!img) return;
  if (cropCtx.isGif) {
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'cover';
    img.style.transform = 'none';
    return;
  }
  clampOffsets(cropCtx);
  const w = cropCtx.natW * cropCtx.baseScale * cropCtx.zoom;
  const h = cropCtx.natH * cropCtx.baseScale * cropCtx.zoom;
  img.style.width = w.toFixed(2) + 'px';
  img.style.height = h.toFixed(2) + 'px';
  img.style.objectFit = '';
  img.style.transform = 'translate3d(' + cropCtx.dx.toFixed(1) + 'px,' + cropCtx.dy.toFixed(1) + 'px,0)';
}

function setCropBusy(busy) {
  avatarBusy = busy;
  const saveBtn = $('#avSave');
  const repickBtn = $('#avRepick');
  const cancelBtn = $('#avCancel');
  if (saveBtn) {
    saveBtn.disabled = busy;
    saveBtn.textContent = busy ? t('me.avatar.uploading') : t('me.avatar.save');
  }
  if (repickBtn) repickBtn.disabled = busy;
  if (cancelBtn) cancelBtn.disabled = busy;
  const wrap = $('#meAvWrap');
  if (wrap) wrap.classList.toggle('is-busy', busy);
}

export function closeAvatarModal() {
  if (avatarBusy) return;
  const mask = $('#avMask');
  if (mask) {
    mask.classList.remove('on');
    mask.setAttribute('aria-hidden', 'true');
  }
  if (cropCtx && cropCtx.objectUrl) {
    try { URL.revokeObjectURL(cropCtx.objectUrl); } catch (e) {}
  }
  cropCtx = null;
  const img = $('#avCropImg');
  if (img) img.removeAttribute('src');
}

function openCropModal(file) {
  const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name || '');
  if (isGif && file.size > MAX_UPLOAD_SIZE) {
    toast(t('me.avatar.errTooLarge'));
    return;
  }
  const objectUrl = URL.createObjectURL(file);
  const loader = new Image();
  loader.onload = () => {
    const natW = loader.naturalWidth || STAGE_SIZE;
    const natH = loader.naturalHeight || STAGE_SIZE;
    const baseScale = STAGE_SIZE / Math.min(natW, natH);
    if (cropCtx && cropCtx.objectUrl) {
      try { URL.revokeObjectURL(cropCtx.objectUrl); } catch (e) {}
    }
    cropCtx = {
      file,
      imgEl: loader,
      objectUrl,
      natW,
      natH,
      baseScale,
      zoom: 1,
      dx: 0,
      dy: 0,
      isGif,
      dragging: false,
      startX: 0,
      startY: 0,
      startDx: 0,
      startDy: 0,
    };
    const preview = $('#avCropImg');
    if (preview) preview.src = objectUrl;
    const zoomRow = $('#avZoomRow');
    if (zoomRow) zoomRow.hidden = isGif;
    const zoomSlider = $('#avZoom');
    if (zoomSlider) zoomSlider.value = '1';
    const hint = $('#avHint');
    if (hint) hint.textContent = isGif ? t('me.avatar.gifHint') : t('me.avatar.cropHint');
    const stage = $('#avStage');
    if (stage) stage.classList.toggle('is-static', isGif);
    paintCropPreview();
    setCropBusy(false);
    const mask = $('#avMask');
    if (mask) {
      mask.classList.add('on');
      mask.setAttribute('aria-hidden', 'false');
    }
  };
  loader.onerror = () => {
    try { URL.revokeObjectURL(objectUrl); } catch (e) {}
    toast(t('me.avatar.errInvalid'));
  };
  loader.src = objectUrl;
}

function renderCroppedBlob(c) {
  return new Promise((resolve, reject) => {
    if (c.isGif) {
      resolve(c.file);
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error(t('me.avatar.errUpload')));
      return;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const ratio = OUTPUT_SIZE / STAGE_SIZE;
    const drawW = c.natW * c.baseScale * c.zoom * ratio;
    const drawH = c.natH * c.baseScale * c.zoom * ratio;
    const drawX = (OUTPUT_SIZE - drawW) / 2 + c.dx * ratio;
    const drawY = (OUTPUT_SIZE - drawH) / 2 + c.dy * ratio;
    ctx.drawImage(c.imgEl, drawX, drawY, drawW, drawH);

    const finish = (blob, mime, ext) => {
      if (!blob) {
        reject(new Error(t('me.avatar.errUpload')));
        return;
      }
      resolve(new File([blob], 'avatar.' + ext, { type: mime }));
    };

    canvas.toBlob((webpBlob) => {
      if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size > 0 && webpBlob.size <= MAX_UPLOAD_SIZE) {
        finish(webpBlob, 'image/webp', 'webp');
        return;
      }
      canvas.toBlob((jpgBlob) => {
        finish(jpgBlob, 'image/jpeg', 'jpg');
      }, 'image/jpeg', 0.9);
    }, 'image/webp', 0.88);
  });
}

function saveCroppedAvatar() {
  if (!cropCtx || avatarBusy) return;
  if (isGuestSession()) {
    closeAvatarModal();
    openAuthModal(t('auth.reason.me'));
    return;
  }
  if (!window.LXR || typeof window.LXR.uploadAvatar !== 'function') {
    toast(t('me.avatar.errUpload'));
    return;
  }
  setCropBusy(true);
  renderCroppedBlob(cropCtx)
    .then((uploadFile) => {
      if (uploadFile.size > MAX_UPLOAD_SIZE) {
        throw new Error(t('me.avatar.errTooLarge'));
      }
      return window.LXR.uploadAvatar(uploadFile);
    })
    .then((profile) => {
      if (profile && profile.avatarUrl) brokenUrls.delete(profile.avatarUrl);
      setCropBusy(false);
      closeAvatarModal();
      if (typeof onAvatarChanged === 'function') onAvatarChanged(profile);
      toast(t('me.avatar.toastUpdated'));
    })
    .catch((err) => {
      setCropBusy(false);
      const msg = (err && (err.serverMessage || err.message)) || t('me.avatar.errUpload');
      toast(msg);
    });
}

function removeAvatar() {
  if (avatarBusy) return;
  if (isGuestSession()) {
    openAuthModal(t('auth.reason.me'));
    return;
  }
  if (!window.LXR || typeof window.LXR.deleteAvatar !== 'function') return;
  const rmBtn = $('#meAvRemove');
  avatarBusy = true;
  if (rmBtn) rmBtn.disabled = true;
  const wrap = $('#meAvWrap');
  if (wrap) wrap.classList.add('is-busy');
  window.LXR.deleteAvatar()
    .then((profile) => {
      avatarBusy = false;
      if (rmBtn) rmBtn.disabled = false;
      if (wrap) wrap.classList.remove('is-busy');
      if (typeof onAvatarChanged === 'function') onAvatarChanged(profile);
      toast(t('me.avatar.toastRemoved'));
    })
    .catch((err) => {
      avatarBusy = false;
      if (rmBtn) rmBtn.disabled = false;
      if (wrap) wrap.classList.remove('is-busy');
      toast((err && (err.serverMessage || err.message)) || t('me.avatar.errRemove'));
    });
}

function handlePickedFile(file) {
  if (!file) return;
  const typeOk = ALLOWED_MIME.has(file.type) || (!file.type && ALLOWED_EXT.test(file.name || ''));
  if (!typeOk) {
    toast(t('me.avatar.errType'));
    return;
  }
  if (file.size === 0 || file.size > MAX_RAW_SIZE) {
    toast(t('me.avatar.errTooLarge'));
    return;
  }
  openCropModal(file);
}

export function triggerAvatarPicker() {
  if (avatarBusy) return;
  if (isGuestSession()) {
    openAuthModal(t('auth.reason.me'));
    return;
  }
  const inp = $('#meAvatarFile');
  if (inp) inp.click();
}

export function initAvatarControls(onChanged) {
  onAvatarChanged = typeof onChanged === 'function' ? onChanged : null;

  const fileInput = $('#meAvatarFile');
  if (fileInput) {
    fileInput.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) handlePickedFile(f);
      e.target.value = '';
    });
  }

  const avBtn = $('#meAvBtn');
  if (avBtn) avBtn.addEventListener('click', triggerAvatarPicker);
  const avChange = $('#meAvChange');
  if (avChange) avChange.addEventListener('click', triggerAvatarPicker);
  const avRemove = $('#meAvRemove');
  if (avRemove) avRemove.addEventListener('click', removeAvatar);

  const mask = $('#avMask');
  if (mask) {
    mask.addEventListener('click', (e) => {
      if (e.target === mask || e.target.closest('[data-avclose]')) closeAvatarModal();
    });
  }
  const repick = $('#avRepick');
  if (repick) repick.addEventListener('click', () => { const inp = $('#meAvatarFile'); if (inp) inp.click(); });
  const saveBtn = $('#avSave');
  if (saveBtn) saveBtn.addEventListener('click', saveCroppedAvatar);

  const zoom = $('#avZoom');
  if (zoom) {
    zoom.addEventListener('input', () => {
      if (!cropCtx || cropCtx.isGif) return;
      cropCtx.zoom = Math.max(1, Math.min(3, parseFloat(zoom.value) || 1));
      paintCropPreview();
    });
  }

  const stage = $('#avStage');
  if (stage) {
    stage.addEventListener('pointerdown', (e) => {
      if (!cropCtx || cropCtx.isGif || avatarBusy) return;
      e.preventDefault();
      cropCtx.dragging = true;
      cropCtx.startX = e.clientX;
      cropCtx.startY = e.clientY;
      cropCtx.startDx = cropCtx.dx;
      cropCtx.startDy = cropCtx.dy;
      stage.classList.add('is-drag');
      try { stage.setPointerCapture(e.pointerId); } catch (err) {}
    });
    stage.addEventListener('pointermove', (e) => {
      if (!cropCtx || !cropCtx.dragging) return;
      cropCtx.dx = cropCtx.startDx + (e.clientX - cropCtx.startX);
      cropCtx.dy = cropCtx.startDy + (e.clientY - cropCtx.startY);
      paintCropPreview();
    });
    const endDrag = (e) => {
      if (!cropCtx || !cropCtx.dragging) return;
      cropCtx.dragging = false;
      stage.classList.remove('is-drag');
      try { stage.releasePointerCapture(e.pointerId); } catch (err) {}
    };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    stage.addEventListener('wheel', (e) => {
      if (!cropCtx || cropCtx.isGif || avatarBusy) return;
      e.preventDefault();
      const step = e.deltaY > 0 ? -0.1 : 0.1;
      cropCtx.zoom = Math.max(1, Math.min(3, +(cropCtx.zoom + step).toFixed(2)));
      if (zoom) zoom.value = String(cropCtx.zoom);
      paintCropPreview();
    }, { passive: false });
  }
}
