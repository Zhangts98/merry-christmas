(function () {
  'use strict';
  const core = window.WinterAdventure;
  const byId = (id) => document.getElementById(id);
  const page = document.querySelector('.page');
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  const storageKey = 'winter-letter:v1';
  let storage = null;
  let persistent = true;
  let state = core.emptyState();
  try { storage = window.localStorage; }
  catch { persistent = false; }
  if (storage) {
    let saved = null;
    try { saved = storage.getItem(storageKey); }
    catch { persistent = false; }
    if (saved) {
      try { state = core.normalizeState(JSON.parse(saved)); }
      catch { state = core.emptyState(); }
    }
  }

  // An explicit animation preview leaves the system default and saved progress untouched.
  const playPreview = new URLSearchParams(location.search).get('motion') === 'play';
  let paused = preference.matches && !playPreview;
  let snowEnabled = !paused;
  let motionChosen = playPreview;
  let snowChosen = false;
  let activeDialog = null;
  let returnFocus = null;
  let switching = false;
  let activeCharm = null;
  let hoveredAnchor = false;
  let wishColor = 'gold';
  let scene = null;
  const photoStore = window.ChristmasPhotoStore ? window.ChristmasPhotoStore.create() : null;
  const photos = [];
  const photoUrls = new Map();
  let handGestures = null;
  let selectedPhotoId = null;
  let selectedPhotoIndex = 0;
  let sceneMode = 'tree';
  let photoBusy = false;
  let photosReady = Promise.resolve();
  let lightIndex = 0;
  const trackButtons = {};
  const anchorButtons = { top: byId('tree-star-button'), wish: byId('personal-charm') };
  const wishes = [
    '愿你心里有光，身边有人，眼里有星河。',
    '愿这一年的遗憾，成为来年惊喜的铺垫。',
    '愿你在平凡的日子里，也被温柔以待。',
    '愿所有跋涉，最后都抵达温暖的地方。',
    '愿你所盼的美好，都在路上。圣诞快乐。',
  ];

  function makeIcon(name) {
    const namespace = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(namespace, 'svg');
    const use = document.createElementNS(namespace, 'use');
    svg.setAttribute('aria-hidden', 'true');
    use.setAttribute('href', `#icon-${name}`);
    svg.append(use);
    return svg;
  }

  function announce(text) { byId('wish-text').textContent = text; }

  function storageNotice() {
    byId('storage-note').textContent = persistent ?
      '进度和心愿只保存在当前浏览器，不会上传。' :
      '浏览器暂不允许保存，进度和心愿仅在本次页面保留，不会上传。';
    byId('storage-note').classList.toggle('is-temporary', !persistent);
    byId('wish-privacy').textContent = persistent ?
      '只保存在当前浏览器，不会上传。以后点树上的心愿星，就能回来看看、修改或取下。' :
      '当前无法写入浏览器存储，心愿仅在本次页面保留，关闭或刷新后可能丢失。不会上传。';
  }

  function persist() {
    if (storage) {
      try { storage.setItem(storageKey, JSON.stringify(state)); persistent = true; }
      catch { persistent = false; }
    } else persistent = false;
    storageNotice();
  }

  function syncOccupied() {
    if (scene) scene.setOccupied(Boolean(activeDialog || !byId('winter-panel').hidden || hoveredAnchor || document.activeElement.closest('.scene-anchor, .collection-item')));
  }

  function openDialog(dialog, opener) {
    if (activeDialog === dialog) {
      dialog.scrollTop = 0;
      const heading = dialog.querySelector('[tabindex="-1"]');
      if (heading) heading.focus({ preventScroll: true });
      return;
    }
    const priorFocus = returnFocus;
    switching = true;
    if (activeDialog) activeDialog.close();
    activeDialog = dialog;
    returnFocus = opener || priorFocus || document.activeElement;
    dialog.showModal();
    dialog.scrollTop = 0;
    switching = false;
    syncOccupied();
    const heading = dialog.querySelector('[tabindex="-1"]');
    if (heading) heading.focus({ preventScroll: true });
  }

  function closeDialog() {
    if (activeDialog) activeDialog.close();
  }

  document.querySelectorAll('dialog').forEach((dialog) => {
    dialog.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', closeDialog));
    dialog.addEventListener('close', () => {
      // A close event can arrive after another dialog has already opened.
      if (switching || activeDialog !== dialog || dialog.open) return;
      activeDialog = null;
      if (dialog.id === 'memory-dialog') {
        if (sceneMode === 'memory') showMode(formation);
        if (scene) scene.focusPhoto(null);
      }
      const opener = returnFocus;
      returnFocus = null;
      if (opener && opener.isConnected && !opener.hidden && !opener.disabled && !opener.closest('[hidden]')) {
        opener.focus({ preventScroll: true });
      } else {
        const fallbackFocus = byId('winter-panel').hidden ? byId('photo-upload-button') : byId('write-wish-button');
        fallbackFocus.focus({ preventScroll: true });
      }
      syncOccupied();
    });
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeDialog();
    });
  });

  function renderStoryChoice() {
    const selected = activeCharm.options.find((option) => option.id === state.choices[activeCharm.id]);
    byId('story-options').querySelectorAll('button').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.option === (selected && selected.id)));
    });
    byId('story-response').hidden = !selected;
    byId('story-saved').hidden = !selected;
    byId('story-reply').textContent = selected ? selected.reply : '';
    byId('story-next').textContent = core.nextCharm(state) ? '寻找下一份' : '去拆礼物';
    byId('story-next').disabled = !selected;
  }

  function openCharm(id, opener) {
    const charm = core.charms.find((item) => item.id === id);
    if (!charm) return;
    activeCharm = charm;
    byId('story-icon').setAttribute('href', `#icon-${charm.icon}`);
    byId('story-caption').textContent = charm.name;
    byId('story-title').textContent = charm.title;
    byId('story-intro').textContent = charm.intro;
    byId('story-question').textContent = charm.question;
    const options = byId('story-options');
    options.replaceChildren();
    charm.options.forEach((option) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'choice-button';
      button.dataset.option = option.id;
      button.textContent = option.label;
      button.addEventListener('click', () => {
        const first = !state.choices[charm.id];
        state = core.choose(state, charm.id, option.id);
        persist(); syncProgress(); renderStoryChoice();
        if (first && scene) scene.light();
      });
      options.append(button);
    });
    renderStoryChoice();
    openDialog(byId('story-dialog'), opener);
  }

  function nextDiscovery(opener) {
    const next = core.nextCharm(state);
    if (next) openCharm(next.id, opener);
    else openGift(opener);
  }

  function openGift(opener) {
    const count = core.countCollected(state);
    const unlocked = count === core.charms.length;
    const first = unlocked && !state.giftOpened;
    if (unlocked) { state = core.openGift(state); persist(); }
    byId('gift-locked').hidden = unlocked;
    byId('gift-letter').hidden = !unlocked;
    byId('gift-title').textContent = unlocked ? '这份温柔，原本就属于你。' : '还有几份温柔，等你遇见。';
    byId('gift-caption').textContent = unlocked ? '给认真走到这里的你' : '树下的一份心意';
    byId('gift-remaining').textContent = count ?
      `你已经收好 ${count} 份小惊喜，再收集 ${core.charms.length - count} 份，就能拆开这份礼物。` :
      '收齐六份小惊喜，就能拆开这份礼物。';
    byId('gift-primary').textContent = unlocked ? '把心愿挂上树' : '寻找下一份';
    byId('gift-secondary').textContent = unlocked ? '再看一次星光' : '再看看这棵树';
    syncProgress();
    openDialog(byId('gift-dialog'), opener);
    if (first && scene) { scene.celebrate(); announce('六份小惊喜都亮了。这一晚的温柔，送给你。'); }
  }

  core.charms.forEach((charm) => {
    const track = document.createElement('button');
    track.type = 'button';
    track.className = 'collection-item';
    track.dataset.charm = charm.id;
    track.append(makeIcon(charm.icon));
    track.addEventListener('click', () => openCharm(charm.id, track));
    byId('collection-track').append(track);
    trackButtons[charm.id] = track;
  });

  try {
    scene = window.ChristmasScene.create({
      canvas: byId('tree-canvas'), skyCanvas: byId('sky-canvas'), page,
      scene: byId('tree-scene'),
      anchors: { wish: { x: 0.3, y: 0.88, z: 0.12 } },
      onTap(x, y) { if (scene) scene.ripple(x, y); },
      onPhotoSelect(id) { openMemory(id, byId('tree-canvas')); },
      onGiftSelect() { openGift(byId('tree-canvas')); },
      onExpansion(value) { updateExpansion(value); },
      onKeyboardExpansion(value) {
        formation = value >= .5 ? 'galaxy' : 'tree';
        if (sceneMode !== 'spin') showMode(formation);
      },
      onPositions(positions) {
        Object.entries(positions).forEach(([id, position]) => {
          const button = anchorButtons[id];
          if (!button) return;
          button.style.left = `${position.x.toFixed(2)}px`;
          button.style.top = `${position.y.toFixed(2)}px`;
          button.style.zIndex = String(4 + Math.round((position.depth + 1) * 3));
        });
      },
    });
  } catch {
    byId('canvas-error').hidden = false;
    byId('tree-star-button').hidden = true;
    [byId('snow-button'), byId('motion-button')].forEach((button) => { button.disabled = true; });
  }

  function setGestureStatus(message, status) {
    const element = byId('gesture-state');
    element.textContent = message;
    element.dataset.state = status || 'idle';
  }

  let lastPose = '';
  let swipeUntil = 0;
  let formation = 'tree';
  let adjusting = false;

  function setGesturePoint(point) {
    const viewer = byId('memory-dialog').open;
    const blocked = activeDialog || !byId('winter-panel').hidden;
    const active = Boolean(point?.active && !blocked);
    const cursor = byId('hand-cursor');
    cursor.hidden = !active;
    if (scene) scene.setGestureInput(active ? point : null);
    // Give the pointing pose immediate visual feedback. The circle detector
    // still adds the full trail once a closed circle has been completed, while
    // each stable fingertip frame starts a few flakes at the current location.
    if (active && point.gesture === 'point-down' && scene && scene.snowAlongGesture) {
      scene.snowAlongGesture([point]);
    }
    if (active) {
      cursor.style.left = `${point.x * 100}%`;
      cursor.style.top = `${point.y * 100}%`;
      cursor.dataset.pose = point.gesture;
    }
    if (scene && photos.length && !blocked) {
      if (active && point.gesture !== 'fist') {
        const id = scene.focusPoint(point.x, point.y);
        if (id) selectedPhotoId = id;
      } else scene.focusPhoto(null);
    }
    const pose = performance.now() < swipeUntil && point ? 'swipe' : point?.gesture || 'none';
    if (pose === lastPose) return;
    lastPose = pose;
    document.querySelectorAll('.gesture-items [data-pose]').forEach((item) => {
      item.classList.toggle('is-active', item.dataset.pose === pose);
    });
    if (!handGestures?.running || pose === 'swipe') return;
    const names = {
      fist: '握拳聚树',
      'open-palm': viewer ? '左右挥手翻页' : '张掌散开 · 移动手掌旋转',
      pinch: photos.length ? '捏合取照' : '请先添加照片',
      'v-sign': photos.length ? '打开回忆' : '请先添加照片',
      'point-down': '食指画圈落雪',
      none: point ? '请张掌或握拳' : '请把手放入画面',
    };
    setGestureStatus(names[pose], 'active');
  }

  function handleGestureCircle(circle) {
    const viewer = byId('memory-dialog').open;
    const blocked = activeDialog || !byId('winter-panel').hidden;
    if (blocked || viewer || !circle?.points?.length) return;
    if (scene && scene.snowAlongGesture) scene.snowAlongGesture(circle.points);
    setGestureStatus('雪花沿着你的圆圈落下', 'active');
  }

  function showMode(mode) {
    sceneMode = mode;
    const labels = { tree: '圣诞树', galaxy: '星河', spin: '快速旋转', memory: '回忆' };
    byId('scene-mode-label').textContent = labels[mode];
    for (const id of Object.keys(labels)) {
      const button = byId(id + '-mode-button');
      button.classList.toggle('is-active', id === mode);
      button.setAttribute('aria-pressed', String(id === mode));
    }
  }

  function setSceneMode(mode) {
    adjusting = false;
    if (mode === 'tree' || mode === 'galaxy') formation = mode;
    showMode(mode);
    if (scene) scene.setMode(mode);
  }

  function updateExpansion(value) {
    const percent = Math.round(Math.max(0, Math.min(1, value)) * 100);
    byId('expansion-value').textContent = `${percent}%`;
    const range = byId('expansion-input');
    if (!adjusting) range.value = percent;
    range.style.setProperty('--amount', range.value + '%');
  }

  const range = byId('expansion-input');
  range.addEventListener('input', () => {
    adjusting = true;
    const amount = range.valueAsNumber / 100;
    if (scene) scene.setExpansion(amount);
    formation = amount >= .5 ? 'galaxy' : 'tree';
    if (sceneMode !== 'spin') showMode(formation);
    range.style.setProperty('--amount', range.value + '%');
  });
  range.addEventListener('change', () => { adjusting = false; });

  function updateMemoryViewer() {
    if (!photos.length) return;
    selectedPhotoIndex = Math.max(0, Math.min(photos.length - 1, selectedPhotoIndex));
    const photo = photos[selectedPhotoIndex];
    selectedPhotoId = photo.id;
    byId('memory-caption').textContent = photo.caption || '树上的一段记忆';
    byId('memory-title').textContent = `${selectedPhotoIndex + 1} / ${photos.length} · 回到这一刻`;
    const image = byId('memory-image');
    image.width = photo.image.naturalWidth;
    image.height = photo.image.naturalHeight;
    image.src = photoUrls.get(photo.id);
    byId('memory-image').alt = photo.caption || '圣诞树上的回忆照片';
    byId('memory-prev').disabled = photos.length < 2;
    byId('memory-next').disabled = photos.length < 2;
    if (scene) scene.focusPhoto(photo.id);
    byId('photo-shelf').querySelectorAll('[data-photo-id]').forEach((item) => {
      item.classList.toggle('is-selected', item.dataset.photoId === photo.id);
    });
  }

  function openMemory(id, opener) {
    if (!photos.length) {
      byId('photo-status').textContent = '先添加一张照片，再打开回忆。';
      return;
    }
    const position = scene?.photoPosition?.(id || photos[0].id);
    setSceneMode('memory');
    const requestedIndex = photos.findIndex((photo) => photo.id === id);
    selectedPhotoIndex = requestedIndex >= 0 ? requestedIndex : 0;
    updateMemoryViewer();
    openDialog(byId('memory-dialog'), opener || byId('memory-mode-button'));
    const dialog = byId('memory-dialog');
    if (position && position.size > 12 && !paused && dialog.animate) {
      const rect = dialog.getBoundingClientRect();
      const dx = position.x - rect.left - rect.width / 2;
      const dy = position.y - rect.top - rect.height / 2;
      dialog.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${position.size / rect.height}) rotate(-6deg)`, opacity: .35 },
        { transform: 'none', opacity: 1 },
      ], { duration: 430, easing: 'cubic-bezier(.2,.8,.22,1)' });
    }
  }

  function renderPhotoShelf() {
    const shelf = byId('photo-shelf');
    shelf.replaceChildren();
    byId('photo-count').textContent = `${photos.length} / 10`;
    byId('photo-clear-button').disabled = photos.length === 0;
    photos.forEach((photo) => {
      const wrapper = document.createElement('div');
      wrapper.className = `photo-thumb${photo.id === selectedPhotoId ? ' is-selected' : ''}`;
      wrapper.dataset.photoId = photo.id;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'photo-thumb-view';
      button.setAttribute('aria-label', `查看照片：${photo.caption || '一段回忆'}`);
      const image = document.createElement('img');
      image.src = photoUrls.get(photo.id);
      image.alt = '';
      button.append(image);
      button.addEventListener('click', () => openMemory(photo.id, button));
      wrapper.append(button);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'photo-thumb-remove';
      remove.setAttribute('aria-label', `取下照片：${photo.caption || '一段回忆'}`);
      remove.textContent = '×';
      remove.addEventListener('click', (event) => { event.stopPropagation(); removePhoto(photo.id); });
      wrapper.append(remove);
      shelf.append(wrapper);
    });
  }

  async function restorePhotos() {
    if (!photoStore) {
      byId('photo-status').textContent = '本地相册不可用，照片无法保存。';
      byId('photo-status').dataset.state = 'error';
      return;
    }
    const records = await photoStore.list();
    records.forEach((record) => {
      const url = URL.createObjectURL(record.blob);
      photoUrls.set(record.id, url);
      const image = new Image();
      image.src = url;
      photos.push({ id: record.id, caption: record.caption, blob: record.blob, image });
    });
    if (photos.length) {
      await Promise.all(photos.map((photo) => photo.image.decode().catch(() => {})));
      if (scene) scene.setPhotos(photos);
      byId('photo-status').dataset.state = photoStore.persistent ? 'saved' : 'error';
      byId('photo-status').textContent = photoStore.persistent ? '点击或捏合查看照片' : '当前使用临时相册；刷新页面后照片会清除。';
    } else if (!photoStore.persistent) {
      byId('photo-status').textContent = '本地相册不可用；照片仅在本次页面保留。';
      byId('photo-status').dataset.state = 'error';
    }
    renderPhotoShelf();
  }

  async function addPhotos(files) {
    if (!files || !files.length || !photoStore) return;
    await photosReady;
    if (photoBusy) return;
    photoBusy = true;
    byId('photo-upload-button').disabled = true;
    byId('photo-status').textContent = '正在压缩并保存照片…';
    byId('photo-status').dataset.state = 'loading';
    try {
      const result = await photoStore.add(files);
      for (const record of result.saved) {
        const url = URL.createObjectURL(record.blob);
        const image = new Image();
        image.src = url;
        await image.decode().catch(() => {});
        photoUrls.set(record.id, url);
        photos.push({ id: record.id, caption: record.caption, blob: record.blob, image });
      }
      if (scene) scene.setPhotos(photos);
      const status = result.persistent ? '照片已保存在本机' : '照片暂存于本次页面，关闭或刷新后会清除。';
      const rejected = result.rejected ? `${result.rejected} 张未添加${photos.length === 10 ? '，相册已满' : '，请检查图片格式'}` : '';
      byId('photo-status').textContent = rejected && result.persistent ? rejected : status + rejected;
      byId('photo-status').dataset.state = result.rejected || !result.persistent ? 'error' : 'saved';
      if (result.saved.length) {
        selectedPhotoId = result.saved[0].id;
        if (scene) scene.focusPhoto(selectedPhotoId);
      }
      renderPhotoShelf();
    } catch {
      byId('photo-status').textContent = '未能添加照片，请尝试使用 JPEG、PNG 或 WebP 图片。';
      byId('photo-status').dataset.state = 'error';
    } finally {
      photoBusy = false;
      byId('photo-upload-button').disabled = false;
      byId('photo-input').value = '';
    }
  }

  async function removePhoto(id) {
    if (photoBusy) return;
    const index = photos.findIndex((photo) => photo.id === id);
    if (index < 0) return;
    photoBusy = true;
    try { await photoStore.remove(id); }
    catch {
      byId('photo-status').textContent = '照片尚未移除，本地存储暂时不可写，请重试。';
      byId('photo-status').dataset.state = 'error';
      photoBusy = false;
      return;
    }
    photos.splice(index, 1);
    const url = photoUrls.get(id);
    if (url) URL.revokeObjectURL(url);
    photoUrls.delete(id);
    if (selectedPhotoId === id) selectedPhotoId = null;
    if (photos.length) {
      selectedPhotoIndex = Math.min(index, photos.length - 1);
      if (byId('memory-dialog').open) updateMemoryViewer();
    } else if (byId('memory-dialog').open) {
      closeDialog();
    }
    if (scene) scene.setPhotos(photos);
    renderPhotoShelf();
    byId('photo-status').textContent = photos.length ? '照片已取下。剩下的回忆仍在这里。' : '相册已清空。你可以再挂一张照片。';
    byId('photo-status').dataset.state = 'idle';
    photoBusy = false;
  }

  async function clearPhotos() {
    if (!photos.length || photoBusy) return;
    photoBusy = true;
    try { await photoStore.clear(); }
    catch {
      byId('photo-status').textContent = '相册尚未清空，本地存储暂时不可写，请重试。';
      byId('photo-status').dataset.state = 'error';
      photoBusy = false;
      closeDialog();
      return;
    }
    photos.splice(0, photos.length);
    photoUrls.forEach((url) => URL.revokeObjectURL(url));
    photoUrls.clear();
    selectedPhotoId = null;
    selectedPhotoIndex = 0;
    if (scene) scene.setPhotos([]);
    setSceneMode('tree');
    renderPhotoShelf();
    byId('photo-status').textContent = '相册已清空。你可以再挂一张照片。';
    byId('photo-status').dataset.state = 'idle';
    photoBusy = false;
    closeDialog();
  }

  function stepMemory(direction) {
    if (!photos.length) return;
    selectedPhotoIndex = (selectedPhotoIndex + direction + photos.length) % photos.length;
    updateMemoryViewer();
  }

  function handleGesture(gesture) {
    const viewer = byId('memory-dialog').open;
    if ((activeDialog && !viewer) || !byId('winter-panel').hidden) return;
    if (gesture === 'fist') {
      if (viewer) closeDialog();
      setSceneMode('tree');
    } else if (gesture === 'open-palm') {
      if (!viewer) setSceneMode('galaxy');
    } else if (gesture === 'swipe-left' || gesture === 'swipe-right') {
      const left = gesture === 'swipe-left';
      if (viewer) stepMemory(left ? 1 : -1);
      else if (scene) scene.rotateBy(left ? -.68 : .68);
      swipeUntil = performance.now() + 480;
      setGestureStatus(viewer ? (left ? '下一张' : '上一张') : (left ? '向左旋转' : '向右旋转'), 'active');
    } else if (gesture === 'pinch' || gesture === 'v-sign') {
      if (viewer && gesture === 'pinch') closeDialog();
      else if (!viewer) openMemory(selectedPhotoId, byId('camera-toggle'));
    }
  }

  function setWinterPanel(open) {
    byId('winter-panel').hidden = !open;
    byId('winter-open-button').setAttribute('aria-expanded', String(open));
    if (open) {
      byId('winter-close-button').focus({ preventScroll: true });
    } else {
      byId('winter-open-button').focus({ preventScroll: true });
    }
    syncOccupied();
  }

  byId('winter-open-button').addEventListener('click', () => setWinterPanel(byId('winter-panel').hidden));
  byId('winter-close-button').addEventListener('click', () => setWinterPanel(false));
  byId('privacy-open-button').addEventListener('click', (event) => openDialog(byId('privacy-dialog'), event.currentTarget));
  byId('photo-upload-button').addEventListener('click', () => byId('photo-input').click());
  byId('photo-input').addEventListener('change', (event) => addPhotos(event.currentTarget.files));
  byId('photo-clear-button').addEventListener('click', (event) => openDialog(byId('photo-clear-dialog'), event.currentTarget));
  byId('confirm-photo-clear').addEventListener('click', clearPhotos);
  byId('tree-mode-button').addEventListener('click', () => setSceneMode('tree'));
  byId('galaxy-mode-button').addEventListener('click', () => setSceneMode('galaxy'));
  byId('spin-mode-button').addEventListener('click', () => {
    if (paused && scene) scene.rotateBy(Math.PI / 3);
    else setSceneMode(sceneMode === 'spin' ? formation : 'spin');
  });
  byId('memory-mode-button').addEventListener('click', () => openMemory(selectedPhotoId));
  byId('memory-prev').addEventListener('click', () => stepMemory(-1));
  byId('memory-next').addEventListener('click', () => stepMemory(1));
  byId('memory-remove').addEventListener('click', () => removePhoto(selectedPhotoId));
  byId('memory-dialog').addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      stepMemory(event.key === 'ArrowLeft' ? -1 : 1);
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !activeDialog && !byId('winter-panel').hidden) setWinterPanel(false);
  });

  if (window.ChristmasHandGestures) {
    const button = byId('camera-toggle');
    handGestures = window.ChristmasHandGestures.create({
      video: byId('hand-video'),
      overlay: byId('hand-overlay'),
      status: byId('gesture-state'),
      onGesture: handleGesture,
      onCircle: handleGestureCircle,
      onPoint: setGesturePoint,
      onStateChange({ running, starting }) {
        button.setAttribute('aria-pressed', String(running || starting));
        byId('camera-label').textContent = starting ? '取消开启' : running ? '关闭手势' : '开启手势';
        byId('hand-preview').hidden = !running;
        byId('memory-gesture-tip').hidden = !running;
        if (!running) {
          lastPose = '';
          swipeUntil = 0;
          setGesturePoint(null);
        }
      },
      onError(error) {
        setGestureStatus(error.message || '手势暂不可用，仍可拖动旋转', 'error');
      },
    });
    button.addEventListener('click', () => {
      if (handGestures.running || handGestures.starting) handGestures.stop();
      else handGestures.start();
    });
  } else {
    byId('camera-toggle').disabled = true;
    byId('camera-toggle').title = '手势识别暂不可用，鼠标和触屏仍可操作';
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && handGestures && (handGestures.running || handGestures.starting)) handGestures.stop();
  });
  window.addEventListener('pagehide', () => { if (handGestures) handGestures.stop(); });
  window.addEventListener('beforeunload', () => {
    if (handGestures) handGestures.destroy();
    if (photoStore) photoStore.close();
    photoUrls.forEach((url) => URL.revokeObjectURL(url));
  });

  Object.values(anchorButtons).forEach((button) => {
    button.addEventListener('pointerenter', () => { hoveredAnchor = true; syncOccupied(); });
    button.addEventListener('pointerleave', () => { hoveredAnchor = false; syncOccupied(); });
  });
  document.addEventListener('focusin', syncOccupied);
  document.addEventListener('focusout', () => queueMicrotask(syncOccupied));

  function syncProgress() {
    const count = core.countCollected(state);
    const remaining = core.charms.length - count;
    const unlocked = remaining === 0;
    byId('collection-count').textContent = `${count} / ${core.charms.length}`;
    byId('discovery-title').textContent = unlocked ? '六份小惊喜，都为你亮起' : '信里藏着六份小惊喜';
    byId('exploration-hint').textContent = unlocked ?
      '你收好了这一晚的温柔。树下的礼物，现在可以拆开了；纸条也能随时回看。' :
      `点开上方的图标，选一份此刻的心情。${count ? `还差 ${remaining} 份` : '收齐六份'}，就能拆开树下的礼物。`;
    byId('next-charm-button').textContent = unlocked ? (state.giftOpened ? '重读圣诞来信 ✧' : '拆开我的礼物 ✧') : '帮我找一份惊喜 ✧';
    byId('reset-button').hidden = count === 0;
    core.charms.forEach((charm) => {
      const collected = Boolean(state.choices[charm.id]);
      const button = trackButtons[charm.id];
      button.classList.toggle('is-collected', collected);
      button.setAttribute('aria-label', `${charm.name}，${collected ? '已收藏，点击回看' : '点击探索'}`);
    });
    byId('gift-button').classList.toggle('is-unlocked', unlocked);
    byId('gift-label').textContent = unlocked ? (state.giftOpened ? '那封来信，一直在这里' : '六份温柔已集齐，拆开吧') : '有一份礼物，等你发现';
    byId('gift-button').setAttribute('aria-label', `${byId('gift-label').textContent}。${unlocked ? '点击阅读圣诞来信' : `点击查看，还需 ${remaining} 份小惊喜`}`);
    byId('personal-charm').hidden = !state.wish || !scene;
    byId('write-wish-label').textContent = state.wish ? '看看我的心愿' : '挂上我的心愿';
    if (state.wish) {
      const color = core.colors.find((item) => item.id === state.wish.color);
      byId('personal-charm').style.setProperty('--wish-color', color.value);
    }
    if (scene) scene.setWishColor(state.wish ? state.wish.color : null);
    page.dataset.collected = String(count);
    page.dataset.giftOpened = String(state.giftOpened);
  }

  function syncControls() {
    byId('snow-button').setAttribute('aria-pressed', String(snowEnabled));
    byId('motion-button').setAttribute('aria-pressed', String(paused));
    byId('motion-button').setAttribute('aria-label', paused ? '继续动画' : '暂停动画');
    byId('motion-button').title = paused ? '继续动画' : '暂停动画';
    byId('spin-mode-button').title = paused ? '转动一格' : '快速旋转';
    byId('motion-icon').setAttribute('href', paused ? '#icon-play' : '#icon-pause');
    byId('motion-label').textContent = paused ? '播放动画' : '暂停';
    byId('motion-label').classList.toggle('sr-only', !paused);
    page.dataset.paused = String(paused); page.dataset.snow = String(snowEnabled);
    if (scene) { scene.setPaused(paused); scene.setSnow(snowEnabled); }
  }

  function updateWishCounter() {
    const length = Array.from(byId('wish-input').value).length;
    byId('wish-counter').textContent = `${length} / 60`;
    byId('wish-input').setAttribute('aria-invalid', String(length > 60));
    byId('wish-error').textContent = length > 60 ? '心愿最多写 60 个字，精简一点再挂上吧。' : '';
  }

  core.colors.forEach((color) => {
    const label = document.createElement('label');
    label.className = 'color-option'; label.style.setProperty('--swatch', color.value);
    const input = document.createElement('input');
    input.type = 'radio'; input.name = 'wish-color'; input.value = color.id;
    input.addEventListener('change', () => { wishColor = color.id; });
    label.append(input, document.createTextNode(color.name));
    byId('wish-color-options').append(label);
  });

  function openWish(opener) {
    byId('wish-input').value = state.wish ? state.wish.text : '';
    wishColor = state.wish ? state.wish.color : 'gold';
    document.querySelectorAll('[name="wish-color"]').forEach((input) => { input.checked = input.value === wishColor; });
    byId('remove-wish').hidden = !state.wish;
    byId('wish-title').textContent = state.wish ? '这颗星，记得你的心愿。' : '把你的心愿，挂在这里。';
    updateWishCounter(); storageNotice();
    openDialog(byId('wish-dialog'), opener);
  }

  byId('wish-input').addEventListener('input', updateWishCounter);
  byId('wish-form').addEventListener('submit', (event) => {
    event.preventDefault();
    try { state = core.saveWish(state, byId('wish-input').value, wishColor); }
    catch (error) {
      byId('wish-error').textContent = error.message;
      byId('wish-input').setAttribute('aria-invalid', 'true');
      byId('wish-input').focus(); return;
    }
    persist(); syncProgress();
    if (scene) { scene.focusAnchor('wish'); scene.light(); }
    page.classList.add('is-lit');
    announce(persistent ? '心愿已经挂好。愿它在未来的某一天，轻轻实现。' : '心愿已经挂好；当前仅在本次页面保留。');
    returnFocus = byId('personal-charm').hidden ? byId('write-wish-button') : byId('personal-charm');
    closeDialog();
  });
  byId('remove-wish').addEventListener('click', () => {
    state = core.saveWish(state, null, null);
    persist(); syncProgress(); announce('心愿已取下。想写新的时候，这里一直为你留着位置。');
    returnFocus = byId('write-wish-button'); closeDialog();
  });

  byId('write-wish-button').addEventListener('click', (event) => openWish(event.currentTarget));
  byId('personal-charm').addEventListener('click', (event) => openWish(event.currentTarget));
  byId('next-charm-button').addEventListener('click', (event) => nextDiscovery(event.currentTarget));
  byId('story-next').addEventListener('click', () => nextDiscovery());
  byId('gift-button').addEventListener('click', (event) => openGift(event.currentTarget));
  byId('gift-primary').addEventListener('click', () => {
    if (core.countCollected(state) === core.charms.length) openWish();
    else nextDiscovery();
  });
  byId('gift-secondary').addEventListener('click', () => {
    if (core.countCollected(state) === core.charms.length && scene) scene.celebrate();
    closeDialog();
  });
  byId('reset-button').addEventListener('click', (event) => openDialog(byId('reset-dialog'), event.currentTarget));
  byId('confirm-reset').addEventListener('click', () => {
    state = core.resetExploration(state); persist(); syncProgress();
    announce('小惊喜又藏好了。你的个人心愿还在，可以重新开始探索。');
    returnFocus = byId('next-charm-button'); closeDialog();
  });
  byId('light-button').addEventListener('click', () => {
    if (scene) scene.light();
    page.classList.add('is-lit'); announce(wishes[lightIndex % wishes.length]); lightIndex += 1;
  });
  byId('tree-star-button').addEventListener('click', () => {
    if (scene) scene.shootStar();
    announce(paused ? '送你一颗静静的流星。愿你心里的愿望，慢慢实现。' : '流星划过了。许一个只有你知道的愿望吧。');
  });
  byId('snow-button').addEventListener('click', () => { snowChosen = true; snowEnabled = !snowEnabled; syncControls(); });
  byId('motion-button').addEventListener('click', () => { motionChosen = true; paused = !paused; syncControls(); });
  preference.addEventListener('change', () => {
    if (!motionChosen) paused = preference.matches;
    if (!snowChosen) snowEnabled = !preference.matches;
    syncControls();
  });

  syncControls(); syncProgress(); storageNotice();
  photosReady = restorePhotos().catch(() => {
    byId('photo-status').textContent = '未能恢复本地相册，请刷新后重试。';
    byId('photo-status').dataset.state = 'error';
  });
  document.documentElement.dataset.ready = 'true';
})();
