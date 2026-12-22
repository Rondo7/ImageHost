// Shared by the public gallery and the admin editors.
let lbIdx = 0;

function renderLb() {
  const img = imgs[lbIdx];
  if (!img) return;
  document.getElementById('urlWebp').value = location.origin + img.webp_url;
  document.getElementById('urlOrig').value = location.origin + img.orig_url;
  document.getElementById('lbTags').innerHTML = [...(img.tags || [])].sort(nsfwFirst)
    .map(t => `<span class="lb-tag${tagClass(t)}">${esc(t)}</span>`).join('');
  document.getElementById('lbTitle').textContent = (img.title || '').trim();
  document.getElementById('lbDescription').innerHTML = linkify((img.description || '').trim());
  document.querySelector('.lb-info').scrollTop = 0;
  if (document.getElementById('lbEditTagsBtn')) {
    for (const id of ['lbEditTagsBtn', 'lbEditTitleBtn', 'lbEditDescBtn']) {
      document.getElementById(id).style.display = pwd ? '' : 'none';
    }
    closeLbTagEditor();
    closeLbTitleEdit();
    closeLbDescEdit();
  }
}

async function lbCopy(type) {
  const id = type === 'webp' ? 'urlWebp' : 'urlOrig';
  const input = document.getElementById(id);
  if (await smartCopy(input.value)) {
    toast('链接已复制');
  } else {
    document.getElementById('urlPanel').classList.add('on');
    input.focus();
    input.select();
    toast('请手动复制链接');
  }
}
function manualCopy(id, btn) {
  const input = document.getElementById(id);
  input.select();
  if (document.execCommand('copy')) {
    btn.textContent = '✓';
    setTimeout(() => btn.textContent = '复制', 1400);
  } else toast('请手动复制链接');
}
function triggerDl() {
  const url = imgs[lbIdx].orig_url;
  dlFile(url, url.split('/').pop());
}

const lightbox = (() => {
  const root = document.getElementById('lb');
  const stage = document.getElementById('lbStage');
  const gallery = document.getElementById('gallery');
  const counter = document.getElementById('lbCounter');
  const zoomValue = document.getElementById('lbZoomVal');
  const panel = document.getElementById('urlPanel');
  const background = document.querySelectorAll('body > .header, body > .tagrow, body > .main');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const isOpen = () => root.classList.contains('open') && !root.classList.contains('is-closing');
  const slides = new Map();
  const pointers = new Map();
  let previousFocus, pendingNext = false, followGallery = false;
  let scale = 1, tx = 0, ty = 0;
  let gesture, pendingTap, suppressClick = false, touchInput = false;

  function cancelTap() {
    clearTimeout(pendingTap?.timer);
    pendingTap = null;
  }

  function toggleControls() {
    pendingTap = null;
    if (!isOpen() || root.querySelector('.lb-title-editor.on, .lb-tag-editor.on')) return;
    panel.classList.remove('on');
    root.classList.toggle('is-immersive');
    slides.forEach(slide => fit(slide, true));
    setZoom(scale, tx, ty, false);
  }

  root.addEventListener('pointerdown', e => {
    if (!stage.contains(e.target)) cancelTap();
  });

  root.addEventListener('click', e => {
    if (!panel.contains(e.target) && !e.target.closest('.lbtn')) panel.classList.remove('on');
  });

  // Only the current slide and its two neighbors need decoded previews.
  // The slide moves horizontally; its inner frame owns zoom and pan.
  function createSlide(index) {
    const img = imgs[index];
    const el = document.createElement('div');
    el.className = 'lb-slide';
    const frame = document.createElement('div');
    frame.className = 'lb-frame';
    const status = document.createElement('span');
    status.className = 'lb-status';
    status.setAttribute('role', 'status');
    const preview = new Image();
    preview.className = 'lb-img';
    preview.alt = img.title || '';
    preview.draggable = false;
    preview.decoding = 'async';
    preview.fetchPriority = index === lbIdx ? 'high' : 'low';
    const card = renderedCards.get(Number(img.id))?.querySelector('img');
    const src = card?.getAttribute('src') || (img.is_gif ? img.orig_url : img.webp_url);
    const slide = {el, frame, preview, status, img, full: src === img.orig_url};
    preview.onload = () => {
      clearTimeout(slide.hint);
      status.textContent = '';
      fit(slide);
    };
    preview.onerror = () => {
      clearTimeout(slide.hint);
      preview.hidden = true;
      status.textContent = slide.full || slide.failed ? '图片加载失败' : '正在加载原图…';
    };
    frame.append(preview);
    el.append(frame, status);
    stage.append(el);
    preview.src = src;
    if (!preview.complete) slide.hint = setTimeout(() => status.textContent = '加载中…', 350);
    fit(slide);
    return slide;
  }

  function fit(slide, animate = false) {
    const {frame, img, preview} = slide;
    const w = img.width || preview.naturalWidth || stage.clientWidth || 1;
    const h = img.height || preview.naturalHeight || stage.clientHeight || 1;
    const ratio = Math.min(1, stage.clientWidth / w, stage.clientHeight / h);
    const height = h * ratio;
    const center = stage.offsetTop + stage.clientHeight / 2;
    // Captions can change the available height as a swipe finishes. Keep both
    // images at their previous positions, then ease into the new layout.
    if (animate && !reduced.matches && height && (slide.center !== center || slide.height !== height)) {
      slide.adjustment?.cancel();
      slide.adjustment = frame.animate([
        {translate: `0 ${slide.center - center}px`, scale: String(slide.height / height)},
        {translate: '0 0', scale: '1'}
      ], {duration: 300, easing: 'cubic-bezier(.22,.72,.25,1)'});
    }
    slide.width = w * ratio;
    slide.height = height;
    slide.center = center;
    frame.style.width = slide.width + 'px';
    frame.style.height = height + 'px';
  }

  function cancelOriginal(slide) {
    clearTimeout(slide.timer);
    if (slide.pending) {
      slide.pending.removeAttribute('src');
      slide.pending = null;
    }
  }

  function loadOriginal(slide) {
    if (slide.full || slide.pending) return;
    // Let the cached preview paint first. Skip originals passed during rapid navigation.
    clearTimeout(slide.timer);
    slide.timer = setTimeout(async () => {
      const {frame, preview, img, status} = slide;
      const original = new Image();
      slide.failed = false;
      if (preview.hidden) status.textContent = '正在加载原图…';
      slide.pending = original;
      original.className = 'lb-img lb-original';
      original.alt = preview.alt;
      original.draggable = false;
      original.decoding = 'async';
      original.fetchPriority = 'high';
      original.src = img.orig_url;
      try {
        await original.decode();
      } catch {
        if (slide.pending !== original) return;
        slide.pending = null;
        slide.failed = true;
        if (preview.hidden) status.textContent = '图片加载失败';
        else toast('原图加载失败，已保留预览图', 'bad');
        return;
      }
      if (slide.pending !== original) return;
      slide.pending = null;
      slide.full = true;
      clearTimeout(slide.hint);
      status.textContent = '';
      preview.onload = preview.onerror = null;
      preview.removeAttribute('id');
      original.id = 'lbImg';
      frame.append(original);
      if (!reduced.matches && preview.naturalWidth) {
        const fade = original.animate([{opacity: 0}, {opacity: 1}], {duration: 300, easing: 'ease-out'});
        await fade.finished.catch(() => {});
      }
      preview.remove();
    }, 85);
  }

  function dispose(slide) {
    cancelOriginal(slide);
    clearTimeout(slide.hint);
    slide.preview.onload = slide.preview.onerror = null;
    slide.el.remove();
  }

  function position(slide, offset, drag, animate) {
    slide.el.style.transition = animate && !reduced.matches ? 'transform .3s cubic-bezier(.22,.72,.25,1)' : 'none';
    slide.el.style.transform = `translate3d(calc(${offset * 100}% + ${drag}px),0,0)`;
  }

  // Virtual cards may not exist yet. Use the masonry coordinates, including
  // after pagination or a screen rotation changes the gallery layout.
  function syncGallery() {
    if (!isOpen()) return;
    const pos = virtualPositions[lbIdx];
    if (!pos || pos.id !== Number(imgs[lbIdx]?.id)) return;
    const center = gallery.getBoundingClientRect().top + pos.y + pos.height / 2;
    if (!followGallery && center >= 0 && center <= innerHeight) return;
    const top = window.scrollY + center - innerHeight / 2;
    window.scrollTo({top, behavior: 'instant'});
  }

  function refresh() {
    if (!isOpen()) return;
    if (pendingNext && imgs[lbIdx + 1]) {
      move(1);
      return;
    }
    pendingNext = false;
    counter.textContent = `${lbIdx + 1} / ${total || imgs.length}`;
    root.querySelector('.lb-prev').disabled = lbIdx === 0;
    root.querySelector('.lb-next').disabled = lbIdx === imgs.length - 1 && done;
    for (const [index, slide] of slides) {
      if (Math.abs(index - lbIdx) > 1) {
        dispose(slide);
        slides.delete(index);
      }
    }
    for (const index of [lbIdx, lbIdx - 1, lbIdx + 1]) {
      if (!imgs[index] || slides.has(index)) continue;
      const slide = createSlide(index);
      slides.set(index, slide);
      slide.el.setAttribute('aria-hidden', String(index !== lbIdx));
      position(slide, index - lbIdx, 0, false);
    }
  }

  function select(index) {
    cancelTap();
    resetPull();
    const previous = slides.get(lbIdx);
    if (previous) {
      cancelOriginal(previous);
      previous.opening?.cancel();
      previous.frame.style.transition = 'none';
      previous.frame.style.transform = '';
      previous.frame.querySelector('#lbImg')?.removeAttribute('id');
      previous.el.setAttribute('aria-hidden', 'true');
    }
    pointers.clear();
    root.classList.remove('is-dragging');
    gesture = null;
    lbIdx = index;
    followGallery = !!previous;
    pendingNext = false;
    panel.classList.remove('on');
    renderLb();
    refresh();
    const current = slides.get(index);
    current.el.setAttribute('aria-hidden', 'false');
    current.preview.fetchPriority = 'high';
    current.frame.lastElementChild.id = 'lbImg';
    for (const [i, slide] of slides) {
      if (previous) fit(slide, scale === 1);
      position(slide, i - index, 0, !!previous);
    }
    setZoom(1, 0, 0, false);
    loadOriginal(current);
    syncGallery();
    if (index >= imgs.length - 4 && !done) loadImgs(false);
  }

  function open(index) {
    if (!imgs[index] || root.classList.contains('open')) return;
    previousFocus = document.activeElement;
    const source = renderedCards.get(Number(imgs[index].id))?.getBoundingClientRect();
    root.classList.add('open');
    select(index);
    background.forEach(el => el.inert = true);
    root.tabIndex = -1;
    root.focus({preventScroll:true});
    if (!reduced.matches && source && source.bottom > 0 && source.top < innerHeight) {
      const current = slides.get(index);
      const dest = current.frame.getBoundingClientRect();
      const dx = source.x + source.width / 2 - dest.x - dest.width / 2;
      const dy = source.y + source.height / 2 - dest.y - dest.height / 2;
      const start = Math.min(1, Math.max(source.width / dest.width, source.height / dest.height));
      current.opening = current.frame.animate([
        {transform:`translate(${dx}px, ${dy}px) scale(${start})`},
        {transform:'none'}
      ], {duration:230, easing:'cubic-bezier(.2,.75,.25,1)'});
    }
  }

  async function close() {
    if (!isOpen()) return;
    const current = slides.get(lbIdx);
    const id = Number(current.img.id);
    // Closing can precede the next layout or virtual scroll animation frame.
    if (virtualPositions[lbIdx]?.id !== id) layoutGallery();
    syncGallery();
    if (!renderedCards.has(id)) updateVirtualCards();
    cancelTap();
    root.classList.add('is-closing');
    root.inert = true;
    panel.classList.remove('on');
    pointers.clear();
    pendingNext = false;
    gesture = null;
    cancelOriginal(current);
    if (!reduced.matches) {
      const card = renderedCards.get(id)?.getBoundingClientRect();
      const start = getComputedStyle(stage).transform;
      let end = start === 'none' ? 'scale(.92)' : `${start} scale(.92)`;
      if (card && card.bottom > 0 && card.top < innerHeight) {
        // Freeze any slide or zoom in progress and account for the image's
        // offset from the stage center when scaling it back to the thumbnail.
        for (const el of [current.el, current.frame]) {
          el.getAnimations().forEach(animation => animation.pause());
        }
        const image = current.frame.getBoundingClientRect();
        const viewport = stage.getBoundingClientRect();
        const ratio = Math.min(1, card.width / image.width, card.height / image.height);
        const offsetX = image.left + image.width / 2 - viewport.left - viewport.width / 2;
        const offsetY = image.top + image.height / 2 - viewport.top - viewport.height / 2;
        const dx = card.left + card.width / 2 - stage.offsetLeft - stage.offsetWidth / 2 - offsetX * ratio;
        const dy = card.top + card.height / 2 - stage.offsetTop - stage.offsetHeight / 2 - offsetY * ratio;
        end = `translate(${dx}px, ${dy}px) scale(${ratio})`;
      }
      const timing = {duration: 225, easing: 'cubic-bezier(.3,0,.25,1)'};
      stage.animate([{transform: start}, {transform: end}], timing);
      await root.animate([{opacity: 1}, {opacity: 0}], timing).finished.catch(() => {});
    }
    root.classList.remove('open', 'is-zoomed', 'is-dragging', 'is-immersive', 'is-closing');
    resetPull();
    root.inert = false;
    background.forEach(el => el.inert = false);
    for (const slide of slides.values()) dispose(slide);
    slides.clear();
    previousFocus?.focus({preventScroll:true});
  }

  function move(dir) {
    if (!isOpen()) return;
    if (imgs[lbIdx + dir]) return select(lbIdx + dir);
    if (dir > 0 && !done) {
      pendingNext = true;
      loadImgs(false);
    }
    settleSwipe();
  }

  function setZoom(next, x, y, animate) {
    const current = slides.get(lbIdx);
    if (!current) return;
    const {frame} = current;
    if (next !== scale) {
      current.opening?.cancel();
      current.adjustment?.cancel();
    }
    scale = next;
    const limitX = Math.max(0, (current.width * scale - stage.clientWidth) / 2);
    const limitY = Math.max(0, (current.height * scale - stage.clientHeight) / 2);
    tx = Math.max(-limitX, Math.min(limitX, x));
    ty = Math.max(-limitY, Math.min(limitY, y));
    frame.style.transition = animate && !reduced.matches ? 'transform .18s ease-out' : 'none';
    frame.style.transform = `translate3d(${tx}px,${ty}px,0) scale(${scale})`;
    root.classList.toggle('is-zoomed', scale > 1);
    const label = Math.round(scale * 100) + '%';
    if (zoomValue.textContent !== label) zoomValue.textContent = label;
  }

  function reset() { setZoom(1, 0, 0, true); }
  function zoomBy(steps, point) {
    const next = Math.max(1, Math.min(8, scale * 1.25 ** steps));
    if (next < 1.01) return reset();
    const rect = stage.getBoundingClientRect();
    const x = point ? point.clientX - rect.left - rect.width / 2 : 0;
    const y = point ? point.clientY - rect.top - rect.height / 2 : 0;
    setZoom(next, x - (x - tx) * next / scale, y - (y - ty) * next / scale, true);
  }

  new ResizeObserver(() => {
    if (!isOpen()) return;
    slides.forEach(slide => fit(slide));
    setZoom(scale, tx, ty, false);
  }).observe(stage);

  stage.addEventListener('wheel', e => {
    e.preventDefault();
    e.stopPropagation();
    zoomBy(Math.max(-1, Math.min(1, -e.deltaY / (e.deltaMode ? 3 : 90))), e);
  }, {passive:false});
  stage.addEventListener('dblclick', e => {
    if (!touchInput && e.target.closest('.lb-frame')) scale > 1 ? reset() : zoomBy(4, e);
  });
  stage.addEventListener('click', e => {
    if (touchInput || suppressClick || e.target.closest('.lb-frame')) return;
    if (scale > 1) reset();
    else close();
  });

  function settleSwipe() {
    for (const [i, slide] of slides) position(slide, i - lbIdx, 0, true);
  }

  function pullDown(distance) {
    root.classList.add('is-pulling');
    stage.style.transform = `translateY(${distance}px)`;
    root.style.setProperty('--lb-shade', Math.max(.15, 1 - distance / (innerHeight * .55)));
  }

  function resetPull() {
    root.classList.remove('is-pulling');
    stage.style.transform = '';
    root.style.removeProperty('--lb-shade');
  }

  function pinchGeometry() {
    const [a,b] = pointers.values();
    const rect = stage.getBoundingClientRect();
    return {
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      x: (a.x + b.x - rect.width) / 2 - rect.left,
      y: (a.y + b.y - rect.height) / 2 - rect.top
    };
  }

  // Pointer events handle all stage gestures. A native fling can otherwise
  // consume the next tap on the gallery after a fast downward swipe.
  stage.addEventListener('touchstart', e => {
    if (e.cancelable) e.preventDefault();
  }, {passive:false});

  stage.addEventListener('pointerdown', e => {
    if (e.button !== 0 || pointers.size >= 2) return;
    touchInput = e.pointerType === 'touch';
    const secondTap = touchInput && pendingTap &&
      Math.hypot(e.clientX - pendingTap.x, e.clientY - pendingTap.y) < 32;
    cancelTap();
    const point = {x:e.clientX, y:e.clientY};
    pointers.set(e.pointerId, point);
    // Capture on the frame, not on the preview which can be replaced mid-gesture.
    const target = e.target.closest('.lb-frame') || stage;
    target.setPointerCapture(e.pointerId);
    if (pointers.size === 2) {
      if (gesture?.kind === 'swipe') settleSwipe();
      if (gesture?.kind === 'dismiss') resetPull();
      suppressClick = true;
      gesture = {kind:'pinch', ...pinchGeometry(), scale, tx, ty};
    } else {
      suppressClick = false;
      const kind = scale > 1 ? 'pan' : e.pointerType === 'mouse' ? 'tap' : 'undecided';
      gesture = {kind, ...point, tx, ty, time:e.timeStamp, secondTap, onImage:target !== stage};
    }
  });

  stage.addEventListener('pointermove', e => {
    if (!gesture || !pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, {x:e.clientX, y:e.clientY});
    const g = gesture;
    if (g.kind === 'pinch') {
      const center = pinchGeometry();
      const next = Math.max(1, Math.min(8, g.scale * center.distance / g.distance));
      setZoom(next, center.x - (g.x - g.tx) * next / g.scale,
        center.y - (g.y - g.ty) * next / g.scale, false);
      return;
    }
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (Math.hypot(dx,dy) < 6 && !suppressClick) return;
    suppressClick = true;
    // Lock to the first deliberate direction until this finger is lifted.
    if (g.kind === 'undecided') {
      if (Math.abs(dx) >= Math.abs(dy)) g.kind = 'swipe';
      else g.kind = dy > 0 && touchInput ? 'dismiss' : 'ignore';
    }
    if (g.kind === 'pan') {
      root.classList.add('is-dragging');
      setZoom(scale, g.tx + dx, g.ty + dy, false);
    } else if (g.kind === 'dismiss') {
      pullDown(Math.max(0, dy));
    } else if (g.kind === 'swipe') {
      const drag = imgs[lbIdx - Math.sign(dx)] ? dx : dx * .22;
      for (const [i, slide] of slides) position(slide, i - lbIdx, drag, false);
    }
  });

  function release(e) {
    if (!pointers.delete(e.pointerId)) return;
    const g = gesture;
    root.classList.remove('is-dragging');
    if (pointers.size) {
      // After a pinch, the remaining finger may pan but must never turn the page.
      gesture = {kind:'pan', ...pointers.values().next().value, tx, ty};
      return;
    }
    gesture = null;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    const elapsed = e.timeStamp - g.time;
    if (touchInput && !suppressClick && e.type === 'pointerup' && elapsed < 400 && Math.hypot(dx,dy) < 8) {
      // Wait for a possible second tap so zoom never flashes the controls.
      if (g.secondTap && g.onImage) scale > 1 ? reset() : zoomBy(4, e);
      else if (g.onImage || root.classList.contains('is-immersive')) {
        pendingTap = {x:e.clientX, y:e.clientY, timer:setTimeout(toggleControls, 260)};
      } else if (scale > 1) reset();
      else close();
      return;
    }
    if (g.kind === 'dismiss') {
      const flick = dy > 44 && dy > elapsed * .55;
      if (e.type === 'pointerup' && (dy > Math.min(120, innerHeight * .16) || flick)) close();
      else resetPull();
      return;
    }
    if (g.kind !== 'swipe') return;
    const threshold = Math.min(stage.clientWidth * .2, 92);
    const flick = Math.abs(dx) > 28 && Math.abs(dx) > elapsed * .45;
    if (e.type === 'pointerup' && Math.abs(dx) > Math.abs(dy) && (Math.abs(dx) > threshold || flick)) {
      suppressClick = true;
      move(dx < 0 ? 1 : -1);
    } else {
      settleSwipe();
    }
  }
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('lostpointercapture', release);

  document.addEventListener('keydown', e => {
    if (!isOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
    const editor = root.querySelector('.lb-title-editor.on, .lb-tag-editor.on');
    if (editor) {
      if (e.key === 'Escape') {
        e.preventDefault();
        editor.querySelector('.lb-tag-editor-actions button').click();
      }
      return;
    }
    if (e.key === 'Escape') close();
    else if (e.target.matches('input, textarea')) return;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') move(1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') move(-1);
    else if (e.key === '+' || e.key === '=') zoomBy(1);
    else if (e.key === '-' || e.key === '_') zoomBy(-1);
    else if (e.key === '0') reset();
    else return;
    e.preventDefault();
  });

  return {open, close, move, reset, zoomBy, refresh, syncGallery, isOpen};
})();
