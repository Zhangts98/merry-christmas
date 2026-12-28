(function () {
  'use strict';

  const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));

  function classify(hand, previous, aspect) {
    // MediaPipe x and z use the image width as their unit, y uses its height.
    const distance = (i, j) => Math.hypot((hand[i].x - hand[j].x) * aspect,
      hand[i].y - hand[j].y, ((hand[i].z || 0) - (hand[j].z || 0)) * aspect);
    const palm = Math.max(distance(0, 9), distance(5, 17), .035);
    const fingers = [8, 12, 16, 20].map((tip) =>
      distance(tip, 0) > distance(tip - 2, 0) * 1.12 &&
      distance(tip, tip - 3) > distance(tip - 2, tip - 3) * 1.32);
    const count = fingers.filter(Boolean).length;
    const pinchRatio = distance(4, 8) / palm;
    const indexDown = fingers[0] && !fingers[1] && !fingers[2] && !fingers[3] &&
      hand[8].y > hand[6].y + .035 && hand[8].y > hand[5].y + .07 &&
      Math.abs(hand[8].x - hand[5].x) < .24;
    // A thumb laid across a closed fist often touches the index finger.
    if (!count && distance(8, 0) < palm * 1.24) return 'fist';
    if (pinchRatio < (previous === 'pinch' ? .43 : .28)) return 'pinch';
    if (indexDown) return 'point-down';
    if (count === 2 && fingers[0] && fingers[1]) return 'v-sign';
    if (count === 4 || (count === 3 && distance(4, 5) > palm * .48)) return 'open-palm';
    return 'none';
  }

  function createTracker() {
    let stable = 'none';
    let candidate = 'none';
    let frames = 0;
    let missing = 0;
    let previous = null;
    let lastSwipe = -Infinity;
    let samples = [];
    let circleSamples = [];
    let circleCooldown = -Infinity;

    function detectCircle(points, aspect = 1) {
      if (points.length < 12) return null;
      const elapsed = points[points.length - 1].time - points[0].time;
      if (elapsed < 280 || elapsed > 4200) return null;
      // x and y are normalized against different video dimensions. Work in
      // video-pixel proportions so a round hand movement stays round on 4:3
      // and widescreen camera feeds.
      const scaleX = Number.isFinite(aspect) && aspect > .2 ? aspect : 1;
      const measured = points.map((point) => ({ x: point.x * scaleX, y: point.y, time: point.time }));
      const center = measured.reduce((sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y }), { x: 0, y: 0 });
      center.x /= points.length;
      center.y /= points.length;
      const radii = measured.map((point) => Math.hypot(point.x - center.x, point.y - center.y));
      const radius = radii.reduce((sum, value) => sum + value, 0) / radii.length;
      if (radius < .035 || radius > .42) return null;
      const radialError = radii.reduce((sum, value) => sum + Math.abs(value - radius), 0) /
        radii.length / radius;
      if (radialError > .44) return null;
      const first = measured[0], last = measured[measured.length - 1];
      if (Math.hypot(last.x - first.x, last.y - first.y) > Math.max(.07, radius * .72)) return null;
      let clockwise = 0, counterClockwise = 0, pathLength = 0;
      const sectors = new Set();
      for (let index = 0; index < measured.length; index += 1) {
        const point = measured[index];
        const angle = Math.atan2(point.y - center.y, point.x - center.x);
        sectors.add(Math.floor((angle + Math.PI) / (Math.PI / 4)) % 8);
        if (!index) continue;
        const previousPoint = measured[index - 1];
        const previousAngle = Math.atan2(previousPoint.y - center.y, previousPoint.x - center.x);
        let turn = angle - previousAngle;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        if (turn > 0) clockwise += turn;
        else counterClockwise -= turn;
        pathLength += Math.hypot(point.x - previousPoint.x, point.y - previousPoint.y);
      }
      const turn = Math.max(clockwise, counterClockwise);
      if (sectors.size < 6 || pathLength < Math.max(.2, radius * 3.2) || turn < Math.PI * 1.55) return null;
      return { points: points.map(({ x, y }) => ({ x, y })), center: { x: center.x / scaleX, y: center.y }, radius };
    }

    return function track(hand, now, aspect = 1) {
      if (!hand || hand.length < 21) {
        samples = [];
        circleSamples = [];
        candidate = 'none';
        frames = 0;
        if (++missing < 2) return { point: previous };
        stable = 'none';
        previous = null;
        return { point: null };
      }
      missing = 0;
      const pose = classify(hand, stable, aspect);
      if (pose !== candidate) { candidate = pose; frames = 0; }
      frames += 1;
      const changed = pose !== stable && frames >= (pose === 'none' ? 2 : 3);
      if (changed) stable = pose;
      const pinch = pose === 'pinch';
      const pointDown = pose === 'point-down';
      const a = hand[pinch ? 4 : pointDown ? 8 : 0], b = hand[pinch ? 8 : pointDown ? 8 : 9];
      const x = clamp(1 - (a.x + b.x) / 2);
      const y = clamp((a.y + b.y) / 2);
      const elapsed = previous ? clamp(now - previous.time, 16, 180) : 0;
      const follow = !previous || previous.pinch !== pinch || previous.gesture !== stable ? 1 : 1 - Math.exp(-elapsed / 82);
      const point = {
        x: previous ? previous.x + (x - previous.x) * follow : x,
        y: previous ? previous.y + (y - previous.y) * follow : y,
        time: now, pinch, gesture: stable, active: stable !== 'none',
        confidence: Math.min(1, .5 + frames * .1),
      };
      let circle;
      if (stable === 'point-down' && point.active) {
        if (changed) {
          circleSamples = [];
        } else {
          circleSamples.push({ x: point.x, y: point.y, time: now });
          circleSamples = circleSamples.filter((sample) => now - sample.time <= 4400);
          if (now - circleCooldown > 900) {
            circle = detectCircle(circleSamples, aspect);
            if (circle) {
              circleCooldown = now;
              circleSamples = [];
            }
          }
        }
      } else if (stable !== 'point-down') circleSamples = [];
      let swipe;
      if (pose === 'open-palm' && stable === pose && now - lastSwipe > 580) {
        samples.push({ x, y, now });
        samples = samples.filter((sample) => now - sample.now <= 330);
        const dx = x - samples[0].x;
        const dy = y - samples[0].y;
        if (samples.length >= 3 && Math.abs(dx) > .19 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          swipe = dx < 0 ? 'swipe-left' : 'swipe-right';
          samples = [];
          lastSwipe = now;
        }
      } else samples = [];
      previous = point;
      return { point, gesture: changed && point.active ? stable : undefined, swipe, circle };
    };
  }

  function drawHand(overlay, hand, gesture) {
    if (!overlay) return;
    const { width, height } = overlay;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    if (!hand || hand.length < 21) return;
    ctx.strokeStyle = '#ffe6a4';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = '#094234';
    ctx.shadowBlur = 5;
    for (const path of [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12],
      [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]]) {
      ctx.beginPath();
      for (const index of path) ctx.lineTo(hand[index].x * width, hand[index].y * height);
      ctx.stroke();
    }
    hand.forEach((point, index) => {
      const tip = index === 4 || index === 8;
      ctx.fillStyle = tip && gesture === 'pinch' ? '#ffb236' : tip && gesture === 'point-down' ? '#fff0a1' : '#b4ffde';
      ctx.beginPath();
      ctx.arc(point.x * width, point.y * height, tip ? 7 : 4, 0, 2 * Math.PI);
      ctx.fill();
    });
  }

  function create(options) {
    const settings = options || {};
    const video = settings.video;
    let stream = null;
    let landmarker = null;
    let animationFrame = 0;
    let running = false;
    let starting = false;
    let generation = 0;
    let busy = false;
    let track = createTracker();
    let lastFrameTime = 0;
    let lastVideoTime = -1;

    function updateState() {
      if (settings.onStateChange) settings.onStateChange({ running, starting });
    }

    function setStatus(message, state) {
      if (settings.status) {
        settings.status.textContent = message;
        settings.status.dataset.state = state || 'idle';
      }
    }

    function stopTracks() {
      if (stream) stream.getTracks().forEach((track) => track.stop());
      stream = null;
      if (video) {
        video.pause();
        video.srcObject = null;
      }
    }

    function reportError(error) {
      const messages = {
        NotAllowedError: '摄像头权限未开启；允许权限后可重试，或继续使用鼠标。',
        NotFoundError: '没有找到摄像头；鼠标、触屏和按钮仍可操作。',
        NotReadableError: '摄像头可能正被其他应用使用，请关闭占用后重试。',
      };
      const message = messages[error && error.name] || (error && error.message) || '无法启动手势识别。';
      running = false;
      starting = false;
      generation += 1;
      if (animationFrame) cancelAnimationFrame(animationFrame);
      animationFrame = 0;
      stopTracks();
      if (landmarker) { landmarker.close(); landmarker = null; }
      drawHand(settings.overlay, null);
      if (settings.onPoint) settings.onPoint(null);
      setStatus(message, 'error');
      updateState();
      if (settings.onError) settings.onError(new Error(message));
    }

    function onResult(result, now) {
      const hand = result.landmarks && result.landmarks[0];
      const frame = track(hand, now, video.videoWidth / video.videoHeight || 1);
      drawHand(settings.overlay, hand, frame.point?.gesture);
      // Resolve the current fingertip target before handling the pinch edge.
      if (settings.onPoint) settings.onPoint(frame.point);
      if (settings.onCircle && frame.circle) settings.onCircle(frame.circle);
      if (settings.onGesture && frame.gesture) settings.onGesture(frame.gesture);
      if (settings.onGesture && frame.swipe) settings.onGesture(frame.swipe);
    }

    function loop(now) {
      if (!running) return;
      animationFrame = requestAnimationFrame(loop);
      if (busy || !landmarker || !video || video.readyState < 2 || now - lastFrameTime < 54 || video.currentTime === lastVideoTime) return;
      busy = true;
      lastFrameTime = now;
      lastVideoTime = video.currentTime;
      try {
        onResult(landmarker.detectForVideo(video, now), now);
      } catch (error) {
        reportError(error);
      } finally {
        busy = false;
      }
    }

    async function start() {
      if (running || starting) return;
      if (!window.isSecureContext || !['http:', 'https:'].includes(location.protocol)) {
        const error = new Error('请通过本地 HTTP 地址打开页面，再使用摄像头手势。');
        setStatus(error.message, 'error');
        if (settings.onError) settings.onError(error);
        return;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        const error = new Error('当前浏览器不支持摄像头手势识别。');
        setStatus(error.message, 'error');
        if (settings.onError) settings.onError(error);
        return;
      }
      if (!window.Vision || !window.Vision.FilesetResolver || !window.Vision.HandLandmarker) {
        const error = new Error('本地手势识别资源暂不可用，请刷新页面后重试。');
        setStatus(error.message, 'error');
        if (settings.onError) settings.onError(error);
        return;
      }

      const request = ++generation;
      starting = true;
      updateState();
      try {
        setStatus('正在请求摄像头权限…', 'loading');
        const incoming = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 20, max: 24 } },
        });
        if (request !== generation) { incoming.getTracks().forEach((track) => track.stop()); return; }
        stream = incoming;
        stream.getVideoTracks().forEach((track) => track.addEventListener('ended', () => {
          if (stream === incoming) stop();
        }, { once: true }));
        video.srcObject = stream;
        await video.play();
        if (request !== generation) return;
        setStatus('正在准备手势识别…', 'loading');
        const wasmRoot = new URL('./vendor/mediapipe/wasm/', document.baseURI).href;
        const modelPath = new URL('./vendor/mediapipe/hand_landmarker.task', document.baseURI).href;
        const fileset = await window.Vision.FilesetResolver.forVisionTasks(wasmRoot);
        if (request !== generation) return;
        const model = await window.Vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: modelPath, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.56,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        if (request !== generation) { model.close(); return; }
        landmarker = model;
        running = true;
        starting = false;
        track = createTracker();
        lastVideoTime = -1;
        lastFrameTime = 0;
        setStatus('请把手放入画面', 'active');
        updateState();
        animationFrame = requestAnimationFrame(loop);
      } catch (error) {
        if (request === generation) reportError(error);
      } finally {
        if (request === generation) { starting = false; updateState(); }
      }
    }

    async function stop() {
      generation += 1;
      running = false;
      starting = false;
      if (animationFrame) cancelAnimationFrame(animationFrame);
      animationFrame = 0;
      stopTracks();
      if (landmarker) { landmarker.close(); landmarker = null; }
      drawHand(settings.overlay, null);
      setStatus('手势已关闭 · 鼠标和触屏仍可操作', 'idle');
      updateState();
      if (settings.onPoint) settings.onPoint(null);
    }

    function destroy() { stop(); }

    return { start, stop, destroy, get running() { return running; }, get starting() { return starting; } };
  }

  if (typeof module === 'object' && module.exports) module.exports = { createTracker };
  else window.ChristmasHandGestures = { create };
})();
